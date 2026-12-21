ALTER TABLE "DocumentRevision"
  ADD COLUMN "operation" TEXT NOT NULL DEFAULT 'edit',
  ADD COLUMN "targetRevisionId" TEXT;
