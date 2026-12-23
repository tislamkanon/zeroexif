// Alert bar. Edited in the CMS (Alert Bar), stored in Firestore doc site_config/alerts.
import { API_KEY } from "./blog-config.js";
const URL_ = "https://firestore.googleapis.com/v1/projects/zeroexif/databases/(default)/documents/site_config/alerts";
const CACHE = "zx-alerts", CLOSED = "zx-alerts-closed";
const OLD = { violet: "#6d28d9", blue: "#0b63c4", teal: "#0f766e", green: "#15803d", amber: "#fbbf24", red: "#b91c1c", black: "#171717" };
const FONTS = { site: "inherit", serif: "Georgia,'Times New Roman',serif", mono: "ui-monospace,Consolas,monospace", rounded: "ui-rounded,'SF Pro Rounded','Segoe UI',system-ui,sans-serif", condensed: "'Arial Narrow','Roboto Condensed',sans-serif" };
 const CSS_ = `.zx-notices{position:absolute;inset:0 0 auto;z-index:999}
.zx-n{display:flex;align-items:center;justify-content:center;flex-wrap:wrap;gap:.35rem .7rem;min-height:2.5rem;padding:.4rem 2.75rem;position:relative;font-size:.875rem;line-height:1.35;text-align:center;background:var(--c);color:var(--t)}
.zx-gradient{background:linear-gradient(100deg,var(--c),color-mix(in oklab,var(--c) 62%,#000))}
.zx-soft{background:color-mix(in oklab,var(--c) 15%,var(--background));color:var(--foreground);border-bottom:2px solid var(--c)}
.zx-i{width:1.35rem;height:1.35rem;flex:none;background:currentColor;mask:var(--i) center/contain no-repeat;-webkit-mask:var(--i) center/contain no-repeat}
.zx-n a{font-weight:700;color:inherit;padding:.2rem .8rem;border:1.5px solid transparent;border-radius:99px;text-decoration:none;cursor:pointer}
.zx-n a.zx-b-solid{background:var(--t);color:var(--c)}.zx-n.zx-soft a.zx-b-solid{background:var(--foreground);color:var(--background)}
.zx-n a.zx-b-outline{border-color:currentColor}
.zx-n a.zx-b-glass{background:color-mix(in srgb,currentColor 18%,transparent)}
.zx-n a.zx-b-square{border-color:currentColor;border-radius:4px}
.zx-n a.zx-b-link{text-decoration:underline;padding-inline:0}
.zx-x{position:absolute;right:.5rem;top:50%;translate:0 -50%;width:1.75rem;height:1.75rem;border:0;background:none;color:inherit;font-size:1.25rem;cursor:pointer}
.zx-text{display:flex;flex-direction:column;align-items:center}.zx-text .zx-timer{margin:.2rem .4rem;vertical-align:middle}.zx-title{font-size:1.15em}
.zx-timer{display:inline-flex;align-items:flex-end;gap:.3rem;margin-inline:.5rem}
.zx-unit{display:grid;justify-items:center;gap:2px}.zx-unit>span{display:flex;gap:3px}
.zx-unit small{font-size:.55rem;text-transform:uppercase;opacity:.75}
.zx-unit b{display:grid;place-items:center;width:calc(var(--bh) * .8);height:var(--bh);border-radius:6px;background:color-mix(in srgb,currentColor 14%,transparent);color:var(--d);font-size:var(--fs);font-variant-numeric:tabular-nums}
.zx-timer i{font-style:normal;font-weight:700;padding-bottom:.35rem;color:var(--d)}
.zx-ad{font-size:.7rem;border:1px solid;border-radius:4px;padding:0 .25rem}`;

// **bold**, *italic*, __underline__ built as elements, never as HTML
function rich(el, text) {
  for (const part of String(text).split(/(\*\*.+?\*\*|__.+?__|\*.+?\*)/)) {
    const m = part.match(/^(\*\*|__|\*)(.+)\1$/);
    if (!m) {
      part.split("{timer}").forEach((p, i) => { if (i) el.append(Object.assign(document.createElement("span"), { className: "zx-slot" })); el.append(p); });
      continue;
    }
    const node = document.createElement({ "**": "strong", __: "u", "*": "em" }[m[1]]);
    rich(node, m[2]);
    el.append(node);
  }
}

const read = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
const write = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* storage blocked */ } };
// Firestore REST values to plain JS
const val = (v) => v.arrayValue ? (v.arrayValue.values || []).map(val)
  : v.mapValue ? Object.fromEntries(Object.entries(v.mapValue.fields || {}).map(([k, x]) => [k, val(x)]))
  : v.integerValue !== undefined ? Number(v.integerValue) : Object.values(v)[0];

const box = document.createElement("div");
box.className = "zx-notices";
box.setAttribute("data-nosnippet", "");

// Ticks once a second, and removes the bar when time runs out
function timer(a) {
  const t = Object.assign(document.createElement("span"), { className: "zx-timer" });
  t.setAttribute("role", "timer");
  t.style.setProperty("--d", a.digit || "currentColor");
  t.style.setProperty("--bh", `${a.tBox || 30}px`);
  t.style.setProperty("--fs", `${a.tFont || 18}px`);
  t.style.fontFamily = FONTS[a.tFamily] || "inherit";
  const tick = () => {
    const left = Math.max(0, Math.floor(((a.until || a.end) - Date.now()) / 1000));
    const parts = [["Days", Math.floor(left / 86400)], ["Hours", Math.floor(left / 3600) % 24], ["Minutes", Math.floor(left / 60) % 60], ["Seconds", left % 60]];
    if (!parts[0][1]) parts.shift();
    t.innerHTML = parts.map(([l, v]) => `<span class="zx-unit"><small>${l}</small><span>${[...String(v).padStart(2, "0")].map((n) => `<b>${n}</b>`).join("")}</span></span>`).join('<i>:</i>');
    if (!left) { clearInterval(id); (a.until ? t : t.closest(".zx-n"))?.remove(); fit(); }
  };
  const id = setInterval(tick, 1000);
  tick();
  return t;
}

function bar(a) {
  const el = document.createElement("div");
  const fill = a.fill || { promo: "gradient", update: "soft", status: "solid" }[a.type];
  el.className = `zx-n zx-${fill}`;
  el.setAttribute("role", "region");
  el.setAttribute("aria-label", "Announcement");
  el.style.setProperty("--c", a.bg || OLD[a.color] || OLD.blue);
  el.style.setProperty("--t", a.fg || "#ffffff");
  el.style.fontFamily = FONTS[a.font] || "inherit";
  if (a.size) el.style.fontSize = `${a.size}px`;
  if (a.svg) {
    const icon = Object.assign(document.createElement("i"), { className: "zx-i" });
    icon.style.setProperty("--i", `url("data:image/svg+xml,${encodeURIComponent(a.svg)}")`);
    el.append(icon);
  }
  const text = document.createElement("span");
  text.className = "zx-text";
  if (a.title) text.append(Object.assign(document.createElement("strong"), { className: "zx-title", textContent: a.title }));
  const msg = document.createElement("span");
  rich(msg, a.message);
  text.append(msg);
  el.append(text);
  if (a.affiliate) el.append(Object.assign(document.createElement("span"), { className: "zx-ad", textContent: "Ad" }));
  const slot = msg.querySelector(".zx-slot");
  if (a.countdown && (a.until || a.end) > Date.now()) {
    const t = timer(a), pos = a.tPos || "right";
    if (pos === "inline" && slot) slot.replaceWith(t);
    else if (pos === "left") text.before(t);
    else if (pos === "middle") msg.before(t);
    else if (pos === "below") text.append(t);
    else el.append(t);
  }
  if (a.label && /^(https:\/\/|\/(?!\/))/i.test(a.url || "")) {
    const link = Object.assign(document.createElement("a"), { href: a.url, textContent: a.label, className: `zx-b-${a.btnStyle || "solid"}` });
    if (a.url.startsWith("https")) { link.target = "_blank"; link.rel = a.affiliate ? "sponsored nofollow noopener" : "noopener"; }
        if (a.btnColor) { link.style.background = link.style.borderColor = a.btnColor; link.style.color = "#fff"; }
    if (a.btnInk) link.style.color = a.btnInk;
    a.btnSide === "left" ? el.prepend(link) : el.append(link);
  }
  if (a.close ?? a.type !== "status") {
    const x = Object.assign(document.createElement("button"), { type: "button", className: "zx-x", textContent: "×" });
    x.setAttribute("aria-label", "Close");
    x.onclick = () => { write(CLOSED, [...read(CLOSED, []), `${a.id}:${a.rev}`].slice(-50)); el.remove(); fit(); };
    el.append(x);
  }
  return el;
}
// The navbar has about 60px free above the logo. Only push the page down beyond that.
function fit() { document.body.style.paddingTop = box.offsetHeight > 60 ? `${box.offsetHeight - 60}px` : ""; }

function render(items) {
  const now = Date.now(), closed = read(CLOSED, []);
  const live = items.filter((a) => a.on && !(a.close !== false && closed.includes(`${a.id}:${a.rev}`)) && (!a.start || a.start <= now) && (!a.end || a.end > now)).sort((a, b) => b.rev - a.rev);
  const show = [live.find((a) => a.type === "status"), live.find((a) => a.type !== "status")];
  box.replaceChildren(...show.filter(Boolean).map(bar));
  fit();
}

document.head.append(Object.assign(document.createElement("style"), { textContent: CSS_ }));
document.body.prepend(box);
addEventListener("resize", fit);
const cache = read(CACHE, null);
if (cache) render(cache.items);
if (API_KEY) {
  fetch(`${URL_}?key=${API_KEY}`, { cache: "no-store" })
    .then((r) => (r.ok ? r.json() : r.status === 404 ? {} : Promise.reject(r.status)))
    .then((d) => { const items = d.fields?.items ? val(d.fields.items) : []; write(CACHE, { items }); render(items); })
    .catch(() => {});
}