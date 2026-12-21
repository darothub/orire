import { Prisma } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST } from "./route";

const mocks = vi.hoisted(() => ({
  transaction: vi.fn(),
  tx: {
    document: { findFirst: vi.fn() },
    occConversation: { create: vi.fn(), findFirst: vi.fn(), update: vi.fn(), deleteMany: vi.fn() },
    occMessage: { createMany: vi.fn() },
    occConversationCreateKey: { upsert: vi.fn() },
  },
}));
vi.mock("@/lib/db/prisma", () => ({ prisma: { $transaction: mocks.transaction } }));
vi.mock("@/lib/v4/access", () => ({ requireV4Career: async () => ({ userId: "owner" }) }));
vi.mock("next/server", () => ({ NextResponse: { json: (body: unknown, init: ResponseInit) => Response.json(body, init) } }));

const url = "https://orire.test/api/occ/conversations";
const id = "cconversation";
const updatedAt = new Date("2026-01-01T00:00:00.000Z");
const payload = {
  title: "Test conversation", primaryAgent: "review", usedAgents: ["review"],
  turns: [{ role: "you", text: "Initial message" }],
};
const request = (data: object) => new Request(url, { method: "POST", body: JSON.stringify(data) });
const conflict = () => new Prisma.PrismaClientKnownRequestError("Synthetic transaction abort", { code: "P2034", clientVersion: "test" });

beforeEach(() => {
  vi.resetAllMocks();
  mocks.transaction.mockImplementation((work: (tx: typeof mocks.tx) => Promise<unknown>) => work(mocks.tx));
});

describe("conversation transaction recovery", () => {
  it("retries a confirmed aborted first save and revalidates the owned CV before creating", async () => {
    mocks.tx.document.findFirst.mockResolvedValueOnce({ id: "cprivatecv" }).mockResolvedValueOnce(null);
    mocks.tx.occConversation.create.mockRejectedValueOnce(conflict()).mockResolvedValueOnce({ id, updatedAt });
    const result = await POST(request({ ...payload, context: { cvDocumentId: "cprivatecv", jobDescription: null } }));
    expect(result.status).toBe(201);
    expect(await result.json()).toEqual({ id, updatedAt: updatedAt.toISOString(), saved: true });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.tx.document.findFirst).toHaveBeenCalledTimes(2);
    expect(mocks.tx.occConversation.create.mock.calls[0][0].data.cvDocumentId).toBe("cprivatecv");
    expect(mocks.tx.occConversation.create.mock.calls[1][0].data).toMatchObject({ userId: "owner", cvDocumentId: null, draftMissing: true });
  });

  it("rechecks the optimistic version after an aborted update and rejects a genuinely stale write", async () => {
    const existing = { id, updatedAt, messages: [{ sequence: 0, sender: "you", text: "Initial message" }], _count: { coachingSnapshots: 0 } };
    mocks.tx.occConversation.findFirst.mockResolvedValueOnce(existing)
      .mockResolvedValueOnce({ ...existing, updatedAt: new Date(updatedAt.getTime() + 1) });
    mocks.tx.occConversation.update.mockRejectedValueOnce(conflict());
    const result = await POST(request({ ...payload, id, expectedUpdatedAt: updatedAt.toISOString(),
      turns: [...payload.turns, { role: "OCC", text: "New reply" }] }));
    expect(result.status).toBe(409);
    expect(await result.json()).toMatchObject({ code: "version-conflict" });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.tx.occConversation.findFirst).toHaveBeenCalledTimes(2);
    expect(mocks.tx.occConversation.update).toHaveBeenCalledTimes(1);
    expect(mocks.tx.occMessage.createMany).not.toHaveBeenCalled();
  });

  it("does not blindly replay a save when the transaction outcome is unknown", async () => {
    mocks.transaction.mockRejectedValueOnce(new Prisma.PrismaClientKnownRequestError("Unknown commit", { code: "P2028", clientVersion: "test" }));
    const result = await POST(request(payload));
    expect(result.status).toBe(503);
    expect(mocks.transaction).toHaveBeenCalledTimes(1);
  });

  it("returns a transient failure rather than a false version conflict when first-save retries are exhausted", async () => {
    mocks.tx.occConversation.create.mockRejectedValue(conflict());
    const result = await POST(request(payload));
    expect(result.status).toBe(503);
    expect(mocks.transaction).toHaveBeenCalledTimes(6);
  });

  it("replays a cancelled-first-save tombstone transaction only after a confirmed abort", async () => {
    mocks.tx.occConversationCreateKey.upsert.mockRejectedValueOnce(conflict()).mockResolvedValueOnce({ conversationId: id });
    mocks.tx.occConversation.deleteMany.mockResolvedValueOnce({ count: 1 });
    const result = await DELETE(new Request(url + "?createKey=b41bcb82-bd82-43d4-87c2-603a6c4f2d31", { method: "DELETE" }));
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ deleted: true, id });
    expect(mocks.transaction).toHaveBeenCalledTimes(2);
    expect(mocks.tx.occConversation.deleteMany).toHaveBeenCalledExactlyOnceWith({ where: { userId: "owner", id } });
  });
});
