// Blog index, search only. The post cards and page numbers are already in the HTML (written by
// scripts/generate-blog-html.mjs), so the page works and is crawlable without this file.
// This script adds search: it loads /blog/posts.json when the visitor searches, shows matching
// posts, and puts the original page back when the search is cleared.
// Everything is built with DOM methods and textContent, never innerHTML with post data.
import { counts, compact } from "./blog-views.js";

const PER_PAGE = 6;
const NS = "http://www.w3.org/2000/svg";
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const ICON = {
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="3.5" fill="currentColor" fill-opacity=".14"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  clock: '<circle cx="12" cy="12" r="8.75" fill="currentColor" fill-opacity=".14"/><path d="M12 7.5V12l3 1.8"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" fill="currentColor" fill-opacity=".14"/><circle cx="12" cy="12" r="2.8"/>',
};

const $ = (id) => document.getElementById(id);
const grid = $("grid"), pager = $("pager"), input = $("q"), clearBtn = $("q-clear"), note = $("result-note"), status = $("status");
const dateFmt = new Intl.DateTimeFormat("en-US", { year: "numeric", month: "short", day: "numeric", timeZone: "UTC" });

// the server-rendered page, kept so it can be restored when the search is cleared
const original = { grid: grid.innerHTML, pager: pager.innerHTML, pagerHidden: pager.hidden, statusHidden: status.hidden, statusText: status.textContent };

let posts = null;     // loaded on demand
let loading = null;
let live = new Map();
const state = readUrl();

function readUrl() {
  const u = new URLSearchParams(location.search);
  const page = parseInt(u.get("page"), 10);
  return { q: (u.get("q") || "").slice(0, 80), page: Number.isFinite(page) && page > 0 ? page : 1 };
}
function urlFor(page) {
  const u = new URLSearchParams();
  if (state.q) u.set("q", state.q);
  if (page > 1) u.set("page", String(page));
  const s = u.toString();
  return location.pathname + (s ? `?${s}` : "");
}
const fold = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

function el(tag, cls, text) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (text != null) e.textContent = text;
  return e;
}
function icon(d) {
  const s = document.createElementNS(NS, "svg");
  s.setAttribute("class", "mi");
  s.setAttribute("viewBox", "0 0 24 24");
  s.setAttribute("fill", "none");
  s.setAttribute("stroke", "currentColor");
  s.setAttribute("stroke-width", "1.75");
  s.setAttribute("stroke-linecap", "round");
  s.setAttribute("stroke-linejoin", "round");
  s.setAttribute("aria-hidden", "true");
  s.innerHTML = d; // constant markup from ICON above, never post data
  return s;
}
function item(d, ...children) {
  const span = el("span", "mi-item");
  span.append(icon(d), ...children);
  return span;
}

function card(p) {
  const li = el("li");
  const a = el("a", "post-card");
  a.href = `/blog/${p.slug}`;
  if (p.image) {
    const img = el("img", "post-card-img");
    img.src = p.image; img.alt = p.title; img.width = 1200; img.height = 630; img.loading = "lazy"; img.decoding = "async";
    a.append(img);
  }
  const body = el("div", "post-card-body");
  body.append(el("h2", "post-card-title", p.title));
  if (p.excerpt) body.append(el("p", "post-card-excerpt", p.excerpt));

  const time = el("time", null, dateFmt.format(new Date(p.date)));
  time.dateTime = new Date(p.date).toISOString();
  const views = el("span", null, compact(live.get(p.id) ?? p.views));
  views.dataset.views = p.id;
  const viewItem = item(ICON.eye, el("span", "sr-only", "Views: "), views);
  viewItem.title = "Views";
  const meta = el("p", "meta-line");
  meta.append(item(ICON.cal, time), item(ICON.clock, document.createTextNode(p.read.replace(/\s*read$/i, ""))), viewItem);
  body.append(meta);
  a.append(body);
  li.append(a);
  return li;
}

function filtered() {
  const terms = fold(state.q).split(/\s+/).filter(Boolean);
  return posts
    .filter((p) => terms.every((t) => p._h.includes(t)))
    .sort((a, b) => Number(b._t.includes(terms[0])) - Number(a._t.includes(terms[0])) || b.date - a.date);
}

function pagerLink(label, n, rel) {
  if (!n) { const s = el("span", "btn btn-outline-strong type-fluid type-button pager-off", label); s.setAttribute("aria-disabled", "true"); return s; }
  const a = el("a", "btn btn-outline-strong type-fluid type-button", label);
  a.href = urlFor(n); a.rel = rel; a.dataset.page = String(n);
  return a;
}
function renderPager(cur, total) {
  pager.replaceChildren();
  pager.hidden = total < 2;
  if (total < 2) return;
  const nums = [...new Set([1, total, cur - 1, cur, cur + 1].filter((n) => n >= 1 && n <= total))].sort((a, b) => a - b);
  const ul = el("ul", "pager-nums");
  let last = 0;
  for (const n of nums) {
    if (n - last > 1) { const gap = el("li", "pager-gap", "\u2026"); gap.setAttribute("aria-hidden", "true"); ul.append(gap); }
    const li = el("li"); const a = el("a", "pager-num type-fluid type-button", String(n));
    a.href = urlFor(n); a.dataset.page = String(n); a.setAttribute("aria-label", `Page ${n}`);
    if (n === cur) a.setAttribute("aria-current", "page");
    li.append(a); ul.append(li); last = n;
  }
  pager.append(pagerLink("Previous", cur > 1 ? cur - 1 : 0, "prev"), ul, pagerLink("Next", cur < total ? cur + 1 : 0, "next"));
}

function restore() {
  grid.innerHTML = original.grid;       // trusted markup that came from the server
  pager.innerHTML = original.pager;
  pager.hidden = original.pagerHidden;
  status.textContent = original.statusText;
  status.hidden = original.statusHidden;
  note.hidden = true;
  clearBtn.hidden = true;
}

function render() {
  if (!state.q) { restore(); return; }
  const list = filtered();
  const total = Math.max(1, Math.ceil(list.length / PER_PAGE));
  state.page = Math.min(Math.max(1, state.page), total);
  grid.replaceChildren(...list.slice((state.page - 1) * PER_PAGE, state.page * PER_PAGE).map(card));
  status.hidden = list.length > 0;
  if (!list.length) status.textContent = "No posts match your search. Try a different word.";
  note.hidden = false;
  note.textContent = `${list.length} ${list.length === 1 ? "result" : "results"} for \u201C${state.q}\u201D`;
  clearBtn.hidden = false;
  renderPager(state.page, total);
}

function load() {
  loading ||= fetch("/blog/posts.json", { cache: "no-cache" })
    .then((r) => { if (!r.ok) throw new Error(String(r.status)); return r.json(); })
    .then((data) => {
      posts = (Array.isArray(data) ? data : [])
        .filter((p) => p && typeof p.id === "string" && SLUG.test(String(p.slug)) && typeof p.title === "string")
        .map((p) => ({
          id: p.id, slug: p.slug, title: p.title, excerpt: String(p.excerpt || ""),
          image: /^(https?:\/\/|\/(?!\/))/i.test(String(p.image || "")) ? String(p.image) : "",
          date: Number(p.date) || 0, read: String(p.read || "1 min read"), views: Number(p.views) || 0,
          tags: Array.isArray(p.tags) ? p.tags.map(String) : [], text: String(p.text || ""),
        }))
        .sort((a, b) => b.date - a.date);
      for (const p of posts) { p._t = fold(p.title); p._h = fold([p.title, p.excerpt, p.tags.join(" "), p.text].join(" ")); }
      counts.then((m) => { live = m; });
    })
    .catch((e) => { loading = null; throw e; });
  return loading;
}
async function search() {
  if (!state.q) { render(); return; }
  try { await load(); render(); }
  catch { status.hidden = false; status.textContent = "Search is not available right now. You can still browse the pages below."; }
}

// events ---------------------------------------------------------------------
let timer;
input.addEventListener("focus", () => { load().catch(() => {}); }, { once: true });
input.addEventListener("input", () => {
  clearTimeout(timer);
  timer = setTimeout(() => {
    state.q = input.value.trim().slice(0, 80);
    state.page = 1;
    history.replaceState(null, "", urlFor(1));
    search();
  }, 150);
});
$("search-form").addEventListener("submit", (e) => e.preventDefault());
const clear = () => { input.value = ""; state.q = ""; state.page = 1; history.replaceState(null, "", urlFor(1)); render(); input.focus(); };
clearBtn.addEventListener("click", clear);
input.addEventListener("keydown", (e) => { if (e.key === "Escape" && input.value) { e.preventDefault(); clear(); } });
pager.addEventListener("click", (e) => {
  const a = e.target.closest("a[data-page]"); // only search-result pages; the real page links navigate normally
  if (!a || e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
  e.preventDefault();
  state.page = Number(a.dataset.page);
  history.pushState(null, "", urlFor(state.page));
  render();
  $("search-form").scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
});
addEventListener("popstate", () => { Object.assign(state, readUrl()); input.value = state.q; search(); });

// a shared link like /blog?q=exif opens straight into the search
input.value = state.q;
if (state.q) search();