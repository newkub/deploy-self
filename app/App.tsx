import { mount } from "nsh";
import { Text, View } from "nsh";
import { appSlug, go, initRouter, screen, type Screen } from "./nav";
import { Dashboard } from "./Dashboard";
import { Catalog } from "./Catalog";
import { Deploy } from "./Deploy";
import { AppDetailScreen } from "./AppDetail";
import { Settings } from "./Settings";

const NAV: { label: string; s: Screen }[] = [
  { label: "Dashboard", s: { name: "dashboard" } },
  { label: "Catalog", s: { name: "catalog" } },
  { label: "Deploy", s: { name: "deploy" } },
  { label: "Settings", s: { name: "settings" } },
];

function NavBar() {
  return (
    <View class="flex-row items-center bg-zinc-900/90 border-b border-zinc-800 px-5 py-3 gap-1">
      <View
        onPress={() => go({ name: "dashboard" })}
        role="button"
        class="flex-row items-center mr-4 active:opacity-70"
      >
        <View class="w-7 h-7 rounded-lg bg-sky-600 items-center justify-center mr-2">
          <Text class="text-white text-sm font-black">d</Text>
        </View>
        <Text class="text-lg font-bold text-zinc-50">
          deploy<Text class="text-sky-500">-self</Text>
        </Text>
      </View>
      <Each of={NAV}>
        {(it) => {
          const active = () => screen().name === it().s.name;
          return (
            <View onPress={() => go(it().s)} role="button" class="px-3 py-1.5 rounded-lg">
              <Text class={`text-sm ${active() ? "text-sky-400 font-semibold" : "text-zinc-400"}`}>
                {it().label}
              </Text>
              <If when={active()}>
                <View class="h-0.5 bg-sky-500 rounded-full mt-0.5" />
              </If>
            </View>
          );
        }}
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
      <If when={screen().name === "deploy"}>
        <Deploy />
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

initRouter();
mount(Shell);
