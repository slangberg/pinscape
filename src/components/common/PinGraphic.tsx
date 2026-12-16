import { PinData } from "@/types";

/** Inverse of the map zoom (--zoom-k is set by useD3Zoom), keeping pins a steady on-screen size */
export const PIN_SCALE = { transform: "scale(min(max(var(--pin-max, 2), var(--pin-size, 2)), calc(var(--pin-size, 2) / var(--zoom-k, 1))))" } as const;

/** Per-map pin size settings as CSS variables, set on the canvas container */
export const pinSizeVars = (m: { pinSize: number; pinMaxSize: number }) =>
  ({ "--pin-size": m.pinSize, "--pin-max": m.pinMaxSize }) as React.CSSProperties;

/**
 * The pin's artwork, drawn inside the map's SVG at the pin point (0,0).
 *
 * - Gallery icon (`iconBody`): inline paths with `fill="currentColor"`, so the
 *   pin colour drives them (centred on the point).
 * - Uploaded icon (`iconUrl`): an <image>, which keeps its own colours (sits
 *   above the point like a marker).
 * - Otherwise: the default dot in the pin colour.
 *
 * `outlineColor` (null = none) outlines the dot and gallery icons; it can't
 * apply to uploaded images.
 */
export function PinGraphic({
  pin,
  editing = false,
}: {
  pin: Pick<PinData, "iconUrl" | "iconBody" | "color" | "outlineColor" | "invisible">;
  /** In the editor, invisible pins show as a solid dot */
  editing?: boolean;
}) {
  if (pin.invisible) {
    // Still clickable in the viewer, just not drawn
    return (
      <circle
        r={12}
        fill={editing ? pin.color : "transparent"}
        stroke={editing ? (pin.outlineColor ?? "none") : "none"}
        strokeWidth={2}
      />
    );
  }

  if (pin.iconBody) {
    return (
      <>
        {/* Invisible hit area: glyph gaps and the icon itself ignore pointer events */}
        <rect x={-16} y={-16} width={32} height={32} fill="transparent" />
        <svg
          x={-16}
          y={-16}
          width={32}
          height={32}
          viewBox="0 0 24 24"
          fill="currentColor"
          // Stroke is painted first and the fill covers its inner half, so only
          // the outer half shows: a 1-unit outline at strokeWidth 2.
          stroke={pin.outlineColor ?? "none"}
          strokeWidth={2}
          strokeLinejoin="round"
          paintOrder="stroke"
          style={{ color: pin.color, pointerEvents: "none", overflow: "visible" }}
          aria-hidden
          // Trusted markup: looked up by name from the bundled Material icon set on the server
          dangerouslySetInnerHTML={{ __html: pin.iconBody }}
        />
      </>
    );
  }

  if (pin.iconUrl) {
    return (
      <>
        <rect x={-16} y={-32} width={32} height={32} fill="transparent" />
        <image
          href={pin.iconUrl}
          x={-16}
          y={-32}
          width={32}
          height={32}
          style={{ pointerEvents: "none" }}
        />
      </>
    );
  }

  return (
    <>
      <circle
        r={12}
        fill={pin.color}
        stroke={pin.outlineColor ?? "none"}
        strokeWidth={2}
      />
      <circle r={3} fill="white" />
    </>
  );
}
