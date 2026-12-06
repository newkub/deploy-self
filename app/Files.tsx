import { Overlay, resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

function fmtSize(bytes: number) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1048576) return `${(bytes / 1024).toFixed(1)} KB`;
  if (bytes < 1073741824) return `${(bytes / 1048576).toFixed(1)} MB`;
  return `${(bytes / 1073741824).toFixed(1)} GB`;
}

type FsFile = {
  path: string;
  size: number;
  kind: "text" | "image" | "binary";
  content?: string;
  truncated?: boolean;
  error?: string;
};

export function Files() {
  const path = signal("C:/");
  const q = signal("");
  const dir = resource(() => api.hubFs(path()));
  const preview = signal<FsFile | null>(null);
  const previewFor = signal("");
  const busy = signal(false);
  const err = signal("");
  const creating = signal<"" | "dir" | "file">("");
  const newName = signal("");
  const armed = signal(""); // path pending delete-confirm
  const editing = signal(false);
  const editContent = signal("");

  const crumbs = () => {
    const parts = path().replace(/\\/g, "/").split("/").filter(Boolean);
    return parts.map((p, i) => {
      const prefix = path().match(/^[A-Za-z]:/)
        ? parts.slice(0, i + 1).join("/")
        : "/" + parts.slice(0, i + 1).join("/");
      const full = path().startsWith("/")
        ? `/${parts.slice(0, i + 1).join("/")}`
        : parts.slice(0, i + 1).join("/") + (path().endsWith(":") ? ":" : "");
      return {
        label: i === 0 && /^[A-Za-z]:$/.test(parts[i]) ? parts[i] : p,
        path: full || prefix,
      };
    });
  };

  const go = (p: string) => {
    path.set(p);
    dir.refetch();
  };

  const openFile = async (p: string) => {
    previewFor.set(p);
    preview.set(null);
    editing.set(false);
    const info = await api.hubFsRead(p).catch(() => null);
    if (previewFor() === p) {
      preview.set(info);
      editContent.set(info?.content ?? "");
    }
  };

  const joinPath = (name: string) => {
    const base = path().replace(/[\\/]+$/, "");
    return `${base}/${name}`;
  };

  const create = async () => {
    const name = newName().trim();
    if (!name || busy()) return;
    err.set("");
    busy.set(true);
    const target = joinPath(name);
    const r =
      creating() === "dir" ? await api.hubFsMkdir(target) : await api.hubFsWrite(target, "");
    busy.set(false);
    if (!r.ok) {
      err.set(r.error ?? "failed");
      return;
    }
    newName.set("");
    creating.set("");
    dir.refetch();
  };

  const remove = async (p: string) => {
    if (armed() !== p) {
      armed.set(p);
      setTimeout(() => {
        if (armed() === p) armed.set("");
      }, 3000);
      return;
    }
    armed.set("");
    err.set("");
    const r = await api.hubFsDelete(p);
    if (!r.ok) err.set(r.error ?? "delete failed");
    dir.refetch();
  };

  const saveEdit = async () => {
    const p = previewFor();
    if (!p || busy()) return;
    busy.set(true);
    const r = await api.hubFsWrite(p, editContent());
    busy.set(false);
    if (!r.ok) {
      err.set(r.error ?? "save failed");
      return;
    }
    editing.set(false);
    await openFile(p);
  };

  const reveal = (p: string) => void api.hubFsReveal(p).catch(() => {});

  const entries = () => {
    const all = (dir() && "entries" in dir()! ? (dir() as any).entries : []) as {
      name: string;
      path: string;
      kind: string;
      size: number;
    }[];
    const n = q().toLowerCase();
    return n ? all.filter((e) => e.name.toLowerCase().includes(n)) : all;
  };
  const isDir = (k: string) => k === "dir";
  const parent = () => {
    const p = path().replace(/\\/g, "/").replace(/\/$/, "");
    const idx = p.lastIndexOf("/");
    return idx <= 0 ? (p.match(/^[A-Za-z]:/) ? p.slice(0, 3) : "/") : p.slice(0, idx);
  };

  return (
    <View class="flex-1 bg-zinc-950">
      <Scroll class="flex-1">
        <View class="p-5 gap-3" style={{ paddingTop: 24 }}>
          <PageHeader title="Files" subtitle="Browse, edit and manage the filesystem.">
            <Btn
              label="＋ Dir"
              small
              onPress={() => creating.set(creating() === "dir" ? "" : "dir")}
            />
            <Btn
              label="＋ File"
              small
              onPress={() => creating.set(creating() === "file" ? "" : "file")}
            />
            <Btn label="Reveal" small onPress={() => reveal(path())} />
            <Btn label="Refresh" small onPress={() => dir.refetch()} />
          </PageHeader>
          <If when={creating()}>
            <View class="flex-row gap-2 items-center">
              <View class="flex-1">
                <Input
                  value={newName()}
                  onChange={({ value }) => newName.set(value)}
                  onSubmit={() => void create()}
                  placeholder={creating() === "dir" ? "folder name…" : "file name…"}
                  style={inputStyle}
                />
              </View>
              <Btn
                label="Create"
                small
                kind="primary"
                disabled={busy() || !newName().trim()}
                onPress={() => void create()}
              />
              <Btn label="✕" small onPress={() => creating.set("")} />
            </View>
          </If>
          <If when={err()}>
            <Text class="text-xs text-red-400">{err()}</Text>
          </If>
          <View class="flex-row items-center gap-2">
            <Btn label="←" small onPress={() => go(parent())} disabled={busy()} />
            <Input
              value={path()}
              onChange={({ value }) => path.set(value)}
              onSubmit={() => go(path())}
              style={[inputStyle, { flex: 1 }]}
            />
            <Btn label="Go" small kind="primary" onPress={() => go(path())} />
          </View>
          <Input
            value={q()}
            onChange={({ value }) => q.set(value)}
            placeholder="filter names in this folder…"
            style={inputStyle}
          />
          <Scroll horizontal>
            <View class="flex-row items-center gap-1">
              <Each of={crumbs()} key="index">
                {(c) => (
                  <View class="flex-row items-center gap-1">
                    <Btn label={c().label} small onPress={() => go(c().path)} />
                    <Text class="text-zinc-600">/</Text>
                  </View>
                )}
              </Each>
            </View>
          </Scroll>

          <Card>
            <View class="gap-0">
              <If when={dir() && entries().length === 0}>
                <View class="p-4">
                  <Empty title="Empty directory" />
                </View>
              </If>
              <If when={dir() && "error" in (dir() as object)}>
                <View class="p-4">
                  <Text class="text-sm text-red-400">{(dir() as any).error}</Text>
                </View>
              </If>
              <Each of={entries()}>
                {(e) => (
                  <View
                    class="flex-row items-center px-4 py-2 border-b border-zinc-800/50"
                    onPress={() => (isDir(e().kind) ? go(e().path) : void openFile(e().path))}
                  >
                    <Text class="w-6 text-zinc-500">{isDir(e().kind) ? "📁" : "📄"}</Text>
                    <Text class="flex-1 text-sm text-zinc-200">{e().name}</Text>
                    <Text class="text-xs text-zinc-500 font-mono">
                      {isDir(e().kind) ? "" : fmtSize(e().size)}
                    </Text>
                    <View
                      onPress={() => void remove(e().path)}
                      role="button"
                      class="px-2 py-0.5 ml-2"
                    >
                      <Text
                        class={`text-xs ${armed() === e().path ? "text-red-400 font-bold" : "text-zinc-600"}`}
                      >
                        {armed() === e().path ? "sure?" : "🗑"}
                      </Text>
                    </View>
                  </View>
                )}
              </Each>
            </View>
          </Card>
        </View>
      </Scroll>

      <If when={previewFor()}>
        <Overlay class="bg-black/60">
          <View class="flex-1 items-center justify-center p-6">
            <Card class="w-full max-w-3xl">
              <View class="gap-2">
                <View class="flex-row items-center gap-2">
                  <Text class="flex-1 text-sm font-semibold text-zinc-200">{previewFor()}</Text>
                  <If when={preview()?.kind === "text" && !editing()}>
                    <Btn label="Edit" small onPress={() => editing.set(true)} />
                  </If>
                  <If when={editing()}>
                    <Btn
                      label="Save"
                      small
                      kind="primary"
                      disabled={busy()}
                      onPress={() => void saveEdit()}
                    />
                    <Btn label="Cancel" small onPress={() => editing.set(false)} />
                  </If>
                  <Btn label="Reveal" small onPress={() => reveal(previewFor())} />
                  <Btn label="Close" small onPress={() => previewFor.set("")} />
                </View>
                <If when={!preview() && !editing()}>
                  <Text class="text-sm text-zinc-500 p-4">loading…</Text>
                </If>
                <If when={editing()}>
                  <View class="gap-2">
                    <Scroll style={{ maxHeight: 420 }}>
                      <Input
                        value={editContent()}
                        onChange={({ value }) => editContent.set(value)}
                        multiline
                        style={{
                          ...inputStyle,
                          minHeight: 300,
                          fontFamily: "monospace",
                          fontSize: 12,
                        }}
                      />
                    </Scroll>
                    <Text class="text-xs text-zinc-600">saves as UTF-8 text · max 1MB</Text>
                  </View>
                </If>
                <If when={preview()?.error}>
                  <Text class="text-sm text-red-400 p-2">{preview()!.error}</Text>
                </If>
                <If when={preview()?.kind === "text" && !editing()}>
                  <Scroll style={{ maxHeight: 480 }}>
                    <View class="rounded-lg bg-zinc-950 border border-zinc-800 p-3">
                      <Each of={(preview()?.content ?? "").split("\n")} key="index">
                        {(l) => <Text class="text-xs font-mono text-zinc-300">{l() || " "}</Text>}
                      </Each>
                      <If when={preview()?.truncated}>
                        <Text class="text-xs text-amber-400 mt-2">… truncated at 256KB</Text>
                      </If>
                    </View>
                  </Scroll>
                </If>
                <If when={preview()?.kind === "image"}>
                  <Text class="text-sm text-zinc-400 p-4">
                    Image file ({fmtSize(preview()!.size)}) — preview not supported, open it from
                    the filesystem.
                  </Text>
                </If>
                <If when={preview()?.kind === "binary" && !preview()?.error}>
                  <Text class="text-sm text-zinc-400 p-4">
                    Binary file ({fmtSize(preview()!.size)}) — cannot preview.
                  </Text>
                </If>
              </View>
            </Card>
          </View>
        </Overlay>
      </If>
    </View>
  );
}
