CREATE TABLE "DocumentRevision" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "conversationId" TEXT,
    "source" TEXT NOT NULL,
    "before" JSONB NOT NULL,
    "after" JSONB NOT NULL,
    "changedSections" TEXT[] NOT NULL,
    "fromUpdatedAt" TIMESTAMP(3) NOT NULL,
    "toUpdatedAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "DocumentRevision_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "DocumentRevision_documentId_toUpdatedAt_key" ON "DocumentRevision"("documentId", "toUpdatedAt");
CREATE INDEX "DocumentRevision_conversationId_idx" ON "DocumentRevision"("conversationId");
ALTER TABLE "DocumentRevision" ADD CONSTRAINT "DocumentRevision_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "Document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "DocumentRevision" ADD CONSTRAINT "DocumentRevision_conversationId_fkey" FOREIGN KEY ("conversationId") REFERENCES "OccConversation"("id") ON DELETE SET NULL ON UPDATE CASCADE;
