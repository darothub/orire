import "server-only";
import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { hashPassword } from "./password";
import { createEmailVerificationToken } from "./verify";
import { sendMail } from "@/lib/email/mailer";
import { emailVerificationEmail } from "@/lib/email/templates";

export async function registerAccount(input: { email: string; password: string; name?: string }): Promise<"created" | "duplicate" | "delivery-failed"> {
  const email = input.email.trim().toLowerCase();
  if (await prisma.user.findUnique({ where: { email }, select: { id: true } })) return "duplicate";
  const passwordHash = await hashPassword(input.password);
  let user: { id: string };
  try {
    user = await prisma.user.create({ data: { email, name: input.name, passwordHash }, select: { id: true } });
  } catch (error) {
    if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return "duplicate";
    throw error;
  }
  try {
    const token = await createEmailVerificationToken(user.id);
    await sendMail({ to: email, ...emailVerificationEmail(token) });
  } catch {
    return "delivery-failed";
  }
  return "created";
}
