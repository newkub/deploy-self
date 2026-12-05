import { Scroll, signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { go } from "./nav";
import { Btn, Card, ErrorText, Field } from "./components";

const TABS = ["local", "git", "image"] as const;
type Tab = (typeof TABS)[number];

const inputStyle = {
  fontSize: 14,
  padding: 8,
  borderWidth: 1,
  borderColor: "#3f3f46",
  borderRadius: 8,
  backgroundColor: "#18181b",
  color: "#fafafa",
} as const;

function ModePicker(props: {
  mode: () => "host" | "container";
  set: (m: "host" | "container") => void;
}) {
  const opts: { id: "host" | "container"; label: string; hint: string }[] = [
    { id: "host", label: "Host run", hint: "build + run directly on this machine" },
    {
      id: "container",
      label: "Container",
      hint: "generate a Dockerfile, build with podman/docker",
    },
  ];
  return (
    <View class="gap-2">
      <Text class="text-sm text-zinc-300">Run mode</Text>
      <View class="flex-row gap-2">
        <Each of={opts}>
          {(o) => (
            <View
              onPress={() => props.set(o().id)}
              role="button"
              class={`flex-1 rounded-lg border p-3 ${props.mode() === o().id ? "border-sky-500 bg-sky-500/10" : "border-zinc-800 bg-zinc-900"}`}
            >
              <Text
                class={`text-sm font-medium ${props.mode() === o().id ? "text-sky-300" : "text-zinc-300"}`}
              >
                {o().label}
              </Text>
              <Text class="text-xs text-zinc-500 mt-0.5">{o().hint}</Text>
            </View>
          )}
        </Each>
      </View>
    </View>
  );
}

function NamePortFields(props: {
  name: () => string;
  setName: (v: string) => void;
  port: () => string;
  setPort: (v: string) => void;
  portHint?: string;
}) {
  return (
    <View class="flex-row gap-3">
      <View class="flex-1">
        <Field label="Name" hint="optional">
          <Input
            value={props.name()}
            onChange={({ value }) => props.setName(value)}
            placeholder="auto from source"
            style={inputStyle}
          />
        </Field>
      </View>
      <View class="w-28">
        <Field label="Port" hint={props.portHint}>
          <Input
            value={props.port()}
            onChange={({ value }) => props.setPort(value.replace(/[^0-9]/g, ""))}
            keyboardType="number-pad"
            style={inputStyle}
          />
        </Field>
      </View>
    </View>
  );
}

function LocalTab() {
  const path = signal("");
  const det = signal<Awaited<ReturnType<typeof api.detectProject>> | null>(null);
  const detErr = signal("");
  const detecting = signal(false);
  const mode = signal<"host" | "container">("host");
  const name = signal("");
  const port = signal("");
  const busy = signal(false);
  const error = signal("");

  const detect = async () => {
    detErr.set("");
    det.set(null);
    if (!path().trim()) return;
    detecting.set(true);
    try {
      const d = await api.detectProject(path().trim());
      det.set(d);
      if (d.plan && !port()) port.set(String(d.plan.port));
    } catch (e: any) {
      detErr.set(e?.message ?? "Detection failed");
    } finally {
      detecting.set(false);
    }
  };

  const submit = async () => {
    busy.set(true);
    error.set("");
    try {
      const res = await api.deploy({
        kind: "local",
        source: path().trim(),
        mode: mode(),
        name: name() || undefined,
        port: Number(port()) || undefined,
      });
      go({ name: "app", slug: res.slug });
    } catch (e: any) {
      error.set(e?.message ?? "Deploy failed");
      busy.set(false);
    }
  };

  return (
    <Card class="gap-3">
      <Field label="Project path" hint="absolute path to a local git repository">
        <Input
          value={path()}
          onChange={({ value }) => {
            path.set(value);
            det.set(null);
          }}
          placeholder="D:\code\my-app"
          style={inputStyle}
        />
      </Field>
      <View class="flex-row gap-2">
        <Btn
          label={detecting() ? "Detecting…" : "Detect"}
          onPress={detect}
          disabled={detecting() || !path().trim()}
          small
        />
        <If when={det()?.isGit === false}>
          <Text class="text-xs text-amber-400 self-center">
            no .git found — detection still works, deploy requires a git repo
          </Text>
        </If>
      </View>
      <If when={detErr()}>{(m) => <ErrorText message={m()} />}</If>

      <If when={det() !== null && det()?.plan != null}>
        {() => {
          const d = det()!;
          const p = d.plan!;
          return (
            <View class="gap-3 pt-3 border-t border-zinc-800">
              <View class="flex-row items-center gap-2">
                <Text class="text-sm font-semibold text-zinc-200">{d.label}</Text>
                <Text class="text-xs text-zinc-500 font-mono">{d.stack}</Text>
                <If when={d.dockerfile}>
                  <Text class="text-xs text-emerald-500">dockerfile ready</Text>
                </If>
              </View>
              <View class="bg-zinc-950 rounded-lg p-3 gap-1">
                <If when={p.install}>
                  {(c) => <Text class="text-xs font-mono text-zinc-400">$ {c()}</Text>}
                </If>
                <If when={p.build}>
                  {(c) => <Text class="text-xs font-mono text-zinc-400">$ {c()}</Text>}
                </If>
                <Text class="text-xs font-mono text-sky-400">$ {p.start}</Text>
              </View>
              <Each of={d.notes}>{(n) => <Text class="text-xs text-zinc-500">· {n()}</Text>}</Each>
              <ModePicker mode={mode} set={mode.set} />
              <NamePortFields
                name={name}
                setName={name.set}
                port={port}
                setPort={port.set}
                portHint="host port"
              />
              <If when={error()}>{(m) => <ErrorText message={m()} />}</If>
              <Btn
                label={
                  busy()
                    ? "Deploying…"
                    : mode() === "host"
                      ? "Deploy (host run)"
                      : "Deploy (container)"
                }
                kind="primary"
                onPress={submit}
                disabled={busy()}
              />
            </View>
          );
        }}
      </If>
      <If when={det() !== null && det()?.plan == null}>
        <Text class="text-sm text-amber-400">Unsupported stack — see notes above.</Text>
      </If>
    </Card>
  );
}

function GitTab() {
  const url = signal("");
  const mode = signal<"host" | "container">("host");
  const name = signal("");
  const port = signal("3000");
  const busy = signal(false);
  const error = signal("");

  const submit = async () => {
    busy.set(true);
    error.set("");
    try {
      const res = await api.deploy({
        kind: "git",
        source: url().trim(),
        mode: mode(),
        name: name() || undefined,
        port: Number(port()) || undefined,
      });
      go({ name: "app", slug: res.slug });
    } catch (e: any) {
      error.set(e?.message ?? "Deploy failed");
      busy.set(false);
    }
  };

  return (
    <Card class="gap-3">
      <Field label="Git URL" hint="https:// or git@ — cloned into the deploy root">
        <Input
          value={url()}
          onChange={({ value }) => url.set(value)}
          placeholder="https://github.com/org/repo.git"
          style={inputStyle}
        />
      </Field>
      <ModePicker mode={mode} set={mode.set} />
      <NamePortFields
        name={name}
        setName={name.set}
        port={port}
        setPort={port.set}
        portHint="default 3000"
      />
      <Text class="text-xs text-zinc-500">
        The repo is cloned first, then its stack is auto-detected (package.json, Cargo.toml,
        go.mod…).
      </Text>
      <If when={error()}>{(m) => <ErrorText message={m()} />}</If>
      <Btn
        label={busy() ? "Deploying…" : "Clone & deploy"}
        kind="primary"
        onPress={submit}
        disabled={busy() || !url().trim()}
      />
    </Card>
  );
}

function ImageTab() {
  const image = signal("");
  const name = signal("");
  const port = signal("");
  const cport = signal("");
  const busy = signal(false);
  const error = signal("");

  const submit = async () => {
    busy.set(true);
    error.set("");
    try {
      const res = await api.deploy({
        kind: "image",
        source: image().trim(),
        name: name() || undefined,
        port: Number(port()) || undefined,
        containerPort: Number(cport()) || undefined,
      });
      go({ name: "app", slug: res.slug });
    } catch (e: any) {
      error.set(e?.message ?? "Deploy failed");
      busy.set(false);
    }
  };

  return (
    <Card class="gap-3">
      <Field label="Image" hint="any registry — docker.io, ghcr.io, quay.io, private…">
        <Input
          value={image()}
          onChange={({ value }) => image.set(value)}
          placeholder="ghcr.io/org/app:latest"
          style={inputStyle}
        />
      </Field>
      <View class="flex-row gap-3">
        <View class="flex-1">
          <Field label="Name" hint="optional">
            <Input
              value={name()}
              onChange={({ value }) => name.set(value)}
              placeholder="auto"
              style={inputStyle}
            />
          </Field>
        </View>
        <View class="w-28">
          <Field label="Host port" hint="required">
            <Input
              value={port()}
              onChange={({ value }) => port.set(value.replace(/[^0-9]/g, ""))}
              keyboardType="number-pad"
              style={inputStyle}
            />
          </Field>
        </View>
        <View class="w-32">
          <Field label="Container port" hint="default = host">
            <Input
              value={cport()}
              onChange={({ value }) => cport.set(value.replace(/[^0-9]/g, ""))}
              keyboardType="number-pad"
              style={inputStyle}
            />
          </Field>
        </View>
      </View>
      <Text class="text-xs text-zinc-500">
        Pulls via the detected runtime (docker or podman). Add env vars after deploy in the app's
        Env tab.
      </Text>
      <If when={error()}>{(m) => <ErrorText message={m()} />}</If>
      <Btn
        label={busy() ? "Deploying…" : "Pull & deploy"}
        kind="primary"
        onPress={submit}
        disabled={busy() || !image().trim() || !port()}
      />
    </Card>
  );
}

export function Deploy() {
  const tab = signal<Tab>("local");
  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <View>
          <Text class="text-2xl font-bold text-zinc-50">New deployment</Text>
          <Text class="text-sm text-zinc-500">
            Deploy a local project, a git repo, or any container image.
          </Text>
        </View>
        <View class="flex-row gap-2">
          <Each of={TABS}>
            {(t) => (
              <View
                onPress={() => tab.set(t())}
                role="button"
                class={`px-4 py-1.5 rounded-full ${tab() === t() ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
              >
                <Text
                  class={`text-xs capitalize font-medium ${tab() === t() ? "text-white" : "text-zinc-400"}`}
                >
                  {t()}
                </Text>
              </View>
            )}
          </Each>
        </View>
        <If when={tab() === "local"}>
          <LocalTab />
        </If>
        <If when={tab() === "git"}>
          <GitTab />
        </If>
        <If when={tab() === "image"}>
          <ImageTab />
        </If>
      </View>
    </Scroll>
  );
}
