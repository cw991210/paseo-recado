import { Icon } from "@getpaseo/plugin/client/ui";
import { useRef, useState, type ReactNode } from "react";
import { Platform, Pressable, Text, View, type GestureResponderEvent, type ViewStyle } from "react-native";
import type { SkillEntry } from "../shared/known-skills";
import { CHIP_GAP, dropIndex, moveSkill, type ChipBox } from "../shared/skill-order";
import { MAX_SKILLS } from "../shared/start";
import { isKnown } from "../shared/start-form";
import { UNKNOWN_SKILL } from "./add-skill";
import type { Palette } from "./palette";
import { reorderKeys } from "./web";

type Props = {
  names: string[];
  chosen: string[];
  known: SkillEntry[] | null;
  editing: boolean;
  disabled: boolean;
  onMove(next: string[]): void;
  onDrag(dragging: boolean): void;
  onToggle(name: string): void;
  // Only the saved list has remove buttons.
  onRemove?(name: string): void;
  children?: ReactNode;
  p: Palette;
};

type Grab = { names: string[]; pageX: number; pageY: number; locationX: number; locationY: number; boxes: ChipBox[] };
type Drag = { from: number; to: number; dx: number; dy: number };
const grab = (Platform.OS === "web" ? { cursor: "grab", touchAction: "none", userSelect: "none" } : {}) as ViewStyle;

export function SkillRow({ names, chosen, known, editing, disabled, onMove, onDrag, onToggle, onRemove, children, p }: Props) {
  const nodes = useRef(new Map<string, View>());
  const origin = useRef<Grab | null>(null);
  const [drag, setDrag] = useState<Drag | null>(null);

  function move(from: number, to: number) {
    const next = moveSkill(names, from, to);
    if (editing && !disabled && next !== names) onMove(next);
  }

  function begin(from: number, e: GestureResponderEvent) {
    // Measure on each grab. Wrapping or a previous move can reposition a chip without resizing it.
    const boxes: ChipBox[] = [];
    names.forEach((name, i) => {
      nodes.current.get(name)?.measureInWindow((x, y, width, height) => {
        boxes[i] = { x, y, width, height };
      });
    });
    const { pageX, pageY, locationX, locationY } = e.nativeEvent;
    origin.current = { names, pageX, pageY, locationX, locationY, boxes };
    setDrag({ from, to: from, dx: 0, dy: 0 });
    onDrag(true);
  }

  function finish() {
    origin.current = null;
    setDrag(null);
    onDrag(false);
  }

  function track(from: number, e: GestureResponderEvent, release: boolean) {
    const start = origin.current;
    if (!start) return;
    if (start.names.length !== names.length || start.names.some((name, i) => names[i] !== name)) return finish();
    const box = start.boxes[from];
    const dx = e.nativeEvent.pageX - start.pageX;
    const dy = e.nativeEvent.pageY - start.pageY;
    const to = box ? dropIndex(start.boxes, box.x + start.locationX + dx, box.y + start.locationY + dy) : -1;
    if (release) {
      finish();
      move(from, to);
    } else {
      setDrag({ from, to, dx, dy });
    }
  }

  return (
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: CHIP_GAP }}>
      {names.map((name, i) => {
        const order = chosen.indexOf(name) + 1;
        const selected = order > 0;
        const unknown = isKnown(known, name) === false;
        const locked = disabled || (!editing && !selected && chosen.length >= MAX_SKILLS);
        const label = `/${name}${unknown ? `. ${UNKNOWN_SKILL}` : ""}`;
        const moving = drag?.from === i;
        const target = drag?.to === i;
        const body: ViewStyle = { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 44, paddingLeft: 12, paddingRight: editing && onRemove ? 2 : 12, flexShrink: 1 };
        const content = (
          <>
            {selected && !onRemove ? (
              <View style={{ minWidth: 18, height: 18, borderRadius: 9, backgroundColor: p.accent, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 }}>
                <Text style={{ color: p.accentFg, fontSize: 11, fontWeight: "700" }}>{order}</Text>
              </View>
            ) : null}
            <Text style={{ color: unknown ? p.warning : selected ? p.fg : p.muted, fontSize: p.fontSize.base, flexShrink: 1 }}>{unknown ? "⚠ " : ""}/{name}</Text>
          </>
        );
        return (
          <View
            key={name}
            ref={(node) => {
              if (node) nodes.current.set(name, node);
              else nodes.current.delete(name);
            }}
            style={{ maxWidth: "100%", zIndex: moving ? 1 : 0 }}
          >
            {target ? <View pointerEvents="none" style={{ position: "absolute", inset: 0, borderColor: p.accent, borderStyle: "dashed", borderWidth: 2, borderRadius: 22 }} /> : null}
            <View style={{
              flexDirection: "row", alignItems: "center", borderRadius: 22, borderWidth: 1,
              borderColor: moving ? p.accent : target ? "transparent" : unknown ? p.warning : selected ? p.accent : p.border,
              backgroundColor: moving || (selected && !target) ? p.raised : "transparent",
              opacity: locked ? 0.5 : target && !moving ? 0.45 : 1,
              transform: moving ? [{ translateX: drag.dx }, { translateY: drag.dy - 4 }] : undefined,
            }}>
              {editing ? (
                <View
                  accessible
                  {...(disabled ? {} : reorderKeys((delta) => move(i, i + delta)))}
                  accessibilityRole="adjustable"
                  accessibilityLabel={`${onRemove ? "Saved" : "Prompt"} ${label}`}
                  accessibilityState={{ disabled }}
                  accessibilityValue={{ min: 1, now: i + 1, max: names.length }}
                  accessibilityActions={[{ name: "increment" }, { name: "decrement" }]}
                  onAccessibilityAction={(e) => move(i, i + (e.nativeEvent.actionName === "increment" ? 1 : -1))}
                  onStartShouldSetResponder={() => !disabled && !origin.current}
                  onResponderGrant={(e) => begin(i, e)}
                  onResponderMove={(e) => track(i, e, false)}
                  onResponderRelease={(e) => track(i, e, true)}
                  onResponderTerminationRequest={() => false}
                  onResponderTerminate={finish}
                  style={[body, grab]}
                >
                  <View pointerEvents="none" style={{ flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 }}>{content}</View>
                </View>
              ) : (
                <Pressable
                  accessibilityRole="checkbox"
                  accessibilityState={{ checked: selected, disabled: locked }}
                  accessibilityLabel={selected ? `${label}, prompt position ${order}` : label}
                  disabled={locked}
                  onPress={() => onToggle(name)}
                  style={body}
                >
                  {content}
                </Pressable>
              )}
              {editing && onRemove ? (
                <Pressable
                  disabled={disabled || !!drag}
                  accessibilityRole="button"
                  accessibilityLabel={`Remove /${name}`}
                  onPress={() => onRemove(name)}
                  style={{ minHeight: 44, minWidth: 44, alignItems: "center", justifyContent: "center" }}
                >
                  <Icon name="X" size={14} color={p.muted} />
                </Pressable>
              ) : null}
            </View>
          </View>
        );
      })}
      {children}
    </View>
  );
}
