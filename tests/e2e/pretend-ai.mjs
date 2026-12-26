// Loaded into the built app by full-week.spec.ts, before anything else. What the app wants to ask the AI is answered
// here, in the app's own process, so that no test ever asks the real one. It only splits lines as simple as "2 EL Öl".

const HOST = "api.anthropic.com";
const UNITS = { g: "g", EL: "el", Dose: "dose", Dosen: "dose" };

function split({ index, text }) {
  const [, amount, word, rest] = /^(?:(\d+) )?(?:(g|EL|Dosen?) )?(.+)$/.exec(text);
  const quantity = amount ? { min: Number(amount), max: Number(amount) } : null;
  return { index, quantity, unit: UNITS[word] ?? null, foodName: rest, note: null, kind: quantity ? "food" : "to_taste" };
}

function answer(request) {
  const lines = JSON.parse(request.messages[0].content).map(split);
  return Response.json({
    id: "msg_test", type: "message", role: "assistant", model: request.model,
    content: [{ type: "text", text: JSON.stringify({ lines }), citations: null }],
    stop_reason: "end_turn", stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  });
}

const { fetch } = globalThis;
globalThis.fetch = async (input, init) => {
  const { host } = new URL(input instanceof Request ? input.url : input);
  return host === HOST ? answer(JSON.parse(init.body)) : fetch(input, init);
};
