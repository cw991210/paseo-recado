import type { PluginClientContext, PluginScreenProps, PluginSidebarItemProps } from "@getpaseo/plugin/client";
import { SidebarRow } from "@getpaseo/plugin/client/ui";
import { Text, View } from "react-native";

function Home({ theme }: PluginScreenProps) {
  return (
    <View style={{ flex: 1, padding: 16, backgroundColor: theme.colors.surface0 }}>
      <Text style={{ color: theme.colors.foreground }}>Recado</Text>
    </View>
  );
}

function RecadoItem({ currentScreen, openScreen }: PluginSidebarItemProps) {
  return <SidebarRow icon="Send" active={currentScreen?.screenId === "main"} onPress={() => openScreen({ screenId: "main" })} />;
}

export default function contribute(client: PluginClientContext) {
  client.addScreen({ id: "main", title: "Recado", Component: Home });
  client.addSidebarHeaderItem({ id: "main", title: "Recado", Component: RecadoItem });
  return () => {};
}
