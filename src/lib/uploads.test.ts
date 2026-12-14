import { describe, expect, it } from "vitest";
import { imageDimensions, isAssetKind, matchesContentType, unsafeSvgReason } from "./uploads";

const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const svg = (inner = "", attrs = "") => `<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inner}</svg>`;

describe("isAssetKind", () => {
  it("accepts only known kinds", () => {
    expect(isAssetKind("background")).toBe(true);
    expect(isAssetKind("icon")).toBe(true);
    expect(isAssetKind("avatar")).toBe(false);
    expect(isAssetKind(undefined)).toBe(false);
  });
});

describe("matchesContentType", () => {
  it.each([
    ["image/png", Buffer.from(PNG_SIGNATURE)],
    ["image/jpeg", Buffer.from([0xff, 0xd8, 0xff, 0xe0])],
    ["image/webp", Buffer.from("RIFF0000WEBP")],
    ["image/svg+xml", Buffer.from(svg())],
  ])("accepts real %s bytes", (type, bytes) => {
    expect(matchesContentType(bytes, type)).toBe(true);
  });

  it.each(["image/png", "image/jpeg", "image/webp", "image/svg+xml"])("rejects HTML declared as %s", (type) => {
    expect(matchesContentType(Buffer.from("<html><body></body></html>"), type)).toBe(false);
  });

  it("rejects unsupported types", () => {
    expect(matchesContentType(Buffer.from("GIF89a"), "image/gif")).toBe(false);
  });
});

describe("unsafeSvgReason", () => {
  it("accepts a plain drawing", () => {
    expect(unsafeSvgReason(svg('<path d="M0 0h10v10z" fill="red"/>'))).toBeNull();
  });

  it.each([
    ["script element", svg("<script>alert(1)</script>")],
    ["uppercase script element", svg("<SCRIPT>alert(1)</SCRIPT>")],
    ["event handler", svg("", 'onload="alert(1)"')],
    ["javascript: URL", svg('<a href="javascript:alert(1)">x</a>')],
    ["foreignObject", svg("<foreignObject></foreignObject>")],
    ["iframe", svg('<iframe src="https://example.com"></iframe>')],
    ["entity declaration", '<!DOCTYPE svg [<!ENTITY x "y">]>' + svg()],
  ])("rejects a %s", (_name, markup) => {
    expect(unsafeSvgReason(markup)).toMatch(/aren't allowed/);
  });
});

describe("imageDimensions", () => {
  const dimensions = (markup: string) => imageDimensions(Buffer.from(markup), "image/svg+xml");

  it("reads a PNG header", () => {
    const header = Buffer.alloc(24);
    Buffer.from(PNG_SIGNATURE).copy(header);
    header.writeUInt32BE(13, 8);
    header.write("IHDR", 12);
    header.writeUInt32BE(640, 16);
    header.writeUInt32BE(480, 20);
    expect(imageDimensions(header, "image/png")).toEqual({ width: 640, height: 480 });
  });

  it("prefers the SVG viewBox over width and height", () => {
    expect(dimensions(svg("", 'width="10" height="10" viewBox="0 0 300.4 199.6"'))).toEqual({
      width: 300,
      height: 200,
    });
  });

  it("falls back to width and height attributes", () => {
    expect(dimensions(svg("", 'width="50px" height="40px"'))).toEqual({ width: 50, height: 40 });
  });

  it("uses a default size when the SVG declares none", () => {
    expect(dimensions(svg())).toEqual({ width: 1200, height: 800 });
  });
});
