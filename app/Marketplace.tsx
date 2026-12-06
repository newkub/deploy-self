import { resource, signal, Storage } from "nsh";
import { Image, Scroll, Text, View } from "nsh";
import { openUrl } from "nsh";
import { Input } from "nsh/base";
import { api, type CatalogEntry } from "./api";
import { go } from "./nav";
import { Badge, Btn, Card, Empty, ErrorText, Field, inputStyle, PageHeader } from "./components";

const CATEGORIES = [
  "all",
  "productivity",
  "monitoring",
  "messaging",
  "dashboard",
  "automation",
  "security",
  "dev",
  "database",
];

function iconUrl(site?: string) {
  return site ? `/api/icon?domain=${encodeURIComponent(site)}` : "";
}

const FAV_KEY = "mycomputer:favorites";
const favorites = signal<string[]>([]);
void Storage.getItem(FAV_KEY)
  .then((raw) => {
    if (raw) favorites.set(JSON.parse(raw) as string[]);
  })
  .catch(() => {});
const toggleFav = (id: string) => {
  const next = favorites().includes(id)
    ? favorites().filter((f) => f !== id)
    : [...favorites(), id];
  favorites.set(next);
  void Storage.setItem(FAV_KEY, JSON.stringify(next)).catch(() => {});
};

function DeployForm(props: { app: CatalogEntry }) {
  const open = signal(false);
  const busy = signal(false);
  const error = signal("");
  const name = signal("");
  const port = signal(String(props.app.port));
  const domain = signal("");
  const env = signal<Record<string, string>>({});
  const ports = resource(() => api.hubPorts());
  const portConflict = () => {
    const p = Number(port());
    if (!p) return null;
    return (ports() ?? []).find((x) => x.port === p) ?? null;
  };

  const requiredMissing = () =>
    props.app.env.some((v) => v.required && !(env()[v.key] ?? v.default ?? ""));

  const submit = async () => {
    if (busy()) return;
    error.set("");
    if (requiredMissing()) {
      error.set("Fill in all required env vars (*).");
      return;
    }
    busy.set(true);
    try {
      const res = await api.deploy({
        catalogId: props.app.id,
        name: name() || undefined,
        port: Number(port()) || undefined,
        domain: domain() || undefined,
        env: env(),
      });
      go({ name: "app", slug: res.slug });
    } catch (e: any) {
      error.set(e?.message ?? "Deploy failed");
      busy.set(false);
    }
  };

  const d = () => props.app.deployed;

  return (
    <Card>
      <View class="flex-row items-start gap-3">
        <View class="w-11 h-11 rounded-xl bg-zinc-800 items-center justify-center overflow-hidden">
          <If when={props.app.site}>
            <Image src={iconUrl(props.app.site)} style={{ width: 28, height: 28 }} />
          </If>
          <If when={!props.app.site}>
            <Text class="text-zinc-500 text-lg">▦</Text>
          </If>
        </View>
        <View class="flex-1">
          <View class="flex-row items-center justify-between">
            <Text class="text-base font-semibold text-zinc-100">{props.app.name}</Text>
            <View class="flex-row items-center gap-2">
              <Text
                class={`text-sm ${favorites().includes(props.app.id) ? "text-amber-400" : "text-zinc-600"}`}
                onPress={() => toggleFav(props.app.id)}
              >
                ★
              </Text>
              <If when={d()}>{(dep) => <Badge status={dep().status} />}</If>
            </View>
          </View>
          <Text class="text-sm text-zinc-400 mt-0.5">{props.app.description}</Text>
          <Text class="text-xs text-zinc-600 mt-1">
            {props.app.image} · :{props.app.port}
            <If when={props.app.site}>
              <Text
                class="text-sky-500"
                onPress={() => void openUrl(`https://${props.app.site}`)}
              >{`  ${props.app.site} ↗`}</Text>
            </If>
          </Text>
        </View>
      </View>

      <View class="flex-row gap-2 mt-3">
        <If when={d()?.status === "running"}>
          <Btn
            label="Open ↗"
            small
            onPress={() => {
              const dep = d();
              if (dep) void openUrl(dep.prettyUrl ?? `http://localhost:${dep.port}`);
            }}
          />
        </If>
        <If when={d()}>
          <Btn label="Manage" small onPress={() => go({ name: "app", slug: d()!.id })} />
        </If>
        <View class="flex-1" />
        <If when={!d()}>
          <Btn
            label={open() ? "Cancel" : "Deploy"}
            kind="primary"
            small
            onPress={() => open.set(!open())}
          />
        </If>
      </View>

      <If when={open() && !d()}>
        <View class="gap-3 mt-4 pt-4 border-t border-zinc-800">
          <Field label="Name" hint="leave empty to use the catalog id">
            <Input
              value={name()}
              onChange={({ value }) => name.set(value)}
              placeholder={props.app.id}
              style={inputStyle}
            />
          </Field>
          <View class="flex-row gap-3">
            <View class="flex-1">
              <Field label="Port">
                <Input
                  value={port()}
                  onChange={({ value }) => port.set(value.replace(/[^0-9]/g, ""))}
                  keyboardType="number-pad"
                  style={inputStyle}
                />
              </Field>
              <If when={portConflict()}>
                {(c) => (
                  <Text class="text-xs text-amber-400 mt-1">
                    ⚠ port {c().port} is in use by {c().process} (pid {c().pid}) — pick another
                  </Text>
                )}
              </If>
            </View>
            <View class="flex-[2]">
              <Field label="Domain" hint="optional, e.g. app.localhost">
                <Input
                  value={domain()}
                  onChange={({ value }) => domain.set(value)}
                  placeholder="app.localhost"
                  style={inputStyle}
                />
              </Field>
            </View>
          </View>
          <Each of={props.app.env}>
            {(v) => (
              <Field
                label={v().label ?? v().key}
                required={v().required}
                hint={v().secret ? "secret — stored in .env" : v().placeholder}
              >
                <Input
                  value={env()[v().key] ?? v().default ?? ""}
                  onChange={({ value }) => env.set({ ...env(), [v().key]: value })}
                  placeholder={v().placeholder ?? v().default ?? ""}
                  masked={v().secret}
                  style={inputStyle}
                />
              </Field>
            )}
          </Each>
          <If when={error()}>
            <ErrorText message={error()} />
          </If>
          <Btn
            label={busy() ? "Deploying…" : "Deploy"}
            kind="primary"
            onPress={submit}
            disabled={busy()}
          />
        </View>
      </If>
    </Card>
  );
}

export function Marketplace() {
  const cat = signal("all");
  const q = signal("");
  const catalog = resource(() => api.catalog());
  const apps = resource(() => api.apps());

  const filtered = () => {
    const list = (catalog() ?? []).filter(
      (a) =>
        (cat() === "all" ||
          a.category === cat() ||
          (cat() === "★" && favorites().includes(a.id))) &&
        (!q() ||
          a.name.toLowerCase().includes(q().toLowerCase()) ||
          a.description.toLowerCase().includes(q().toLowerCase()) ||
          a.id.includes(q().toLowerCase())),
    );
    return [...list].sort(
      (a, b) => Number(favorites().includes(b.id)) - Number(favorites().includes(a.id)),
    );
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Marketplace"
          subtitle="Container images you can run on this machine — one click deploys a compose stack."
        />

        <View class="flex-row gap-2 items-center">
          <View class="flex-1">
            <Input
              value={q()}
              onChange={({ value }) => q.set(value)}
              placeholder="search apps…"
              style={inputStyle}
            />
          </View>
          <Text class="text-xs text-zinc-600">{filtered().length} apps</Text>
        </View>

        <Scroll horizontal class="flex-row gap-2" style={{ flexGrow: 0 }}>
          <Each of={["★", ...CATEGORIES]}>
            {(c) => (
              <View
                onPress={() => cat.set(c())}
                role="button"
                class={`px-3 py-1.5 rounded-full ${cat() === c() ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
              >
                <Text class={`text-xs ${cat() === c() ? "text-white" : "text-zinc-400"}`}>
                  {c()}
                </Text>
              </View>
            )}
          </Each>
        </Scroll>

        <If when={filtered().length === 0}>
          <Empty title="No apps found" hint="try a different search or category" />
        </If>

        {/* grid: 2 columns via flex-wrap */}
        <View class="flex-row flex-wrap gap-3">
          <Each of={filtered()}>
            {(app) => (
              <View style={{ width: "48%" }}>
                <DeployForm app={app()} />
              </View>
            )}
          </Each>
        </View>

        <If when={(apps() ?? []).length > 0}>
          <Text class="text-xs text-zinc-600 mt-2">
            {(apps() ?? []).length} app(s) deployed — see Dashboard or the Apps list in the sidebar.
          </Text>
        </If>
      </View>
    </Scroll>
  );
}
