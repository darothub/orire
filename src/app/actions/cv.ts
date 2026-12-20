"use server";

import { documents } from "@/composition/documents";
import { identity } from "@/composition/identity";
import { requireVerifiedAction } from "@/lib/auth/guard";
import { prisma } from "@/lib/db/prisma";
import type { CVData } from "@/lib/cv/schema";
import type { Prisma } from "@prisma/client";

export interface WorkingCV {
  id: string;
  title: string;
  template: string;
  data: CVData;
  baseline: CVData | null;
  updatedAt: string;
}

async function requireUserId(): Promise<string | null> {
  const actor = await identity.sessionIdentity();
  return actor.status === "unauthenticated" ? null : actor.userId;
}

/** Save the signed-in user's working CV. */
export async function saveWorkingCV(input: {
  data: CVData;
  template: string;
  baseline: CVData | null;
  expected: { id: string; updatedAt: string } | null;
}, expectedActorId?: string): Promise<{ ok: true; id: string; updatedAt: string } | { ok: false; reason: string }> {
  const gate = await requireVerifiedAction("save your CV to the cloud");
  if (!gate.ok) return { ok: false, reason: gate.reason };
  if (expectedActorId !== undefined && expectedActorId !== gate.userId) return { ok: false, reason: "account-changed" };
  if (input.expected !== null && (!input.expected || typeof input.expected.id !== "string" || typeof input.expected.updatedAt !== "string" || !Number.isFinite(Date.parse(input.expected.updatedAt)))) return { ok: false, reason: "conflict" };
  return documents.saveBoundWorking(gate.userId, input);
}

/** Load the signed-in user's active working CV. */
export async function loadWorkingCV(expectedActorId?: string): Promise<WorkingCV | null> {
  const userId = await requireUserId();
  return userId && (expectedActorId === undefined || expectedActorId === userId) ? documents.loadWorking(userId) : null;
}

/** Record a completed refine/compare run for history (company-grouped audit). */
export async function saveRefineRun(input: {
  company?: string;
  jobDescription: string;
  provider: string;
  model?: string;
  result: CVData;
  ratingBefore?: number;
  ratingAfter?: number;
}): Promise<{ ok: boolean }> {
  const gate = await requireVerifiedAction("save refine history");
  if (!gate.ok) return { ok: false };

  await prisma.refineRun.create({
    data: {
      userId: gate.userId,
      company: input.company,
      jobDescription: input.jobDescription,
      provider: input.provider,
      model: input.model,
      resultData: input.result as unknown as Prisma.InputJsonValue,
      ratingBefore: input.ratingBefore,
      ratingAfter: input.ratingAfter,
    },
  });
  return { ok: true };
}
