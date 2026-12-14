import { beforeEach, describe, expect, it, vi } from "vitest";
import { DELETE, POST, PUT } from "./route";

// Only the edges are mocked (session, database, file deletion), so the real
// ownership, asset and icon checks run.
const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  deleteObjects: vi.fn(),
  prisma: {
    map: { findFirst: vi.fn(), count: vi.fn() },
    pin: { findFirst: vi.fn(), count: vi.fn(), create: vi.fn(), update: vi.fn(), delete: vi.fn() },
    asset: { findUnique: vi.fn(), deleteMany: vi.fn() },
  },
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));
vi.mock("@/lib/storage", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/storage")>()),
  deleteObjects: mocks.deleteObjects,
}));

const { prisma } = mocks;
const ICON_KEY = "icons/00000000-0000-0000-0000-000000000000.svg";
const ICON_URL = `/api/uploads/local/${ICON_KEY}`;
const readyIcon = { status: "ready", kind: "icon", userId: "user-1" };
const existingPin = { id: "pin-1", mapId: "map-1", iconUrl: null, iconName: null };
const newPin = { mapId: "map-1", xPercent: 10, yPercent: 20 };

const request = (method: string, body?: unknown, query = "") =>
  new Request(`http://localhost/api/pins${query}`, { method, body: body ? JSON.stringify(body) : undefined });

beforeEach(() => {
  vi.resetAllMocks();
  // Force the local storage driver, whatever the shell has set.
  vi.stubEnv("R2_ACCOUNT_ID", "");
  vi.stubEnv("VERCEL", "");
  mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
  prisma.map.findFirst.mockResolvedValue({ id: "map-1" });
  prisma.map.count.mockResolvedValue(0);
  prisma.pin.findFirst.mockResolvedValue(existingPin);
  prisma.pin.count.mockResolvedValue(0);
  prisma.pin.create.mockImplementation(async ({ data }) => ({ id: "pin-1", ...data }));
  prisma.pin.update.mockImplementation(async ({ data }) => ({ ...existingPin, ...data }));
});

describe("access control", () => {
  it.each([
    ["POST", () => POST(request("POST", newPin))],
    ["PUT", () => PUT(request("PUT", { id: "pin-1" }))],
    ["DELETE", () => DELETE(request("DELETE", undefined, "?id=pin-1"))],
  ])("%s returns 401 when signed out", async (_method, call) => {
    mocks.getSession.mockResolvedValue(null);
    expect((await call()).status).toBe(401);
  });

  it("returns 404 when adding a pin to someone else's map", async () => {
    prisma.map.findFirst.mockResolvedValue(null);
    expect((await POST(request("POST", newPin))).status).toBe(404);
    expect(prisma.map.findFirst).toHaveBeenCalledWith({ where: { id: "map-1", userId: "user-1" } });
    expect(prisma.pin.create).not.toHaveBeenCalled();
  });

  it.each([
    ["PUT", () => PUT(request("PUT", { id: "pin-9", title: "x" }))],
    ["DELETE", () => DELETE(request("DELETE", undefined, "?id=pin-9"))],
  ])("%s returns 404 for someone else's pin", async (_method, call) => {
    prisma.pin.findFirst.mockResolvedValue(null);
    expect((await call()).status).toBe(404);
    expect(prisma.pin.findFirst).toHaveBeenCalledWith({ where: { id: "pin-9", map: { userId: "user-1" } } });
    expect(prisma.pin.update).not.toHaveBeenCalled();
    expect(prisma.pin.delete).not.toHaveBeenCalled();
  });
});

describe("POST", () => {
  it("creates a pin with defaults", async () => {
    prisma.pin.count.mockResolvedValue(3);
    const res = await POST(request("POST", newPin));
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ title: "New Pin", color: "#ef4444", order: 3, iconBody: null });
  });

  it.each([
    ["a missing position", { mapId: "map-1" }],
    ["a text position", { ...newPin, xPercent: "10" }],
    ["a bad outline colour", { ...newPin, outlineColor: "red" }],
    ["a bad pin colour", { ...newPin, color: "url(https://example.com/x)" }],
    ["two icons", { ...newPin, iconUrl: ICON_URL, iconName: "filled/park" }],
    ["an unknown gallery icon", { ...newPin, iconName: "filled/not_a_real_icon" }],
    ["an external icon URL", { ...newPin, iconUrl: "https://example.com/a.svg" }],
  ])("rejects %s", async (_name, body) => {
    expect((await POST(request("POST", body))).status).toBe(400);
    expect(prisma.pin.create).not.toHaveBeenCalled();
  });

  it("rejects another user's uploaded icon", async () => {
    prisma.asset.findUnique.mockResolvedValue({ ...readyIcon, userId: "user-2" });
    expect((await POST(request("POST", { ...newPin, iconUrl: ICON_URL }))).status).toBe(400);
  });

  it("accepts the user's own uploaded icon", async () => {
    prisma.asset.findUnique.mockResolvedValue(readyIcon);
    expect((await POST(request("POST", { ...newPin, iconUrl: ICON_URL }))).status).toBe(201);
  });
});

describe("PUT", () => {
  it("ignores fields that can't be changed", async () => {
    await PUT(request("PUT", { id: "pin-1", title: "New", mapId: "map-2", order: 9 }));
    const { data } = prisma.pin.update.mock.calls[0][0];
    expect(data.title).toBe("New");
    expect(data).not.toHaveProperty("mapId");
    expect(data).not.toHaveProperty("order");
  });

  it("deletes a replaced icon file once nothing uses it", async () => {
    prisma.pin.findFirst.mockResolvedValue({ ...existingPin, iconUrl: ICON_URL });
    const res = await PUT(request("PUT", { id: "pin-1", iconName: "filled/park" }));
    expect(res.status).toBe(200);
    expect(prisma.pin.update.mock.calls[0][0].data).toMatchObject({ iconName: "filled/park", iconUrl: null });
    expect(mocks.deleteObjects).toHaveBeenCalledWith([ICON_KEY]);
  });

  it.each(["url(https://example.com/x)", "red", "", null])("rejects the pin colour %j", async (color) => {
    const res = await PUT(request("PUT", { id: "pin-1", color }));
    expect(res.status).toBe(400);
    expect(prisma.pin.update).not.toHaveBeenCalled();
  });

  it("saves a hex pin colour", async () => {
    await PUT(request("PUT", { id: "pin-1", color: "#22c55e" }));
    expect(prisma.pin.update.mock.calls[0][0].data.color).toBe("#22c55e");
  });
});

describe("DELETE", () => {
  it("deletes an owned pin", async () => {
    const res = await DELETE(request("DELETE", undefined, "?id=pin-1"));
    expect(res.status).toBe(204);
    expect(prisma.pin.delete).toHaveBeenCalledWith({ where: { id: "pin-1" } });
  });
});
