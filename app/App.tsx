import { effect, mount, signal } from "nsh";
import { Text, View } from "nsh";
import { api, type User } from "./api";
import { appSlug, go, screen, type Screen } from "./nav";
import { Login } from "./Login";
import { Dashboard } from "./Dashboard";
import { Catalog } from "./Catalog";
import { AppDetailScreen } from "./AppDetail";
import { Settings } from "./Settings";
import { Btn } from "./components";

const NAV: { label: string; s: Screen }[] = [
  { label: "Dashboard", s: { name: "dashboard" } },
  { label: "Catalog", s: { name: "catalog" } },
  { label: "Settings", s: { name: "settings" } },
];

function NavBar(props: { user: User; onLogout: () => void }) {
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
      <View class="flex-1" />
      <Text class="text-sm text-zinc-500">{props.user.username}</Text>
      <Btn label="Logout" small onPress={props.onLogout} />
    </View>
  );
}

function Shell(props: { user: User; onLogout: () => void }) {
  return (
    <View class="flex-1 bg-zinc-950">
      <NavBar user={props.user} onLogout={props.onLogout} />
      <If when={screen().name === "dashboard"}>
        <Dashboard />
      </If>
      <If when={screen().name === "catalog"}>
        <Catalog />
      </If>
      <If when={screen().name === "settings"}>
        <Settings username={props.user.username} onLogout={props.onLogout} />
      </If>
      <If when={screen().name === "app"}>
        <AppDetailScreen slug={appSlug()} />
      </If>
    </View>
  );
}

// session: undefined = checking, null = logged out, User = in
function App() {
  const session = signal<User | null | undefined>(undefined);

  const refresh = async () => {
    try {
      const r = await api.me();
      session.set(r.user);
    } catch {
      session.set(null);
    }
  };

  effect(() => {
    void refresh();
  });

  const logout = async () => {
    try {
      await api.logout();
    } finally {
      session.set(null);
      go({ name: "dashboard" });
    }
  };

  return (
    <View class="flex-1">
      <If
        when={session()}
        else={
          <If
            when={session() === undefined}
            else={
              <Login
                onDone={() => {
                  void refresh();
                }}
              />
            }
          >
            <View class="flex-1 items-center justify-center bg-zinc-950">
              <Text class="text-zinc-500">Loading…</Text>
            </View>
          </If>
        }
      >
        {(u) => <Shell user={u()} onLogout={logout} />}
      </If>
    </View>
  );
}

mount(App);
