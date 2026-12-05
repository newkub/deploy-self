import { mount } from "nsh";
import { Text, View } from "nsh";
import { appSlug, go, screen, type Screen } from "./nav";
import { Dashboard } from "./Dashboard";
import { Catalog } from "./Catalog";
import { AppDetailScreen } from "./AppDetail";
import { Settings } from "./Settings";

const NAV: { label: string; s: Screen }[] = [
  { label: "Dashboard", s: { name: "dashboard" } },
  { label: "Catalog", s: { name: "catalog" } },
  { label: "Settings", s: { name: "settings" } },
];

function NavBar() {
  return (
    <View class="flex-row items-center bg-zinc-900 border-b border-zinc-800 px-5 py-3 gap-4">
      <Text class="text-lg font-bold text-zinc-50 mr-2">
        deploy<Text class="text-sky-500">-self</Text>
      </Text>
      <Each of={NAV}>
        {(it) => (
          <View onPress={() => go(it().s)} role="button" class="px-2 py-1">
            <Text
              class={`text-sm ${screen().name === it().s.name ? "text-sky-400 font-medium" : "text-zinc-400"}`}
            >
              {it().label}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

function Shell() {
  return (
    <View class="flex-1 bg-zinc-950">
      <NavBar />
      <If when={screen().name === "dashboard"}>
        <Dashboard />
      </If>
      <If when={screen().name === "catalog"}>
        <Catalog />
      </If>
      <If when={screen().name === "settings"}>
        <Settings />
      </If>
      <If when={screen().name === "app"}>
        <AppDetailScreen slug={appSlug()} />
      </If>
    </View>
  );
}

mount(Shell);
