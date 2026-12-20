import type { PrismaClient } from "@prisma/client";
import { createPrismaClient } from "./client.mjs";

// Single Prisma instance across hot reloads in dev (Next re-evaluates modules).
const globalForPrisma = globalThis as unknown as { prisma?: PrismaClient };

export const prisma =
  globalForPrisma.prisma ??
  createPrismaClient(process.env.DATABASE_URL,
    process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"],
  );

if (process.env.NODE_ENV !== "production") globalForPrisma.prisma = prisma;
