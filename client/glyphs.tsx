import { Icon } from "@getpaseo/plugin/client/ui";
import { View } from "react-native";
import type { Palette } from "./palette";

const STATUS_ICON: Record<string, string> = {
  "no-status": "CircleDashed",
  backlog: "CircleDashed",
  todo: "Circle",
  "in progress": "CircleDot",
  "in review": "CircleDotDashed",
  done: "CircleCheck",
};

function statusColor(key: string, p: Palette): string {
  if (key === "in progress") return p.warning;
  if (key === "in review") return p.success;
  // As in the web app, where Done takes the accent colour.
  if (key === "done") return p.accent;
  return p.muted;
}

export function StatusGlyph({ statusKey, p, size = 16 }: { statusKey: string; p: Palette; size?: number }) {
  return <Icon name={STATUS_ICON[statusKey] ?? "Circle"} size={size} color={statusColor(statusKey, p)} />;
}

const HEX = /^[0-9a-f]{6}$/i;

export function LabelDot({ color, p }: { color: string; p: Palette }) {
  return (
    <View
      style={{
        width: 8,
        height: 8,
        borderRadius: 4,
        backgroundColor: HEX.test(color) ? `#${color}` : p.muted,
        borderWidth: 1,
        borderColor: p.dark ? "rgba(255,255,255,0.18)" : "rgba(0,0,0,0.14)",
      }}
    />
  );
}
