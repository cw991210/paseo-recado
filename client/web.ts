import { Linking, Platform } from "react-native";

// This plugin typechecks without the DOM library. Declare only what this module uses.
declare const window: { open(url: string, target: string, features: string): unknown };

export async function openExternal(url: string): Promise<void> {
  if (Platform.OS === "web") {
    window.open(url, "_blank", "noopener,noreferrer");
    return;
  }
  await Linking.openURL(url);
}

// React Native Web exposes adjustable views as sliders but leaves keyboard actions to the app.
export function reorderKeys(move: (delta: number) => void) {
  if (Platform.OS !== "web") return {};
  return {
    tabIndex: 0 as const,
    onKeyDown(event: { key: string; preventDefault(): void }) {
      const { key } = event;
      if (key !== "ArrowLeft" && key !== "ArrowRight" && key !== "ArrowUp" && key !== "ArrowDown") return;
      event.preventDefault();
      move(key === "ArrowLeft" || key === "ArrowUp" ? -1 : 1);
    },
  };
}

// Keep keyboard focus in the input while the highlighted result moves within the form.
export function revealSuggestion(row: unknown) {
  if (Platform.OS === "web") {
    (row as { scrollIntoView?(options: { block: "nearest" }): void } | null)?.scrollIntoView?.({ block: "nearest" });
  }
}
