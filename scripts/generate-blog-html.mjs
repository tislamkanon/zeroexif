// Reads published posts from Firestore and writes the static POST pages to public/blog.
// public/blog-index.html stays a hand-edited page. The generator only refreshes the marked regions
// inside it (post cards, page numbers, post count) so Google receives real HTML, not an empty
// "Loading posts" shell. Pages 2, 3, ... are written to public/blog/page/N.html from the same file.
//
//   node scripts/generate-blog-html.mjs             generate (only new or changed posts are rewritten)
//   node scripts/generate-blog-html.mjs --submit    run AFTER deploy: sends the sitemap to Search Console
//                                                   (and changed URLs to IndexNow if INDEXNOW_KEY is set)
//   node scripts/generate-blog-html.mjs --verify https://your-site-or-preview-url
//                                                   fetches the live pages as a crawler would (plain HTML, no
//                                                   JavaScript) and reports anything Google could not see
//   add --allow-empty to publish an empty blog on purpose
//
// Needs: npm i -D firebase-admin sanitize-html google-auth-library
// Credentials: serviceAccountKey.json in the project root, or the FIREBASE_SERVICE_ACCOUNT env var (JSON text).
import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";
import { localImages } from "./blog-images.mjs";

const SITE = "https://zeroexif.com";
const GSC_SITE = process.env.GSC_SITE || "sc-domain:zeroexif.com"; // or "https://zeroexif.com/" for a URL-prefix property
const INDEXNOW_KEY = process.env.INDEXNOW_KEY || "";               // optional, Bing and others (not Google)
const OUT = "public/blog";
const MANIFEST = "scripts/blog-manifest.json"; // commit this file: it remembers each post's slug and hash
const PENDING = ".blog-pending.json";          // gitignore this file: what still has to be submitted
const SKIP_PAGES = new Set(["404", "blog-index"]); // public/*.html files that must not be in the sitemap
const DEFAULT_IMAGE = existsSync("public/assets/images/og-default.png") ? "/assets/images/og-default.png" : "";
const PER_PAGE = 6;                            // posts per blog index page, newest first
const INDEX_FILE = "public/blog-index.html";   // served at /blog (see the firebase.json rewrite)
const PAGES_DIR = "public/blog/page";          // pages 2, 3, ... served at /blog/page/N
const SLUG_OK = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

// ---- helpers -------------------------------------------------------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ms = (t) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : Number(t) || Date.parse(t) || 0);
const slugify = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const iso = (t) => new Date(ms(t)).toISOString();
const fmt = (t, o) => new Date(ms(t)).toLocaleDateString("en-US", { ...o, timeZone: "UTC" });
const date = (t) => fmt(t, { year: "numeric", month: "long", day: "numeric" });
const dateShort = (t) => fmt(t, { year: "numeric", month: "short", day: "numeric" });
const abs = (u) => new URL(u, SITE).href;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, "")}</script>`;
const sha = (s) => createHash("sha256").update(typeof s === "string" ? s : JSON.stringify(s)).digest("hex").slice(0, 16);
const trunc = (s, n = 160) => { s = String(s ?? "").replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "\u2026"; };
// Only http(s) and site-relative URLs may reach an attribute (blocks javascript: and data: URLs)
const safeUrl = (u) => { u = String(u ?? "").trim(); return /^(https?:\/\/|\/(?!\/))/i.test(u) ? u : ""; };

async function readJson(path, fallback) {
  try { return JSON.parse(await readFile(path, "utf8")); } catch { return fallback; }
}
// Writes only when the content differs. Returns true if the file changed.
async function writeIfChanged(path, content) {
  if (existsSync(path) && (await readFile(path, "utf8")) === content) return false;
  await writeFile(path, content);
  return true;
}
async function serviceAccount() {
  if (process.env.FIREBASE_SERVICE_ACCOUNT) return JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT);
  return JSON.parse(await readFile("serviceAccountKey.json", "utf8"));
}

// ---- submit mode: run after the new files are live -------------------------
if (process.argv.includes("--submit")) {
  const pending = await readJson(PENDING, null);
  if (!pending) { console.log("Nothing to submit."); process.exit(0); }
  let ok = true;

  // Google Search Console: sitemap submit. The service account must be an Owner of the property.
  try {
    const { JWT } = await import("google-auth-library");
    const k = await serviceAccount();
    const jwt = new JWT({ email: k.client_email, key: k.private_key, scopes: ["https://www.googleapis.com/auth/webmasters"] });
    const { token } = await jwt.getAccessToken();
    const res = await fetch(
      `https://www.googleapis.com/webmasters/v3/sites/${encodeURIComponent(GSC_SITE)}/sitemaps/${encodeURIComponent(SITE + "/sitemap.xml")}`,
      { method: "PUT", headers: { Authorization: `Bearer ${token}` } },
    );
    if (res.ok) console.log("Search Console: sitemap submitted");
    else { ok = false; console.error(`Search Console: ${res.status} ${await res.text()}`); }
  } catch (e) { ok = false; console.error("Search Console failed:", e.message); }

  // IndexNow (Bing, Yandex and others). Google does not use it.
  if (INDEXNOW_KEY && pending.urls.length) {
    try {
      const res = await fetch("https://api.indexnow.org/indexnow", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ host: new URL(SITE).host, key: INDEXNOW_KEY, keyLocation: `${SITE}/${INDEXNOW_KEY}.txt`, urlList: pending.urls.slice(0, 10000) }),
      });
      if (res.ok) console.log(`IndexNow: ${pending.urls.length} URL(s) sent`);
      else { ok = false; console.error(`IndexNow: ${res.status}`); }
    } catch (e) { ok = false; console.error("IndexNow failed:", e.message); }
  }

  if (ok) await unlink(PENDING); // on failure the list stays, so the next run retries
  else process.exitCode = 1;
  process.exit(process.exitCode || 0);
}

// ---- verify mode: look at the live site the way a crawler does ---------------
const verifyAt = process.argv.indexOf("--verify");
if (verifyAt > -1) {
  const base = (process.argv[verifyAt + 1] || SITE).replace(/\/+$/, "");
  const list = await readJson(`${OUT}/posts.json`, null);
  if (!list) { console.error(`${OUT}/posts.json not found. Run the generator first.`); process.exit(1); }
  const get = (path) => fetch(base + path, { redirect: "follow" });
  // Firebase preview channels (name--channel-hash.web.app) send "X-Robots-Tag: noindex" on purpose, so that is only
  // a note there. On a real domain it is a problem, and a noindex meta tag is a problem anywhere.
  const isPreview = /^[^.]+--[^.]+\.web\.app$/i.test(new URL(base).hostname);
  const robotsCheck = (res, html, problems, notes) => {
    if (/<meta[^>]+name="robots"[^>]+noindex/i.test(html)) problems.push("noindex meta tag in the page");
    if (/noindex/i.test(res.headers.get("x-robots-tag") || "")) (isPreview ? notes : problems).push(isPreview ? "preview channel sends noindex, normal for previews" : "server sends an X-Robots-Tag noindex header");
  };
  const stripTags = (h) => h.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>|<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  let failed = 0, warned = 0;
  const report = (path, problems, notes) => {
    if (problems.length) failed++;
    if (notes.some((n) => n.startsWith("only"))) warned++;
    console.log(`${problems.length ? "FAIL" : "ok  "} ${path}${problems.length ? "  " + problems.join("; ") : ""}${notes.length ? "  (" + notes.join("; ") + ")" : ""}`);
  };

  const robots = await get("/robots.txt").then((r) => (r.ok ? r.text() : "")).catch(() => "");
  if (/^\s*disallow:\s*\/\s*$/im.test(robots)) { failed++; console.log("FAIL /robots.txt  blocks the whole site (Disallow: /)"); }

  const pages = [["/blog", Math.min(PER_PAGE, list.length)]];
  if (list.length > PER_PAGE) pages.push(["/blog/page/2", Math.min(PER_PAGE, list.length - PER_PAGE)]);
  for (const [path, expectCards] of pages) {
    const problems = [];
    try {
      const res = await get(path);
      const html = await res.text();
      const cards = (html.match(/class="post-card"/g) || []).length;
      if (!res.ok) problems.push(`HTTP ${res.status}`);
      if (cards !== expectCards) problems.push(`${cards} post cards in the HTML, expected ${expectCards}`);
      if (/Loading posts/.test(html)) problems.push('still shows "Loading posts"');
      const notes = [`${cards} cards`];
      robotsCheck(res, html, problems, notes);
      if ((html.match(/<h1[ >]/g) || []).length !== 1) problems.push("needs exactly one h1");
      if (!/<link rel="canonical"/.test(html)) problems.push("no canonical");
      report(path, problems, notes);
    } catch (e) { report(path, [`could not load: ${e.message}`], []); }
  }
  for (const p of list) {
    const path = `/blog/${p.slug}`, problems = [], notes = [];
    try {
      const res = await get(path);
      const html = await res.text();
      const body = (html.match(/<div class="post-body">([\s\S]*?)<\/div>\s*(?:<ul class="tag-list">|<div class="post-share">)/) || [])[1] || "";
      const words = stripTags(body).split(" ").filter(Boolean).length;
      if (!res.ok) problems.push(`HTTP ${res.status}`);
      if (!words) problems.push("no article text in the HTML");
      robotsCheck(res, html, problems, notes);
      if ((html.match(/<h1[ >]/g) || []).length !== 1) problems.push("needs exactly one h1");
      if (!/<link rel="canonical"/.test(html)) problems.push("no canonical");
      if (!/application\/ld\+json/.test(html)) problems.push("no structured data");
      if (words && words < 300) notes.push(`only ${words} words, AdSense prefers substantial articles`);
      else notes.push(`${words} words`);
      report(path, problems, notes);
    } catch (e) { report(path, [`could not load: ${e.message}`], []); }
  }
  console.log(`\n${failed ? `${failed} problem(s) found.` : "Everything a crawler needs is in the HTML."}${warned ? ` ${warned} page(s) with notes.` : ""}`);
  process.exit(failed ? 1 : 0);
}

const sanitizeHtml = (await import("sanitize-html")).default;

// ---- load published posts --------------------------------------------------
let docs;
let readUpload = async () => null; // editor uploads, read from Firestore
if (process.env.BLOG_FIXTURE) {
  docs = await readJson(process.env.BLOG_FIXTURE, []); // offline testing: a JSON array of posts
} else {
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(await serviceAccount()) });
  const snap = await getFirestore().collection("blog_posts").where("published", "==", true).get();
  docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  readUpload = async (id) => (await getFirestore().collection("blog_images").doc(id).get()).data()?.data;
}

const manifest = await readJson(MANIFEST, {}); // { [postId]: { slug, hash, rel, tpl, modified } }
const now = Date.now();
const posts = docs
  .filter((p) => p.title && ms(p.publish_date) <= now) // future-dated posts wait until a later run
  .sort((a, b) => ms(b.publish_date) - ms(a.publish_date) || String(a.id).localeCompare(String(b.id)));

// Safety: never wipe the blog because of an empty read
if (posts.length === 0 && Object.keys(manifest).length && !process.argv.includes("--allow-empty")) {
  console.error("No published posts found, but the blog had posts before. Nothing was changed. Use --allow-empty if this is intended.");
  process.exit(1);
}

// Slugs stay stable: once a post has a URL, a later title change never moves it.
// A slug is also used as a file name, so anything that is not a-z, 0-9 and dashes is rejected.
const used = new Set(["index", "posts", "feed"]);
for (const p of posts) if (SLUG_OK.test(manifest[p.id]?.slug || "")) { p.slug = manifest[p.id].slug; used.add(p.slug); }
for (const p of posts) {
  if (p.slug && manifest[p.id]?.slug === p.slug && SLUG_OK.test(p.slug)) continue;
  let s = slugify(p.slug || p.title) || slugify(p.id) || "post";
  while (used.has(s)) s += "-2";
  used.add(s);
  p.slug = s;
}

// Every image is saved into the site before any page is built
const images = await localImages(posts, readUpload);

// src, sizes and a blurred preview behind the image, so no empty box shows while it loads
function imgAttrs(src, sizes) {
  const i = images.get(src);
  if (!i) return `src="${esc(src)}"`;
  return `src="${src}" srcset="${i.small} 600w, ${src} ${i.width}w" sizes="${sizes}" style="background:url(${i.blur}) center/cover no-repeat"`;
}
const CARD_SIZES = "(max-width: 700px) 100vw, 400px";
const HERO_SIZES = "(max-width: 800px) 100vw, 760px";
const bodyImages = (html) => html.replace(/<img ([^>]*?)src="([^"]+)"([^>]*?)\s*\/?>/g, (m, a, src, b) => {
  const i = images.get(src);
  if (!i) return m;
  const rest = `${a}${b}`.replace(/\s(?:width|height)="[^"]*"/g, "");
  return `<img ${imgAttrs(src, HERO_SIZES)} width="${i.width}" height="${i.height}" ${rest.trim()}>`;
});

// ---- page building blocks --------------------------------------------------
// The header, side nav, bottom nav and scripts are copied from public/how-it-works.html
// so every blog page looks and behaves like the rest of the site.
const svg = (d, cls = "mi", sw = 2) => `<svg${cls ? ` class="${cls}"` : ""} viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${sw}" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
// Brand logos (Bootstrap Icons, MIT). One colour, so they follow the theme.
const brand = (d) => `<svg class="post-share-ico" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true"><path d="${d}"/></svg>`;
const BRAND = {
  x: "M12.6.75h2.454l-5.36 6.142L16 15.25h-4.937l-3.867-5.07-4.425 5.07H.316l5.733-6.57L0 .75h5.063l3.495 4.633L12.601.75Zm-.86 13.028h1.36L4.323 2.145H2.865z",
  linkedin: "M0 1.146C0 .513.526 0 1.175 0h13.65C15.474 0 16 .513 16 1.146v13.708c0 .633-.526 1.146-1.175 1.146H1.175C.526 16 0 15.487 0 14.854zm4.943 12.248V6.169H2.542v7.225zm-1.2-8.212c.837 0 1.358-.554 1.358-1.248-.015-.709-.52-1.248-1.342-1.248S2.4 3.226 2.4 3.934c0 .694.521 1.248 1.327 1.248zm4.908 8.212V9.359c0-.216.016-.432.08-.586.173-.431.568-.878 1.232-.878.869 0 1.216.662 1.216 1.634v3.865h2.401V9.25c0-2.22-1.184-3.252-2.764-3.252-1.274 0-1.845.7-2.165 1.193v.025h-.016l.016-.025V6.169h-2.4c.03.678 0 7.225 0 7.225z",
  facebook: "M16 8.049c0-4.446-3.582-8.05-8-8.05C3.58 0-.002 3.603-.002 8.05c0 4.017 2.926 7.347 6.75 7.951v-5.625h-2.03V8.05H6.75V6.275c0-2.017 1.195-3.131 3.022-3.131.876 0 1.791.157 1.791.157v1.98h-1.009c-.993 0-1.303.621-1.303 1.258v1.51h2.218l-.354 2.326H9.25V16c3.824-.604 6.75-3.934 6.75-7.951",
};
const ICON = {
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
  user: '<path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>',
  up: '<path d="m5 12 7-7 7 7"/><path d="M12 19V5"/>',
  // duotone set for the meta line: soft fill plus a clean outline
  cal: '<rect x="3.5" y="5" width="17" height="15.5" rx="3.5" fill="currentColor" fill-opacity=".14"/><path d="M8 3v4M16 3v4M3.5 10h17"/>',
  clock: '<circle cx="12" cy="12" r="8.75" fill="currentColor" fill-opacity=".14"/><path d="M12 7.5V12l3 1.8"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" fill="currentColor" fill-opacity=".14"/><circle cx="12" cy="12" r="2.8"/>',
};
const HEADER = `<header class="site-header">
        <nav class="nav" aria-label="Main">
          <a href="/" class="brand type-fluid type-h1" aria-label="ZeroExif home">
            <span class="logo" aria-hidden="true"></span>
          </a>
          <div class="nav-actions">
            <button id="theme-toggle" class="btn btn-ghost btn-icon-lg theme-btn" type="button" aria-label="Toggle theme" data-tip="Toggle theme">
              ${svg(ICON.moon, "icon-moon")}
              ${svg(ICON.sun, "icon-sun")}
              <span class="sr-only">Toggle theme</span>
            </button>
            <div class="auth-out">
            <button id="auth-signin" type="button" class="btn btn-link type-fluid type-button">Sign in</button>
            <button id="auth-signup" type="button" class="btn btn-default type-fluid type-button">Sign up</button>
          </div>
          <div class="auth-in">
            <button id="auth-profile" type="button" class="btn btn-ghost btn-icon-lg" aria-label="Account menu" aria-haspopup="menu" aria-expanded="false">
              ${svg(ICON.user, "")}
            </button>
          </div>
          </div>
        </nav>
      </header>`;
const navLinks = () => [["/how-it-works", "How it works"], ["/about", "About"], ["/blog", "Blog"], ["/pricing", "Pricing"], ["/contact", "Contact"], ["/terms", "Terms"], ["/refund", "Refund Policy"], ["/privacy", "Privacy"]]
  .map(([h, t]) => `<a href="${h}" class="type-fluid type-sidenav">${t}</a>`).join("\n            ");
const chrome = () => `<footer class="site-footer">
        <div class="footer-inner">
          <p class="type-fluid type-footer muted">A healthier habit for sharing online.</p>
        </div>
      </footer>

      <aside class="sidenav-d">
        <div class="sidenav-d-inner">
          <button id="to-top" type="button" class="btn btn-icon btn-top" aria-label="Scroll to top">
            ${svg(ICON.up, "")}
          </button>
          <nav class="sidenav-links" aria-label="Secondary">
            ${navLinks()}
            <div class="copyright">
              <span class="type-fluid type-legal muted">&copy; <span data-year></span></span>
              <span class="type-fluid type-legal muted pt-sm">ZeroExif. All rights reserved.</span>
            </div>
          </nav>
        </div>
      </aside>

      <div class="sidenav-m">
        <div class="copyright">
          <span class="type-fluid type-legal muted">&copy;<span data-year></span></span>
          <span class="type-fluid type-legal muted">ZeroExif. All rights reserved.</span>
        </div>
        <div class="sidenav-m-links">
          ${navLinks()}
        </div>
      </div>`;
const PAGE_JS = `<script>
    (function () {
      var root = document.documentElement;
      var dark = matchMedia("(prefers-color-scheme: dark)");
      var isDark = function () { return root.dataset.theme ? root.dataset.theme === "dark" : dark.matches; };
      document.querySelectorAll("[data-year]").forEach(function (el) { el.textContent = new Date().getFullYear(); });
      document.getElementById("theme-toggle").addEventListener("click", function () {
        var next = isDark() ? "light" : "dark";
        var override = ((next === "dark") === dark.matches) ? null : next;
        try { if (override) localStorage.setItem("theme", override); else localStorage.removeItem("theme"); } catch (e) {}
        if (override) root.dataset.theme = override; else delete root.dataset.theme;
      });
      document.getElementById("to-top").addEventListener("click", function () { window.scrollTo({ top: 0, behavior: "smooth" }); });
    })();
  </script>`;

// Editor HTML goes through an allowlist sanitizer (anything not listed is dropped), then the h2
// headings get ids for the table of contents.
function prepare(html, title) {
  const clean = sanitizeHtml(String(html || ""), {
    allowedTags: ["h2", "h3", "h4", "p", "br", "hr", "ul", "ol", "li", "blockquote", "pre", "code", "strong", "b", "em", "i", "u", "s", "sub", "sup", "a", "img", "figure", "figcaption", "table", "thead", "tbody", "tr", "th", "td", "iframe", "div", "span"],
    allowedAttributes: {
      a: ["href", "title", "target", "rel"],
      img: ["src", "alt", "title", "width", "height", "loading", "decoding"],
      iframe: ["src", "title", "width", "height", "allowfullscreen", "allow", "loading"],
      th: ["colspan", "rowspan"], td: ["colspan", "rowspan"],
      div: ["class"], pre: ["class"], code: ["class"],
    },
    allowedClasses: { div: ["youtube-embed"], pre: ["language-*"], code: ["language-*"] },
    allowedSchemes: ["http", "https", "mailto"],
    allowedSchemesByTag: { img: ["http", "https"] },
    allowProtocolRelative: false,
    allowedIframeHostnames: ["www.youtube-nocookie.com", "www.youtube.com"],
    transformTags: {
      h1: "h2", // one h1 per page
      a: (tag, attribs) => {
        const href = attribs.href || "";
        const external = /^https?:\/\//i.test(href) && !/^https?:\/\/(www\.)?zeroexif\.com(\/|$)/i.test(href);
        const out = { ...attribs };
        if (external || out.target === "_blank") { out.target = "_blank"; out.rel = "noopener noreferrer"; } else { delete out.target; delete out.rel; }
        return { tagName: "a", attribs: out };
      },
      img: (tag, attribs) => ({ tagName: "img", attribs: { ...attribs, loading: "lazy", decoding: "async", alt: attribs.alt && attribs.alt.trim() && attribs.alt !== "Image" ? attribs.alt : title } }),
    },
  });
  const toc = [];
  const ids = new Set();
  const out = clean.replace(/<h2>([\s\S]*?)<\/h2>/g, (m, inner) => {
    const text = inner.replace(/<[^>]+>/g, "").replace(/&nbsp;|&#160;/g, " ").trim();
    if (!text) return "";
    let id = slugify(text) || "section";
    while (ids.has(id)) id += "-2";
    ids.add(id);
    toc.push({ id, text });
    return `<h2 id="${id}">${inner}</h2>`;
  });
  return { out, toc };
}
const plainText = (html) => sanitizeHtml(String(html || "").replace(/<\/(p|h[1-6]|li|div|tr|td|th|blockquote|pre)>|<br\s*\/?>/gi, " "), { allowedTags: [], allowedAttributes: {} })
  .replace(/&nbsp;|&#160;/g, " ").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&").replace(/\s+/g, " ").trim();

function page({ title, description, path, image, imageAlt, body, schema = [], type = "website", extra = "" }) {
  const url = SITE + path;
  const img = image || DEFAULT_IMAGE;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <link rel="icon" type="image/svg+xml" href="/assets/images/zeroexif-icon.svg">
  <meta name="description" content="${esc(description)}">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#FFFBF2" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <link rel="canonical" href="${url}">
  <link rel="alternate" type="application/rss+xml" title="ZeroExif Blog" href="/blog/feed.xml">
  ${extra}
  <meta property="og:type" content="${type}">
  <meta property="og:site_name" content="ZeroExif">
  <meta property="og:locale" content="en_US">
  <meta property="og:title" content="${esc(title)}">
  <meta property="og:description" content="${esc(description)}">
  <meta property="og:url" content="${url}">
  <meta name="twitter:card" content="${img ? "summary_large_image" : "summary"}">
  <meta name="twitter:title" content="${esc(title)}">
  <meta name="twitter:description" content="${esc(description)}">
  ${img ? `<meta property="og:image" content="${esc(abs(img))}">\n  <meta property="og:image:alt" content="${esc(imageAlt || title)}">\n  <meta name="twitter:image" content="${esc(abs(img))}">` : ""}

    <script>
      (function () {
        try {
          var t = localStorage.getItem("theme");
          if (t === "light" || t === "dark") document.documentElement.dataset.theme = t;
          if (localStorage.getItem("zx-auth") === "1") document.documentElement.dataset.auth = "1";
        } catch (e) {}
      })();
    </script>

  <link rel="preload" href="/assets/fonts/nunito-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>

  <link rel="stylesheet" href="/assets/css/styles.css">
  <link rel="stylesheet" href="/assets/css/blog.css">
  <link rel="stylesheet" href="/assets/css/auth.css">
  ${schema.map(ld).join("\n  ")}
</head>
<body>
  <div class="shell">
    <div class="container">

      <!-- NAVBAR -->
      ${HEADER}

      <!-- MAIN -->
      <main>
        ${body}
      </main>

      <!-- FOOTER, SIDE NAV, BOTTOM NAV -->
      ${chrome()}

    </div>
  </div>

  ${PAGE_JS}
  <script type="module" src="/assets/js/auth-ui.js"></script>
  <script type="module" src="/assets/js/blog-views.js"></script>
  <script type="module" src="/assets/js/alerts.js"></script>
</body>
</html>
`;
}

const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k" : String(n));
// Date, reading time and views, each with an icon. `short` keeps it on one line inside cards.
// The view number is the build-time value; /assets/js/blog-views.js swaps in the live count.
const meta = (p, short = false) => `<span class="mi-item">${svg(ICON.cal, "mi", 1.75)}<time datetime="${iso(p.publish_date)}">${short ? dateShort(p.publish_date) : date(p.publish_date)}</time></span><span class="mi-item">${svg(ICON.clock, "mi", 1.75)}${esc(short ? String(p.read_time || "1 min read").replace(/\s*read$/i, "") : p.read_time || "1 min read")}</span><span class="mi-item" title="Views">${svg(ICON.eye, "mi", 1.75)}<span class="sr-only">Views: </span><span data-views="${esc(p.id)}">${compact(Number(p.views) || 0)}</span></span>`;
const picture = (p, hero) => {
  const src = safeUrl(p.featured_image);
  return src ? `<img class="${hero ? "post-hero" : "post-card-img"}" ${imgAttrs(src, hero ? HERO_SIZES : CARD_SIZES)} width="1200" height="630" alt="${esc(p.title)}" ${hero ? 'loading="eager" fetchpriority="high"' : 'loading="lazy" decoding="async"'}>` : "";
};
const card = (p) => `<li><a class="post-card" href="/blog/${p.slug}">${picture(p)}<div class="post-card-body"><h3 class="post-card-title">${esc(p.title)}</h3><p class="meta-line">${meta(p, true)}</p></div></a></li>`;

function renderPost(p, { related, modified }) {
  const path = `/blog/${p.slug}`;
  const url = SITE + path;
  const description = trunc(p.meta_description || p.excerpt || p.title);
  const author = p.author || "ZeroExif Team";
  const tags = (Array.isArray(p.tags) ? p.tags : []).map(String);
  const { out, toc } = prepare(p.content, p.title);
  const words = out.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  const share = encodeURIComponent(url);
  const shareTitle = encodeURIComponent(p.title);
  const image = safeUrl(p.featured_image) || DEFAULT_IMAGE;
  const links = [
    ["X", BRAND.x, `https://twitter.com/intent/tweet?url=${share}&text=${shareTitle}`],
    ["LinkedIn", BRAND.linkedin, `https://www.linkedin.com/sharing/share-offsite/?url=${share}`],
    ["Facebook", BRAND.facebook, `https://www.facebook.com/sharer/sharer.php?u=${share}`],
  ];
  return page({
    title: `${p.title} | ZeroExif`, description, path, image: safeUrl(p.featured_image), imageAlt: p.title, type: "article",
    extra: [
      images.has(p.featured_image) && `<link rel="preload" as="image" href="${p.featured_image}" imagesrcset="${images.get(p.featured_image).small} 600w, ${p.featured_image} ${images.get(p.featured_image).width}w" imagesizes="${HERO_SIZES}" fetchpriority="high">`,
      `<meta name="author" content="${esc(author)}">`,
      `<meta property="article:published_time" content="${iso(p.publish_date)}">`,
      `<meta property="article:modified_time" content="${iso(modified)}">`,
      ...tags.map((t) => `<meta property="article:tag" content="${esc(t)}">`),
    ].filter(Boolean).join("\n  "),
    schema: [
      {
        "@context": "https://schema.org", "@type": "BlogPosting", headline: p.title, description, url,
        mainEntityOfPage: url, inLanguage: "en", wordCount: words, ...(tags.length && { keywords: tags.join(", ") }),
        ...(image && { image: abs(image) }),
        datePublished: iso(p.publish_date), dateModified: iso(modified),
        author: { "@type": /team|zeroexif/i.test(author) ? "Organization" : "Person", name: author },
        publisher: { "@type": "Organization", name: "ZeroExif", url: SITE },
      },
      {
        "@context": "https://schema.org", "@type": "BreadcrumbList",
        itemListElement: [["Home", "/"], ["Blog", "/blog"], [p.title, path]].map(([name, u], i) => ({ "@type": "ListItem", position: i + 1, name, item: SITE + u })),
      },
    ],
    body: `<div class="blog">
          <article class="post" data-post-id="${esc(p.id)}">
            <header class="post-head">
              <nav aria-label="Breadcrumb"><ol class="crumbs"><li><a href="/">Home</a></li><li><a href="/blog">Blog</a></li><li aria-current="page" title="${esc(p.title)}">${esc(trunc(p.title, 40))}</li></ol></nav>
              <h1 class="post-title">${esc(p.title)}</h1>
              <p class="meta-line post-meta"><span class="mi-item">${svg(ICON.user, "mi", 1.75)}${esc(author)}</span>${meta(p)}</p>
            </header>
            ${picture(p, true)}
            ${toc.length > 2 ? `<nav class="toc" aria-label="Contents"><strong>In this article</strong><ul>${toc.map((h) => `<li><a href="#${h.id}">${h.text}</a></li>`).join("")}</ul></nav>` : ""}
            <div class="post-body">${bodyImages(out)}</div>
            ${tags.length ? `<ul class="tag-list">${tags.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
            <div class="post-share"><span class="post-share-label">Share</span>${links.map(([n, d, h]) => `<a class="post-share-btn" href="${esc(h)}" target="_blank" rel="noopener noreferrer" aria-label="Share on ${n}" title="Share on ${n}">${brand(d)}</a>`).join("")}</div>
            <div class="post-cta"><p>See what your own files reveal.</p><a href="/" class="btn btn-default type-fluid type-button">Open ZeroExif</a></div>
          </article>
          ${related.length ? `<section class="related" aria-labelledby="related-title"><div class="rule"></div><h2 id="related-title" class="type-fluid type-h2">Related posts</h2><ul class="post-grid">${related.map(card).join("")}</ul></section>` : ""}
        </div>`,
  });
}

// ---- blog index: static cards, page numbers and head tags ------------------
const pageHref = (n) => (n === 1 ? "/blog" : `/blog/page/${n}`);
// Same markup that /assets/js/blog-index.js builds for search results
const indexCard = (p, first) => {
  const src = safeUrl(p.featured_image);
  const img = src ? `<img class="post-card-img" ${imgAttrs(src, CARD_SIZES)} alt="${esc(p.title)}" width="1200" height="630" ${first ? 'loading="eager" fetchpriority="high"' : 'loading="eager" decoding="async"'}>` : "";
  const ex = trunc(p.excerpt, 200);
  return `<li><a class="post-card" href="/blog/${p.slug}">${img}<div class="post-card-body"><h2 class="post-card-title">${esc(p.title)}</h2>${ex ? `<p class="post-card-excerpt">${esc(ex)}</p>` : ""}<p class="meta-line">${meta(p, true)}</p></div></a></li>`;
};
function pagerHtml(cur, total) {
  if (total < 2) return "";
  const nums = [...new Set([1, total, cur - 1, cur, cur + 1].filter((n) => n >= 1 && n <= total))].sort((a, b) => a - b);
  const items = [];
  let last = 0;
  for (const n of nums) {
    if (n - last > 1) items.push('<li class="pager-gap" aria-hidden="true">&hellip;</li>');
    items.push(`<li><a class="pager-num type-fluid type-button" href="${pageHref(n)}" aria-label="Page ${n}"${n === cur ? ' aria-current="page"' : ""}>${n}</a></li>`);
    last = n;
  }
  const step = (label, n, rel) => (n
    ? `<a class="btn btn-outline-strong type-fluid type-button" rel="${rel}" href="${pageHref(n)}">${label}</a>`
    : `<span class="btn btn-outline-strong type-fluid type-button pager-off" aria-disabled="true">${label}</span>`);
  return `${step("Previous", cur > 1 ? cur - 1 : 0, "prev")}<ul class="pager-nums">${items.join("")}</ul>${step("Next", cur < total ? cur + 1 : 0, "next")}`;
}

// One-time upgrade of an older blog-index.html: wraps the four dynamic parts in marker comments.
// Your own edits to the rest of the page are never touched.
function migrateIndex(t) {
  const wrap = (name, re) => { if (!t.includes(`<!--ZX:${name}-->`)) t = t.replace(re, (m) => `<!--ZX:${name}-->${m}<!--/ZX:${name}-->`); };
  wrap("GRID", /<ul[^>]*\bid="grid"[^>]*>[\s\S]*?<\/ul>/);
  wrap("PAGER", /<nav[^>]*\bid="pager"[^>]*>[\s\S]*?<\/nav>/);
  wrap("STATUS", /<p[^>]*\bid="status"[^>]*>[\s\S]*?<\/p>/);
  if (!t.includes("<!--ZX:COUNT-->")) t = t.replace(/(<span id="count-num">)([^<]*)(<\/span>)/, (m, a, b, c) => `${a}<!--ZX:COUNT-->${b}<!--/ZX:COUNT-->${c}`);
  if (!t.includes("<!--ZX:LINKS-->")) t = t.replace("</head>", "  <!--ZX:LINKS--><!--/ZX:LINKS-->\n</head>");
  t = t.replace(/<noscript>[\s\S]*?post list needs JavaScript[\s\S]*?<\/noscript>/, '<noscript><p class="type-fluid type-body muted">Search needs JavaScript. You can still browse every page below, or follow new posts with the <a href="/blog/feed.xml" style="text-decoration:underline">RSS feed</a>.</p></noscript>');
  const missing = ["GRID", "PAGER", "STATUS", "COUNT", "LINKS"].filter((n) => !t.includes(`<!--ZX:${n}-->`));
  if (missing.length) throw new Error(`blog-index.html: could not find the ${missing.join(", ")} part(s). Keep the elements with id="grid", id="pager", id="status" and id="count-num".`);
  return t;
}
function fillIndex(tpl, list, cur, total, count) {
  const region = (s, name, html) => s.replace(new RegExp(`(<!--ZX:${name}-->)[\\s\\S]*?(<!--/ZX:${name}-->)`), (m, a, b) => a + html + b);
  let h = tpl;
  h = region(h, "GRID", `<ul class="post-grid" id="grid" aria-live="polite">${list.map((p, i) => indexCard(p, i === 0)).join("")}</ul>`);
  h = region(h, "PAGER", `<nav class="pager" id="pager" aria-label="Pagination"${total < 2 ? " hidden" : ""}>${pagerHtml(cur, total)}</nav>`);
  h = region(h, "STATUS", `<p id="status" class="blog-status type-fluid type-body muted" role="status"${list.length ? " hidden" : ""}>${list.length ? "" : "No posts yet."}</p>`);
  h = region(h, "COUNT", String(count));
  h = region(h, "LINKS", [
    cur > 1 && `<link rel="prev" href="${SITE + pageHref(cur - 1)}">`,
    cur < total && `<link rel="next" href="${SITE + pageHref(cur + 1)}">`,
    ld({ "@context": "https://schema.org", "@type": "ItemList", itemListElement: list.map((p, i) => ({ "@type": "ListItem", position: (cur - 1) * PER_PAGE + i + 1, url: `${SITE}/blog/${p.slug}`, name: p.title })) }),
  ].filter(Boolean).join("\n  "));
  if (cur > 1) { // pages 2+ get their own title, description and canonical (page 1 keeps your hand-written head)
    const url = SITE + pageHref(cur);
    const tag = (re, fn) => { h = h.replace(re, fn); };
    tag(/<title>[\s\S]*?<\/title>/, () => `<title>Blog, page ${cur} | ZeroExif</title>`);
    tag(/(<link rel="canonical" href=")[^"]*(")/, (m, a, b) => a + url + b);
    for (const k of ['property="og:url"']) tag(new RegExp(`(<meta ${k} content=")[^"]*(")`), (m, a, b) => a + url + b);
    for (const k of ['property="og:title"', 'name="twitter:title"']) tag(new RegExp(`(<meta ${k} content=")[^"]*(")`), (m, a, b) => a + `Blog, page ${cur} | ZeroExif` + b);
    for (const k of ['name="description"', 'property="og:description"', 'name="twitter:description"']) tag(new RegExp(`(<meta ${k} content=")([^"]*)(")`), (m, a, b, c) => `${a}${b} Page ${cur} of ${total}.${c}`);
  }
  return h;
}

// Changing the template or this file's markup regenerates every page, but does not resubmit them.
const TEMPLATE_ID = sha([page, renderPost, card, meta, picture, chrome, prepare, imgAttrs, bodyImages].map(String).join() + HEADER + PAGE_JS);

// ---- generate: only new or changed posts are written -------------------------
await mkdir(OUT, { recursive: true });

const relatedOf = (p) => {
  const tags = p.tags || [];
  const shared = (o) => (o.tags || []).filter((t) => tags.includes(t)).length;
  return posts.filter((o) => o !== p).sort((a, b) => shared(b) - shared(a)).slice(0, 3);
};

const next = {};
const changedUrls = [];
let nNew = 0, nUpdated = 0, nSame = 0;
for (const p of posts) {
  const related = relatedOf(p);
  const hash = sha({
    title: p.title, excerpt: p.excerpt, content: p.content, image: p.featured_image, author: p.author,
    meta: p.meta_description, tags: p.tags || [], read: p.read_time, published: ms(p.publish_date), slug: p.slug,
  });
  // The related list can change when OTHER posts change: rewrite this page, but do not resubmit it
  const rel = sha(related.map((r) => [r.slug, r.title, r.read_time, r.featured_image, ms(r.publish_date)]));
  const prev = manifest[p.id];
  const file = `${OUT}/${p.slug}.html`;
  const contentChanged = !prev || prev.hash !== hash;
  const modified = contentChanged ? (ms(p.last_edited) || ms(p.publish_date)) : prev.modified;
  if (contentChanged || prev.rel !== rel || prev.tpl !== TEMPLATE_ID || !existsSync(file)) {
    await writeFile(file, renderPost(p, { related, modified }));
  }
  if (contentChanged) {
    changedUrls.push(`${SITE}/blog/${p.slug}`);
    prev ? nUpdated++ : nNew++;
    console.log(`${prev ? "Updated" : "New"}: /blog/${p.slug}`);
  } else nSame++;
  next[p.id] = { slug: p.slug, hash, rel, tpl: TEMPLATE_ID, modified };

  // AdSense lesson: warn about hotlinked images
  const imgs = [p.featured_image, ...[...String(p.content || "").matchAll(/<img[^>]+src="([^"]+)"/gi)].map((m) => m[1])].filter(Boolean);
  for (const u of contentChanged ? imgs : []) {
    try { if (/^https?:/i.test(u) && !/^(www\.)?zeroexif\.com$/i.test(new URL(u).hostname)) console.warn(`  Warning: hotlinked image in "${p.slug}": ${u}`); } catch { /* ignore bad url */ }
  }
}

// Remove pages whose post was deleted or unpublished (and the old generated index pages)
const active = new Set(posts.map((p) => `${p.slug}.html`));
let nRemoved = 0;
for (const f of await readdir(OUT)) {
  if (f.endsWith(".html") && !active.has(f)) { await unlink(`${OUT}/${f}`); nRemoved++; console.log(`Removed: /blog/${f.slice(0, -5)}`); }
}

// posts.json feeds the hand-edited public/blog-index.html (search, post count, pages of 6)
const listing = posts.map((p) => ({
  id: p.id, slug: p.slug, title: p.title, excerpt: trunc(p.excerpt, 200), image: images.get(p.featured_image)?.small || safeUrl(p.featured_image),
  date: ms(p.publish_date), read: String(p.read_time || "1 min read"),
  tags: (Array.isArray(p.tags) ? p.tags : []).map(String), text: plainText(p.content).slice(0, 400),
  views: Number(p.views) || 0,
}));
const listingChanged = await writeIfChanged(`${OUT}/posts.json`, JSON.stringify(listing));

// Blog index: real HTML for every page of 6 posts (page 1 lives in your hand-edited blog-index.html)
if (!existsSync(INDEX_FILE)) { console.error(`${INDEX_FILE} not found. Put your blog index page there first.`); process.exit(1); }
const indexTpl = migrateIndex(await readFile(INDEX_FILE, "utf8"));
const totalPages = Math.max(1, Math.ceil(posts.length / PER_PAGE));
await mkdir(PAGES_DIR, { recursive: true });
let indexChanged = 0;
for (let n = 1; n <= totalPages; n++) {
  const html = fillIndex(indexTpl, posts.slice((n - 1) * PER_PAGE, n * PER_PAGE), n, totalPages, posts.length);
  if (await writeIfChanged(n === 1 ? INDEX_FILE : `${PAGES_DIR}/${n}.html`, html)) indexChanged++;
}
for (const f of await readdir(PAGES_DIR)) if (/^\d+\.html$/.test(f) && Number(f.slice(0, -5)) > totalPages) await unlink(`${PAGES_DIR}/${f}`);

// Sitemap and feed are rebuilt in memory and written only if the text differs
const staticPaths = (await readdir("public"))
  .filter((f) => f.endsWith(".html") && !SKIP_PAGES.has(f.slice(0, -5)))
  .map((f) => f.slice(0, -5))
  .sort((a, b) => (a === "index" ? -1 : b === "index" ? 1 : a.localeCompare(b)))
  .map((n) => (n === "index" ? "/" : `/${n}`));
const entry = (path, last, image) => `  <url><loc>${SITE}${path}</loc>${last ? `<lastmod>${iso(last)}</lastmod>` : ""}${image ? `<image:image><image:loc>${esc(abs(image))}</image:loc></image:image>` : ""}</url>`;
const newest = Math.max(0, ...Object.values(next).map((m) => m.modified));
const sitemapChanged = await writeIfChanged("public/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${[...staticPaths.map((p) => entry(p)), entry("/blog", newest || 0), ...posts.map((p) => entry(`/blog/${p.slug}`, next[p.id].modified, safeUrl(p.featured_image)))].join("\n")}
</urlset>
`);
await writeIfChanged(`${OUT}/feed.xml`, `<?xml version="1.0" encoding="UTF-8"?>
<rss version="2.0" xmlns:atom="http://www.w3.org/2005/Atom"><channel><title>ZeroExif Blog</title><link>${SITE}/blog</link><atom:link href="${SITE}/blog/feed.xml" rel="self" type="application/rss+xml"/><description>Guides on file metadata and safer sharing.</description><language>en</language>${posts.length ? `<lastBuildDate>${new Date(newest).toUTCString()}</lastBuildDate>` : ""}
${posts.map((p) => `<item><title>${esc(p.title)}</title><link>${SITE}/blog/${p.slug}</link><guid>${SITE}/blog/${p.slug}</guid><pubDate>${new Date(ms(p.publish_date)).toUTCString()}</pubDate><description>${esc(p.excerpt)}</description></item>`).join("\n")}
</channel></rss>
`);

// robots.txt is created once and then left alone, so your own rules are never overwritten
if (!existsSync("public/robots.txt")) await writeFile("public/robots.txt", `User-agent: *\nAllow: /\n\nSitemap: ${SITE}/sitemap.xml\n`);
if (INDEXNOW_KEY) await writeIfChanged(`public/${INDEXNOW_KEY}.txt`, INDEXNOW_KEY);

await writeIfChanged(MANIFEST, JSON.stringify(next, null, 2) + "\n");

// Remember what still needs submitting (kept until `--submit` succeeds)
if (changedUrls.length || nRemoved || sitemapChanged) {
  const old = await readJson(PENDING, { urls: [] });
  await writeFile(PENDING, JSON.stringify({ urls: [...new Set([...old.urls, ...changedUrls])], at: new Date().toISOString() }));
}

console.log(`Posts: ${posts.length} | new ${nNew} | updated ${nUpdated} | unchanged ${nSame} | removed ${nRemoved} | posts.json ${listingChanged ? "rewritten" : "same"} | index pages ${totalPages} (${indexChanged} rewritten) | sitemap ${sitemapChanged ? "rewritten" : "same"}`);
if (existsSync(PENDING)) console.log("Next: deploy, then run with --submit");