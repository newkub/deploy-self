import { resource, Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api, type CatalogEntry } from "./api";
import { go } from "./nav";
import { Badge, Btn, Card, ErrorText, Field } from "./components";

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

const inputStyle = {
  fontSize: 14,
  padding: 8,
  borderWidth: 1,
  borderColor: "#3f3f46",
  borderRadius: 8,
  backgroundColor: "#18181b",
  color: "#fafafa",
} as const;

function DeployForm(props: { app: CatalogEntry }) {
  const open = signal(false);
  const busy = signal(false);
  const error = signal("");
  const name = signal("");
  const port = signal(String(props.app.port));
  const domain = signal("");
  const env = signal<Record<string, string>>({});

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

  return (
    <Card>
      <View class="flex-row items-center justify-between">
        <Text class="text-base font-semibold text-zinc-100">{props.app.name}</Text>
        <If when={props.app.deployed}>{(d) => <Badge status={d().status} />}</If>
        <If when={!props.app.deployed}>
          <Btn
            label={open() ? "Cancel" : "Deploy"}
            kind="primary"
            small
            onPress={() => open.set(!open())}
          />
        </If>
      </View>
      <Text class="text-sm text-zinc-400 mt-1">{props.app.description}</Text>
      <Text class="text-xs text-zinc-600 mt-1">
        {props.app.image} · :{props.app.port}
      </Text>

      <If when={open() && !props.app.deployed}>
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

export function Catalog() {
  const cat = signal("all");
  const q = signal("");
  const catalog = resource(() => api.catalog());

  const filtered = () =>
    (catalog() ?? []).filter(
      (a) =>
        (cat() === "all" || a.category === cat()) &&
        (!q() ||
          a.name.toLowerCase().includes(q().toLowerCase()) ||
          a.description.toLowerCase().includes(q().toLowerCase()) ||
          a.id.includes(q().toLowerCase())),
    );

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <View>
          <Text class="text-2xl font-bold text-zinc-50">Catalog</Text>
          <Text class="text-sm text-zinc-500">
            One click deploys a docker-compose stack managed by mise tasks.
          </Text>
        </View>

        <Input
          value={q()}
          onChange={({ value }) => q.set(value)}
          placeholder="search apps…"
          style={inputStyle}
        />

        <Scroll horizontal class="flex-row gap-2" style={{ flexGrow: 0 }}>
          <Each of={CATEGORIES}>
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

        <View class="gap-3">
          <Each of={filtered()}>{(app) => <DeployForm app={app()} />}</Each>
        </View>
      </View>
    </Scroll>
  );
}
