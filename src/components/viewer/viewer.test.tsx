// @vitest-environment jsdom
import { cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PARK_ICON_BODY, samplePins } from "@/stories/fixtures";
import type { MapData, PinData } from "@/types";
import { MapViewer } from "./MapViewer";
import { PinDot } from "./PinDot";
import { Tooltip } from "./Tooltip";

// jsdom has no SVG geometry, so d3-zoom is replaced; this checks what the
// viewer asks it to do, not the zooming itself.
const zoom = vi.hoisted(() => ({
  zoomIn: vi.fn(),
  zoomOut: vi.fn(),
  resetZoom: vi.fn(),
  pan: vi.fn(),
  centerOn: vi.fn(),
}));
vi.mock("@/hooks/useD3Zoom", () => ({ useD3Zoom: () => zoom }));

const pin = samplePins[0];
const map: MapData = {
  id: "map-1",
  title: "Riverside Park",
  backgroundUrl: "/map.png",
  backgroundWidth: 800,
  backgroundHeight: 500,
  pinSize: 2,
  pinMaxSize: 3,
  pins: samplePins,
  createdAt: "",
  updatedAt: "",
};

beforeEach(() => {
  // jsdom has no ResizeObserver, which Radix needs once a button tooltip opens
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
  // The two SVG methods ViewerCanvas uses to place tooltips (identity transform)
  Object.assign(SVGElement.prototype, {
    getScreenCTM: () => ({}),
    createSVGPoint: () => ({
      x: 0,
      y: 0,
      matrixTransform() {
        return { x: this.x, y: this.y };
      },
    }),
  });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

const renderViewer = (isEmbed = false) =>
  render(
    <TooltipProvider>
      <MapViewer map={map} isEmbed={isEmbed} />
    </TooltipProvider>,
  );
// The pin on the map, as opposed to its entry in the pin list
const mapPin = (title: string) => screen.getAllByRole("button", { name: title }).find((el) => el.tagName === "g")!;

describe("MapViewer", () => {
  it("shows hints on the site and the brand link in embeds", () => {
    renderViewer();
    expect(screen.getByText("Click pins for details")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Pinscape" })).toBeNull();
    cleanup();

    renderViewer(true);
    expect(screen.queryByText("Click pins for details")).toBeNull();
    expect(screen.getByRole("link", { name: "Pinscape" })).toBeTruthy();
  });

  it("opens a pin's details, and closes them on a second click", async () => {
    const user = userEvent.setup();
    renderViewer();

    await user.click(mapPin(pin.title));
    const dialog = screen.getByRole("dialog", { name: pin.title });
    expect(dialog.style.left).toBe("336px"); // 42% of 800
    expect(dialog.style.top).toBe("190px"); // 38% of 500

    await user.click(mapPin(pin.title));
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each(["{Escape}", "button"])("closes details with %s", async (how) => {
    const user = userEvent.setup();
    renderViewer();
    await user.click(mapPin(pin.title));

    if (how === "button") await user.click(screen.getByRole("button", { name: "Close" }));
    else await user.keyboard(how);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("centres on a pin picked from the list", async () => {
    const user = userEvent.setup();
    renderViewer();
    await user.click(screen.getByText("Boat Launch"));

    expect(zoom.centerOn).toHaveBeenCalledWith(160, 300);
    expect(screen.getByRole("dialog", { name: "Boat Launch" })).toBeTruthy();
  });

  it("filters the pin list", async () => {
    const user = userEvent.setup();
    renderViewer();
    await user.type(screen.getByRole("textbox", { name: "Search pins" }), "boat");

    expect(screen.getByText("Boat Launch")).toBeTruthy();
    expect(screen.queryByText("Old Mill")).toBeNull();
  });

  it.each([
    ["+", "zoomIn", []],
    ["-", "zoomOut", []],
    ["0", "resetZoom", []],
    ["{ArrowUp}", "pan", [0, -50]],
    ["{ArrowDown}", "pan", [0, 50]],
    ["{ArrowLeft}", "pan", [-50, 0]],
    ["{ArrowRight}", "pan", [50, 0]],
  ] as const)("maps the %s key to %s", async (key, action, args) => {
    const user = userEvent.setup();
    renderViewer();
    screen.getByRole("application").focus();
    await user.keyboard(key);
    expect(zoom[action]).toHaveBeenCalledWith(...args);
  });

  it.each([
    ["Zoom in", "zoomIn"],
    ["Zoom out", "zoomOut"],
    ["Reset view", "resetZoom"],
  ] as const)("wires the %s button", async (name, action) => {
    const user = userEvent.setup();
    renderViewer();
    await user.click(screen.getByRole("button", { name }));
    expect(zoom[action]).toHaveBeenCalled();
  });
});

describe("Tooltip", () => {
  it("leaves out an empty category and content", () => {
    render(<Tooltip pin={{ ...pin, category: "", content: "" }} x={0} y={0} onClose={() => {}} />);
    expect(screen.getByRole("dialog").textContent).toBe(pin.title);
  });
});

describe("pin artwork", () => {
  const draw = (overrides: Partial<PinData>) =>
    render(
      <svg>
        <PinDot pin={{ ...pin, ...overrides }} mapWidth={800} mapHeight={500} isActive={false} onClick={() => {}} />
      </svg>,
    ).container;

  it("draws a dot in the pin colour by default", () => {
    expect(draw({}).querySelector("circle")?.getAttribute("fill")).toBe(pin.color);
  });

  it("draws a gallery icon inline", () => {
    expect(draw({ iconBody: PARK_ICON_BODY }).querySelector("path")).not.toBeNull();
  });

  it("draws an uploaded icon as an image", () => {
    expect(draw({ iconUrl: "/icon.svg" }).querySelector("image")?.getAttribute("href")).toBe("/icon.svg");
  });

  it("keeps an invisible pin clickable but undrawn", () => {
    const container = draw({ invisible: true });
    expect(container.querySelector("circle")?.getAttribute("fill")).toBe("transparent");
    expect(screen.getByRole("button", { name: pin.title })).toBeTruthy();
  });
});
