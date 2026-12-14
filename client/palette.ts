import type { PluginScreenProps } from "@getpaseo/plugin/client";

type Theme = PluginScreenProps["theme"];

export type Palette = {
  bg: string;
  raised: string;
  border: string;
  fg: string;
  muted: string;
  accent: string;
  // Text and icons on an accent background.
  accentFg: string;
  warning: string;
  success: string;
  danger: string;
  dark: boolean;
  fontSize: { sm: number; base: number; lg: number };
};

function luminance(hex: string): number {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return 0;
  const n = parseInt(m[1], 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => v / 255);
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

// Recado follows Paseo's own theme: every color comes from theme.colors.
export function palette(theme: Theme): Palette {
  const c = theme.colors;
  return {
    bg: c.surface0,
    raised: c.surface1,
    border: c.border,
    fg: c.foreground,
    muted: c.foregroundMuted,
    accent: c.accent,
    accentFg: c.accentForeground,
    warning: c.statusWarning,
    success: c.statusSuccess,
    danger: c.statusDanger,
    dark: luminance(c.surface0) < 0.4,
    fontSize: {
      sm: theme.fontSize?.sm ?? 13,
      base: theme.fontSize?.base ?? 15,
      lg: theme.fontSize?.lg ?? 16,
    },
  };
}
