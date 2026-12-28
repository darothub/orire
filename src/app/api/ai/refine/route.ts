import { expectedActorMatches } from "@/shared/requestActor";
/**
 * orire — AI refine proxy route (Node runtime).
 *
 * Receives the user's chosen provider + CV + job description, dispatches to the
 * provider server-side on orire's managed key, and returns the raw model text.
 * Provider errors are returned VERBATIM (req 12).
 */

import { GUIDANCE_POLICY, guidancePrompt, validGuidance, type TaskGuidance } from "@/lib/ai/taskGuidance";
import { NextResponse } from "next/server";
import type { CVData } from "@/lib/cv/schema";
import { sanitizePromptFacts } from "@/lib/tailor/facts";
import { PATCH_SYSTEM, buildPatchPrompt } from "@/lib/ai/prompt";
import { SCOPED_REWRITE_SYSTEM, validScopedRewrite, scopedRewriteValue } from "@/lib/ai/scopedRewrite";
import { SECTION_CHOICE_SYSTEM, sectionChoicePrompt, sectionChoices, validSectionChoice } from "@/lib/ai/sectionChoice";
import { PROVIDERS, type ProviderId, type RefineResponse } from "@/lib/ai/types";
import { parseModelJSON } from "@/lib/ai/guardrails";
import { runProvider, DETERMINISTIC, type ProviderCall } from "@/lib/ai/server/providerCall";
import { serverKeyFor, notConfiguredMessage } from "@/lib/ai/server/serverKey";
import { fakeAiFor, fakeRefinePatch, fakeSectionChoice } from "@/lib/ai/server/fakeProvider";
import { shouldFailOver } from "@/lib/ai/server/failover";
import { verifyRunToken } from "@/lib/plan/runToken";
import { modelAllowedOnPlan, meterFor } from "@/lib/plan/plan";
import { aiRateLimit } from "@/lib/ratelimit/guard";
import { requireVerifiedUser } from "@/lib/auth/guard";
import { bodyTooLarge, validateInputSize } from "@/lib/ai/server/limits";
import { recordRefineSuccess } from "@/lib/entitlement/entitlement";

export const runtime = "nodejs";

interface Body {
  guidance?: TaskGuidance;
  scoped?: unknown;
  section?: unknown;
  provider?: ProviderId;
  model?: string;
  jobDescription?: string;
  general?: boolean;
  cv?: CVData;
  runToken?: string;
  facts?: unknown;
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

  // Honour the caller's selected assistant (validated below against the run
  // token's authorized set) so a two-assistant comparison actually runs two
  // different providers instead of being silently collapsed onto one. The model
  // is plan-gated by modelAllowedOnPlan further down.
  const provider = body?.provider;
  if (!provider || !(provider in PROVIDERS)) {
    return NextResponse.json(fail("openai", "Unknown assistant."), { status: 400 });
  }
  const model = (body.model ?? "").trim();

  if (!body || !validGuidance(body.guidance)) return NextResponse.json(fail(provider, "Invalid task preferences."), { status: 400 });
  const oversize = bodyTooLarge(req) ?? validateInputSize(body);
  if (oversize) return NextResponse.json(fail(provider, oversize, 413), { status: 413 });
  // Managed key: orire holds the provider key server-side. In dev mock mode
  // (ORIRE_FAKE_AI=1, never production) we don't need one.
  const apiKey = serverKeyFor(provider);
  if (!fakeAiFor(provider) && !apiKey) {
    return NextResponse.json(fail(provider, notConfiguredMessage(provider), 503), { status: 200 });
  }
  const scoped = body.scoped === undefined ? undefined : validScopedRewrite(body.scoped) ? body.scoped : null;
  if (scoped === null || scoped && (body.cv !== undefined || body.guidance !== undefined || body.facts !== undefined || body.jobDescription !== "" || body.general !== true)) {
    return NextResponse.json(fail(provider, "Invalid single-evidence request."), { status: 400 });
  }
  const section = body.section === undefined ? undefined : validSectionChoice(body.section) ? body.section : null;
  if (section === null || section && (scoped || body.cv !== undefined || body.guidance !== undefined || body.facts !== undefined || body.jobDescription !== "" || body.general !== true)) {
    return NextResponse.json(fail(provider, "Invalid section request."), { status: 400 });
  }
  if (!scoped && !section && !body.cv) {
    return NextResponse.json(fail(provider, "Missing CV data."), { status: 400 });
  }
  const general = body.general === true && body.jobDescription === "";
  if (!general && (typeof body.jobDescription !== "string" || !body.jobDescription.trim())) {
    return NextResponse.json(fail(provider, "Paste a job description to refine against."), { status: 400 });
  }

  // Server-enforced gate (Phase B1): every provider call must carry a run token
  // minted by `authorizeRefineRun`, which checked the plan + usage in Postgres.
  const check = verifyRunToken(body.runToken);
  if (!check.ok) {
    return NextResponse.json(fail(provider, check.reason ?? "Run not authorized.", 403), { status: 403 });
  }
  if (!check.payload!.p.includes(provider)) {
    return NextResponse.json(
      fail(provider, "This assistant wasn't part of the authorized run.", 403),
      { status: 403 }
    );
  }

  // P1 browse-only: re-check verify at execution time (token mint alone is not enough).
  const gate = await requireVerifiedUser("run refine");
  if (!gate.ok) {
    return NextResponse.json(fail(provider, gate.message, gate.status), { status: 200 });
  }
  if (!expectedActorMatches(req, gate.userId)) return NextResponse.json(fail(provider, "Account changed.", 403), { status: 403 });
  if (check.payload!.u && check.payload!.u !== gate.userId) {
    return NextResponse.json(
      fail(provider, "This refine run belongs to a different account.", 403),
      { status: 403 },
    );
  }

  // Rate-limit after the token is verified so signed-in runs key on the stable
  // user id from the token (anonymous free trials still fall back to IP).
  const limited = await aiRateLimit(req, provider, check.payload!.u ?? gate.userId);
  if (limited) return limited;

  if (!model) {
    return NextResponse.json(fail(provider, "No model selected."), { status: 400 });
  }

  // Per-column model-tier enforcement, driven by the plan attested in the token.
  const modelGate = modelAllowedOnPlan(check.payload!.plan, provider, model);
  if (!modelGate.allowed) {
    return NextResponse.json(
      fail(provider, modelGate.reason ?? "That model isn't available on your plan.", 402),
      { status: 200 }
    );
  }

  const user = section ? sectionChoicePrompt(section) : scoped ? JSON.stringify(scoped) : buildPatchPrompt(body.cv!, body.jobDescription!, sanitizePromptFacts(body.facts)) + guidancePrompt(body.guidance);
  const system = section ? SECTION_CHOICE_SYSTEM : scoped ? SCOPED_REWRITE_SYSTEM : (body.guidance ? PATCH_SYSTEM + "\n" + GUIDANCE_POLICY + " Limit the patch to the requested sections and entries. Omit unchanged fields." : PATCH_SYSTEM)
    + (general && !section ? " No job description is supplied. Improve clarity, concision and impact using the CV alone. Ignore role matching and never invent a target role or new facts." : "");

  const readable = (content: string) => {
    if (section) return !!sectionChoices(section, content);
    try { return !!(scoped ? JSON.parse(content.trim()) : parseModelJSON(content)); } catch { return false; }
  };
  // One provider attempt on orire's managed key (or the dev mock). The prompt
  // is provider-agnostic and deterministic, so a failover produces a comparable,
  // identically fact-grounded patch.
  const callOnce = async (p: ProviderId, m: string): Promise<ProviderCall> => {
    if (fakeAiFor(p) && section) return { ok: true, content: fakeSectionChoice(section) };
    if (fakeAiFor(p)) return { ok: true, content: scoped
      ? JSON.stringify({ value: scoped.mode === "augment"
        ? scoped.evidence.trim().replace(/[.;\s]+$/, "") + "; " + scoped.addition.trim().replace(/\s+/g, " ")
        : scoped.evidence.trim().replace(/\s+/g, " ") }) : fakeRefinePatch(body.cv!, body.jobDescription!) };
    const key = serverKeyFor(p);
    if (!key) return { ok: false, status: 503, body: notConfiguredMessage(p) };
    return runProvider({ provider: p, apiKey: key, model: m, system, user, opts: DETERMINISTIC, accept: readable });
  };

  try {
    const primary = await callOnce(provider, model);
    let served: { provider: ProviderId; model: string; call: ProviderCall } = { provider, model, call: primary };

    // Transparent failover: if the chosen assistant is UNAVAILABLE (5xx/429/
    // timeout) or its reply is unusable (a deterministic 4xx is returned as-is),
    // and the run token carries a pre-authorized, plan-permitted fallback, serve from the other managed
    // provider instead of surfacing an outage. Authorized only for single-
    // provider runs (a compare already runs both), so this never duplicates a
    // column the user is also comparing.
    const fb = check.payload!.f;
    if (
      !primary.ok &&
      shouldFailOver(primary) &&
      fb != null &&
      fb.provider !== provider &&
      (fakeAiFor(fb.provider) || serverKeyFor(fb.provider) != null)
    ) {
      const fbCall = await callOnce(fb.provider, fb.model);
      if (fbCall.ok) served = { provider: fb.provider, model: fb.model, call: fbCall };
      // If the fallback also fails, keep the PRIMARY error below — the user
      // chose that assistant, so that's the verbatim error they should see.
    }

    // An unusable reply changes nothing, so it costs nothing.
    if (!served.call.ok && served.call.unusable) {
      return NextResponse.json(fail(provider, section
        ? "I couldn't get a reliable comparison, so nothing changed and no refine was used. Please try again."
        : "The assistant's reply couldn't be used, so nothing changed and no refine was used. Please try again.", 502));
    }
    if (!served.call.ok) {
      // Report the chosen assistant's verbatim error (req 12), not the backup's.
      // served.call not-ok implies the primary failed too (a successful fallback
      // would have replaced it), so `primary` is the error variant here.
      const err = !primary.ok ? { status: primary.status, message: primary.body } : { message: "Refine failed." };
      return NextResponse.json(
        { ok: false, provider, model, error: { provider, ...err } } as RefineResponse,
        { status: 200 }
      );
    }
    // Success: consume the refine (once per run, metered plans only) regardless
    // of which managed provider ultimately served it.
    const payload = check.payload!;
    if (payload.u && payload.r && meterFor(payload.plan, "refine").cap !== null) {
      try {
        if (!(await recordRefineSuccess(payload.u, payload.plan, payload.r))) {
          return NextResponse.json(fail(provider, "Refine limit reached. Upgrade for more refines.", 402));
        }
      } catch {
        return NextResponse.json(fail(provider, "We couldn't confirm usage for this run. Please try again.", 503));
      }
    }
    const fellBack = served.provider !== provider;
    return NextResponse.json(
      {
        ok: true,
        provider,
        model: served.model,
        raw: scoped ? JSON.stringify({ value: scopedRewriteValue(scoped, served.call.content) ?? "" }) : served.call.content,
        ...(fellBack ? { servedBy: served.provider } : {}),
      } as RefineResponse,
      { status: 200 }
    );
  } catch (e) {
    return NextResponse.json(
      { ok: false, provider, model, error: { provider, message: (e as Error).message } } as RefineResponse,
      { status: 200 }
    );
  }
}
