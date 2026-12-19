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
