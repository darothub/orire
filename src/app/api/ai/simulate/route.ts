import { expectedActorMatches } from "@/shared/requestActor";
/**
 * orire — JD simulation proxy route (Node runtime, req 20).
 *
 * Sends a job description to the chosen provider and returns the raw JSON for a
 * synthetic "ideal candidate" CV. Provider errors are captured VERBATIM (req 12).
 * The result is a benchmark only — it is never grounded into the user's CV.
 */

import { NextResponse } from "next/server";
import { SIMULATE_SYSTEM, buildSimulatePrompt } from "@/lib/ai/simulate";
import { type ProviderId, type RefineResponse } from "@/lib/ai/types";
import { DETERMINISTIC, type ProviderCall } from "@/lib/ai/server/providerCall";
import { serverKeyFor, notConfiguredMessage } from "@/lib/ai/server/serverKey";
import { fakeAiFor, fakeSimulatedCV } from "@/lib/ai/server/fakeProvider";
import { routeTask } from "@/lib/ai/server/providerRouter";
import { runRoutedWithFailover } from "@/lib/ai/server/failover";
import { aiRateLimit } from "@/lib/ratelimit/guard";
import { requireVerifiedUser } from "@/lib/auth/guard";
import { bodyTooLarge, validateInputSize } from "@/lib/ai/server/limits";
import { getPlanId, reserveUsage } from "@/lib/entitlement/entitlement";
import { meterFor, withinCap } from "@/lib/plan/plan";

export const runtime = "nodejs";

interface Body {
  provider?: ProviderId;
  model?: string;
  jobDescription?: string;
}

function fail(provider: ProviderId, message: string, status?: number): RefineResponse {
  return { ok: false, provider, model: "", error: { provider, message, status } };
}

export async function POST(req: Request) {
  const declaredOversize = bodyTooLarge(req);
  if (declaredOversize) return NextResponse.json(fail("openai", declaredOversize, 413), { status: 413 });
  let body: Body;
  try {
    const raw: unknown = await req.json();
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new Error("Invalid request");
    body = raw as Body;
  } catch {
    return NextResponse.json(fail("openai", "Invalid request body."), { status: 400 });
  }

  // Automatic provider routing: ignore client-provided provider/model
  const route = routeTask("simulate");
  const provider = route.provider;
  const model = route.model;

  const oversize = validateInputSize(body);
  if (oversize) return NextResponse.json(fail(provider, oversize, 413), { status: 413 });
  const gate = await requireVerifiedUser("run the assistant");
  // Prefer the stable user id so one account cannot multiply its budget across
  // IPs; unauthenticated callers still share an IP bucket.
  if (gate.ok && !expectedActorMatches(req, gate.userId)) return NextResponse.json(fail(provider, "Account changed.", 403), { status: 403 });
  const limited = await aiRateLimit(req, provider, gate.ok ? gate.userId : null);
  if (limited) return limited;
  if (!gate.ok) return NextResponse.json(fail(provider, gate.message, gate.status), { status: 200 });
  // Needs at least one managed provider key (either can serve via failover),
  // unless the dev mock is active.
  if (!fakeAiFor(provider) && !serverKeyFor("openai") && !serverKeyFor("anthropic")) {
    return NextResponse.json(fail(provider, notConfiguredMessage(provider), 503), { status: 200 });
  }
  if (typeof body.jobDescription !== "string" || !body.jobDescription.trim()) {
    return NextResponse.json(fail(provider, "Missing job description."), { status: 400 });
  }

  // A conditional reservation is the admission decision, not a read followed
  // by an increment. Paid unlimited simulations keep their existing policy.
  const user = buildSimulatePrompt(body.jobDescription);
  const { userId } = gate;
  let undo: (() => Promise<void>) | null = null;
  try {
    const plan = await getPlanId(userId);
    const cap = meterFor(plan, "simulate").cap;
    if (cap !== null) {
      undo = await reserveUsage(userId, "simulate", plan);
      if (!undo) return NextResponse.json(
        fail(provider, withinCap(plan, "simulate", cap).reason ?? "You’ve used your free simulation. Upgrade to Pro to simulate more.", 402),
        { status: 200 }
      );
    }
  } catch {
    return NextResponse.json(fail(provider, "Could not confirm your simulation allowance. Try again.", 503), { status: 200 });
  }

  try {
    let out: ProviderCall;
    let servedProvider = provider;
    let servedModel = model;
    if (fakeAiFor(provider)) {
      out = { ok: true, content: fakeSimulatedCV(body.jobDescription!) };
    } else {
      const served = await runRoutedWithFailover("simulate", { system: SIMULATE_SYSTEM, user, opts: DETERMINISTIC });
      out = served.call;
      servedProvider = served.provider;
      servedModel = served.model;
    }
    if (!out.ok) {
      if (undo) await undo();
      return NextResponse.json(
        { ok: false, provider: servedProvider, model: servedModel, error: { provider: servedProvider, status: out.status, message: out.body } } as RefineResponse,
        { status: 200 }
      );
    }
    return NextResponse.json({ ok: true, provider: servedProvider, model: servedModel, raw: out.content } as RefineResponse, { status: 200 });
  } catch (e) {
    if (undo) await undo();
    return NextResponse.json(
      { ok: false, provider, model, error: { provider, message: (e as Error).message } } as RefineResponse,
      { status: 200 }
    );
  }
}
