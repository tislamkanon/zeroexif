// Plans on the pricing page. Live values come from Firestore doc site_config/pricing.
import { API_KEY } from "./blog-config.js";
const URL_ = "https://firestore.googleapis.com/v1/projects/zeroexif/databases/(default)/documents/site_config/pricing";

// TEST ONLY: "Get" activates the plan for free. Set to false before launch.
const TEST_CHECKOUT = false;

// Firestore REST values to plain JS
const val = (v) => "arrayValue" in v ? (v.arrayValue.values || []).map(val)
  : "mapValue" in v ? obj(v.mapValue.fields) : "integerValue" in v ? Number(v.integerValue) : Object.values(v)[0];
const obj = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, val(v)]));

const el = (tag, text, cls) => Object.assign(document.createElement(tag), { textContent: text ?? "", className: cls || "" });
const money = (n) => "$" + (Number.isInteger(n) ? n : n.toFixed(2));
const today = () => new Date().toLocaleDateString("en-CA"); // YYYY-MM-DD, visitor's time
const onSale = (p) => p.sale > 0 && p.sale < p.price && (!p.start || p.start <= today()) && (!p.end || today() <= p.end);

async function testBuy(type, days, button) {
  if (localStorage.getItem("zx-auth") !== "1") return document.getElementById("auth-signup").click();
  button.disabled = true;
  try {
    const api = await import("/assets/auth/auth.js");
    let done = false;
    api.watch(async (user) => {
      if (!user || done) return;
      done = true;
      try {
        const until = Date.now() + days * 864e5;
        await api.activate(user.uid, type, until);
        localStorage.setItem("zx-plan", JSON.stringify({ until }));
        button.textContent = "Activated (test)";
      } catch (e) { console.error(e); button.textContent = "Could not activate"; }
    });
  } catch (e) { console.error(e); button.textContent = "Could not activate"; }
}

function toCode() {
  const input = document.getElementById("redeem-code");
  input.scrollIntoView({ behavior: "smooth", block: "center" });
  input.focus({ preventScroll: true });
}
// The buttons written in pricing.html, before saved prices load
document.querySelectorAll("button.buy").forEach((b) => (b.onclick = toCode));

function buyButton(plan, i, url) {
  const ok = /^https:\/\//.test(url || "");
  const live = ok || TEST_CHECKOUT;
  const buy = el(ok ? "a" : "button", `Get ${plan.name}`, "btn btn-default buy");
  if (ok) { buy.href = url; return buy; }
  buy.type = "button";
  const [type, days] = plan.id === "dash" ? ["pass", 2] : i ? ["annual", 365] : ["monthly", 30];
  // Until a checkout link is saved in the admin, the button opens the code box
  buy.onclick = live ? () => testBuy(type, days, buy) : toCode;
  return buy;
}

// Offer text with the style chosen in the admin
const FONTS = { serif: "Georgia, serif", mono: "ui-monospace, monospace", rounded: "'Trebuchet MS', sans-serif", bold: "Impact, sans-serif" };
function offerLine(p) {
  const ends = p.end ? ` (ends ${p.end.split("-").reverse().join("/")})` : "";
  const line = el("span", p.offer + ends, "offer");
  if (FONTS[p.font]) line.style.fontFamily = FONTS[p.font];
  if (p.size >= 12 && p.size <= 32) line.style.fontSize = `${p.size}px`;
  if (/^#[0-9a-f]{6}$/i.test(p.color || "")) line.style.color = p.color;
  return line;
}

function show(card, plan, i) {
  const p = plan.prices[i] || plan.prices[0];
  const line = el("p", "", "price");
  if (onSale(p)) line.append(el("s", money(p.price)));
  line.append(el("strong", money(onSale(p) ? p.sale : p.price)), " ", el("span", p.unit, "muted"));
  if (onSale(p) && p.offer) line.append(offerLine(p));
  card.querySelector(".prices").replaceChildren(line);
  if (plan.id !== "zero") card.querySelector(".buy").replaceWith(buyButton(plan, i, p.url));
}

function setup(card, plan) {
  show(card, plan, 0);
  const cycle = card.querySelector(".cycle");
  if (!cycle) return;
  cycle.hidden = plan.prices.length < 2;
  cycle.querySelectorAll("button").forEach((x, n) => x.setAttribute("aria-pressed", n === 0));
  cycle.onclick = (e) => {
    const b = e.target.closest("button");
    if (!b) return;
    cycle.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", x === b));
    show(card, plan, Number(b.dataset.cycle));
  };
}

// Works before anything is saved in the admin
const price = (value, unit) => ({ price: value, unit });
setup(document.querySelector('[data-plan="dash"]'), { id: "dash", name: "Dash", prices: [price(2.99, "for 48 hours")] });
setup(document.querySelector('[data-plan="pro"]'), { id: "pro", name: "Pro", prices: [price(5.99, "per month"), price(49, "per year")] });

function apply(plans) {
  for (const plan of plans) {
    const card = document.querySelector(`[data-plan="${CSS.escape(plan.id)}"]`);
    if (!card || !plan.prices?.length) continue;
    card.querySelector("h2").textContent = plan.name;
    card.querySelector(".tag").textContent = plan.tagline;
    card.querySelector("ul").replaceChildren(...(plan.features || []).map((f, n) => {
      const li = el("li", f);
      if (ICON_NAMES.includes(plan.icons?.[n])) li.dataset.icon = plan.icons[n]; // chosen in the admin
      return li;
    }));
    setup(card, plan);
  }
  decorate();
}

// The last saved prices are kept in this browser, so the page fills in at once
const CACHE = "zx-pricing";
const ready = () => document.documentElement.classList.remove("zx-wait");

async function load(shown) {
  const res = await fetch(`${URL_}?key=${API_KEY}`);
  if (!res.ok) return; // nothing saved yet
  const plans = obj((await res.json()).fields).plans || [];
  const fresh = JSON.stringify(plans);
  if (fresh === shown) return; // no change, so no redraw and no flicker
  apply(plans);
  try { localStorage.setItem(CACHE, fresh); } catch { /* storage blocked */ }
}

function start() {
  let shown = "";
  try {
    shown = localStorage.getItem(CACHE) || "";
    if (shown) apply(JSON.parse(shown));
  } catch { shown = ""; }
  decorate();
  if (shown) ready();
  load(shown).catch(console.error).finally(ready);
}
// Icons for features, the trust strip, plan names and the compare table.
// The admin pricing tab offers the same set: keep admin/js/pricing.js in step.
// Line icons drawn on a 24px grid. "report" is the PDF icon (Phosphor, MIT).
const LINES = {
  files: "M14 3H6v18h12V7zM14 3v4h4",
  stack: "M12 3 3 8l9 5 9-5zM3 13l9 5 9-5",
  size: "M4 7c0-5 16-5 16 0s-16 5-16 0v10c0 5 16 5 16 0V7",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6",
  check: "M4 12l5 5L20 6",
  cross: "M6 6l12 12M18 6 6 18",
  device: "M4 5h16v11H4zM2 20h20",
  lock: "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4",
  noads: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M6 6l12 12",
  star: "M12 3l2.6 5.6 6 .8-4.4 4.2 1.1 6L12 16.700 6.700 19.600l1.100-6L3.400 9.400l6-.8z",
  cancel: "M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18M9 9l6 6M15 9l-6 6",
  table: "M3 5h18v14H3zM3 10h18M9 5v14",
  bolt: "M13 2 4 14h7l-1 8 9-12h-7z",
  nocard: "M3 5h18v14H3zM3 10h18M7 15h3M4 3l16 18",
};
const PDF = '<path d="M224,152a8,8,0,0,1-8,8H192v16h16a8,8,0,0,1,0,16H192v16a8,8,0,0,1-16,0V152a8,8,0,0,1,8-8h32A8,8,0,0,1,224,152ZM92,172a28,28,0,0,1-28,28H56v8a8,8,0,0,1-16,0V152a8,8,0,0,1,8-8H64A28,28,0,0,1,92,172Zm-16,0a12,12,0,0,0-12-12H56v24h8A12,12,0,0,0,76,172Zm88,8a36,36,0,0,1-36,36H112a8,8,0,0,1-8-8V152a8,8,0,0,1,8-8h16A36,36,0,0,1,164,180Zm-16,0a20,20,0,0,0-20-20h-8v40h8A20,20,0,0,0,148,180ZM40,112V40A16,16,0,0,1,56,24h96a8,8,0,0,1,5.66,2.34l56,56A8,8,0,0,1,216,88v24a8,8,0,0,1-16,0V96H152a8,8,0,0,1-8-8V40H56v72a8,8,0,0,1-16,0ZM160,80h28.69L160,51.31Z"/>';
const ICON_NAMES = [...Object.keys(LINES), "report"];
const icon = (name) => {
  const s = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const pdf = name === "report";
  s.setAttribute("viewBox", pdf ? "0 0 256 256" : "0 0 24 24");
  s.setAttribute("aria-hidden", "true");
  s.setAttribute("class", pdf ? "ico ico-fill" : "ico");
  s.innerHTML = pdf ? PDF : `<path d="${LINES[name] || LINES.check}"/>`; // fixed markup from the lists above
  return s;
};
const pick = (t) => [[/payment|credit card/i, "nocard"], [/report/i, "report"], [/cancel/i, "cancel"], [/no ads/i, "noads"], [/tool/i, "star"], [/per batch.*MB|MB/i, "size"], [/batch/i, "stack"],
  [/unlimited/i, "bolt"], [/device|stay/i, "device"], [/hidden/i, "eye"], [/files/i, "files"]].find(([r]) => r.test(t))?.[1] || "check";

function decorate() {
  document.querySelectorAll(".plan li, .trust li").forEach((li) => {
    if (!li.querySelector("svg")) li.prepend(icon(li.dataset.icon || pick(li.textContent)));
  });
  const heads = { zero: "files", dash: "bolt", pro: "star" };
  document.querySelectorAll(".plan").forEach((c) => {
    const h = c.querySelector("h2");
    if (!h.querySelector("svg")) h.prepend(icon(heads[c.dataset.plan]));
  });
  document.querySelectorAll(".compare tr > th:first-child").forEach((th) => {
    if (th.textContent && !th.querySelector("svg")) th.prepend(icon(pick(th.textContent)));
  });
  document.querySelectorAll("h2[data-icon]").forEach((h) => { if (!h.querySelector("svg")) h.prepend(icon(h.dataset.icon)); });
  document.querySelectorAll(".compare td").forEach((td) => {
    const t = td.textContent;
    const mark = t === "Yes" ? "check" : /^(No|Never|None)$/.test(t) ? "cross" : "";
    if (!mark || td.querySelector("svg")) return;
    td.prepend(icon(mark));
    td.classList.add(t === "No" ? "off" : "on");
  });
}
start();