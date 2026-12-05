import { signal, Text, View } from "nsh";
import { Input } from "nsh/base";
import { api } from "./api";
import { Btn, ErrorText, Field } from "./components";

export function Login(props: { onDone: () => void }) {
  const mode = signal<"login" | "register">("login");
  const username = signal("");
  const password = signal("");
  const error = signal("");
  const busy = signal(false);

  const submit = async () => {
    if (busy()) return;
    error.set("");
    busy.set(true);
    try {
      await api.login(username(), password(), mode());
      props.onDone();
    } catch (e: any) {
      error.set(e?.message ?? "Failed");
    } finally {
      busy.set(false);
    }
  };

  const inputStyle = {
    fontSize: 15,
    padding: 10,
    borderWidth: 1,
    borderColor: "#3f3f46",
    borderRadius: 8,
    backgroundColor: "#18181b",
    color: "#fafafa",
  } as const;

  return (
    <View class="flex-1 items-center justify-center bg-zinc-950 px-6">
      <View class="w-full max-w-sm gap-5">
        <View class="items-center gap-1">
          <Text class="text-3xl font-bold text-zinc-50">
            deploy<Text class="text-sky-500">-self</Text>
          </Text>
          <Text class="text-sm text-zinc-500">self-hosted apps, deployed via mise</Text>
        </View>

        <View class="flex-row rounded-lg bg-zinc-900 p-1">
          <View
            onPress={() => mode.set("login")}
            role="button"
            class={`flex-1 items-center rounded-md py-1.5 ${mode() === "login" ? "bg-zinc-700" : ""}`}
          >
            <Text class="text-sm text-zinc-200">Login</Text>
          </View>
          <View
            onPress={() => mode.set("register")}
            role="button"
            class={`flex-1 items-center rounded-md py-1.5 ${mode() === "register" ? "bg-zinc-700" : ""}`}
          >
            <Text class="text-sm text-zinc-200">Register</Text>
          </View>
        </View>

        <View class="gap-4 rounded-xl border border-zinc-800 bg-zinc-900 p-5">
          <Field label="Username">
            <Input
              value={username()}
              onChange={({ value }) => username.set(value)}
              placeholder="username"
              autoCapitalize="none"
              autoCorrect={false}
              style={inputStyle}
            />
          </Field>
          <Field label="Password">
            <Input
              value={password()}
              onChange={({ value }) => password.set(value)}
              onSubmit={submit}
              placeholder="password"
              masked
              autoComplete={mode() === "login" ? "current-password" : "new-password"}
              style={inputStyle}
            />
          </Field>
          <If when={error()}>
            <ErrorText message={error()} />
          </If>
          <Btn
            label={mode() === "login" ? "Login" : "Register"}
            kind="primary"
            onPress={submit}
            disabled={busy()}
          />
        </View>
      </View>
    </View>
  );
}
