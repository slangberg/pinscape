import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST as complete } from "./complete/route";
import { GET as getLocal, PUT as putLocal } from "./local/[...key]/route";
import { POST as presign } from "./presign/route";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  readObject: vi.fn(),
  deleteObjects: vi.fn(),
  readLocalObject: vi.fn(),
  writeLocalObject: vi.fn(),
  prisma: { asset: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() } },
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage")>()),
  readObject: mocks.readObject,
  deleteObjects: mocks.deleteObjects,
  readLocalObject: mocks.readLocalObject,
  writeLocalObject: mocks.writeLocalObject,
}));

const { prisma } = mocks;
const KEY = "icons/00000000-0000-0000-0000-000000000000.svg";
const SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32"></svg>';
const pending = { id: "a1", key: KEY, kind: "icon", contentType: "image/svg+xml", status: "pending", userId: "user-1" };
const post = (body: unknown) => new Request("http://localhost/x", { method: "POST", body: JSON.stringify(body) });
const at = (key: string) => ({ params: Promise.resolve({ key: key.split("/") }) });
const put = (contentType = "image/svg+xml") =>
  new Request("http://localhost/x", { method: "PUT", headers: { "content-type": contentType }, body: SVG });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("R2_ACCOUNT_ID", "");
  vi.stubEnv("VERCEL", "");
  mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
  prisma.asset.findUnique.mockResolvedValue(pending);
  prisma.asset.create.mockResolvedValue({ id: "a1" });
});

describe("presign", () => {
  const valid = { kind: "icon", contentType: "image/svg+xml", size: 100 };

  it("returns 401 when signed out", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await presign(post(valid))).status).toBe(401);
  });

  it("records a pending upload under a generated key", async () => {
    const res = await presign(post(valid));
    const { key, userId } = prisma.asset.create.mock.calls[0][0].data;
    expect(key).toMatch(/^icons\/[0-9a-f-]{36}\.svg$/);
    expect(userId).toBe("user-1");
    expect(await res.json()).toMatchObject({ assetId: "a1", url: `/api/uploads/local/${key}` });
  });

  it.each([
    ["an unknown kind", { ...valid, kind: "avatar" }],
    ["a PNG icon", { ...valid, contentType: "image/png" }],
    ["an empty file", { ...valid, size: 0 }],
    ["an oversized file", { ...valid, size: 2 * 1024 * 1024 + 1 }],
  ])("rejects %s", async (_name, body) => {
    expect((await presign(post(body))).status).toBe(400);
    expect(prisma.asset.create).not.toHaveBeenCalled();
  });
});

describe("complete", () => {
  const call = () => complete(post({ assetId: "a1" }));

  it("returns 401 when signed out", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it("returns 404 for another user's upload", async () => {
    prisma.asset.findUnique.mockResolvedValue({ ...pending, userId: "user-2" });
    expect((await call()).status).toBe(404);
    expect(mocks.readObject).not.toHaveBeenCalled();
  });

  it("returns 409 before the file arrives", async () => {
    mocks.readObject.mockResolvedValue(null);
    expect((await call()).status).toBe(409);
  });

  it("marks a valid file ready with its dimensions", async () => {
    mocks.readObject.mockResolvedValue(Buffer.from(SVG));
    expect(await (await call()).json()).toEqual({ url: `/api/uploads/local/${KEY}`, width: 32, height: 32 });
    expect(prisma.asset.update.mock.calls[0][0].data).toMatchObject({ status: "ready", width: 32 });
  });

  it.each([
    ["a mismatched type", "not an image"],
    ["a scripted SVG", "<svg><script>alert(1)</script></svg>"],
    ["an oversized file", SVG + " ".repeat(2 * 1024 * 1024)],
  ])("deletes %s", async (_name, contents) => {
    mocks.readObject.mockResolvedValue(Buffer.from(contents));
    expect((await call()).status).toBe(400);
    expect(mocks.deleteObjects).toHaveBeenCalledWith([KEY]);
    expect(prisma.asset.delete).toHaveBeenCalledWith({ where: { id: "a1" } });
  });
});

describe("local storage stand-in", () => {
  it("accepts the uploader's file", async () => {
    expect((await putLocal(put(), at(KEY))).status).toBe(200);
    expect(mocks.writeLocalObject).toHaveBeenCalledWith(KEY, Buffer.from(SVG));
  });

  it.each([
    ["another user's upload", { ...pending, userId: "user-2" }],
    ["a completed upload", { ...pending, status: "ready" }],
  ])("refuses to overwrite %s", async (_name, asset) => {
    prisma.asset.findUnique.mockResolvedValue(asset);
    expect((await putLocal(put(), at(KEY))).status).toBe(403);
    expect(mocks.writeLocalObject).not.toHaveBeenCalled();
  });

  it("rejects a different content type", async () => {
    expect((await putLocal(put("text/html"), at(KEY))).status).toBe(400);
  });

  it("rejects path traversal", async () => {
    expect((await putLocal(put(), at("icons/../../.env"))).status).toBe(404);
    expect((await getLocal(new Request("http://localhost/x"), at("../.env"))).status).toBe(404);
  });

  it("serves ready files sandboxed", async () => {
    prisma.asset.findUnique.mockResolvedValue({ ...pending, status: "ready" });
    mocks.readLocalObject.mockResolvedValue(Buffer.from(SVG));
    const res = await getLocal(new Request("http://localhost/x"), at(KEY));
    expect(res.headers.get("content-security-policy")).toContain("sandbox");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("hides pending files", async () => {
    expect((await getLocal(new Request("http://localhost/x"), at(KEY))).status).toBe(404);
  });
});
