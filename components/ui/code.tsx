"use client";

import { useEffect, useState } from "react";
import { CopyButton } from "./copy-button";
import { cn } from "@/lib/utils";
import { codeToHtml } from "shiki";
import { useTheme } from "next-themes";

export function Code({
  code,
  className,
  lang = "tsx",
}: {
  code: string;
  className?: React.ComponentProps<"div">["className"];
  lang?: string;
}) {
  const [highlighted, setHighlighted] = useState<{
    code: string;
    lang: string;
    theme: string;
    html: string;
  } | null>(null);
  const { resolvedTheme } = useTheme();
  const theme = resolvedTheme === "dark" ? "github-dark" : "github-light";

  useEffect(() => {
    let active = true;
    void codeToHtml(code, {
      lang,
      theme,
      transformers: [
        {
          pre(node) {
            delete node.properties.style;
          },
        },
      ],
    }).then(
      (html) => {
        if (active) setHighlighted({ code, lang, theme, html });
      },
      () => {
        // The plain text remains readable and copyable if highlighting fails.
      },
    );
    return () => {
      active = false;
    };
  }, [code, lang, theme]);

  const html =
    highlighted?.code === code &&
    highlighted.lang === lang &&
    highlighted.theme === theme
      ? highlighted.html
      : null;

  return (
    <div
      className={cn(
        "bg-background border-border relative flex flex-col overflow-hidden rounded-lg border p-3",
        className,
      )}
    >
      <CopyButton
        className="absolute! top-1.5 right-1.5 size-fit p-2"
        text={code}
      />
      <div className="scrollbar mr-9 grow overflow-x-auto font-mono text-sm">
        {html ? (
          <div dangerouslySetInnerHTML={{ __html: html }} />
        ) : (
          <pre>
            <code>{code}</code>
          </pre>
        )}
      </div>
    </div>
  );
}
