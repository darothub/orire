CREATE TABLE "MeterReservation" (
  "id" TEXT NOT NULL,
  "userId" TEXT NOT NULL,
  "metric" TEXT NOT NULL,
  "plan" TEXT NOT NULL,
  "period" TEXT NOT NULL,
  "state" TEXT NOT NULL DEFAULT 'charged',
  "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "refundedAt" TIMESTAMP(3),
  CONSTRAINT "MeterReservation_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "MeterReservation_state_check" CHECK ("state" IN ('charged', 'refunded'))
);
CREATE INDEX "MeterReservation_userId_createdAt_idx" ON "MeterReservation"("userId", "createdAt");
ALTER TABLE "MeterReservation" ADD CONSTRAINT "MeterReservation_userId_fkey" FOREIGN KEY ("userId") REFERENCES "User"("id") ON DELETE CASCADE ON UPDATE CASCADE;
