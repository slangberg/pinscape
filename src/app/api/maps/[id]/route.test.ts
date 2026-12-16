import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, GET, PUT } from "./route";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  deleteUnreferencedAssets: vi.fn(),
  prisma: {
    map: { findUnique: vi.fn(), findFirst: vi.fn(), update: vi.fn(), delete: vi.fn() },
  },
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/assets", () => ({ deleteUnreferencedAssets: mocks.deleteUnreferencedAssets }));

const { prisma } = mocks;
const context = { params: Promise.resolve({ id: "map-1" }) };
const request = (method: string, body?: unknown) =>
  new Request("http://localhost/api/maps/map-1", { method, body: body ? JSON.stringify(body) : undefined });
const put = (body: unknown) => PUT(request("PUT", body), context);
const remove = () => DELETE(request("DELETE"), context);

beforeEach(() => {
  vi.resetAllMocks();
  mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
  prisma.map.findFirst.mockResolvedValue({ id: "map-1", backgroundUrl: "bg", pins: [{ iconUrl: "icon" }] });
  prisma.map.update.mockImplementation(async ({ data }) => data);
});

describe("GET", () => {
  it("is public", async () => {
    mocks.getSession.mockResolvedValue(null);
    prisma.map.findUnique.mockResolvedValue({ id: "map-1" });
    expect((await GET(request("GET"), context)).status).toBe(200);
  });

  it("returns 404 for a missing map", async () => {
    prisma.map.findUnique.mockResolvedValue(null);
    expect((await GET(request("GET"), context)).status).toBe(404);
  });
});

describe("access control", () => {
  it.each([
    ["PUT", () => put({ title: "x" })],
    ["DELETE", remove],
  ])("%s returns 401 when signed out", async (_method, call) => {
    mocks.getSession.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it.each([
    ["PUT", () => put({ title: "x" })],
    ["DELETE", remove],
  ])("%s returns 404 for someone else's map", async (_method, call) => {
    prisma.map.findFirst.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
    expect(prisma.map.findFirst.mock.calls[0][0].where).toEqual({ id: "map-1", userId: "user-1" });
    expect(prisma.map.update).not.toHaveBeenCalled();
    expect(prisma.map.delete).not.toHaveBeenCalled();
  });
});

describe("PUT", () => {
  it("updates the title and pin sizes only", async () => {
    const res = await put({ title: " New ", pinSize: 0.5, pinMaxSize: 6, userId: "user-2" });
    expect(await res.json()).toEqual({ title: "New", pinSize: 0.5, pinMaxSize: 6 });
  });

  it.each([
    ["a blank title", { title: " " }],
    ["a pin size below the minimum", { pinSize: 0.4 }],
    ["a max size above the limit", { pinMaxSize: 21 }],
    ["a text size", { pinSize: "2" }],
    ["an empty update", {}],
  ])("rejects %s", async (_name, body) => {
    expect((await put(body)).status).toBe(400);
    expect(prisma.map.update).not.toHaveBeenCalled();
  });
});

describe("DELETE", () => {
  it("deletes the map, then its files", async () => {
    expect((await remove()).status).toBe(204);
    expect(prisma.map.delete).toHaveBeenCalledWith({ where: { id: "map-1" } });
    expect(mocks.deleteUnreferencedAssets).toHaveBeenCalledWith(["bg", "icon"]);
  });

  it("still succeeds if removing files fails", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    mocks.deleteUnreferencedAssets.mockRejectedValue(new Error("storage down"));
    expect((await remove()).status).toBe(204);
  });
});
