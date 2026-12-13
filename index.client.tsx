import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Home } from "./client/home";
import { RecadoSettings } from "./client/settings";
import { START_ACTION, START_SCOPE } from "./client/start";

function RecadoItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="Send" active={currentScreen?.screenId === "main"} onPress={() => openScreen({ screenId: "main" })} />;
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "Recado", Component: Home });
  client.addSidebarHeaderItem({ id: "main", title: "Recado", Component: RecadoItem });
  client.addSettingsScreen({ id: "recado", title: "Recado", icon: "Send", Component: RecadoSettings });
  // ⌘Enter / Ctrl+Enter starts the agent while the start screen is open; the screen handles it.
  client.addAction({ id: START_ACTION, title: "Start agent", context: "global" });
  client.addKeybinding({ action: START_ACTION, combo: "Mod+Enter", when: { scope: START_SCOPE } });
  return () => {};
}
