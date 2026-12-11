"use server";

import { documents } from "@/composition/documents";
import { auth } from "@/lib/auth/auth";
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
  const session = await auth();
  return session?.user?.id ?? null;
}

/** Save the signed-in user's working CV. */
export async function saveWorkingCV(input: {
  data: CVData;
  template: string;
  baseline: CVData | null;
  title?: string;
}): Promise<{ ok: true; id: string } | { ok: false; reason: string }> {
  const gate = await requireVerifiedAction("save your CV to the cloud");
  if (!gate.ok) return { ok: false, reason: gate.reason };
  return { ok: true, id: await documents.saveWorking(gate.userId, input) };
}

/** Load the signed-in user's active working CV. */
export async function loadWorkingCV(): Promise<WorkingCV | null> {
  const userId = await requireUserId();
  return userId ? documents.loadWorking(userId) : null;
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
