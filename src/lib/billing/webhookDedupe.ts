/** Legacy compatibility entry for atomic billing event processing. */
type Persistence = typeof import("@/composition/billingPersistence").billingPersistence;
export const processWebhookEvent: Persistence["processWebhookEvent"] = async (...args) => {
  const { billingPersistence } = await import("@/composition/billingPersistence");
  return billingPersistence.processWebhookEvent(...args);
};
