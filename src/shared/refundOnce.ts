/** Share concurrent refunds; retry only when the storage call rejects. */
export function refundOnce(refund: () => Promise<void>): () => Promise<void> {
  let pending: Promise<void> | undefined;
  return () => {
    if (!pending) {
      pending = Promise.resolve().then(refund).catch((error) => {
        pending = undefined;
        throw error;
      });
    }
    return pending;
  };
}
