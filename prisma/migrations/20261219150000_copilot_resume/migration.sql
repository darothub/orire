-- Existing chats have no reliable document boundary. NULL means display the
-- old transcript but start a fresh model context when it is first reopened.
ALTER TABLE "OccConversation"
  ADD COLUMN "composerMode" TEXT,
  ADD COLUMN "historyStart" INTEGER,
  ADD COLUMN "draftMissing" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN "temporaryJob" BOOLEAN NOT NULL DEFAULT false;
