// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TooltipProvider } from "@/components/ui/tooltip";
import { BackgroundUploader } from "./BackgroundUploader";
import { IconGallery } from "./IconGallery";
import { IconUploader } from "./IconUploader";

const uploadAsset = vi.hoisted(() => vi.fn());
vi.mock("@/lib/uploadAsset", () => ({ uploadAsset }));

const svgFile = new File(["<svg/>"], "pin.svg", { type: "image/svg+xml" });
const ICONS = { park: '<path d="M0 0"/>', local_cafe: '<path d="M1 1"/>' };
const load = async () => ICONS;
const fileInput = () => document.querySelector<HTMLInputElement>('input[type="file"]')!;

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", class { observe() {} unobserve() {} disconnect() {} });
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe("BackgroundUploader", () => {
  const result = { url: "/bg.png", width: 800, height: 500 };
  const zone = () => screen.getByRole("button", { name: "Upload a map image" });

  it("uploads a chosen file", async () => {
    uploadAsset.mockResolvedValue(result);
    const onUpload = vi.fn();
    render(<BackgroundUploader onUpload={onUpload} />);
    await userEvent.upload(fileInput(), svgFile);

    await waitFor(() => expect(onUpload).toHaveBeenCalledWith(result));
    expect(uploadAsset).toHaveBeenCalledWith(svgFile, "background", expect.any(Function));
  });

  it("uploads a dropped file and shows progress", async () => {
    uploadAsset.mockImplementation((_file, _kind, onProgress) => {
      onProgress(40);
      return new Promise(() => {});
    });
    render(<BackgroundUploader onUpload={() => {}} />);
    fireEvent.drop(zone(), { dataTransfer: { files: [svgFile] } });

    expect(await screen.findByText("Uploading… 40%")).toBeTruthy();
    expect(zone().getAttribute("aria-busy")).toBe("true");
  });

  it("shows why an upload failed", async () => {
    uploadAsset.mockRejectedValue(new Error("File too large"));
    const onUpload = vi.fn();
    render(<BackgroundUploader onUpload={onUpload} />);
    await userEvent.upload(fileInput(), svgFile);

    expect(await screen.findByText("File too large")).toBeTruthy();
    expect(onUpload).not.toHaveBeenCalled();
  });
});

describe("IconGallery", () => {
  const gallery = (onPick = vi.fn(), loader = load) =>
    render(
      <TooltipProvider>
        <IconGallery color="#000000" selected={null} onPick={onPick} load={loader} />
      </TooltipProvider>,
    );

  it("searches by word and picks an icon", async () => {
    const onPick = vi.fn();
    gallery(onPick);
    await screen.findByRole("button", { name: "park" });
    await userEvent.type(screen.getByRole("textbox", { name: "Search icons" }), "cafe local");

    expect(screen.queryByRole("button", { name: "park" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: "local cafe" }));
    expect(onPick).toHaveBeenCalledWith({ style: "filled", name: "local_cafe", body: ICONS.local_cafe });
  });

  it("says when nothing matches", async () => {
    gallery();
    await screen.findByRole("button", { name: "park" });
    await userEvent.type(screen.getByRole("textbox", { name: "Search icons" }), "zebra");
    expect(screen.getByText("No icons match “zebra”")).toBeTruthy();
  });

  it("shows more icons on request", async () => {
    const many = Object.fromEntries(Array.from({ length: 130 }, (_, i) => [`icon_${i}`, ""]));
    gallery(vi.fn(), async () => many as typeof ICONS);
    await userEvent.click(await screen.findByRole("button", { name: "Show more (10)" }));
    expect(screen.getByRole("button", { name: "icon 129" })).toBeTruthy();
  });

  it("reports a load failure", async () => {
    gallery(vi.fn(), async () => {
      throw new Error("Couldn't load icons");
    });
    expect(await screen.findByText("Couldn't load icons")).toBeTruthy();
  });
});

describe("IconUploader", () => {
  const uploader = (props: Partial<React.ComponentProps<typeof IconUploader>> = {}) => {
    const handlers = { onUpload: vi.fn(), onPickGallery: vi.fn(), onClear: vi.fn() };
    render(
      <TooltipProvider>
        <IconUploader
          currentIconUrl={null}
          iconName={null}
          iconBody={null}
          color="#000000"
          outlineColor={null}
          loadIcons={load}
          {...handlers}
          {...props}
        />
      </TooltipProvider>,
    );
    return handlers;
  };

  it("uploads a custom icon", async () => {
    uploadAsset.mockResolvedValue({ url: "/icon.svg" });
    const { onUpload } = uploader();
    await userEvent.upload(fileInput(), svgFile);

    await waitFor(() => expect(onUpload).toHaveBeenCalledWith("/icon.svg"));
    expect(uploadAsset).toHaveBeenCalledWith(svgFile, "icon");
  });

  it("shows why an upload failed", async () => {
    uploadAsset.mockRejectedValue(new Error("SVG contains <script> elements"));
    uploader();
    await userEvent.upload(fileInput(), svgFile);
    expect(await screen.findByText("SVG contains <script> elements")).toBeTruthy();
  });

  it("opens the gallery on request", async () => {
    uploader();
    expect(screen.queryByRole("textbox", { name: "Search icons" })).toBeNull();
    await userEvent.click(screen.getByRole("button", { name: /Browse/ }));
    expect(await screen.findByRole("button", { name: "park" })).toBeTruthy();
  });

  it("offers removal only when the pin has an icon", async () => {
    uploader();
    expect(screen.queryByRole("button", { name: "Remove icon" })).toBeNull();
    cleanup();

    const { onClear } = uploader({ currentIconUrl: "/icon.svg" });
    await userEvent.click(screen.getByRole("button", { name: "Remove icon" }));
    expect(onClear).toHaveBeenCalled();
  });
});
