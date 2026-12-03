"use client";

import { useEffect, useState } from "react";
import { useTheme } from "fumadocs-ui/provider/base";
import { cn } from "@/lib/cn";

type ThemeToggleProps = {
  /** Compact variant for the docs sidebar and mobile sub-header. */
  size?: "default" | "sm";
  className?: string;
};

function SunIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="8" cy="8" r="3.1" stroke="currentColor" strokeWidth="1.25" />
      <path
        d="M8 1v1.7M8 13.3V15M1 8h1.7M13.3 8H15M3.05 3.05l1.2 1.2M11.75 11.75l1.2 1.2M12.95 3.05l-1.2 1.2M4.25 11.75l-1.2 1.2"
        stroke="currentColor"
        strokeWidth="1.25"
      />
    </svg>
  );
}

function MoonIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path
        d="M13.6 9.9A6.1 6.1 0 0 1 6.1 2.4a6.1 6.1 0 1 0 7.5 7.5Z"
        stroke="currentColor"
        strokeWidth="1.25"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/**
 * Dark is the default, so the button offers the opposite proof: a sun while the
 * page is dark, a moon while it is light. Renders the sun on the server, which
 * is also what a first-time visitor sees.
 */
export function ThemeToggle({ size = "default", className }: ThemeToggleProps) {
  const { resolvedTheme, setTheme } = useTheme();
  // The server has no theme; render the dark-state control until mounted so
  // hydration matches the static HTML even for a visitor who chose light.
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);

  const light = mounted && resolvedTheme === "light";
  const label = light ? "Switch to the dark theme" : "Switch to the light theme";

  return (
    <button
      type="button"
      onClick={() => setTheme(light ? "dark" : "light")}
      aria-label={label}
      title={label}
      className={cn(
        "theme-toggle",
        size === "sm" && "theme-toggle--sm",
        className,
      )}
    >
      {light ? <MoonIcon /> : <SunIcon />}
    </button>
  );
}
