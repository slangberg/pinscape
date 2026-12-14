import { NextResponse } from "next/server";
import { prisma } from "@/lib/prisma";
import { deleteUnreferencedAssets, findReadyAsset } from "@/lib/assets";
import { getIconBody, withIconBodies } from "@/lib/iconBodies";
import { findOwnedMap, findOwnedPin, getCurrentUser, notFound, unauthorized } from "@/lib/authz";

const optionalString = (v: unknown) => (typeof v === "string" ? v : undefined);
const HEX_COLOR = /^#[0-9a-fA-F]{3,8}$/;
/** Outline colour: undefined = not provided, null = no outline, else a hex colour; "invalid" = reject. */
function outlineColorInput(data: Record<string, unknown>): string | null | undefined | "invalid" {
  if (!("outlineColor" in data)) return undefined;
  const v = data.outlineColor;
  if (v === null) return null;
  return typeof v === "string" && HEX_COLOR.test(v) ? v : "invalid";
}
/** Pin colour: undefined = not provided, else a hex colour; "invalid" = reject. */
function colorInput(data: Record<string, unknown>): string | undefined | "invalid" {
  if (!("color" in data)) return undefined;
  const v = data.color;
  return typeof v === "string" && HEX_COLOR.test(v) ? v : "invalid";
}
const optionalBoolean = (v: unknown) => (typeof v === "boolean" ? v : undefined);
const optionalNumber = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);

export async function POST(req: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  try {
    const body = await req.json();
    const xPercent = optionalNumber(body.xPercent);
    const yPercent = optionalNumber(body.yPercent);
    if (xPercent === undefined || yPercent === undefined) {
      return NextResponse.json({ error: "Missing required fields" }, { status: 400 });
    }

    const map = await findOwnedMap(body.mapId, user.id);
    if (!map) return notFound();

    // A pin has either an uploaded icon or a gallery icon, never both.
    const outlineColor = outlineColorInput(body);
    if (outlineColor === "invalid") {
      return NextResponse.json({ error: "Invalid outline colour" }, { status: 400 });
    }

    const color = colorInput(body);
    if (color === "invalid") {
      return NextResponse.json({ error: "Invalid colour" }, { status: 400 });
    }

    const iconUrl = body.iconUrl ?? null;
    const iconName = body.iconName ?? null;
    if (iconUrl !== null && iconName !== null) {
      return NextResponse.json({ error: "Choose one icon" }, { status: 400 });
    }
    if (iconUrl !== null && !(await findReadyAsset(iconUrl, "icon", user.id))) {
      return NextResponse.json({ error: "Invalid icon" }, { status: 400 });
    }
    if (iconName !== null && !(await getIconBody(iconName))) {
      return NextResponse.json({ error: "Invalid icon" }, { status: 400 });
    }

    const count = await prisma.pin.count({ where: { mapId: map.id } });
    const pin = await prisma.pin.create({
      data: {
        mapId: map.id,
        xPercent,
        yPercent,
        title: optionalString(body.title) || "New Pin",
        content: optionalString(body.content) ?? "",
        iconUrl,
        iconName,
        outlineColor: outlineColor ?? null,
        invisible: optionalBoolean(body.invisible) ?? false,
        category: optionalString(body.category) ?? "",
        color: color ?? "#ef4444",
        order: count,
      },
    });

    const [withBody] = await withIconBodies([pin]);
    return NextResponse.json(withBody, { status: 201 });
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to create pin" }, { status: 500 });
  }
}

export async function PUT(req: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  try {
    const { id, ...data } = await req.json();
    const existing = await findOwnedPin(id, user.id);
    if (!existing) return notFound();

    const outlineColor = outlineColorInput(data);
    if (outlineColor === "invalid") {
      return NextResponse.json({ error: "Invalid outline colour" }, { status: 400 });
    }

    const color = colorInput(data);
    if (color === "invalid") {
      return NextResponse.json({ error: "Invalid colour" }, { status: 400 });
    }

    // A pin has either an uploaded icon or a gallery icon, never both: setting
    // one clears the other.
    if (data.iconUrl != null && data.iconName != null) {
      return NextResponse.json({ error: "Choose one icon" }, { status: 400 });
    }
    if (data.iconUrl != null && !(await findReadyAsset(data.iconUrl, "icon", user.id))) {
      return NextResponse.json({ error: "Invalid icon" }, { status: 400 });
    }
    if (data.iconName != null && !(await getIconBody(data.iconName))) {
      return NextResponse.json({ error: "Invalid icon" }, { status: 400 });
    }
    let iconUrl: string | null | undefined = "iconUrl" in data ? (data.iconUrl ?? null) : undefined;
    let iconName: string | null | undefined = "iconName" in data ? (data.iconName ?? null) : undefined;
    if (iconName) iconUrl = null;
    if (iconUrl) iconName = null;

    // Only these fields can change; mapId, order and ids can't be set here.
    const pin = await prisma.pin.update({
      where: { id: existing.id },
      data: {
        xPercent: optionalNumber(data.xPercent),
        yPercent: optionalNumber(data.yPercent),
        title: optionalString(data.title),
        content: optionalString(data.content),
        category: optionalString(data.category),
        color,
        invisible: optionalBoolean(data.invisible),
        ...(outlineColor !== undefined && { outlineColor }),
        ...(iconUrl !== undefined && { iconUrl }),
        ...(iconName !== undefined && { iconName }),
      },
    });

    if (existing.iconUrl && existing.iconUrl !== pin.iconUrl) {
      await deleteUnreferencedAssets([existing.iconUrl]);
    }
    const [withBody] = await withIconBodies([pin]);
    return NextResponse.json(withBody);
  } catch (err) {
    console.error(err);
    return NextResponse.json({ error: "Failed to update pin" }, { status: 500 });
  }
}

export async function DELETE(req: Request) {
  const user = await getCurrentUser();
  if (!user) return unauthorized();

  const id = new URL(req.url).searchParams.get("id");
  const existing = await findOwnedPin(id, user.id);
  if (!existing) return notFound();

  await prisma.pin.delete({ where: { id: existing.id } });
  await deleteUnreferencedAssets([existing.iconUrl]);
  return new NextResponse(null, { status: 204 });
}
