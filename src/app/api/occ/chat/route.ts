import { expectedActorMatches } from "@/shared/requestActor";
import { NextResponse } from "next/server";
import { requireV4User, v4AiEnabled } from "@/lib/v4/access";
import { meterStore } from "@/lib/plan/meterStore";
import { runOccChat } from "@/composition/occ";
import { aiRateLimit } from "@/lib/ratelimit/guard";
import { routeTask } from "@/lib/ai/server/providerRouter";
import { bodyTooLarge } from "@/lib/ai/server/limits";
import { gateMeter } from "@/lib/plan/meterGate";
import { parseChatInput } from "@/lib/occ/chat";

export const runtime = "nodejs";
export const maxDuration = 60;
const NO_STORE = { "Cache-Control": "private, no-store" };
const respond = (body: unknown, status: number) => NextResponse.json(body, { status, headers: NO_STORE });

/**
 * A Copilot reply or a structured interpretation. Every account that has v4
 * may chat; each plan has its own reply allowance, and a failed reply gives it back.
 */
export async function POST(req: Request) {
  if (!v4AiEnabled()) return respond({ error: "Not available" }, 403);
  const access = await requireV4User();
  if (!access || !expectedActorMatches(req, access.userId)) return respond({ error: "Not available" }, 403);
  if (bodyTooLarge(req)) return respond({ error: "Request too large" }, 413);
  const { provider } = routeTask("chat");
  const limited = await aiRateLimit(req, provider, access.userId);
  if (limited) return limited;
  let raw: unknown;
  try { raw = await req.json(); } catch { return respond({ error: "Invalid JSON" }, 400); }
  const input = parseChatInput(raw);
  if (!input) return respond({ error: "Send a short message to the Copilot." }, 400);
  if (input.interpreter && process.env.NEXT_PUBLIC_ORIRE_INTENT_INTERPRETER !== "true") {
    return respond({ error: "Not available" }, 403);
  }

  const run = await gateMeter(access.userId, "chat", meterStore("chat"));
  if (!run.ok) return respond({ error: run.error, code: "no-runs" }, run.status);

  try {
    const result = await runOccChat(input);
    if (!result.ok) {
      await run.undo();
      return result.reason === "unavailable"
        ? respond({ error: "The Copilot is unavailable right now. Try again in a moment.",
          ...(input.interpreter ? { code: "interpreter-unavailable" } : {}) }, 503)
        : respond({ error: input.interpreter
          ? "I couldn't turn that into a safe reply, so nothing changed. For an edit, name the employer, the bullet and the words to use."
          : "The Copilot could not answer that. Try rephrasing." }, 502);
    }
    return respond(result.reply, 200);
  } catch {
    await run.undo();
    return respond({ error: "The Copilot is unavailable right now. Try again in a moment." }, 503);
  }
}
