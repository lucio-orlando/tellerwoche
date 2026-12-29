/** What somebody has chosen stays for the next page and the next visit. Without storage, it counts for this page only. */
const kept = {
  get(name) {
    try {
      return localStorage.getItem(name);
    } catch {
      return null;
    }
  },
  set(name, value) {
    try {
      localStorage.setItem(name, value);
    } catch {
      // Then not.
    }
  },
};

// The guide is light, unless somebody has chosen dark here before. This comes before anything is drawn.
const root = document.documentElement;
if (kept.get("theme") === "dark") root.dataset.theme = "dark";

function switchTheme() {
  root.dataset.theme = root.dataset.theme === "dark" ? "light" : "dark";
  kept.set("theme", root.dataset.theme);
}

async function copy(button) {
  const text = [...button.parentElement.querySelectorAll("code")].find((code) => !code.closest("[hidden]")).textContent;
  let said = "Copied";
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    said = "Not possible here";
  }
  button.textContent = said;
  setTimeout(() => (button.textContent = "Copy"), 1800);
}

/** Mac and Linux, or Windows: everything that says it is for the other one goes away. */
function chooseSystem(system) {
  for (const button of document.querySelectorAll("[data-system]")) button.setAttribute("aria-pressed", String(button.dataset.system === system));
  for (const part of document.querySelectorAll("[data-for]")) part.hidden = part.dataset.for !== system;
}

/** How visitors reach the server: only the steps for this way stay. */
function chooseWay(way) {
  for (const part of document.querySelectorAll("[data-way]")) part.hidden = !part.dataset.way.split(" ").includes(way);
  document.querySelector(`input[name="way"][value="${way}"]`).checked = true;
}

/** Leaves only the settings in which the words stand, or those of a group that is called so. */
function search(field) {
  const wanted = field.value.trim().toLowerCase();
  const says = (element) => element.textContent.toLowerCase().includes(wanted);
  let found = 0;
  for (const group of document.querySelectorAll(".part")) {
    const rows = [...group.querySelectorAll(".setting")];
    const isWhole = says(group.querySelector("h2"));
    for (const row of rows) row.hidden = !isWhole && !says(row);
    group.hidden = rows.length ? rows.every((row) => row.hidden) : !says(group);
    if (!group.hidden) found++;
  }
  const none = document.getElementById("none");
  none.hidden = found > 0;
  none.querySelector("span").textContent = field.value.trim();
}

/** An address can point to something that a choice or a search has put away. */
function showTarget() {
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!target) return;
  const field = document.getElementById("search");
  if (field?.value && target.closest("[hidden]")) {
    field.value = "";
    search(field);
  }
  const way = target.closest("[data-way]") ?? target;
  if (way.dataset.way && way.hidden) chooseWay(way.dataset.way.split(" ")[0]);
  target.scrollIntoView();
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("theme").addEventListener("click", switchTheme);
  for (const button of document.querySelectorAll("[data-copy]")) button.addEventListener("click", () => copy(button));
  for (const button of document.querySelectorAll("[data-system]")) button.addEventListener("click", () => chooseSystem(button.dataset.system));
  if (document.querySelector("[data-system]")) chooseSystem(/Win/.test(navigator.platform) ? "windows" : "mac");

  const ways = document.getElementById("ways");
  if (ways) {
    ways.hidden = false;
    for (const input of ways.querySelectorAll("input")) input.addEventListener("change", () => chooseWay(input.value));
    chooseWay("caddy");
  }
  const field = document.getElementById("search");
  if (field) {
    field.closest("[hidden]").hidden = false;
    field.addEventListener("input", () => search(field));
  }
  addEventListener("hashchange", showTarget);
  showTarget();
});
