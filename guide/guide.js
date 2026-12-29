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
  const input = document.querySelector(`input[name="way"][value="${way}"]`);
  if (!input) return;
  input.checked = true;
  for (const part of document.querySelectorAll("[data-way]")) part.hidden = !part.dataset.way.split(" ").includes(way);
  document.querySelector("[data-way-name]").textContent = input.labels[0].querySelector("strong").textContent;
  kept.set("way", way);
}

/** An address can point to a choice, or to something that a choice has put away. */
function showTarget() {
  const target = document.getElementById(decodeURIComponent(location.hash.slice(1)));
  if (!target) return;
  if (target.name === "way") chooseWay(target.value);
  if (target.dataset.system) chooseSystem(target.dataset.system);
  const way = target.closest("[data-way]");
  if (way?.hidden) chooseWay(way.dataset.way.split(" ")[0]);
  target.scrollIntoView();
}

/** The bar at the top says which section is being read, and holds the search once the one above is out of sight. */
function followReading(bar) {
  const menu = bar.querySelector("details");
  const now = menu.querySelector("[data-now]");
  const links = [...menu.querySelectorAll('a[href^="#"]')];
  const sections = links.map((link) => document.getElementById(link.hash.slice(1)));
  const start = now.textContent;
  const follow = () => {
    const { top, bottom } = bar.getBoundingClientRect();
    bar.classList.toggle("stuck", top <= 0);
    const isAtEnd = innerHeight + scrollY >= root.scrollHeight - 2;
    // At the end of a page, a short section never gets up to the bar.
    const current = isAtEnd && scrollY > 0 ? sections.length - 1 : sections.findLastIndex((section) => section.getBoundingClientRect().top < bottom + 48);
    now.textContent = links[current]?.textContent ?? start;
    for (const [index, link] of links.entries()) index === current ? link.setAttribute("aria-current", "true") : link.removeAttribute("aria-current");
  };
  addEventListener("scroll", follow, { passive: true });
  addEventListener("resize", follow);
  follow();

  const close = () => (menu.open = false);
  menu.addEventListener("click", (event) => event.target.closest("a") && close());
  document.addEventListener("click", (event) => menu.contains(event.target) || close());
  menu.addEventListener("focusout", (event) => event.relatedTarget && !menu.contains(event.relatedTarget) && close());
  menu.addEventListener("keydown", (event) => {
    if (event.key !== "Escape" || !menu.open) return;
    close();
    menu.querySelector("summary").focus();
  });
}

document.addEventListener("DOMContentLoaded", () => {
  document.getElementById("theme").addEventListener("click", switchTheme);
  for (const button of document.querySelectorAll("[data-copy]")) button.addEventListener("click", () => copy(button));
  for (const button of document.querySelectorAll("[data-system]")) button.addEventListener("click", () => chooseSystem(button.dataset.system));
  if (document.querySelector("[data-system]")) chooseSystem(/Win/.test(navigator.platform) ? "windows" : "mac");

  const ways = document.getElementById("ways");
  if (ways) {
    for (const part of [ways, document.querySelector(".for")]) part.hidden = false;
    for (const input of ways.querySelectorAll("input")) input.addEventListener("change", () => chooseWay(input.value));
    const before = kept.get("way");
    chooseWay("caddy");
    if (before) chooseWay(before);
  }
  const bar = document.querySelector(".bar");
  if (bar) followReading(bar);
  addEventListener("hashchange", showTarget);
  showTarget();
});
