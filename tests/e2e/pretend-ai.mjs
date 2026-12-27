import dal from "./translated-dal.json" with { type: "json" };

// Loaded into the built app by some tests, before anything else. What the app wants to ask the AI is answered here, in
// the app's own process, so that no test ever asks the real one. It only splits lines as simple as "2 EL Öl", and knows
// one recipe in other languages.

const HOST = "api.anthropic.com";
const UNITS = { g: "g", EL: "el", Dose: "dose", Dosen: "dose" };

function split({ index, text }) {
  const [, amount, word, rest] = /^(?:(\d+) )?(?:(g|EL|Dosen?) )?(.+)$/.exec(text);
  const quantity = amount ? { min: Number(amount), max: Number(amount) } : null;
  return { index, quantity, unit: UNITS[word] ?? null, foodName: rest, note: null, kind: quantity ? "food" : "to_taste" };
}

/** Like the real one, it takes a moment. */
const THINKING_MS = 1500;

/** Any other text gets the language behind it. */
function translate({ index, text }, languages) {
  return { index, ...Object.fromEntries(languages.map((language) => [language, dal[language]?.[text] ?? `${text} (${language})`])) };
}

async function read(request) {
  const asked = JSON.parse(request.messages[0].content);
  if (Array.isArray(asked)) return { lines: asked.map(split) };
  await new Promise((done) => setTimeout(done, THINKING_MS));
  const { properties } = request.output_config.format.schema.properties.texts.items;
  const languages = Object.keys(properties).filter((name) => name !== "index");
  return { texts: asked.texts.map((text) => translate(text, languages)) };
}

async function answer(request) {
  const output = await read(request);
  return Response.json({
    id: "msg_test", type: "message", role: "assistant", model: request.model,
    content: [{ type: "text", text: JSON.stringify(output), citations: null }],
    stop_reason: "end_turn", stop_sequence: null,
    usage: { input_tokens: 1000, output_tokens: 200, cache_creation_input_tokens: 0, cache_read_input_tokens: 0 },
  });
}

const { fetch } = globalThis;
globalThis.fetch = async (input, init) => {
  const { host } = new URL(input instanceof Request ? input.url : input);
  return host === HOST ? answer(JSON.parse(init.body)) : fetch(input, init);
};
