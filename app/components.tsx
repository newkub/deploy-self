import { Text, View } from "nsh";
import type { JSX } from "nsh";
import type { AppStatus } from "./api";

export function Btn(props: {
  label: string;
  onPress: () => void;
  kind?: "primary" | "danger" | "ghost";
  disabled?: boolean;
  small?: boolean;
}) {
  const kind = props.kind ?? "ghost";
  const cls =
    kind === "primary"
      ? "bg-sky-600 active:bg-sky-500"
      : kind === "danger"
        ? "bg-red-600/80 active:bg-red-500"
        : "bg-zinc-800 active:bg-zinc-700";
  const dis = props.disabled ? "opacity-40" : "";
  const size = props.small ? "px-3 py-1.5" : "px-4 py-2";
  return (
    <View
      onPress={props.disabled ? undefined : props.onPress}
      role="button"
      disabled={props.disabled}
      class={`${cls} ${dis} ${size} rounded-lg`}
    >
      <Text class={`${props.small ? "text-xs" : "text-sm"} font-medium text-white`}>
        {props.label}
      </Text>
    </View>
  );
}

const STATUS_STYLE: Record<AppStatus | "success" | "failed" | "deploying", string> = {
  running: "bg-emerald-500/15 text-emerald-400",
  stopped: "bg-zinc-500/15 text-zinc-400",
  failed: "bg-red-500/15 text-red-400",
  deploying: "bg-amber-500/15 text-amber-400",
  success: "bg-emerald-500/15 text-emerald-400",
};

export function Badge(props: { status: string }) {
  const cls = STATUS_STYLE[props.status as keyof typeof STATUS_STYLE] ?? STATUS_STYLE.stopped;
  return (
    <View class={`${cls} px-2 py-0.5 rounded-full self-start`}>
      <Text class="text-xs font-medium">{props.status}</Text>
    </View>
  );
}

export function Card(props: { children?: JSX.Element; onPress?: () => void; class?: string }) {
  return (
    <View
      onPress={props.onPress}
      role={props.onPress ? "button" : undefined}
      class={`bg-zinc-900 border border-zinc-800 rounded-xl p-4 ${props.class ?? ""} ${props.onPress ? "active:bg-zinc-800/60" : ""}`}
    >
      {props.children}
    </View>
  );
}

export function Field(props: {
  label: string;
  hint?: string;
  required?: boolean;
  children?: JSX.Element;
}) {
  return (
    <View class="gap-1.5">
      <View class="flex-row items-center gap-1">
        <Text class="text-sm text-zinc-300">{props.label}</Text>
        <If when={props.required}>
          <Text class="text-red-400">*</Text>
        </If>
      </View>
      {props.children}
      <If when={props.hint}>
        <Text class="text-xs text-zinc-500">{props.hint}</Text>
      </If>
    </View>
  );
}

export function Empty(props: { title: string; hint?: string }) {
  return (
    <View class="items-center gap-2 py-10">
      <Text class="text-4xl">📭</Text>
      <Text class="text-zinc-300 font-medium">{props.title}</Text>
      <If when={props.hint}>
        <Text class="text-sm text-zinc-500">{props.hint}</Text>
      </If>
    </View>
  );
}

export function ErrorText(props: { message: string }) {
  return <Text class="text-sm text-red-400">{props.message}</Text>;
}

export function timeAgo(ts: number) {
  const s = Math.floor((Date.now() - ts) / 1000);
  if (s < 60) return `${s}s ago`;
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}
