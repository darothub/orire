/** The time a message is added. Read when something happens, never while rendering. */
export const messageTime = () => Date.now();
const dayStart = (at: number) => new Date(at).setHours(0, 0, 0, 0);

export const sameDay = (a: number, b: number) => dayStart(a) === dayStart(b);
export const clockTime = (at: number) => new Date(at).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
export const fullTime = (at: number) => new Date(at).toLocaleString([], { dateStyle: "long", timeStyle: "short" });

/** "Today", "Yesterday", "23 Dec", or "23 Dec 2025" for another year. */
export function dayLabel(at: number, now = Date.now()): string {
  const days = Math.round((dayStart(now) - dayStart(at)) / 86_400_000);
  if (days === 0) return "Today";
  if (days === 1) return "Yesterday";
  const date = new Date(at);
  return date.toLocaleDateString([], { day: "numeric", month: "short",
    ...(date.getFullYear() === new Date(now).getFullYear() ? {} : { year: "numeric" }) });
}

/** Chat list: the time for today's chats, the day for older ones. */
export const listTime = (at: number, now = Date.now()) => sameDay(at, now) ? clockTime(at) : dayLabel(at, now);
