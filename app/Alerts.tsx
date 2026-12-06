// Notification center — in-app history of hub events.
import { signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Btn, Card, Empty, PageHeader, timeAgo } from "./components";

type Note = {
  id: number;
  kind: string;
  title: string;
  body: string | null;
  read: number;
  ts: number;
};

const KIND_COLOR: Record<string, string> = {
  info: "text-sky-400",
  warn: "text-amber-400",
  error: "text-red-400",
};

export function Alerts() {
  const notes = signal<Note[]>([]);
  const err = signal("");

  const load = async () => {
    try {
      notes.set(await api.hubNotifications());
      err.set("");
    } catch (e) {
      err.set(String(e));
    }
  };
  void load();

  const markAll = async () => {
    await api.hubNotificationsRead();
    await load();
  };

  const markOne = async (n: Note) => {
    if (n.read) return;
    await api.hubNotificationsRead([n.id]);
    await load();
  };

  const unread = () => notes().filter((n) => !n.read).length;

  return (
    <Scroll class="flex-1">
      <View class="p-5 gap-3 max-w-3xl">
        <PageHeader title="Alerts" subtitle={`${unread()} unread`}>
          <Btn label="Mark all read" kind="ghost" onPress={markAll} />
        </PageHeader>
        {err() ? <Text class="text-xs text-red-400">{err()}</Text> : null}
        <Each of={notes()}>
          {(n) => (
            <Card onPress={() => markOne(n())}>
              <View class="flex-row items-start gap-3">
                <View
                  class={`mt-1 w-2 h-2 rounded-full ${n().read ? "bg-zinc-700" : "bg-sky-400"}`}
                />
                <View class="flex-1">
                  <Text
                    class={`text-sm font-semibold ${n().read ? "text-zinc-400" : "text-zinc-100"}`}
                  >
                    {n().title}
                  </Text>
                  {n().body ? (
                    <Text class="text-xs text-zinc-500 mt-0.5">
                      {(n().body ?? "").slice(0, 200)}
                    </Text>
                  ) : null}
                  <Text class={`text-xs mt-1 ${KIND_COLOR[n().kind] ?? "text-zinc-500"}`}>
                    {n().kind} · {timeAgo(n().ts)}
                  </Text>
                </View>
              </View>
            </Card>
          )}
        </Each>
        <If when={notes().length === 0}>
          <Empty title="No alerts" hint="Job results and hub events show up here" />
        </If>
      </View>
    </Scroll>
  );
}
