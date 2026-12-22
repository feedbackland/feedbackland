"use client";

import { Button } from "@/components/ui/button";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Field,
  FieldError,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field";
import { InputGroup, InputGroupTextarea } from "@/components/ui/input-group";
import * as z from "zod";
import { Controller, useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { useTheme } from "./hooks/use-theme";
import { useMediaQuery } from "./hooks/use-media-query";
import type { ResolvedBoardUrls } from "./lib/resolve-board-urls";
import { cn } from "@/lib/utils";
import { CircleCheck, InfoIcon, XCircle } from "lucide-react";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
  DrawerTrigger,
} from "@/components/ui/drawer";

const DESKTOP_BREAKPOINT_QUERY = "(min-width: 768px)";

const formSchema = z.object({
  description: z
    .string()
    .trim()
    .min(1, "Feedback cannot be empty.")
    .max(1000, "Feedback must be at most 1000 characters."),
});

const STATUS_RESET_DELAY_MS = 100;

export const PopoverWidget = memo(
  ({
    board,
    children,
  }: {
    board: ResolvedBoardUrls;
    children: React.ReactNode;
  }) => {
    const submitting = useRef(false);
    const [status, setStatus] = useState<"success" | "error" | "active">(
      "active",
    );

    // Open state is lifted here (not delegated to Radix Popover / Drawer in
    // uncontrolled mode) so the open status survives a swap between the
    // Popover (desktop) and Drawer (mobile) renderers when the viewport
    // crosses the breakpoint while the widget is open.
    const [open, setOpen] = useState(false);

    const theme = useTheme();
    const isDarkMode = theme === "dark";
    const isDesktop = useMediaQuery(DESKTOP_BREAKPOINT_QUERY, true);

    const { boardUrl: resolvedBoardUrl, apiUrl } = board;
    const [reason, setReason] = useState("");
    const [formId] = useState(
      () => "feedback-form-" + Math.random().toString(36).slice(2),
    );
    const boardUrl = useMemo(() => {
      if (!resolvedBoardUrl) return undefined;
      return `${resolvedBoardUrl}?mode=${isDarkMode ? "dark" : "light"}`;
    }, [resolvedBoardUrl, isDarkMode]);

    const form = useForm<z.infer<typeof formSchema>>({
      resolver: zodResolver(formSchema),
      defaultValues: {
        description: "",
      },
    });

    const { isSubmitting } = form.formState;

    async function submitOnce(event: React.SyntheticEvent<HTMLFormElement>) {
      event.preventDefault();
      // Validation can yield before React disables the button. Claim the
      // form synchronously and keep the lock across both responsive layouts.
      if (submitting.current) return;
      submitting.current = true;
      try {
        await form.handleSubmit(onSubmit)();
      } finally {
        submitting.current = false;
      }
    }

    async function onSubmit(data: z.infer<typeof formSchema>) {
      const { description } = data;

      if (!description || !apiUrl) return;
      try {
        form.clearErrors();

        const response = await fetch(apiUrl, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          credentials: "omit",
          redirect: "error",
          referrerPolicy: "no-referrer",
          body: JSON.stringify({ description }),
        });

        if (response.status === 429) {
          const result = await response.json().catch(() => null);
          const reset =
            typeof result?.resetsAt === "string"
              ? Date.parse(result.resetsAt)
              : NaN;
          setReason(
            result?.code === "DAILY_LIMIT" && Number.isFinite(reset)
              ? "New posts are paused until " +
                  new Date(reset).toLocaleString() +
                  " (local time)."
              : "Too many submissions. Try again shortly.",
          );
          setStatus("error");
          return;
        }
        if (!response.ok) throw new Error("Submission failed");
        setStatus("success");
        form.reset();
      } catch {
        setReason("Your feedback could not be sent. Please try again later.");
        setStatus("error");
      }
    }

    // Reset to "active" shortly after the popover/drawer transitions, giving the
    // close animation time to finish so the success/error UI doesn't flicker.
    // Tracked in a ref + cleared on unmount to avoid setState-on-unmounted warnings.
    const resetTimeoutRef = useRef<number | null>(null);

    const onOpenChange = (next: boolean) => {
      setOpen(next);
      if (resetTimeoutRef.current !== null) {
        window.clearTimeout(resetTimeoutRef.current);
      }
      if (next) {
        setStatus("active");
        return;
      }
      // Wait for the close animation before flipping the form back to its
      // "active" state, so success/error UI doesn't flash on the way out.
      resetTimeoutRef.current = window.setTimeout(() => {
        setStatus("active");
        resetTimeoutRef.current = null;
      }, STATUS_RESET_DELAY_MS);
    };

    useEffect(() => {
      return () => {
        if (resetTimeoutRef.current !== null) {
          window.clearTimeout(resetTimeoutRef.current);
          resetTimeoutRef.current = null;
        }
      };
    }, []);

    const Inner = board.error ? (
      <div role="alert" className="fl:space-y-2 fl:text-sm">
        <strong>Feedback widget misconfigured</strong>
        <p>{board.error}</p>
      </div>
    ) : (
      <>
        {status === "active" && (
          <div className="fl:space-y-3">
            <form id={formId} onSubmit={submitOnce} aria-busy={isSubmitting}>
              <FieldGroup>
                <Controller
                  name="description"
                  control={form.control}
                  render={({ field, fieldState }) => (
                    <Field data-invalid={fieldState.invalid}>
                      <FieldLabel
                        htmlFor={formId + "-description"}
                        className="fl:sr-only"
                      >
                        Feedback
                      </FieldLabel>
                      <InputGroup>
                        <InputGroupTextarea
                          {...field}
                          id={formId + "-description"}
                          readOnly={isSubmitting}
                          placeholder="Describe your idea, issue, or any other feedback..."
                          rows={6}
                          className="fl:min-h-24 fl:resize-none fl:text-primary"
                          aria-invalid={fieldState.invalid}
                        />
                      </InputGroup>
                      {fieldState.invalid && (
                        <FieldError errors={[fieldState.error]} />
                      )}
                    </Field>
                  )}
                />
              </FieldGroup>
            </form>

            <div className="fl:flex fl:items-center fl:justify-between fl:gap-6">
              <div className="fl:flex fl:items-center fl:gap-1.5 fl:text-xs fl:font-normal">
                <InfoIcon className="fl:size-3.5! fl:shrink-0" />
                <span>
                  Your input will be submitted anonymously on the{" "}
                  {boardUrl ? (
                    <a
                      href={boardUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="fl:underline fl:text-primary"
                    >
                      feedback board
                    </a>
                  ) : (
                    <span className="fl:underline">feedback board</span>
                  )}
                </span>
              </div>
              <Button
                size="sm"
                type="submit"
                form={formId}
                className=""
                loading={isSubmitting}
                aria-label={isSubmitting ? "Sending feedback" : undefined}
              >
                Submit feedback
              </Button>
            </div>
          </div>
        )}

        {status === "success" && (
          <div
            role="status"
            aria-live="polite"
            className="fl:flex fl:flex-col fl:items-stretch fl:text-center fl:px-6 fl:py-6"
          >
            <CircleCheck className="fl: fl:mx-auto fl:size-8! fl:shrink-0 fl:mb-3 fl:text-green-700" />
            <div className="fl:text-base fl:font-semibold fl:mb-2">
              Feedback received. Thank you!
            </div>
            {boardUrl && (
              <a
                href={boardUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="fl:underline fl:text-sm fl:font-normal"
              >
                Visit the feedback board
              </a>
            )}
          </div>
        )}

        {status === "error" && (
          <div
            role="alert"
            aria-live="assertive"
            className="fl:flex fl:flex-col fl:items-stretch fl:text-center fl:px-6 fl:py-6"
          >
            <XCircle className="fl: fl:mx-auto fl:size-8! fl:shrink-0 fl:mb-3 fl:text-red-700" />
            <div className="fl:text-base fl:font-semibold fl:mb-2">
              Feedback wasn’t sent
            </div>
            <div className="fl:text-sm fl:font-normal">{reason}</div>
            <Button
              type="button"
              variant="outline"
              className="fl:mt-3"
              onClick={() => setStatus("active")}
            >
              Back to feedback
            </Button>
          </div>
        )}
      </>
    );

    let component = (
      <Drawer open={open} onOpenChange={onOpenChange}>
        <DrawerTrigger asChild>{children}</DrawerTrigger>
        {/* An overlay surface, so it carries `dark` like the popover content and
            the drawer panel. vaul portals this to document.body, so no ancestor
            `.fl-scope` can reach it — the flag has to be on the element. */}
        <DrawerContent className={cn("fl-scope fl:p-4", { dark: isDarkMode })}>
          <DrawerHeader className="fl:sr-only">
            <DrawerTitle>Submit your feedback</DrawerTitle>
            <DrawerDescription>
              Describe your idea, issue, or any other feedback below.
            </DrawerDescription>
          </DrawerHeader>
          {Inner}
        </DrawerContent>
      </Drawer>
    );

    if (isDesktop) {
      component = (
        <Popover open={open} onOpenChange={onOpenChange}>
          {/* Not flagged `dark` — the trigger follows the host page's
              appearance, not our resolved mode. See index.css. */}
          <PopoverTrigger asChild>{children}</PopoverTrigger>
          <PopoverContent
            className={cn("fl-scope fl:w-[400px]", { dark: isDarkMode })}
          >
            {Inner}
          </PopoverContent>
        </Popover>
      );
    }

    return component;
  },
);

PopoverWidget.displayName = "PopoverWidget";
