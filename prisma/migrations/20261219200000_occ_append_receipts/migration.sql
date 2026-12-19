-- Additive, opaque receipts for versioned message appends and context updates.
CREATE TABLE "OccConversationAppendReceipt" (
    "conversationId" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "requestHash" TEXT NOT NULL,
    "savedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "OccConversationAppendReceipt_pkey" PRIMARY KEY ("conversationId", "key")
);
ALTER TABLE "OccConversationAppendReceipt"
    ADD CONSTRAINT "OccConversationAppendReceipt_conversationId_fkey"
    FOREIGN KEY ("conversationId") REFERENCES "OccConversation"("id")
    ON DELETE CASCADE ON UPDATE CASCADE;
