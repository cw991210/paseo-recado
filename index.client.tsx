import type { PluginClientContext, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Home } from "./client/home";

function RecadoItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="Send" active={currentScreen?.screenId === "main"} onPress={() => openScreen({ screenId: "main" })} />;
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "Recado", Component: Home });
  client.addSidebarHeaderItem({ id: "main", title: "Recado", Component: RecadoItem });
  return () => {};
}
