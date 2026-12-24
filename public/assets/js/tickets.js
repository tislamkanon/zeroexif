// "My tickets": the signed-in user's support tickets, with status and replies from the admin.
import { API_KEY } from "./blog-config.js";
const URL_ = "https://firestore.googleapis.com/v1/projects/zeroexif/databases/(default)/documents:runQuery";
const STATUS = { open: "Open", waiting: "Waiting for you", fixed: "Fixed", closed: "Closed" };
const CSS_ = `.tk{display:flex;flex-direction:column;gap:.6rem;max-height:60vh;overflow:auto;font-size:.875rem}
.tk details{border:1px solid color-mix(in srgb,currentColor 18%,transparent);border-radius:10px;padding:.7rem .8rem}
.tk summary{display:flex;gap:.6rem;align-items:center;cursor:pointer;list-style:none}.tk summary span{flex:1;font-weight:600}.tk small{display:block;font-weight:400;opacity:.65}
.tk em{font-style:normal;font-size:.72rem;font-weight:700;padding:.15rem .55rem;border-radius:99px;background:#2563eb22;color:#2563eb}
.tk em.waiting{background:#d9770622;color:#d97706}.tk em.fixed{background:#16a34a22;color:#16a34a}.tk em.closed{background:#8883;color:inherit}
.tk p{margin:.6rem 0 0;white-space:pre-wrap;overflow-wrap:anywhere}.tk p.reply{padding:.6rem .7rem;border-radius:8px;background:#16a34a18}`;
const DOT = `#auth-profile{position:relative}
body.zx-news #auth-profile::after,body.zx-news .tickets-item::after{content:"";width:.55rem;height:.55rem;border-radius:50%;background:#dc2626;flex:none}
body.zx-news #auth-profile::after{position:absolute;top:.3rem;right:.3rem;box-shadow:0 0 0 2px var(--background)}
body.zx-news .tickets-item::after{margin-left:auto}
.tk .new summary span::after{content:" • Updated";color:#dc2626;font-size:.72rem}`;

const el = (tag, text = "", cls = "") => Object.assign(document.createElement(tag), { textContent: text, className: cls });
const val = (v) => v.arrayValue ? (v.arrayValue.values || []).map(val) : v.mapValue ? obj(v.mapValue.fields) : v.integerValue !== undefined ? Number(v.integerValue) : Object.values(v)[0];
const obj = (f = {}) => Object.fromEntries(Object.entries(f).map(([k, v]) => [k, val(v)]));
const day = (t) => new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });

let uid = null, rows = null, watching = false, styled = false, last = 0;
let fresh = new Set();
// A ticket changed if its status or number of replies is different from what was last seen
const sig = (t) => `${t.status}:${(t.messages || []).filter((m) => m.type === "reply").length}`;
const readSeen = () => { try { return JSON.parse(localStorage.getItem(`zx-seen-tickets:${uid}`)) || {}; } catch { return {}; } };
const writeSeen = (v) => { try { localStorage.setItem(`zx-seen-tickets:${uid}`, JSON.stringify(v)); } catch { /* storage blocked */ } };

function style() {
  if (styled) return;
  styled = true;
  document.head.append(el("style", CSS_ + DOT));
}

async function refresh() {
  if (!uid) return;
  last = Date.now();
  const query = { from: [{ collectionId: "tickets" }], where: { fieldFilter: { field: { fieldPath: "uid" }, op: "EQUAL", value: { stringValue: uid } } } };
  const res = await fetch(`${URL_}?key=${API_KEY}`, { method: "POST", cache: "no-store", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ structuredQuery: query }) });
  if (!res.ok) throw new Error(res.status);
  rows = (await res.json()).filter((r) => r.document).map((r) => [r.document.name.split("/").pop(), obj(r.document.fields)]).sort((a, b) => b[1].createdAt - a[1].createdAt);
  const seen = readSeen();
  for (const [id, t] of rows) if (!seen[id] && sig(t) === "open:0") seen[id] = "open:0"; // just opened, nothing new yet
  writeSeen(seen);
  fresh = new Set(rows.filter(([id, t]) => seen[id] !== sig(t)).map(([id]) => id));
  document.body.classList.toggle("zx-news", fresh.size > 0);
  if (document.getElementById("tickets-dialog")?.open) show();
}

function show() {
  const list = document.querySelector("#tickets-dialog .tk");
  const opened = new Set([...list.querySelectorAll("details[open]")].map((d) => d.dataset.id));
  const updated = new Set([...fresh, ...[...list.querySelectorAll("details.new")].map((d) => d.dataset.id)]);
  if (!rows.length) list.textContent = "You have no tickets yet.";
  else list.replaceChildren(...rows.map(([id, t]) => {
    const box = card(id, t);
    box.dataset.id = id;
    box.open = opened.has(id);
    box.classList.toggle("new", updated.has(id));
    return box;
  }));
  // Viewing the list clears the dot
  writeSeen(Object.fromEntries(rows.map(([id, t]) => [id, sig(t)])));
  fresh.clear();
  document.body.classList.remove("zx-news");
}

// Checks while the tab is visible: every 45 seconds, or every 5 minutes for people with no tickets
export async function watchTickets() {
  if (watching) return;
  watching = true;
  style();
  const api = await import("/assets/auth/auth.js");
  const check = () => refresh().catch((e) => console.error(e));
  api.watch((u) => {
    if (u?.uid === uid) return;
    uid = u?.uid || null;
    rows = null;
    document.body.classList.remove("zx-news");
    if (uid) check();
  });
  const due = () => uid && !document.hidden && Date.now() - last >= (rows?.length === 0 ? 300e3 : 45e3);
  setInterval(() => due() && check(), 5000);
  document.addEventListener("visibilitychange", () => { if (uid && !document.hidden && Date.now() - last > 10e3) check(); });
}

function card(id, t) {
  const box = el("details"), head = el("summary"), name = el("span", t.subject);
  name.append(el("small", `#${id.slice(0, 6).toUpperCase()}, ${day(t.createdAt)}`));
  head.append(name, el("em", STATUS[t.status] || "Open", t.status));
  // Only what the user wrote and replies meant for them. Internal notes are not shown.
  box.append(head, el("p", (t.message || "").split("\n\nAccount:")[0]));
  for (const m of t.messages || []) if (m.type === "reply") box.append(el("p", `Support, ${day(m.at)}\n${m.text}`, "reply"));
  return box;
}

export async function openTickets() {
  style();
  let dlg = document.getElementById("tickets-dialog");
  if (!dlg) {
    dlg = el("dialog", "", "dialog");
    dlg.id = "tickets-dialog";
    const x = el("button", "×", "btn btn-ghost btn-icon-lg dialog-x");
    x.type = "button";
    x.setAttribute("aria-label", "Close");
    x.onclick = () => dlg.close();
    const link = el("a", "Open a new ticket", "btn btn-default");
    link.href = "/contact#support";
    link.onclick = () => dlg.close();
    dlg.append(el("h2", "My tickets", "type-fluid type-label w-600"), x, el("div", "", "tk"), link);
    document.body.append(dlg);
  }
  const list = dlg.querySelector(".tk");
  dlg.querySelector(".tk").replaceChildren("Loading…");
  if (!dlg.open) dlg.showModal();
  try {
    await watchTickets();
    for (let n = 0; !uid && n < 30; n++) await new Promise((r) => setTimeout(r, 100));
    if (!uid) return void (list.textContent = "Please sign in to see your tickets.");
    await refresh();
  } catch (err) {
    console.error(err);
    list.textContent = "Could not load your tickets. Please try again.";
  }
}