-- Additive, private workspace job. Existing chat and local Studio JD data
-- are not migrated implicitly; the user explicitly chooses what to save.
CREATE TABLE "WorkspaceJob" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "applicationId" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "WorkspaceJob_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "WorkspaceJob_userId_key" ON "WorkspaceJob"("userId");
CREATE INDEX "WorkspaceJob_applicationId_idx" ON "WorkspaceJob"("applicationId");
ALTER TABLE "WorkspaceJob" ADD CONSTRAINT "WorkspaceJob_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "WorkspaceJob" ADD CONSTRAINT "WorkspaceJob_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "OccApplication"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "OccConversation" ADD COLUMN "workspaceJobId" TEXT, ADD COLUMN "workspaceJobRevision" TEXT;
