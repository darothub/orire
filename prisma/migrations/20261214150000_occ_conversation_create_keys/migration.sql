-- Keep only opaque creation receipts; no conversation contents are retained.
CREATE TABLE "OccConversationCreateKey" (
  "userId" TEXT NOT NULL,
  "key" TEXT NOT NULL,
  "conversationId" TEXT,
  CONSTRAINT "OccConversationCreateKey_pkey" PRIMARY KEY ("userId", "key")
);
ALTER TABLE "OccConversationCreateKey" ADD CONSTRAINT "OccConversationCreateKey_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
