import { signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { Clipboard } from "nsh";
import { Storage } from "nsh";
import { Btn, Card, Empty, PageHeader, inputStyle } from "./components";
import { Input } from "nsh/base";

type Snippet = { id: string; title: string; text: string; createdAt: number; pinned?: boolean };
const STORE_KEY = "clipboard-snippets";

export function ClipboardTab() {
  const snippets = signal<Snippet[]>([]);
  const current = signal("");
  const title = signal("");
  const msg = signal("");

  const load = async () => {
    try {
      const raw = await Storage.getItem(STORE_KEY);
      snippets.set(raw ? JSON.parse(raw) : []);
    } catch {
      snippets.set([]);
    }
  };
  void load();

  const save = async (list: Snippet[]) => {
    snippets.set(list);
    await Storage.setItem(STORE_KEY, JSON.stringify(list)).catch(() => {});
  };

  const readClip = async () => {
    try {
      const t = await Clipboard.readText();
      current.set(t ?? "");
      msg.set(t ? "read from clipboard" : "clipboard empty");
    } catch {
      msg.set("clipboard read failed");
    }
  };

  const copy = async (text: string) => {
    try {
      await Clipboard.writeText(text);
      msg.set("copied");
    } catch {
      msg.set("copy failed");
    }
  };

  const addSnippet = async () => {
    const text = current() || (await Clipboard.readText().catch(() => "")) || "";
    if (!text.trim()) {
      msg.set("nothing to save");
      return;
    }
    const s: Snippet = {
      id: `${Date.now()}`,
      title: title() || text.slice(0, 40).replace(/\n/g, " "),
      text,
      createdAt: Date.now(),
    };
    await save([s, ...snippets()]);
    title.set("");
    current.set("");
    msg.set("saved");
  };

  const remove = async (id: string) => {
    await save(snippets().filter((s) => s.id !== id));
  };

  const togglePin = async (id: string) => {
    await save(snippets().map((s) => (s.id === id ? { ...s, pinned: !s.pinned } : s)));
  };

  const ordered = () =>
    [...snippets()].sort(
      (a, b) => Number(!!b.pinned) - Number(!!a.pinned) || b.createdAt - a.createdAt,
    );

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Clipboard"
          subtitle="Read the system clipboard and save snippets locally."
        >
          <Btn label="Read clipboard" small onPress={() => void readClip()} />
        </PageHeader>

        <Card>
          <View class="gap-2">
            <Text class="text-xs font-semibold text-zinc-500">CURRENT</Text>
            <Input
              value={current()}
              onChange={({ value }) => current.set(value)}
              multiline
              placeholder="clipboard contents…"
              style={[inputStyle, { minHeight: 80, textAlignVertical: "top" }]}
            />
            <View class="flex-row gap-2 items-center">
              <Input
                value={title()}
                onChange={({ value }) => title.set(value)}
                placeholder="snippet title (optional)"
                style={[inputStyle, { flex: 1 }]}
              />
              <Btn label="Copy" small onPress={() => void copy(current())} disabled={!current()} />
              <Btn label="Save" small kind="primary" onPress={() => void addSnippet()} />
            </View>
            <If when={msg()}>
              <Text class="text-xs text-zinc-500">{msg()}</Text>
            </If>
          </View>
        </Card>

        <Text class="text-xs font-semibold text-zinc-500">SAVED SNIPPETS</Text>
        <If when={snippets().length === 0}>
          <Empty title="No snippets" hint="Read the clipboard and save it as a snippet." />
        </If>
        <View class="gap-2">
          <Each of={ordered()}>
            {(s) => (
              <Card>
                <View class="flex-row items-start gap-3">
                  <View class="flex-1">
                    <Text class="text-sm font-semibold text-zinc-200">
                      {s().pinned ? "📌 " : ""}
                      {s().title}
                    </Text>
                    <Text class="text-xs text-zinc-500 mt-1">{s().text}</Text>
                    <Text class="text-xs text-zinc-600 mt-1">
                      {new Date(s().createdAt).toLocaleString()}
                    </Text>
                  </View>
                  <View class="gap-1.5">
                    <Btn
                      label={s().pinned ? "Unpin" : "Pin"}
                      small
                      onPress={() => void togglePin(s().id)}
                    />
                    <Btn label="Copy" small onPress={() => void copy(s().text)} />
                    <Btn label="Del" small onPress={() => void remove(s().id)} />
                  </View>
                </View>
              </Card>
            )}
          </Each>
        </View>
      </View>
    </Scroll>
  );
}
