// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { samplePins } from "@/stories/fixtures";
import type { MapData } from "@/types";
import { MapEditor } from "./MapEditor";

const zoom = vi.hoisted(() => ({ zoomIn: vi.fn(), zoomOut: vi.fn(), resetZoom: vi.fn(), centerOn: vi.fn() }));
vi.mock("@/hooks/useD3Zoom", () => ({ useD3Zoom: () => zoom }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
// The header brings in the session menu, which is not under test
vi.mock("@/components/common/AppHeader", () => ({
  AppHeader: ({ title, children }: { title: React.ReactNode; children: React.ReactNode }) => (
    <header>
      {title}
      {children}
    </header>
  ),
}));

const [first, second] = samplePins;
const map: MapData = {
  id: "map-1",
  title: "Riverside Park",
  backgroundUrl: "/map.png",
  backgroundWidth: 800,
  backgroundHeight: 500,
  pinSize: 2,
  pinMaxSize: 3,
  pins: [first, second],
  createdAt: "",
  updatedAt: "",
};

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
/** The requests the editor made, as [method, url, body] */
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => [init.method, url, init.body && JSON.parse(init.body)]);

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  fetchMock.mockImplementation(async (_url, init) => json(init.body ? JSON.parse(init.body) : {}));
  // jsdom lacks pointer capture and the SVG viewBox property, both used when dragging
  Object.assign(Element.prototype, { setPointerCapture() {}, releasePointerCapture() {}, hasPointerCapture: () => false });
  Object.defineProperty(SVGElement.prototype, "viewBox", {
    configurable: true,
    get: () => ({ baseVal: { width: 800, height: 500 } }),
  });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

function setup() {
  const view = render(
    <TooltipProvider>
      <MapEditor initialMap={map} />
    </TooltipProvider>,
  );
  const canvas = view.container.querySelector("#zoom-group")!.closest("svg")!;
  const markers = () => [...view.container.querySelectorAll<SVGGElement>("#zoom-group > g")];
  const marker = (x: number) => markers().find((g) => g.getAttribute("transform")?.startsWith(`translate(${x},`))!;
  return { user: userEvent.setup(), canvas, markers, marker };
}
// 42% and 55% of the 800px map width
const FIRST_X = 336;
const SECOND_X = 440.00000000000006;
const titleField = () => screen.getByLabelText<HTMLInputElement>("Title");

describe("placing and selecting pins", () => {
  it("creates a pin where the canvas is clicked and selects it", async () => {
    fetchMock.mockResolvedValue(json({ ...first, id: "new", title: "New Pin" }, 201));
    const { canvas, markers } = setup();
    fireEvent.click(canvas, { clientX: 200, clientY: 100 });

    await waitFor(() => expect(markers()).toHaveLength(3));
    expect(requests()).toEqual([
      ["POST", "/api/pins", { mapId: "map-1", xPercent: 25, yPercent: 20, title: "New Pin", content: "" }],
    ]);
    expect(titleField().value).toBe("New Pin");
  });

  it("reports a failed create and adds nothing", async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    const { canvas, markers } = setup();
    fireEvent.click(canvas);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't add the pin"));
    expect(markers()).toHaveLength(2);
  });

  it("opens a clicked pin in the sidebar without creating one", async () => {
    const { user, marker } = setup();
    expect(screen.getByText("No pin selected")).toBeTruthy();

    await user.click(marker(FIRST_X));
    expect(titleField().value).toBe(first.title);
    await user.click(screen.getByRole("button", { name: "Close" }));
    expect(screen.getByText("No pin selected")).toBeTruthy();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("selects and centres on a pin picked from the list", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: second.title }));

    expect(titleField().value).toBe(second.title);
    expect(zoom.centerOn).toHaveBeenCalledWith((55 / 100) * 800, 150);
  });
});

describe("editing a pin", () => {
  it("saves changes, and only when there are some", async () => {
    const { user, marker } = setup();
    await user.click(marker(FIRST_X));
    const save = screen.getByRole<HTMLButtonElement>("button", { name: /Save changes/ });
    expect(save.disabled).toBe(true);

    await user.type(titleField(), "!");
    await user.click(screen.getByRole("radio", { name: "#22c55e" }));
    expect(screen.getByText("Unsaved")).toBeTruthy();
    await user.click(save);

    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Pin saved"));
    expect(requests()[0][2]).toMatchObject({ id: first.id, title: `${first.title}!`, color: "#22c55e" });
    expect(screen.queryByText("Unsaved")).toBeNull();
  });

  it("saves with Ctrl+S and shows the server's error", async () => {
    fetchMock.mockResolvedValue(json({ error: "Invalid colour" }, 400));
    const { user, marker } = setup();
    await user.click(marker(FIRST_X));
    await user.type(titleField(), "!");
    await user.keyboard("{Control>}s{/Control}");

    expect(await screen.findByText("Invalid colour")).toBeTruthy();
    expect(screen.getByText("Unsaved")).toBeTruthy();
  });

  it("deletes a pin after confirmation", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 204 }));
    const { user, marker, markers } = setup();
    await user.click(marker(FIRST_X));
    await user.click(screen.getByRole("button", { name: "Delete pin" }));
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(markers()).toHaveLength(1));
    expect(fetchMock.mock.calls[0]).toEqual([`/api/pins?id=${first.id}`, { method: "DELETE" }]);
  });

  it("keeps the pin if the delete fails", async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    const { user, marker, markers } = setup();
    await user.click(marker(FIRST_X));
    await user.click(screen.getByRole("button", { name: "Delete pin" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't delete the pin"));
    expect(markers()).toHaveLength(2);
  });
});

describe("moving a pin", () => {
  async function startMoving() {
    const tools = setup();
    await tools.user.click(tools.marker(FIRST_X));
    await tools.user.click(screen.getByRole("button", { name: "Edit position" }));
    return tools;
  }
  const drag = (target: Element, clientX: number, clientY: number) => {
    fireEvent.pointerDown(target, { pointerId: 1 });
    fireEvent.pointerMove(target, { pointerId: 1, clientX, clientY });
    fireEvent.pointerUp(target, { pointerId: 1 });
  };

  it("locks the other pins and blocks new ones until Escape", async () => {
    const { user, canvas, marker } = await startMoving();
    expect(marker(SECOND_X).getAttribute("opacity")).toBe("0.3");
    fireEvent.click(canvas);
    expect(fetchMock).not.toHaveBeenCalled();

    await user.keyboard("{Escape}");
    expect(marker(SECOND_X).getAttribute("opacity")).toBe("1");
  });

  it("saves the dragged position, kept inside the map", async () => {
    const { marker } = await startMoving();
    drag(marker(FIRST_X), 400, 9999);

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(requests()).toEqual([["PUT", "/api/pins", { id: first.id, xPercent: 50, yPercent: 100 }]]);
  });

  it("reports a position that couldn't be saved", async () => {
    fetchMock.mockResolvedValue(json({}, 500));
    const { marker } = await startMoving();
    drag(marker(FIRST_X), 400, 250);

    await waitFor(() => expect(toast.error).toHaveBeenCalledWith("Couldn't save the new position"));
  });
});

describe("map settings", () => {
  it("saves a changed title on Enter", async () => {
    const { user } = setup();
    const field = screen.getByRole("textbox", { name: "Map title" });
    await user.click(field);
    await user.keyboard("{Enter}");
    expect(fetchMock).not.toHaveBeenCalled();

    await user.type(field, " 2{Enter}");
    await waitFor(() => expect(toast.success).toHaveBeenCalledWith("Title saved"));
    expect(requests()).toEqual([["PUT", "/api/maps/map-1", { title: "Riverside Park 2" }]]);
  });

  it("saves the pin size from the slider", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: /Pin size/ }));
    screen.getAllByRole("slider")[0].focus();
    await user.keyboard("{ArrowRight}");

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(requests()).toEqual([["PUT", "/api/maps/map-1", { pinSize: 2.1 }]]);
    expect(screen.getByText("2.1×")).toBeTruthy();
  });

  it("wires the zoom buttons", async () => {
    const { user } = setup();
    await user.click(screen.getByRole("button", { name: "Zoom in" }));
    await user.click(screen.getByRole("button", { name: "Zoom out" }));
    await user.click(screen.getByRole("button", { name: "Reset view" }));
    expect(zoom.zoomIn).toHaveBeenCalled();
    expect(zoom.zoomOut).toHaveBeenCalled();
    expect(zoom.resetZoom).toHaveBeenCalled();
  });
});
