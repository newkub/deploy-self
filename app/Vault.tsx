import { resource, signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader } from "./components";
import { Input } from "nsh/base";
import { inputStyle } from "./components";

export function Vault() {
  const list = resource(() => api.hubSecrets());
  const key = signal("");
  const secretVal = signal("");
  const note = signal("");
  const busy = signal(false);
  const msg = signal("");

  const save = async () => {
    if (!key().trim() || !secretVal()) {
      msg.set("key and value required");
      return;
    }
    busy.set(true);
    msg.set("");
    try {
      await api.hubSecretSet(key().trim(), secretVal(), note());
      key.set("");
      secretVal.set("");
      note.set("");
      msg.set("saved");
      list.refetch();
    } catch (e: any) {
      msg.set(e?.message ?? "failed");
    } finally {
      busy.set(false);
    }
  };

  const del = async (k: string) => {
    busy.set(true);
    try {
      await api.hubSecretDelete(k);
      list.refetch();
    } catch {
      /* ignore */
    } finally {
      busy.set(false);
    }
  };

  return (
    <Scroll class="flex-1 bg-zinc-950">
      <View class="p-5 gap-4" style={{ paddingTop: 24 }}>
        <PageHeader
          title="Secrets vault"
          subtitle="Encrypted API keys and credentials. Use {{vault:KEY}} in playground headers/body."
        />

        <Card>
          <View class="gap-3">
          <Text class="text-sm font-semibold text-zinc-200">Add secret</Text>
          <View class="gap-2">
            <Input value={key()} onChange={({ value }) => key.set(value)} placeholder="KEY_NAME (e.g. OPENAI_API_KEY)" style={inputStyle} />
            <Input value={secretVal()} onChange={({ value: v }) => secretVal.set(v)} placeholder="value" style={inputStyle} masked />
            <Input value={note()} onChange={({ value }) => note.set(value)} placeholder="note (optional)" style={inputStyle} />
            <View class="flex-row items-center gap-2">
              <Btn label={busy() ? "…" : "Save"} small kind="primary" disabled={busy()} onPress={() => void save()} />
              <If when={msg()}>
                <Text class="text-xs text-zinc-500">{msg()}</Text>
              </If>
            </View>
          </View>
          </View>
        </Card>

        <If when={list() && (list() ?? []).length === 0}>
          <Empty title="No secrets yet" hint="Add your first API key above." />
        </If>

        <View class="gap-2">
          <Each of={list() ?? []}>
            {(s) => (
              <Card>
                <View class="flex-row items-center gap-3">
                  <View class="flex-1">
                    <Text class="text-sm font-mono font-semibold text-zinc-100">{s().key}</Text>
                    <Text class="text-xs text-zinc-500 mt-0.5">{s().note || "—"} · updated {new Date(s().updatedAt).toLocaleDateString()}</Text>
                  </View>
                  <Text class="text-xs font-mono text-zinc-600">••••••••</Text>
                  <Btn label="Delete" small disabled={busy()} onPress={() => void del(s().key)} />
                </View>
              </Card>
            )}
          </Each>
        </View>

        <Card>
          <View class="gap-1">
          <Text class="text-sm font-semibold text-zinc-200">Usage</Text>
          <Text class="text-xs text-zinc-400 font-mono">Authorization: Bearer {"{{vault:OPENAI_API_KEY}}"}</Text>
          <Text class="text-xs text-zinc-600">
            Secrets are AES-256-GCM encrypted at rest in ~/.deploy-self/secrets.json with a key derived from your SESSION_SECRET.
          </Text>
          </View>
        </Card>
      </View>
    </Scroll>
  );
}
