import { resource, signal } from "nsh";
import { Clipboard, openUrl, Scroll, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import {
  allNavItems,
  customTabs,
  hiddenTabs,
  loadNavPrefs,
  setCustomTabs,
  setHiddenTabs,
  type CustomTab,
} from "./nav";
import { Btn, Card, inputStyle, PageHeader } from "./components";
import { sectionPrefs, sectionVisible, setSectionVisible, TAB_SECTIONS } from "./sections";

function Row(props: { label: string; value: string; mono?: boolean }) {
  return (
    <View class="flex-row justify-between py-1.5 border-b border-zinc-800/60">
      <Text class="text-sm text-zinc-500">{props.label}</Text>
      <Text class={`text-sm text-zinc-200 ${props.mono ? "font-mono text-xs" : ""}`}>
        {props.value}
      </Text>
    </View>
  );
}

const TAB_LABELS: Record<string, string> = {
  dashboard: "Dashboard",
  monitor: "Monitor",
};

function SectionsCard() {
  sectionPrefs(); // subscribe so toggles re-render after load
  const tabs = [...new Set(TAB_SECTIONS.map((s) => s.tab))];
  return (
    <Card class="gap-3">
      <Text class="text-base font-semibold text-zinc-200">Sections</Text>
      <Text class="text-xs text-zinc-500">
        Pick which blocks each tab shows — hidden sections keep working in the background.
      </Text>
      <Each of={tabs}>
        {(tab) => (
          <View class="gap-1.5">
            <Text class="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
              {TAB_LABELS[tab()] ?? tab()}
            </Text>
            <Each of={TAB_SECTIONS.filter((s) => s.tab === tab())}>
              {(s) => {
                const on = () => sectionVisible(s().tab, s().id);
                return (
                  <View
                    onPress={() => setSectionVisible(s().tab, s().id, !on())}
                    role="button"
                    class="flex-row items-center gap-2 py-1"
                  >
                    <View
                      class={`w-4 h-4 rounded-sm border items-center justify-center ${on() ? "bg-sky-600 border-sky-500" : "border-zinc-600"}`}
                    >
                      <If when={on()}>
                        <Text class="text-white text-[10px]">✓</Text>
                      </If>
                    </View>
                    <Text class={`text-sm ${on() ? "text-zinc-200" : "text-zinc-600"}`}>
                      {s().label}
                    </Text>
                  </View>
                );
              }}
            </Each>
          </View>
        )}
      </Each>
    </Card>
  );
}

function TabsCard() {
  const hidden = signal<Set<string>>(hiddenTabs());
  const custom = signal<CustomTab[]>(customTabs());
  const newLabel = signal("");
  const newUrl = signal("");
  void loadNavPrefs().then(() => {
    hidden.set(hiddenTabs());
    custom.set(customTabs());
  });

  const refresh = () => {
    hidden.set(new Set(hidden()));
    custom.set([...custom()]);
    setHiddenTabs(hidden());
    setCustomTabs(custom());
    try {
      (globalThis as unknown as { __mcRefreshNav?: () => void }).__mcRefreshNav?.();
    } catch {
      /* non-web */
    }
  };

  const toggle = (name: string) => {
    const next = new Set(hidden());
    if (next.has(name)) next.delete(name);
    else next.add(name);
    hidden.set(next);
    setHiddenTabs(next);
    try {
      (globalThis as unknown as { __mcRefreshNav?: () => void }).__mcRefreshNav?.();
    } catch {
      /* non-web */
    }
  };

  const addCustom = () => {
    const label = newLabel().trim();
    const url = newUrl().trim();
    if (!label || !url) return;
    const withScheme = /^https?:\/\//i.test(url) ? url : `https://${url}`;
    custom.set([...custom(), { label, url: withScheme }]);
    setCustomTabs(custom());
    newLabel.set("");
    newUrl.set("");
    refresh();
  };

  const removeCustom = (url: string) => {
    custom.set(custom().filter((t) => t.url !== url));
    setCustomTabs(custom());
    refresh();
  };

  return (
    <Card class="gap-3">
      <Text class="text-base font-semibold text-zinc-200">Tabs</Text>
      <Text class="text-xs text-zinc-500">
        Show or hide sidebar tabs, and add your own — custom tabs embed the URL right inside
        my-computer.
      </Text>

      <View class="flex-row flex-wrap gap-2">
        <Each of={allNavItems()}>
          {(item) => {
            const name = item().screen.name;
            const on = () => !hidden().has(name);
            return (
              <View
                onPress={() => toggle(name)}
                role="button"
                class={`flex-row items-center gap-2 px-3 py-1.5 rounded-full border ${on() ? "border-sky-700/60 bg-sky-950/40" : "border-zinc-800 bg-zinc-900"}`}
              >
                <View
                  class={`w-3.5 h-3.5 rounded-sm border items-center justify-center ${on() ? "bg-sky-600 border-sky-500" : "border-zinc-600"}`}
                >
                  <If when={on()}>
                    <Text class="text-white text-[9px]">✓</Text>
                  </If>
                </View>
                <Text class={`text-xs ${on() ? "text-zinc-200" : "text-zinc-600"}`}>
                  {item().label}
                </Text>
              </View>
            );
          }}
        </Each>
      </View>

      <View class="border-t border-zinc-800/60 pt-3 gap-2">
        <Text class="text-xs font-semibold text-zinc-400 uppercase tracking-wider">
          Custom tabs
        </Text>
        <Each of={custom()}>
          {(t) => (
            <View class="flex-row items-center gap-2">
              <Text class="flex-1 text-sm text-zinc-300">
                {t().label} <Text class="text-zinc-600">· {t().url}</Text>
              </Text>
              <Btn label="Remove" small onPress={() => removeCustom(t().url)} />
            </View>
          )}
        </Each>
        <View class="flex-row gap-2 items-center">
          <View class="w-32">
            <Input
              value={newLabel()}
              onChange={({ value }) => newLabel.set(value)}
              placeholder="Label"
              style={inputStyle}
            />
          </View>
          <View class="flex-1">
            <Input
              value={newUrl()}
              onChange={({ value }) => newUrl.set(value)}
              placeholder="https://… or http://localhost:3000"
              style={inputStyle}
            />
          </View>
          <Btn
            label="Add tab"
            small
            kind="primary"
            disabled={!newLabel().trim() || !newUrl().trim()}
            onPress={addCustom}
          />
        </View>
      </View>
    </Card>
  );
}

function BackupCard() {
  const busy = signal(false);
  const msg = signal("");
  const restorePath = signal("");

  const download = async () => {
    busy.set(true);
    msg.set("");
    try {
      // content-disposition: attachment makes the browser save the zip
      await openUrl("/api/hub/backup");
      msg.set("backup download started");
    } catch (e: any) {
      msg.set(e?.message ?? "backup failed");
    } finally {
      busy.set(false);
    }
  };

  const restore = async () => {
    const p = restorePath().trim();
    if (!p || busy()) return;
    busy.set(true);
    msg.set("");
    try {
      const r = await api.hubRestorePath(p);
      msg.set(r.ok ? "restored — restart recommended" : (r.error ?? "restore failed"));
    } catch (e: any) {
      msg.set(e?.message ?? "restore failed");
    } finally {
      busy.set(false);
    }
  };

  return (
    <Card class="gap-2">
      <Text class="text-base font-semibold text-zinc-200">Backup & restore</Text>
      <Text class="text-xs text-zinc-500">
        Exports the whole data dir (database, secrets vault, app configs) as a zip. Restore expands
        a zip back into the data dir — restart the server afterwards.
      </Text>
      <View class="flex-row gap-2 items-center">
        <Btn
          label={busy() ? "…" : "Download backup"}
          small
          kind="primary"
          disabled={busy()}
          onPress={() => void download()}
        />
        <If when={msg()}>
          <Text class="text-xs text-zinc-500">{msg()}</Text>
        </If>
      </View>
      <View class="flex-row gap-2 items-center">
        <View class="flex-1">
          <Input
            value={restorePath()}
            onChange={({ value }) => restorePath.set(value)}
            placeholder="path to backup .zip on this machine"
            style={inputStyle}
          />
        </View>
        <Btn
          label="Restore"
          small
          disabled={busy() || !restorePath().trim()}
          onPress={() => void restore()}
        />
      </View>
    </Card>
  );
}

export function Settings() {
  const restarting = signal(false);
  const restartMsg = signal("");
  const restart = async () => {
    if (restarting()) return;
    restarting.set(true);
    try {
      await api.hubRestartServer();
      restartMsg.set("server restarting — reload in a few seconds");
    } catch {
      restartMsg.set("restart request failed");
      restarting.set(false);
    }
  };
  const status = resource(() => api.system());

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Settings"
          subtitle="Host environment my-computer uses to run mise tasks."
        />

        <Card class="gap-1">
          <Text class="text-base font-semibold text-zinc-200 mb-2">System</Text>
          <If when={status()} else={<Text class="text-sm text-zinc-500">Checking…</Text>}>
            {(s) => (
              <>
                <Row label="Platform" value={`${s().platform} ${s().arch}`} />
                <Row label="Node" value={s().node} mono />
                <Row label="mise" value={s().mise} mono />
                <Row label="Runtime" value={s().runtime} mono />
                <Row label="docker" value={s().docker} mono />
                <Row label="podman" value={s().podman} mono />
                <Row label="portless" value={s().portless} mono />
                <Row
                  label="Pretty URLs"
                  value={
                    s().proxy ? "proxy running — https://<app>.localhost" : "proxy not running"
                  }
                />
                <Row label="Deploy root" value={s().deployRoot} mono />
              </>
            )}
          </If>
        </Card>

        <Card class="gap-2">
          <Text class="text-base font-semibold text-zinc-200">Prerequisites</Text>
          <Text class="text-sm text-zinc-400 leading-5">
            my-computer needs <Text class="font-mono text-zinc-300">mise</Text> and a container
            runtime — <Text class="font-mono text-zinc-300">docker</Text> or{" "}
            <Text class="font-mono text-zinc-300">podman</Text> (with a running machine) — on PATH.{" "}
            <If when={status()?.runtime === "podman"}>
              <Text class="text-amber-400">
                No docker CLI found — deploys will use podman compose (needs a running podman
                machine and a compose provider such as podman-compose).
              </Text>
            </If>
            <If when={status()?.docker === "not found" && status()?.podman === "not found"}>
              <Text class="text-amber-400">
                No container runtime found — deploys will fail until docker or podman is installed.
              </Text>
            </If>
          </Text>
          <If when={status()?.mise === "not found"}>
            <Text class="text-amber-400">mise was not found — install it first.</Text>
          </If>
          <If when={status()?.portless === "not found"}>
            <Text class="text-zinc-500">
              Optional: install <Text class="font-mono text-zinc-300">portless</Text> (npm i -g
              portless) to give every app a https://&lt;name&gt;.localhost URL.
            </Text>
          </If>
        </Card>

        <Card class="gap-2">
          <Text class="text-base font-semibold text-zinc-200">Your URLs</Text>
          <Text class="text-xs text-zinc-500">
            This hub is reachable two ways — the pretty name needs the portless proxy running.
          </Text>
          <View class="flex-row items-center gap-2 py-1">
            <Text class="flex-1 text-sm font-mono text-zinc-300">http://localhost:7400</Text>
            <Btn
              label="Copy"
              small
              onPress={() => void Clipboard.writeText("http://localhost:7400").catch(() => {})}
            />
          </View>
          <View class="flex-row items-center gap-2 py-1">
            <Text class="flex-1 text-sm font-mono text-zinc-300">https://computer.localhost</Text>
            <Btn
              label="Copy"
              small
              onPress={() => void Clipboard.writeText("https://computer.localhost").catch(() => {})}
            />
          </View>
        </Card>

        <SectionsCard />

        <TabsCard />

        <Card class="gap-2">
          <Text class="text-base font-semibold text-zinc-200">Restart server</Text>
          <Text class="text-xs text-zinc-500">
            Restarts the my-computer process in place — picks up server code changes without a
            manual restart. The page will briefly disconnect.
          </Text>
          <View class="flex-row items-center gap-3">
            <Btn
              label={restarting() ? "Restarting…" : "Restart now"}
              small
              disabled={restarting()}
              onPress={() => void restart()}
            />
            <If when={restartMsg()}>
              <Text class="text-xs text-zinc-500">{restartMsg()}</Text>
            </If>
          </View>
        </Card>

        <BackupCard />

        <Card class="gap-2">
          <Text class="text-base font-semibold text-zinc-200">How it works</Text>
          <Text class="text-sm text-zinc-400 leading-5">
            Catalog and image apps get a generated{" "}
            <Text class="font-mono text-zinc-300">docker-compose.yml</Text> +{" "}
            <Text class="font-mono text-zinc-300">mise.toml</Text> under the deploy root —
            my-computer runs{" "}
            <Text class="font-mono text-zinc-300">mise run up|down|restart|upgrade</Text> there.
            Local/git projects can run <Text class="text-zinc-300">on the host</Text> (auto-detected
            stack: bun, node, rust, go, python) or be{" "}
            <Text class="text-zinc-300">containerized</Text> with a generated Dockerfile. Raw images
            pull from any registry. All output streams into the app's log viewer. Container apps are
            plain compose projects — manage them from the CLI too:
          </Text>
          <View class="bg-zinc-950 rounded-lg p-3">
            <Text class="text-xs font-mono text-zinc-400">
              {`cd ~/.my-computer/apps/<slug>\nmise run up      # start\nmise run down    # stop\nmise run logs   # follow logs`}
            </Text>
          </View>
        </Card>
      </View>
    </Scroll>
  );
}
