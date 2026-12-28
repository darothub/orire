import type { ChatRecord } from "@/lib/occ/chatRecord";

export const HISTORY_PAGE_SIZE = 50;

type ChatKey = { updatedAt: Date; id: string };

// A timestamp and ID remain usable even if the last visible chat is deleted.
export function historyCursor(row: ChatKey) {
  return row.updatedAt.getTime() + "." + row.id;
}

export function historyBoundary(cursor: string) {
  const match = /^(\d{1,15})\.([a-zA-Z0-9_-]{1,100})$/.exec(cursor);
  if (!match) return null;
  const updatedAt = new Date(Number(match[1]));
  return { OR: [{ updatedAt: { lt: updatedAt } }, { updatedAt, id: { lt: match[2] } }] };
}

export const MESSAGE_PAGE_SIZE = 40;
export const CHAT_WINDOW_HEADER = "X-Orire-Chat-Window";

export type SavedMessage = { sequence: number; sender: string; text: string; createdAt?: string; record?: ChatRecord };

// The query requests one extra row to establish whether older messages exist.
export function messagePage<T extends { sequence: number }>(descending: T[]) {
  const messages = descending.slice(0, MESSAGE_PAGE_SIZE).reverse();
  const start = messages[0]?.sequence ?? 0;
  const total = messages.length ? messages[messages.length - 1].sequence + 1 : 0;
  return { messages, start, total, nextBefore: descending.length > MESSAGE_PAGE_SIZE ? start : null };
}

export function messageBoundary(before: string | null, version: string | null) {
  if (!before || !/^\d{1,10}$/.test(before) || Number(before) < 1 || Number(before) > 2147483647 || !version) return null;
  const updatedAt = new Date(version);
  if (!Number.isFinite(updatedAt.getTime()) || updatedAt.toISOString() !== version) return null;
  return { before: Number(before), updatedAt };
}
