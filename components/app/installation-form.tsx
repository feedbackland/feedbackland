"use client";

import { useRef, useState, useTransition, type ComponentProps } from "react";
import { Button } from "@/components/ui/button";
import { clientRuntime } from "@/lib/client-runtime";
import { useSettings } from "@/providers/settings";

// Keep the original Server Action for progressive enhancement. After
// hydration, check the current deployment before sending a code or password.
export function InstallationForm({
  action,
  canSubmit = true,
  reload,
  children,
  className,
}: {
  action: (data: FormData) => void;
  canSubmit?: boolean;
  reload?: boolean;
  children: React.ReactNode;
  className: string;
}) {
  const { buildIdentity } = useSettings();
  const [openedOn] = useState(buildIdentity);
  const [failed, setFailed] = useState(false);
  const checking = useRef(false);
  const [pending, start] = useTransition();
  const changed = openedOn !== buildIdentity;
  if (changed || failed || reload)
    return (
      <div role="alert" className="space-y-3">
        <p>
          Reload to verify the current version, then re-enter your code and
          password.
        </p>
        {/* The settings banner provides the reload button after a poll. */}
        {!changed && (
          <Button type="button" onClick={() => window.location.reload()}>
            Reload
          </Button>
        )}
      </div>
    );
  const submit: ComponentProps<"form">["onSubmit"] = (event) => {
    event.preventDefault();
    if (!canSubmit || checking.current || pending) return;
    const form = event.currentTarget;
    checking.current = true;
    start(async () => {
      try {
        const response = await fetch("/api/settings", {
          credentials: "omit",
          cache: "no-store",
          signal: AbortSignal.timeout(10000),
        });
        if (
          !response.ok ||
          (await response.json()).buildIdentity !== openedOn ||
          clientRuntime.mutationsBlocked
        ) {
          setFailed(true);
          return;
        }
      } catch {
        setFailed(true);
        return;
      } finally {
        checking.current = false;
      }
      if (form.isConnected && form.reportValidity()) {
        start(() => action(new FormData(form)));
      }
    });
  };
  return (
    <form
      action={action}
      onSubmit={submit}
      className={className}
      aria-busy={pending}
      inert={pending}
    >
      <input type="hidden" name="buildIdentity" value={openedOn} />
      {children}
    </form>
  );
}
