// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { toast } from "sonner";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { sampleMap } from "@/stories/fixtures";
import { AppHeader } from "./AppHeader";
import { ColorSwatchPicker } from "./ColorSwatchPicker";
import { EmbedCodeBox } from "./EmbedCodeBox";
import { MapCard } from "./MapCard";
import { ThemeToggle } from "./ThemeToggle";

const mocks = vi.hoisted(() => ({ router: { push: vi.fn(), refresh: vi.fn() }, setTheme: vi.fn() }));
vi.mock("next/navigation", () => ({ useRouter: () => mocks.router }));
vi.mock("next-themes", () => ({ useTheme: () => ({ theme: "dark", setTheme: mocks.setTheme }) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

const fetchMock = vi.fn();
/** user-event installs a fake clipboard; watch what gets written to it */
function setupWithClipboard() {
  const user = userEvent.setup();
  return { user, writeText: vi.spyOn(navigator.clipboard, "writeText") };
}

beforeEach(() => {
  vi.stubGlobal("fetch", fetchMock);
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("EmbedCodeBox", () => {
  const url = () => `${window.location.origin}/embed/map-1`;

  it("copies an iframe snippet that keeps the map's proportions", async () => {
    const { user, writeText } = setupWithClipboard();
    render(<EmbedCodeBox mapId="map-1" width={800} height={500} />);
    await user.click(screen.getByRole("button", { name: "Copy embed code" }));

    const snippet = writeText.mock.calls[0][0];
    expect(snippet).toContain(`src="${url()}"`);
    expect(snippet).toContain("aspect-ratio:800/500");
    expect(toast.success).toHaveBeenCalledWith("Embed code copied");
  });

  it("copies the share link and reports a blocked clipboard", async () => {
    const { user, writeText } = setupWithClipboard();
    writeText.mockRejectedValue(new Error("denied"));
    render(<EmbedCodeBox mapId="map-1" />);
    await user.click(screen.getByRole("tab", { name: "Link" }));
    await user.click(screen.getByRole("button", { name: "Copy link" }));

    expect(writeText).toHaveBeenCalledWith(url());
    expect(toast.error).toHaveBeenCalledWith("Couldn't copy to the clipboard");
  });
});

describe("MapCard and DeleteMapDialog", () => {
  async function openMenu() {
    const tools = setupWithClipboard();
    render(<MapCard map={sampleMap} />);
    await tools.user.click(screen.getByRole("button", { name: `More actions for ${sampleMap.title}` }));
    return tools;
  }
  async function confirmDelete() {
    const { user } = await openMenu();
    await user.click(screen.getByRole("menuitem", { name: "Delete" }));
    expect(fetchMock).not.toHaveBeenCalled();
    await user.click(screen.getByRole("button", { name: "Delete map" }));
  }

  it("links to the editor and preview", () => {
    render(<MapCard map={sampleMap} />);
    expect(screen.getByRole("link", { name: `Edit ${sampleMap.title}` }).getAttribute("href")).toBe(
      "/maps/map-1/edit",
    );
    expect(screen.getByRole("link", { name: `Preview ${sampleMap.title}` }).getAttribute("href")).toBe("/maps/map-1");
  });

  it("copies the share link", async () => {
    const { user, writeText } = await openMenu();
    await user.click(screen.getByRole("menuitem", { name: "Copy share link" }));
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/embed/map-1`);
  });

  // A 404 means the map is already gone
  it.each([204, 404])("treats a %i response as deleted", async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status }));
    await confirmDelete();

    await waitFor(() => expect(mocks.router.refresh).toHaveBeenCalled());
    expect(fetchMock).toHaveBeenCalledWith("/api/maps/map-1", { method: "DELETE" });
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("keeps the dialog open if deleting fails", async () => {
    fetchMock.mockResolvedValue(new Response(null, { status: 500 }));
    await confirmDelete();

    await waitFor(() => expect(toast.error).toHaveBeenCalled());
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(mocks.router.refresh).not.toHaveBeenCalled();
  });
});

describe("ThemeToggle", () => {
  it("sets the chosen theme", async () => {
    render(<ThemeToggle />);
    await userEvent.click(screen.getByRole("button", { name: "Change theme" }));
    await userEvent.click(screen.getByRole("menuitemradio", { name: "System" }));
    expect(mocks.setTheme).toHaveBeenCalledWith("system");
  });
});

describe("ColorSwatchPicker", () => {
  const picker = (value: string | null) => {
    const onChange = vi.fn();
    render(
      <TooltipProvider>
        <ColorSwatchPicker label="Outline" value={value} onChange={onChange} presets={["#ffffff"]} allowNone />
      </TooltipProvider>,
    );
    return onChange;
  };

  it("offers presets, none and a custom colour", async () => {
    const onChange = picker("#123456");
    await userEvent.click(screen.getByRole("radio", { name: "#ffffff" }));
    await userEvent.click(screen.getByRole("radio", { name: "None" }));
    fireEvent.change(screen.getByLabelText("Custom outline"), { target: { value: "#abcdef" } });
    expect(onChange.mock.calls).toEqual([["#ffffff"], [null], ["#abcdef"]]);
  });
});

describe("AppHeader", () => {
  it("shows the page title and actions", () => {
    render(
      <AppHeader title="Riverside Park">
        <button>Share</button>
      </AppHeader>,
    );
    expect(screen.getByRole("link", { name: "Pinscape" }).getAttribute("href")).toBe("/");
    expect(screen.getByText("Riverside Park")).toBeTruthy();
    expect(screen.getByRole("button", { name: "Share" })).toBeTruthy();
  });
});
