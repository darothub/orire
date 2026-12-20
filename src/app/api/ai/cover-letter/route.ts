import { expectedActorMatches } from "@/shared/requestActor";
/**
 * orire — cover letter proxy route (Node runtime, CL-1).
 *
 * Sends the candidate CV + job description to the chosen provider and returns
 * the raw JSON for a tailored, fact-grounded cover letter. Provider errors are
 * captured VERBATIM (req 12).
 *
 * Cover letters are a paid add-on: this route is server-gated on the caller's
 * effective plan (Pro and up). Free users receive a 402-style block in the
 * response body so the client can surface an upsell.
 */

import { GUIDANCE_POLICY, guidancePrompt, validGuidance, type TaskGuidance, wordCeiling } from "@/lib/ai/taskGuidance";
import { NextResponse } from "next/server";
import { coerceCoverLetter, COVER_LETTER_SYSTEM, buildCoverLetterPrompt, type CoverLetterTone } from "@/lib/ai/coverLetter";
import { type ProviderId, type RefineResponse } from "@/lib/ai/types";
import { DETERMINISTIC, type ProviderCall } from "@/lib/ai/server/providerCall";
import { serverKeyFor, notConfiguredMessage } from "@/lib/ai/server/serverKey";
import { fakeAiFor, fakeCoverLetter } from "@/lib/ai/server/fakeProvider";
import { routeTask } from "@/lib/ai/server/providerRouter";
import { runRoutedWithFailover } from "@/lib/ai/server/failover";
import type { CVData } from "@/lib/cv/schema";
import { getPlanId } from "@/lib/entitlement/entitlement";
import { allowCoverLetter } from "@/lib/plan/plan";
import { aiRateLimit } from "@/lib/ratelimit/guard";
import { bodyTooLarge, validateInputSize } from "@/lib/ai/server/limits";
import { requireVerifiedUser } from "@/lib/auth/guard";

export const runtime = "nodejs";

interface Body {
  guidance?: TaskGuidance;
  provider?: ProviderId;
  model?: string;
  cv?: CVData;
  jobDescription?: string;
  tone?: CoverLetterTone;
}

function fail(provider: ProviderId, message: string, status?: number): RefineResponse {
  return { ok: false, provider, model: "", error: { provider, message, status } };
}

export async function POST(req: Request) {
  let body: Body;
  try {
    body = (await req.json()) as Body;
  } catch {
    return NextResponse.json(fail("openai", "Invalid request body."), { status: 400 });
  }

  // Automatic provider routing: ignore client-provided provider/model
  const route = routeTask("cover-letter");
  const provider = route.provider;
  const model = route.model;

  if (!body || !validGuidance(body.guidance)) return NextResponse.json(fail(provider, "Invalid task preferences."), { status: 400 });
  const oversize = bodyTooLarge(req) ?? validateInputSize(body);
  if (oversize) return NextResponse.json(fail(provider, oversize, 413), { status: 413 });

  // Verified account first (browse-only until email confirmed), then plan gate.
  const gate = await requireVerifiedUser("generate a cover letter");
  if (gate.ok && !expectedActorMatches(req, gate.userId)) return NextResponse.json(fail(provider, "Account changed.", 403), { status: 403 });
  const limited = await aiRateLimit(req, provider, gate.ok ? gate.userId : null);
  if (limited) return limited;
  if (!gate.ok) {
    return NextResponse.json(fail(provider, gate.message, gate.status), { status: gate.status });
  }
  const userId = gate.userId;
  const plan = await getPlanId(userId);
  if (!allowCoverLetter(plan)) {
    return NextResponse.json(
      fail(provider, "Cover letters are a Pro feature. Upgrade your plan to generate one.", 402),
      { status: 200 }
    );
  }

  if (!fakeAiFor(provider) && !serverKeyFor("openai") && !serverKeyFor("anthropic")) {
    return NextResponse.json(fail(provider, notConfiguredMessage(provider), 503), { status: 200 });
  }
  if (!body.cv || typeof body.cv !== "object") {
    return NextResponse.json(fail(provider, "Missing CV."), { status: 400 });
  }
  if (!(body.jobDescription ?? "").trim()) {
    return NextResponse.json(fail(provider, "Missing job description."), { status: 400 });
  }

  const user = buildCoverLetterPrompt(body.cv, body.jobDescription!, { tone: body.tone }) + guidancePrompt(body.guidance);
  const ceiling = wordCeiling(body.guidance?.instruction ?? "") ?? wordCeiling(body.guidance?.previousInstruction ?? "");
  const system = body.guidance ? COVER_LETTER_SYSTEM + "\n" + GUIDANCE_POLICY
    + " The requested tone and length take precedence over default style and length. Adapt the paragraph count."
    + (ceiling === undefined ? "" : ` Use at most ${ceiling} words including the sign-off.`) : COVER_LETTER_SYSTEM;

  try {
    let out: ProviderCall;
    let servedProvider = provider;
    let servedModel = model;
    if (fakeAiFor(provider)) {
      out = { ok: true, content: fakeCoverLetter(body.cv, body.jobDescription!) };
    } else {
      const served = await runRoutedWithFailover("cover-letter", { system, user, opts: DETERMINISTIC });
      out = served.call;
      servedProvider = served.provider;
      servedModel = served.model;
    }
    if (!out.ok) {
      return NextResponse.json(
        { ok: false, provider: servedProvider, model: servedModel, error: { provider: servedProvider, status: out.status, message: out.body } } as RefineResponse,
        { status: 200 }
      );
    }
    if (ceiling !== undefined) {
      const letter = coerceCoverLetter(out.content);
      const words = [letter.opening, ...letter.body, letter.closing, letter.signoff].join(" ").trim().split(/\s+/);
      if (words.length > ceiling) return NextResponse.json(fail(servedProvider,
        `The draft exceeded your ${ceiling}-word maximum. Try again with a shorter brief.`));
    }
    return NextResponse.json({ ok: true, provider: servedProvider, model: servedModel, raw: out.content } as RefineResponse, { status: 200 });
  } catch (e) {
    return NextResponse.json(
      { ok: false, provider, model, error: { provider, message: (e as Error).message } } as RefineResponse,
      { status: 200 }
    );
  }
}
