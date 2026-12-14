import { beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./route";

const mocks = vi.hoisted(() => ({
  getSession: vi.fn(),
  prisma: {
    map: { findMany: vi.fn(), create: vi.fn() },
    asset: { findUnique: vi.fn() },
  },
}));

vi.mock("next/headers", () => ({ headers: async () => new Headers() }));
vi.mock("@/lib/auth", () => ({ auth: { api: { getSession: mocks.getSession } } }));
vi.mock("@/lib/prisma", () => ({ prisma: mocks.prisma }));

const { prisma } = mocks;
const URL_OK = "/api/uploads/local/backgrounds/00000000-0000-0000-0000-000000000000.png";
const asset = { status: "ready", kind: "background", userId: "user-1", width: 800, height: 500 };
const post = (body: unknown) =>
  POST(new Request("http://localhost/api/maps", { method: "POST", body: JSON.stringify(body) }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("R2_ACCOUNT_ID", "");
  vi.stubEnv("VERCEL", "");
  mocks.getSession.mockResolvedValue({ user: { id: "user-1" } });
  prisma.asset.findUnique.mockResolvedValue(asset);
  prisma.map.create.mockImplementation(async ({ data }) => ({ id: "map-1", ...data }));
});

describe("GET /api/maps", () => {
  it("returns 401 when signed out", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await GET()).status).toBe(401);
  });

  it("lists only the user's maps", async () => {
    prisma.map.findMany.mockResolvedValue([{ id: "map-1" }]);
    expect(await (await GET()).json()).toEqual([{ id: "map-1" }]);
    expect(prisma.map.findMany.mock.calls[0][0].where).toEqual({ userId: "user-1" });
  });
});

describe("POST /api/maps", () => {
  it("returns 401 when signed out", async () => {
    mocks.getSession.mockResolvedValue(null);
    expect((await post({ title: "Park", backgroundUrl: URL_OK })).status).toBe(401);
  });

  it("takes dimensions from the stored upload, not the request", async () => {
    const res = await post({ title: "  Park  ", backgroundUrl: URL_OK, backgroundWidth: 1 });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({
      title: "Park",
      backgroundWidth: 800,
      backgroundHeight: 500,
      userId: "user-1",
    });
  });

  it.each([
    ["a blank title", { title: " ", backgroundUrl: URL_OK }],
    ["an external image", { title: "Park", backgroundUrl: "https://example.com/a.png" }],
  ])("rejects %s", async (_name, body) => {
    expect((await post(body)).status).toBe(400);
    expect(prisma.map.create).not.toHaveBeenCalled();
  });

  it("rejects another user's upload", async () => {
    prisma.asset.findUnique.mockResolvedValue({ ...asset, userId: "user-2" });
    expect((await post({ title: "Park", backgroundUrl: URL_OK })).status).toBe(400);
  });
});
