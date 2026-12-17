"use client";

import { MotionConfig } from "motion/react";
import { ThemeProvider } from "next-themes";

import { AppToaster } from "@/components/app/AppToaster";

export function Providers({ children }: { children: React.ReactNode }) {
  // The root layout bootstraps the theme before hydration; keep this script inert.
  return (
    <ThemeProvider
      attribute="class"
      defaultTheme="system"
      enableSystem
      storageKey="pkl-theme"
      scriptProps={{ type: "application/json" }}
    >
      <MotionConfig reducedMotion="user">
        {children}
        <AppToaster />
      </MotionConfig>
    </ThemeProvider>
  );
}
