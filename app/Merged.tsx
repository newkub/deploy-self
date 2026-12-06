// Merged tabs — several hub views combined under one sidebar entry with
// in-page sub-tabs, so the sidebar stays short as features grow.
import { signal } from "nsh";
import { Text, View } from "nsh";
import { Network } from "./Network";
import { Ports } from "./Ports";
import { Aliases } from "./Aliases";
import { Tunnels } from "./Tunnels";
import { Tasks } from "./Tasks";
import { Services } from "./Services";
import { Connections } from "./Connections";
import { Jobs } from "./Jobs";
import { Alerts } from "./Alerts";

export type SubTab = { id: string; label: string };

function SubTabs(props: { tabs: SubTab[]; active: () => string; onPick: (id: string) => void }) {
  return (
    <View class="flex-row gap-2 px-5 pt-4">
      <Each of={props.tabs}>
        {(t) => (
          <View
            onPress={() => props.onPick(t().id)}
            role="button"
            class={`px-3 py-1.5 rounded-full ${props.active() === t().id ? "bg-sky-600" : "bg-zinc-900 border border-zinc-800 active:bg-zinc-800"}`}
          >
            <Text
              class={`text-xs ${props.active() === t().id ? "text-white font-semibold" : "text-zinc-400"}`}
            >
              {t().label}
            </Text>
          </View>
        )}
      </Each>
    </View>
  );
}

function Frame(props: { children?: unknown }) {
  return <View class="flex-1">{props.children as never}</View>;
}

export function NetOps() {
  const tab = signal("net");
  return (
    <View class="flex-1">
      <SubTabs
        tabs={[
          { id: "net", label: "Adapters" },
          { id: "ports", label: "Listening ports" },
          { id: "conns", label: "Connections" },
        ]}
        active={tab}
        onPick={(id) => tab.set(id)}
      />
      <If when={tab() === "net"}>
        <Frame>
          <Network />
        </Frame>
      </If>
      <If when={tab() === "ports"}>
        <Frame>
          <Ports />
        </Frame>
      </If>
      <If when={tab() === "conns"}>
        <Frame>
          <Connections />
        </Frame>
      </If>
    </View>
  );
}

export function Expose() {
  const tab = signal("urls");
  return (
    <View class="flex-1">
      <SubTabs
        tabs={[
          { id: "urls", label: "Pretty URLs" },
          { id: "tunnels", label: "Tunnels" },
        ]}
        active={tab}
        onPick={(id) => tab.set(id)}
      />
      <If when={tab() === "urls"}>
        <Frame>
          <Aliases />
        </Frame>
      </If>
      <If when={tab() === "tunnels"}>
        <Frame>
          <Tunnels />
        </Frame>
      </If>
    </View>
  );
}

export function SysView() {
  const tab = signal("tasks");
  return (
    <View class="flex-1">
      <SubTabs
        tabs={[
          { id: "tasks", label: "Scheduled tasks" },
          { id: "services", label: "Services" },
          { id: "jobs", label: "My jobs" },
          { id: "alerts", label: "Alerts" },
        ]}
        active={tab}
        onPick={(id) => tab.set(id)}
      />
      <If when={tab() === "tasks"}>
        <Frame>
          <Tasks />
        </Frame>
      </If>
      <If when={tab() === "services"}>
        <Frame>
          <Services />
        </Frame>
      </If>
      <If when={tab() === "jobs"}>
        <Frame>
          <Jobs />
        </Frame>
      </If>
      <If when={tab() === "alerts"}>
        <Frame>
          <Alerts />
        </Frame>
      </If>
    </View>
  );
}
