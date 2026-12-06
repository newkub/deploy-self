// Scheduled jobs — mini cron runner backed by /hub/jobs.
import { signal } from "nsh";
import { Scroll, Text, View } from "nsh";
import { api } from "./api";
import { Badge, Btn, Card, Empty, PageHeader, inputStyle, timeAgo } from "./components";
import { Input } from "nsh/base";

type Job = {
  id: string;
  name: string;
  command: string;
  everyMin: number;
  enabled: number;
  lastRunAt: number | null;
  lastStatus: string | null;
};

const lastRunText = (j: Job) => (j.lastRunAt == null ? "never" : timeAgo(j.lastRunAt));

export function Jobs() {
  const jobs = signal<Job[]>([]);
  const name = signal("");
  const command = signal("");
  const everyMin = signal("60");
  const busy = signal(false);
  const err = signal("");

  const load = async () => {
    try {
      jobs.set(await api.hubJobs());
    } catch {
      jobs.set([]);
    }
  };
  void load();

  const add = async () => {
    if (!name() || !command()) return;
    busy.set(true);
    err.set("");
    try {
      await api.hubJobCreate(name(), command(), Number(everyMin()) || 60);
      name.set("");
      command.set("");
      await load();
    } catch (e) {
      err.set(String(e));
    }
    busy.set(false);
  };

  const toggle = async (j: Job) => {
    await api.hubJobUpdate(j.id, { enabled: !j.enabled });
    await load();
  };

  const runNow = async (j: Job) => {
    await api.hubJobRun(j.id);
    setTimeout(load, 1500);
  };

  const del = async (j: Job) => {
    await api.hubJobDelete(j.id);
    await load();
  };

  return (
    <Scroll class="flex-1">
      <View class="p-5 gap-4 max-w-3xl">
        <PageHeader
          title="Scheduled jobs"
          subtitle="Run commands on an interval — results land in Alerts"
        />
        <Card>
          <View class="gap-2">
            <Input
              style={inputStyle}
              placeholder="Name (e.g. nightly backup)"
              value={name()}
              onChange={({ value }) => name.set(value)}
            />
            <Input
              style={inputStyle}
              placeholder="Command (e.g. git pull)"
              value={command()}
              onChange={({ value }) => command.set(value)}
            />
            <View class="flex-row items-center gap-2">
              <Text class="text-xs text-zinc-500">Every</Text>
              <Input
                style={{ ...inputStyle, width: 80 }}
                value={everyMin()}
                onChange={({ value }) => everyMin.set(value)}
              />
              <Text class="text-xs text-zinc-500">minutes</Text>
              <View class="flex-1" />
              <Btn label={busy() ? "Adding…" : "Add job"} onPress={add} disabled={busy()} />
            </View>
          </View>
        </Card>
        {err() ? <Text class="text-xs text-red-400">{err()}</Text> : null}
        <Each of={jobs()}>
          {(j) => (
            <Card>
              <View class="flex-row items-center gap-3">
                <View class="flex-1">
                  <Text class="text-sm font-semibold text-zinc-100">{j().name}</Text>
                  <Text class="text-xs text-zinc-500 font-mono">{j().command}</Text>
                  <Text class="text-xs text-zinc-600 mt-0.5">
                    every {j().everyMin}m · last {lastRunText(j())}
                    {j().lastStatus ? ` · ${j().lastStatus}` : ""}
                  </Text>
                </View>
                <Badge status={j().enabled ? "running" : "stopped"} />
                <Btn label="Run" kind="ghost" onPress={() => runNow(j())} />
                <Btn
                  label={j().enabled ? "Pause" : "Resume"}
                  kind="ghost"
                  onPress={() => toggle(j())}
                />
                <Btn label="Delete" kind="danger" onPress={() => del(j())} />
              </View>
            </Card>
          )}
        </Each>
        <If when={jobs().length === 0}>
          <Empty title="No jobs yet" hint="Add a command above to schedule it" />
        </If>
      </View>
    </Scroll>
  );
}
