import type { ChatInput, IntentResult } from "../contracts";

/** Small, deterministic fixtures for keyless development, not a fallback router. */
export function fakeIntent({ message, cv, task, interview }: ChatInput): IntentResult {
  if (/^(cancel|stop|forget that|exit interview)[.!]?$/i.test(message)) {
    return { kind: "answer", transition: "cancel", text: "Let's stop here." };
  }
  if (interview) return { kind: "tool", transition: "continue", tool: "interview-answer" };
  if (task && /^(yes|show proposal)[.!]?$/i.test(message)) {
    return { kind: "tool", transition: "continue", tool: "show-proposal" };
  }
  if (/^review\b/i.test(message)) return { kind: "tool", transition: "start", tool: "review" };
  if (/^practice interview|^practise an interview/i.test(message)) return { kind: "tool", transition: "start", tool: "interview" };
  const set = /^set (title|summary) to (.+)$/i.exec(message);
  if (set) return { kind: "edit", transition: "start", operations: [{
    section: "basics", action: "set", field: set[1].toLowerCase() === "title" ? "title" : "summary", value: set[2],
  }] };
  if (/\bbullet(?:in)?\b/i.test(message)) {
    const name = [...cv.matchAll(/^experience: (.+?) \(/gm)].map(m => m[1]).find(n => message.includes(n));
    const position = Number(/\bbullet(?:in)?\s*(\d+)/i.exec(message)?.[1]);
    const swap = /"([^"]+)" instead of "([^"]+)"/i.exec(message);
    const addition = /include "([^"]+)"\s*\n+(.+)/i.exec(message);
    if (name && position && swap) return { kind: "edit", transition: "start", operations: [{
      section: "experience", action: "replace", name, position, from: swap[2], value: swap[1],
    }] };
    if (name && addition) return { kind: "edit", transition: "start", operations: [{
      section: "experience", action: "augment", name, from: addition[2], value: addition[1],
    }] };
    if (name && position && /^(improve|shorten|rewrite)\b/i.test(message)) {
      return { kind: "edit", transition: "start", operations: [{ section: "experience", action: "rewrite", name, position }] };
    }
    return { kind: "clarify", transition: "continue", text: "Which employer and bullet should we work on?" };
  }
  return { kind: "answer", transition: task ? "continue" : "start", text: "This is a dev stand-in. Try “Review my CV”." };
}
