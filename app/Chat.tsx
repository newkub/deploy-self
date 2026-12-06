import { resource, signal } from "nsh";
import { Clipboard, Scroll, Storage, Text, View } from "nsh";
import { Input, TextView } from "nsh/base";
import { api, streamChat, type ChatEvent } from "./api";
import { Btn, Empty, inputStyle, PageHeader } from "./components";

type Msg = { role: "user" | "agent" | "sys"; text: string };

export function Chat(props: { floating?: boolean }) {
  const agents = resource(() => api.hubAgents());
  const agent = signal("");
  const input = signal("");
  const messages = signal<Msg[]>([]);
  const streaming = signal(false);
  const abort = signal<AbortController | null>(null);
  const attachPath = signal("");
  const attach = signal<{ path: string; text: string; truncated: boolean } | null>(null);
  const attachErr = signal("");

  const agentList = () => agents() ?? [];
  const selected = () => agentList().find((a) => a.command === agent()) ?? agentList()[0];
  const histKey = () => `chat.history.${selected()?.command ?? "default"}`;

  const commit = (list: Msg[]) => {
    messages.set(list);
    void Storage.setItem(histKey(), JSON.stringify(list.slice(-100))).catch(() => {});
  };

  const loadHistory = async (cmd?: string) => {
    try {
      const raw = await Storage.getItem(`chat.history.${cmd ?? "default"}`);
      messages.set(raw ? (JSON.parse(raw) as Msg[]) : []);
    } catch {
      messages.set([]);
    }
  };

  const pickAgent = (cmd: string) => {
    agent.set(cmd);
    void loadHistory(cmd);
  };

  const clearChat = async () => {
    commit([]);
  };

  const attachFile = async () => {
    const p = attachPath().trim();
    if (!p) return;
    attachErr.set("");
    try {
      const r = await api.hubFsRead(p);
      attach.set({ path: p, text: r.content ?? "", truncated: !!r.truncated });
      attachPath.set("");
    } catch (e: any) {
      attachErr.set(e?.message ?? "read failed");
    }
  };

  const send = async () => {
    const prompt = input().trim();
    if (!prompt || streaming()) return;
    const cmd = selected()?.command;
    const fullPrompt = attach()
      ? `${prompt}\n\n--- attached file: ${attach()!.path} ---\n${attach()!.text}${attach()!.truncated ? "\n…(truncated)" : ""}`
      : prompt;
    input.set("");
    const shown = attach() ? `${prompt}  📎 ${attach()!.path}` : prompt;
    attach.set(null);
    commit([...messages(), { role: "user", text: shown }]);
    streaming.set(true);
    const ac = new AbortController();
    abort.set(ac);
    let acc = "";
    const push = () => commit([...messages().slice(0, -1), { role: "agent", text: acc }]);
    commit([...messages(), { role: "agent", text: "" }]);
    try {
      for await (const ev of streamChat(fullPrompt, cmd, ac.signal)) {
        const e = ev as ChatEvent;
        if (e.type === "line") {
          acc += (acc ? "\n" : "") + e.line;
          push();
        } else if (e.type === "error") {
          acc += (acc ? "\n" : "") + `⚠ ${e.line}`;
          push();
        } else if (e.type === "done") {
          if (acc.trim() === "") {
            commit(messages().slice(0, -1));
          }
          if (e.code !== 0 && e.code !== null) {
            commit([...messages(), { role: "sys", text: `agent exited with code ${e.code}` }]);
          }
        }
      }
    } catch (err: any) {
      if (!ac.signal.aborted) {
        commit([
          ...messages().slice(0, -1),
          { role: "sys", text: `error: ${err?.message ?? err}` },
        ]);
      }
    } finally {
      streaming.set(false);
      abort.set(null);
    }
  };

  const stop = () => abort()?.abort();

  return (
    <View class="flex-1 bg-zinc-950">
      <View class={props.floating ? "px-4 pt-3 pb-2" : "px-5 pt-6 pb-3"}>
        <If when={!props.floating}>
          <PageHeader
            title="Chat"
            subtitle="Talk to AI coding agents installed on this machine. History is saved per agent."
          >
            <Btn
              label="Clear"
              small
              onPress={() => void clearChat()}
              disabled={messages().length === 0}
            />
          </PageHeader>
        </If>
        <If when={props.floating}>
          <View class="flex-row items-center mb-1">
            <Text class="flex-1 text-sm font-semibold text-zinc-200">Chat</Text>
            <Btn
              label="Clear"
              small
              onPress={() => void clearChat()}
              disabled={messages().length === 0}
            />
          </View>
        </If>
        <If when={agentList().length > 1}>
          <Scroll horizontal class="flex-row gap-2 mt-2" style={{ flexGrow: 0 }}>
            <Each of={agentList()}>
              {(a) => (
                <View
                  onPress={() => pickAgent(a().command)}
                  role="button"
                  class={`px-3 py-1.5 rounded-full ${selected()?.command === a().command ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800"}`}
                >
                  <Text
                    class={`text-xs ${selected()?.command === a().command ? "text-white" : "text-zinc-400"}`}
                  >
                    {a().name}
                  </Text>
                </View>
              )}
            </Each>
          </Scroll>
        </If>
        <If when={agentList().length === 0}>
          <View class="mt-2 rounded-xl border border-amber-800/60 bg-amber-950/30 px-4 py-3">
            <Text class="text-sm text-amber-300">
              No agent CLI found. Install one — e.g. `devin`, `claude`, `aider`, `gemini`, `codex` —
              then rescan.
            </Text>
          </View>
        </If>
      </View>

      <Scroll class="flex-1 px-5">
        <If when={messages().length === 0}>
          <Empty
            title="Ask your agents"
            hint="e.g. “what's listening on port 3000?” or “review my project structure” — agents run locally with your filesystem access."
          />
        </If>
        <View class="gap-3 pb-4">
          <Each of={messages()}>
            {(m) => (
              <View
                class={`rounded-xl px-4 py-3 ${
                  m().role === "user" ? "bg-sky-600/15" : "bg-zinc-900 border border-zinc-800"
                }`}
                style={m().role === "user" ? { alignSelf: "flex-end", maxWidth: "85%" } : {}}
              >
                <View class="flex-row items-center gap-2 mb-1">
                  <Text
                    class={`text-xs font-semibold ${m().role === "user" ? "text-sky-300" : m().role === "sys" ? "text-zinc-500" : "text-emerald-300"}`}
                  >
                    {m().role === "user"
                      ? "you"
                      : m().role === "sys"
                        ? "system"
                        : (selected()?.name ?? "agent")}
                  </Text>
                  <If when={m().role === "agent" && m().text.trim() !== ""}>
                    <View
                      onPress={() => void Clipboard.writeText(m().text).catch(() => {})}
                      role="button"
                      class="px-1.5 py-0.5 rounded active:bg-zinc-800"
                    >
                      <Text class="text-[10px] text-zinc-500">copy</Text>
                    </View>
                  </If>
                </View>
                <If when={m().role === "agent"}>
                  <TextView
                    markdown={m().text === "" ? "…" : m().text}
                    selectable
                    links="open"
                    options={{ streaming: streaming() }}
                  />
                </If>
                <If when={m().role !== "agent"}>
                  <Each of={(m().text || "…").split("\n")} key="index">
                    {(line) => <Text class="text-sm text-zinc-200">{line() || " "}</Text>}
                  </Each>
                </If>
              </View>
            )}
          </Each>
        </View>
      </Scroll>

      <View class="px-5 pb-5 pt-2 border-t border-zinc-800/60">
        <If when={attach()}>
          {(a) => (
            <View class="flex-row items-center gap-2 mb-2 rounded-lg bg-zinc-900 border border-zinc-700 px-3 py-1.5">
              <Text class="flex-1 text-xs font-mono text-emerald-300">
                📎 {a().path}
                {a().truncated ? " (truncated)" : ""}
              </Text>
              <View onPress={() => attach.set(null)} role="button">
                <Text class="text-xs text-zinc-500">✕</Text>
              </View>
            </View>
          )}
        </If>
        <View class="flex-row gap-2 items-center mb-2">
          <View class="flex-1">
            <Input
              value={attachPath()}
              onChange={({ value }) => attachPath.set(value)}
              placeholder="attach file path (e.g. D:/proj/src/app.ts)"
              style={{ ...inputStyle, minHeight: 32 }}
            />
          </View>
          <Btn
            label="Attach"
            small
            onPress={() => void attachFile()}
            disabled={!attachPath().trim()}
          />
        </View>
        <If when={attachErr()}>
          <Text class="text-xs text-red-400 mb-1">{attachErr()}</Text>
        </If>
        <View class="flex-row gap-2 items-end">
          <View class="flex-1">
            <Input
              value={input()}
              onChange={({ value }) => input.set(value)}
              placeholder={
                agentList().length ? "Message your agent…" : "install an agent CLI first"
              }
              multiline
              disabled={streaming()}
              style={{ ...inputStyle, minHeight: 44 }}
            />
          </View>
          <If when={streaming()}>
            <Btn label="Stop" small onPress={stop} />
          </If>
          <If when={!streaming()}>
            <Btn
              label="Send"
              kind="primary"
              disabled={!input().trim() || agentList().length === 0}
              onPress={send}
            />
          </If>
        </View>
      </View>
    </View>
  );
}
