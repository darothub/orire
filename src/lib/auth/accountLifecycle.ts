import "server-only";
import { identityTransaction } from "./transaction";

/** Revalidate ownership in the deletion transaction and revoke email-scoped
 * magic links, which are not related to User by a foreign key. */
export async function eraseCurrentAccount(userId: string, email: string): Promise<boolean> {
  return identityTransaction(async tx => {
    const row = await tx.user.findUnique({ where: { id: userId }, select: { email: true } });
    if (!row?.email || row.email.trim().toLowerCase() !== email) return false;
    await tx.magicLinkToken.deleteMany({ where: { email } });
    await tx.user.delete({ where: { id: userId } });
    return true;
  });
}
