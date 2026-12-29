// The search over the whole guide, behind every button with `data-find`, the key / and Ctrl or Cmd with K.
import { excerptOf, prepare } from "./find.js";

const dialog = document.getElementById("finder");
const field = dialog.querySelector("input");
const often = dialog.querySelector(".often");
const results = dialog.querySelector(".results");
const said = dialog.querySelector("[role=status]");
let places;

/** Only whoever searches loads what can be found. */
const load = () =>
  (places ??= fetch("places.json")
    .then((answer) => (answer.ok ? answer.json() : Promise.reject(new Error(String(answer.status)))))
    .then(prepare)
    .catch((error) => {
      places = undefined;
      throw error;
    }));

function open() {
  if (dialog.open) return;
  for (const menu of document.querySelectorAll("details.here[open]")) menu.open = false;
  dialog.showModal();
  field.select();
  load().catch(() => {});
}

const make = (tag, className, ...children) => {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
};

function rowFor(place, typed) {
  const { file, id, day, title, path, text } = place;
  const chapter = dialog.querySelector(`[data-chapter="${day}"]`).textContent;
  const tag = make("span", "tag", chapter);
  tag.dataset.day = day;
  const excerpt = excerptOf(text, typed).map((piece) => (piece.isFound ? make("mark", "", piece.text) : piece.text));
  const link = make("a", "", make("span", "what", make("strong", "", title), path && make("small", "", path)), tag, make("span", "excerpt", ...excerpt));
  link.href = `${file}#${id}`;
  return make("li", "", link);
}

async function show() {
  const typed = field.value.trim();
  often.hidden = typed !== "";
  results.hidden = typed === "";
  if (!typed) {
    said.textContent = "";
    results.replaceChildren();
    return;
  }
  try {
    const found = (await load())(typed);
    // Somebody may have typed on in the meantime.
    if (field.value.trim() !== typed) return;
    results.replaceChildren(...found.map((place) => rowFor(place, typed)));
    said.textContent = found.length ? "" : `Nothing in the guide has “${typed}” in it. Try another word for it.`;
  } catch {
    said.textContent = "The search could not be loaded. Is there a connection?";
  }
}

const linksInSight = () => [...dialog.querySelectorAll("li a")].filter((link) => link.offsetParent);

dialog.addEventListener("keydown", (event) => {
  if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
  const stops = [field, ...linksInSight()];
  const next = stops.indexOf(document.activeElement) + (event.key === "ArrowDown" ? 1 : -1);
  event.preventDefault();
  stops[(next + stops.length) % stops.length].focus();
});
field.addEventListener("input", show);
// Enter in the field opens the best one.
dialog.querySelector("form").addEventListener("submit", async (event) => {
  event.preventDefault();
  await show();
  if (field.value.trim()) linksInSight()[0]?.click();
});
dialog.addEventListener("click", (event) => {
  const { left, right, top, bottom } = dialog.getBoundingClientRect();
  const isBeside = event.target === dialog && (event.clientX < left || event.clientX > right || event.clientY < top || event.clientY > bottom);
  if (isBeside || event.target.closest("a, [data-close]")) dialog.close();
  // The address does not change for whoever goes to the same place again.
  if (event.target.closest("a")?.href === location.href) globalThis.showTarget();
});

for (const button of document.querySelectorAll("[data-find]")) {
  button.hidden = false;
  button.addEventListener("click", open);
}
addEventListener("keydown", (event) => {
  const isTyping = event.target.closest?.("input:not([type=radio]), textarea");
  const isSearch = (event.key === "/" && !isTyping) || (event.key?.toLowerCase() === "k" && (event.metaKey || event.ctrlKey));
  if (!isSearch) return;
  event.preventDefault();
  open();
});
