import { resource, signal } from "nsh";
import { Clipboard, Overlay, Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader, inputStyle } from "./components";
import { Input } from "nsh/base";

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

  const exportVault = async () => {
    busy.set(true);
    try {
      const r = await api.hubSecretsExport();
      await Clipboard.writeText(JSON.stringify(r.entries, null, 2));
      msg.set("exported — JSON on clipboard (contains plaintext secrets, store safely)");
    } catch (e: any) {
      msg.set(e?.message ?? "export failed");
    } finally {
      busy.set(false);
    }
  };

  const showImport = signal(false);
  const importJson = signal("");
  const doImport = async () => {
    busy.set(true);
    try {
      const parsed = JSON.parse(importJson());
      const entries = parsed.entries ?? parsed;
      const r = await api.hubSecretsImport(entries);
      msg.set(`imported ${r.count} secrets`);
      importJson.set("");
      showImport.set(false);
      list.refetch();
    } catch (e: any) {
      msg.set(`import failed: ${e?.message ?? e}`);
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
        >
          <Btn label="Export" small onPress={() => void exportVault()} disabled={busy()} />
          <Btn label="Import" small kind="primary" onPress={() => showImport.set(true)} />
        </PageHeader>

        <Card>
          <View class="gap-3">
            <Text class="text-sm font-semibold text-zinc-200">Add secret</Text>
            <View class="gap-2">
              <Input
                value={key()}
                onChange={({ value }) => key.set(value)}
                placeholder="KEY_NAME (e.g. OPENAI_API_KEY)"
                style={inputStyle}
              />
              <Input
                value={secretVal()}
                onChange={({ value: v }) => secretVal.set(v)}
                placeholder="value"
                style={inputStyle}
                masked
              />
              <Input
                value={note()}
                onChange={({ value }) => note.set(value)}
                placeholder="note (optional)"
                style={inputStyle}
              />
              <View class="flex-row items-center gap-2">
                <Btn
                  label={busy() ? "…" : "Save"}
                  small
                  kind="primary"
                  disabled={busy()}
                  onPress={() => void save()}
                />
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
                    <Text class="text-xs text-zinc-500 mt-0.5">
                      {s().note || "—"} · updated {new Date(s().updatedAt).toLocaleDateString()}
                    </Text>
                  </View>
                  <Text class="text-xs font-mono text-zinc-600">••••••••</Text>
                  <Btn
                    label="Copy"
                    small
                    onPress={() =>
                      void api
                        .hubSecretValue(s().key)
                        .then((r) => {
                          if (r.value)
                            void Clipboard.writeText(r.value).then(() =>
                              msg.set(`copied ${s().key}`),
                            );
                        })
                        .catch(() => {})
                    }
                  />
                  <Btn label="Delete" small disabled={busy()} onPress={() => void del(s().key)} />
                </View>
              </Card>
            )}
          </Each>
        </View>

        <Card>
          <View class="gap-1">
            <Text class="text-sm font-semibold text-zinc-200">Usage</Text>
            <Text class="text-xs text-zinc-400 font-mono">
              Authorization: Bearer {"{{vault:OPENAI_API_KEY}}"}
            </Text>
            <Text class="text-xs text-zinc-600">
              Secrets are AES-256-GCM encrypted at rest in ~/.my-computer/vault.json with a key
              derived from your SESSION_SECRET.
            </Text>
          </View>
        </Card>
      </View>

      <If when={showImport()}>
        <Overlay class="bg-black/60">
          <View class="flex-1 items-center justify-center p-6">
            <Card class="w-full max-w-lg">
              <View class="gap-3">
                <Text class="text-sm font-semibold text-zinc-200">Import secrets</Text>
                <Text class="text-xs text-zinc-500">
                  Paste the JSON exported earlier ({"{ KEY: { value, note, updatedAt } }"} or{" "}
                  {"{ entries: {...} }"}).
                </Text>
                <Input
                  value={importJson()}
                  onChange={({ value }) => importJson.set(value)}
                  multiline
                  placeholder='{"KEY": {"value": "…", "note": ""}}'
                  style={[inputStyle, { minHeight: 140 }]}
                />
                <View class="flex-row gap-2 justify-end">
                  <Btn label="Cancel" small onPress={() => showImport.set(false)} />
                  <Btn
                    label={busy() ? "…" : "Import"}
                    small
                    kind="primary"
                    disabled={busy()}
                    onPress={() => void doImport()}
                  />
                </View>
              </View>
            </Card>
          </View>
        </Overlay>
      </If>
    </Scroll>
  );
}
