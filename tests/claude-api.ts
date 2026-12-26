import { vi } from "vitest";

/** No real key: it only has the form of one. */
export const API_KEY = "sk-ant-test-not-a-real-key";

type Usage = Record<string, unknown>;
const USAGE: Usage = {
  input_tokens: 1000,
  output_tokens: 200,
  cache_creation_input_tokens: 0,
  cache_read_input_tokens: 0,
};

/** An answer of the Messages API. Like the real one, it can begin with a thinking block. */
export function answer(output: unknown, { stop = "end_turn", usage = {} }: { stop?: string; usage?: Usage } = {}) {
  const text = typeof output === "string" ? output : JSON.stringify(output);
  return Response.json({
    id: "msg_test",
    type: "message",
    role: "assistant",
    model: "claude-haiku-5-5",
    content: [
      { type: "thinking", thinking: "", signature: "test" },
      ...(output === undefined ? [] : [{ type: "text", text, citations: null }]),
    ],
    stop_reason: stop,
    stop_sequence: null,
    usage: { ...USAGE, ...usage },
  });
}

export const failure = (status: number, type: string, message = "Something about the request") =>
  Response.json({ type: "error", error: { type, message } }, { status, headers: { "request-id": "req_test" } });

/** Takes the place of the network, so that nothing is ever sent. Create the client after this. */
export function stubApi(respond: (body: any, init: RequestInit) => Response | Promise<Response>) {
  const api = vi.fn(async (_url: string | URL | Request, init: RequestInit = {}) =>
    respond(JSON.parse(String(init.body)), init),
  );
  vi.stubGlobal("fetch", api);
  return {
    count: () => api.mock.calls.length,
    /** What was sent last. */
    last() {
      const [url, init] = api.mock.lastCall!;
      return { url: String(url), headers: new Headers(init!.headers), body: JSON.parse(String(init!.body)), init: init! };
    },
  };
}
