import { test, expect } from "./fixtures";
import { enableShare, revokeShare, stampExport } from "../src/modules/publishing/infrastructure/sharing";
import { sampleCV } from "../src/lib/cv/sample";

test("concurrent sharing converges and revocation stays owner scoped", async ({ db, e2eUser }) => {
  const other = await db.user.create({ data: { name: "Other owner" } });
  try {
    const doc = await db.document.create({ data: { userId: e2eUser.id, title: "Private CV", data: JSON.parse(JSON.stringify(sampleCV)) } });
    expect(await enableShare(other.id, doc.id)).toEqual({ ok: false, reason: "not-found" });
    const results = await Promise.all([enableShare(e2eUser.id, doc.id), enableShare(e2eUser.id, doc.id)]);
    expect(results[0]).toEqual(results[1]);
    expect(results[0].ok).toBe(true);
    expect(await revokeShare(other.id, doc.id)).toEqual({ ok: false });
    expect(await stampExport(other.id, doc.id)).toEqual({ ok: false });
    expect(await revokeShare(e2eUser.id, doc.id)).toEqual({ ok: true });
    expect((await db.document.findUniqueOrThrow({ where: { id: doc.id } })).shareToken).toBeNull();
    const next = await enableShare(e2eUser.id, doc.id);
    expect(next.ok).toBe(true);
    expect(next).not.toEqual(results[0]);
  } finally { await db.user.delete({ where: { id: other.id } }); }
});
