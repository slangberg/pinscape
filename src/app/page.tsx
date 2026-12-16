import Image from "next/image";
import Link from "next/link";
import { MapIcon, PlusIcon } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/authz";
import { MapCard } from "@/components/common/MapCard";
import { AppHeader } from "@/components/common/AppHeader";
import { ThemeToggle } from "@/components/common/ThemeToggle";
import { UserMenu } from "@/components/auth/UserMenu";
import { Button } from "@/components/ui/button";
import { Empty, EmptyContent, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";

// Per-user content from the database: render on every request.
export const dynamic = "force-dynamic";

export default async function HomePage() {
  const user = await getCurrentUser();

  return (
    <div className="min-h-screen bg-background">
      <AppHeader>
        {user ? (
          <>
            <Button asChild>
              <Link href="/maps/new">
                <PlusIcon /> New map
              </Link>
            </Button>
            <UserMenu name={user.name} email={user.email} />
          </>
        ) : (
          <>
            <ThemeToggle />
            <Button asChild>
              <Link href="/sign-in">Sign in</Link>
            </Button>
          </>
        )}
      </AppHeader>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">{user ? <MapList userId={user.id} /> : <Landing />}</main>
    </div>
  );
}

function Landing() {
  return (
    <>
      <section className="mx-auto flex max-w-4xl flex-col items-center gap-4 pb-6 text-center md:flex-row md:gap-10 md:text-left">
        <Image src="/logo-v2.png" alt="Pinscape" width={160} height={160} className="size-28 shrink-0 md:size-40" priority />
        <div className="flex flex-col items-center gap-4 md:items-start">
          <h1 className="text-2xl font-semibold tracking-tight text-balance md:text-3xl">Interactive maps, embedded anywhere</h1>
          <p className="max-w-lg text-sm text-balance text-muted-foreground md:text-base">
            Upload an image, place annotated pins, and drop the result into any website with one line of embed code.
          </p>
          <Button size="lg" asChild>
            <Link href="/sign-in">Get started</Link>
          </Button>
        </div>
      </section>
      <iframe
        src="https://www.pinscape.io/embed/f5b6a6ad-093b-4882-acb1-1c1768ad58d4"
        title="Example interactive map made with Pinscape"
        className="relative left-1/2 block aspect-[6998/4724] w-[calc(100vw-2rem)] max-w-[1600px] -translate-x-1/2 border bg-muted shadow-lg"
        loading="lazy"
        allowFullScreen
      />
    </>
  );
}

async function MapList({ userId }: { userId: string }) {
  const maps = await prisma.map.findMany({
    where: { userId },
    select: { id: true, title: true, backgroundUrl: true, updatedAt: true },
    orderBy: { updatedAt: "desc" },
  });

  if (maps.length === 0) {
    return (
      <Empty className="border py-24">
        <EmptyHeader>
          <EmptyMedia variant="icon">
            <MapIcon />
          </EmptyMedia>
          <EmptyTitle>No maps yet</EmptyTitle>
          <EmptyDescription>
            Create your first interactive map. Upload an image, place pins, and embed it anywhere.
          </EmptyDescription>
        </EmptyHeader>
        <EmptyContent>
          <Button asChild>
            <Link href="/maps/new">
              <PlusIcon /> Create your first map
            </Link>
          </Button>
        </EmptyContent>
      </Empty>
    );
  }

  return (
    <>
      <div className="mb-6 flex items-baseline justify-between">
        <h1 className="text-xl font-semibold tracking-tight">Your maps</h1>
        <p className="text-sm text-muted-foreground">
          {maps.length} {maps.length === 1 ? "map" : "maps"}
        </p>
      </div>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
        {maps.map((m) => (
          <MapCard key={m.id} map={{ ...m, updatedAt: m.updatedAt.toISOString() }} />
        ))}
      </div>
    </>
  );
}
