// Browser-local invalidation carries only an opaque conversation ID. The API
// remains authoritative; browsers/devices without the channel cannot write a
// deleted record or replay a deleted first-save receipt.
const CHANNEL = "orire-occ-conversation-deletion";
export function publishConversationDeleted(id: string) {
  if (typeof BroadcastChannel === "undefined") return;
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.postMessage(id);
    channel.close();
  } catch { /* unsupported/blocked channel */ }
}
export function subscribeConversationDeleted(onDelete: (id: string) => void): () => void {
  if (typeof BroadcastChannel === "undefined") return () => {};
  try {
    const channel = new BroadcastChannel(CHANNEL);
    channel.onmessage = event => {
      if (typeof event.data === "string" && /^c[a-z0-9]{1,99}$/i.test(event.data)) onDelete(event.data);
    };
    return () => channel.close();
  } catch { return () => {}; }
}
