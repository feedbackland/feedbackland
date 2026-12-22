"use client";

import { useIsDrawerEmbed } from "@/providers/embed";
import { useParams } from "next/navigation";
import { cn } from "@/lib/utils";
import { ProcessAdminInviteParams } from "@/components/app/process-admin-invite-params";
import { PlatformHeader } from "@/components/app/platform-header";
import { PlatformHeaderDrawer } from "@/components/app/platform-header/drawer";

export default function PlatformRoot({
  children,
}: {
  children: React.ReactNode;
}) {
  // Inside the slide-in drawer widget the panel is dedicated to giving feedback:
  // it uses tighter padding and replaces the board's full page header (board
  // title, navigation, account/theme controls) with a minimal "Share your
  // feedback" title. Both behaviours key off the explicit `embed=drawer` signal
  // (not merely being in an iframe) so the standalone board is unaffected if it
  // is ever embedded some other way.
  const isDrawerEmbed = useIsDrawerEmbed();

  // The single post route (`/[postId]`) is the only board route
  // with a `postId` param — admin pages live under a static `admin` segment and
  // the board index has none. On that page the post's own title heads the
  // panel, so the drawer's "Share your feedback" title is suppressed there to
  // avoid a redundant second heading.
  const { postId } = useParams<{ postId?: string }>();
  const isPostPage = Boolean(postId);

  return (
    <div
      className={cn(
        "m-auto flex w-full max-w-5xl grow flex-col items-stretch",
        {
          // `bg-background min-h-screen` inside the drawer so the panel is one
          // flat surface. The body's page backdrop (`bg-muted/40`) reads as a
          // tint against the widget's own shimmer, which paints plain
          // `background` — enough of a difference to flash across the whole
          // panel at the moment the shimmer hands over to the board.
          "bg-background xs:px-8 min-h-screen px-4 py-4": isDrawerEmbed,
          "mt-4 mb-10 px-3 sm:mt-5": !isDrawerEmbed,
        },
      )}
    >
      {isDrawerEmbed ? (
        !isPostPage && <PlatformHeaderDrawer />
      ) : (
        <PlatformHeader />
      )}
      {!isDrawerEmbed && !isPostPage && <ProcessAdminInviteParams />}
      {children}
    </div>
  );
}
