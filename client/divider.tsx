import { useRef, useState } from "react";
import { PanResponder, Platform, View, type ViewStyle } from "react-native";

// The web app shows a resize pointer; React Native types know only "auto" and "pointer".
const RESIZE_CURSOR = (Platform.OS === "web" ? { cursor: "col-resize" } : {}) as ViewStyle;
// One step of the screen-reader resize actions.
const STEP = 40;
import type { Palette } from "./palette";

/**
 * The bar between the list and the issue page on wide screens. Dragging it left or right calls
 * `onMove` with the list's new width; `onEnd` gets the width where the drag stopped.
 */
export function Divider({ width, p, onMove, onEnd }: { width: number; p: Palette; onMove(width: number): void; onEnd(width: number): void }) {
  const [dragging, setDragging] = useState(false);
  // The responder is made once; these refs give it the current props.
  const latest = useRef({ width, onMove, onEnd });
  latest.current = { width, onMove, onEnd };
  const start = useRef(width);
  const last = useRef(width);
  const responder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      // Once dragging, keep the drag: the list's scroll view must not take it over mid-way.
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: () => {
        start.current = latest.current.width;
        last.current = latest.current.width;
        setDragging(true);
      },
      onPanResponderMove: (_event, gesture) => {
        last.current = start.current + gesture.dx;
        latest.current.onMove(last.current);
      },
      onPanResponderRelease: () => {
        setDragging(false);
        latest.current.onEnd(last.current);
      },
      onPanResponderTerminate: () => {
        setDragging(false);
        latest.current.onEnd(last.current);
      },
    }),
  ).current;
  return (
    <View
      {...responder.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel="Issue list width"
      accessibilityValue={{ text: `${Math.round(width)} points` }}
      accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
      onAccessibilityAction={(event) => onEnd(width + (event.nativeEvent.actionName === "increment" ? STEP : -STEP))}
      // Nine points to grab, over a one-point line; the margins keep the layout as before.
      style={[{ width: 9, marginHorizontal: -4, zIndex: 1, alignItems: "center" }, RESIZE_CURSOR]}
    >
      <View style={{ flex: 1, width: dragging ? 2 : 1, backgroundColor: dragging ? p.accent : p.border }} />
    </View>
  );
}
