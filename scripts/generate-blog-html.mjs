// Reads published posts from Firestore and writes static pages to public/blog.
//
//   node scripts/generate-blog-html.mjs             generate (only new or changed posts are rewritten)
//   node scripts/generate-blog-html.mjs --submit    run AFTER deploy: sends the sitemap to Search Console
//                                                   (and changed URLs to IndexNow if INDEXNOW_KEY is set)
//   add --allow-empty to publish an empty blog on purpose
//
// Credentials: serviceAccountKey.json in the project root, or the FIREBASE_SERVICE_ACCOUNT env var (JSON text).
import { readFile, writeFile, mkdir, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash } from "node:crypto";

const SITE = "https://zeroexif.com";
const GSC_SITE = process.env.GSC_SITE || "sc-domain:zeroexif.com"; // or "https://zeroexif.com/" for a URL-prefix property
const INDEXNOW_KEY = process.env.INDEXNOW_KEY || "";               // optional, Bing and others (not Google)
const OUT = "public/blog";
const MANIFEST = "scripts/blog-manifest.json"; // commit this file: it remembers each post's slug and hash
const PENDING = ".blog-pending.json";          // gitignore this file: what still has to be submitted
const SKIP_PAGES = new Set(["404"]);           // public/*.html files that must not be in the sitemap
const DEFAULT_IMAGE = existsSync("public/assets/images/og-default.png") ? "/assets/images/og-default.png" : "";

// ---- helpers -------------------------------------------------------------
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const ms = (t) => (t?.toMillis ? t.toMillis() : t?.seconds ? t.seconds * 1000 : Number(t) || Date.parse(t) || 0);
const slugify = (s) => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
const iso = (t) => new Date(ms(t)).toISOString();
const date = (t) => new Date(ms(t)).toLocaleDateString("en-US", { year: "numeric", month: "long", day: "numeric", timeZone: "UTC" });
const abs = (u) => new URL(u, SITE).href;
const ld = (o) => `<script type="application/ld+json">${JSON.stringify(o).replace(/</g, "\\u003c")}</script>`;
const sha = (s) => createHash("sha256").update(typeof s === "string" ? s : JSON.stringify(s)).digest("hex").slice(0, 16);
const trunc = (s, n = 160) => { s = String(s).replace(/\s+/g, " ").trim(); return s.length <= n ? s : s.slice(0, n - 1).replace(/\s+\S*$/, "") + "\u2026"; };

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

// ---- load published posts --------------------------------------------------
let docs;
if (process.env.BLOG_FIXTURE) {
  docs = await readJson(process.env.BLOG_FIXTURE, []); // offline testing: a JSON array of posts
} else {
  const { initializeApp, cert } = await import("firebase-admin/app");
  const { getFirestore } = await import("firebase-admin/firestore");
  initializeApp({ credential: cert(await serviceAccount()) });
  const snap = await getFirestore().collection("blog_posts").where("published", "==", true).get();
  docs = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
}

const manifest = await readJson(MANIFEST, {}); // { [postId]: { slug, hash, tpl, modified } }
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
const used = new Set(["index"]);
for (const p of posts) if (manifest[p.id]?.slug) { p.slug = manifest[p.id].slug; used.add(p.slug); }
for (const p of posts) {
  if (p.slug && manifest[p.id]?.slug === p.slug) continue;
  let s = slugify(p.slug || p.title) || String(p.id).toLowerCase();
  while (used.has(s)) s += "-2";
  used.add(s);
  p.slug = s;
}

// ---- page building blocks --------------------------------------------------
const ICONS = {
  moon: '<svg class="icon-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>',
  sun: '<svg class="icon-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/></svg>',
};
const HEADER = `<header class="site-header"><nav class="nav" aria-label="Main"><a href="/" class="brand type-fluid type-h1" aria-label="ZeroExif home"><span class="logo" aria-hidden="true"></span></a><div class="nav-actions"><a href="/how-it-works" class="btn btn-link type-fluid type-button">How it works</a><a href="/blog" class="btn btn-link type-fluid type-button">Blog</a><button id="theme-toggle" class="btn btn-ghost btn-icon-lg theme-btn" type="button" aria-label="Toggle theme" data-tip="Toggle theme">${ICONS.moon}${ICONS.sun}</button></div></nav></header>`;
const FOOTER = `<footer class="site-footer"><div class="footer-inner"><p class="type-fluid type-footer muted">A healthier habit for sharing online.</p><nav class="foot-links type-fluid type-footer" aria-label="Footer"><a href="/how-it-works">How it works</a><a href="/about">About</a><a href="/blog">Blog</a><a href="/terms">Terms</a><a href="/privacy">Privacy</a><span class="muted">&copy; <span data-year></span> ZeroExif</span></nav></div></footer>`;
const PAGE_JS = `<script>(function(){var r=document.documentElement,d=matchMedia("(prefers-color-scheme: dark)");var isDark=function(){return r.dataset.theme?r.dataset.theme==="dark":d.matches};document.querySelectorAll("[data-year]").forEach(function(e){e.textContent=new Date().getFullYear()});document.getElementById("theme-toggle").addEventListener("click",function(){var n=isDark()?"light":"dark";var o=((n==="dark")===d.matches)?null:n;try{if(o)localStorage.setItem("theme",o);else localStorage.removeItem("theme")}catch(e){}if(o)r.dataset.theme=o;else delete r.dataset.theme})})();</script>`;

// Cleans editor HTML for search engines and collects h2 headings for the table of contents
function prepare(html, title) {
  const toc = [];
  const ids = new Set();
  const out = String(html || "")
    .replace(/<script[\s\S]*?<\/script>/gi, "")
    .replace(/\s(style|on\w+)="[^"]*"/gi, "")
    .replace(/href="\s*javascript:[^"]*"/gi, 'href="#"')
    .replace(/<(\/?)h1\b/gi, "<$1h2") // one h1 per page
    .replace(/<h2\b[^>]*>([\s\S]*?)<\/h2>/gi, (m, inner) => {
      const text = inner.replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").trim();
      if (!text) return "";
      let id = slugify(text) || "section";
      while (ids.has(id)) id += "-2";
      ids.add(id);
      toc.push({ id, text });
      return `<h2 id="${id}">${inner}</h2>`;
    })
    .replace(/<img\b(?![^>]*\balt=)/gi, `<img alt="${esc(title)}"`)
    .replace(/<img\b(?![^>]*\bloading=)/gi, '<img loading="lazy" decoding="async"')
    .replace(/<a\b(?![^>]*\brel=)(?=[^>]*href="https?:\/\/(?!(?:www\.)?zeroexif\.com))/gi, '<a rel="noopener"');
  return { out, toc };
}

function page({ title, description, path, image, imageAlt, body, schema = [], type = "website", extra = "" }) {
  const url = SITE + path;
  const img = image || DEFAULT_IMAGE;
  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${esc(title)}</title>
  <meta name="description" content="${esc(description)}">
  <meta name="robots" content="index, follow, max-image-preview:large, max-snippet:-1">
  <meta name="color-scheme" content="light dark">
  <meta name="theme-color" content="#FFFBF2" media="(prefers-color-scheme: light)">
  <meta name="theme-color" content="#000000" media="(prefers-color-scheme: dark)">
  <link rel="canonical" href="${url}">
  <link rel="alternate" type="application/rss+xml" title="ZeroExif Blog" href="/blog/feed.xml">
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
  ${extra}
  <link rel="icon" href="data:,">
  <script>try{var t=localStorage.getItem("theme");if(t==="light"||t==="dark")document.documentElement.dataset.theme=t}catch(e){}</script>
  <link rel="preload" href="/assets/fonts/nunito-sans-latin-wght-normal.woff2" as="font" type="font/woff2" crossorigin>
  <link rel="stylesheet" href="/assets/css/styles.css">
  <link rel="stylesheet" href="/assets/css/blog.css">
  ${schema.map(ld).join("\n  ")}
</head>
<body>
  <div class="shell"><div class="container">
    ${HEADER}
    <main class="blog">${body}</main>
    ${FOOTER}
  </div></div>
  ${PAGE_JS}
</body>
</html>
`;
}

const meta = (p) => `${date(p.publish_date)} &middot; ${esc(p.read_time || "1 min read")}`;
const picture = (p, hero) => (p.featured_image
  ? `<img class="${hero ? "hero" : "tile-img"}" src="${esc(p.featured_image)}" alt="${esc(p.title)}" ${hero ? 'loading="eager" fetchpriority="high"' : 'loading="lazy" decoding="async"'}>`
  : "");

function renderPost(p, { related, modified }) {
  const path = `/blog/${p.slug}`;
  const url = SITE + path;
  const description = trunc(p.meta_description || p.excerpt || p.title);
  const author = p.author || "ZeroExif Team";
  const tags = Array.isArray(p.tags) ? p.tags : [];
  const { out, toc } = prepare(p.content, p.title);
  const words = out.replace(/<[^>]+>/g, " ").split(/\s+/).filter(Boolean).length;
  const share = encodeURIComponent(url);
  const image = p.featured_image || DEFAULT_IMAGE;
  return page({
    title: `${p.title} | ZeroExif`, description, path, image: p.featured_image, imageAlt: p.title, type: "article",
    extra: [
      `<meta name="author" content="${esc(author)}">`,
      `<meta property="article:published_time" content="${iso(p.publish_date)}">`,
      `<meta property="article:modified_time" content="${iso(modified)}">`,
      ...tags.map((t) => `<meta property="article:tag" content="${esc(t)}">`),
    ].join("\n  "),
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
    body: `<article>
<nav class="crumbs muted" aria-label="Breadcrumb"><a href="/">Home</a> / <a href="/blog">Blog</a> / <span aria-current="page">${esc(p.title)}</span></nav>
<h1>${esc(p.title)}</h1>
<p class="muted post-meta">${esc(author)} &middot; <time datetime="${iso(p.publish_date)}">${date(p.publish_date)}</time> &middot; ${esc(p.read_time || "1 min read")}</p>
${picture(p, true)}
${toc.length > 2 ? `<nav class="toc" aria-label="Contents"><strong>On this page</strong><ul>${toc.map((h) => `<li><a href="#${h.id}">${h.text}</a></li>`).join("")}</ul></nav>` : ""}
<div class="post-body">${out}</div>
${tags.length ? `<ul class="tag-list">${tags.map((t) => `<li>${esc(t)}</li>`).join("")}</ul>` : ""}
<p class="share-line">Share: <a rel="noopener" target="_blank" href="https://twitter.com/intent/tweet?url=${share}">X</a> <a rel="noopener" target="_blank" href="https://www.linkedin.com/sharing/share-offsite/?url=${share}">LinkedIn</a> <a rel="noopener" target="_blank" href="https://www.facebook.com/sharer/sharer.php?u=${share}">Facebook</a></p>
<p><a href="/">Check what your own file reveals with ZeroExif</a></p>
</article>
${related.length ? `<section class="related"><h2>Related posts</h2><div class="tiles">${related.map((r) => `<a class="tile" href="/blog/${r.slug}"><h3>${esc(r.title)}</h3><p class="muted">${meta(r)}</p></a>`).join("")}</div></section>` : ""}`,
  });
}

function renderIndex(list) {
  const ordered = [...list].sort((a, b) => Number(!!b.featured) - Number(!!a.featured));
  const cards = ordered.map((p) => `<a class="tile${p.featured ? " tile-featured" : ""}" href="/blog/${p.slug}">${picture(p)}<h2>${esc(p.title)}</h2><p>${esc(p.excerpt)}</p><p class="muted">${meta(p)}</p></a>`).join("");
  return page({
    title: "Blog | ZeroExif",
    description: "Guides on file metadata and how to remove it before you share.",
    path: "/blog",
    schema: [{ "@context": "https://schema.org", "@type": "Blog", name: "ZeroExif Blog", url: `${SITE}/blog`, blogPost: list.map((p) => ({ "@type": "BlogPosting", headline: p.title, url: `${SITE}/blog/${p.slug}` })) }],
    body: `<h1>Blog</h1><p class="muted blog-intro">Guides on file metadata and how to remove it before you share.</p><div class="tiles">${cards || "<p>No posts yet.</p>"}</div>`,
  });
}

// Changing the template or this file's markup regenerates every page, but does not resubmit them.
const TEMPLATE_ID = sha(page.toString() + renderPost.toString() + HEADER + FOOTER + PAGE_JS + prepare.toString());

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
  const rel = sha(related.map((r) => [r.slug, r.title, r.read_time, ms(r.publish_date)]));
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

// Remove pages whose post was deleted or unpublished
const active = new Set(posts.map((p) => `${p.slug}.html`).concat("index.html"));
let nRemoved = 0;
for (const f of await readdir(OUT)) {
  if (f.endsWith(".html") && !active.has(f)) { await unlink(`${OUT}/${f}`); nRemoved++; console.log(`Removed: /blog/${f.slice(0, -5)}`); }
}

// Index, sitemap and feed are rebuilt in memory and written only if the text differs
const indexChanged = await writeIfChanged(`${OUT}/index.html`, renderIndex(posts));

const staticPaths = (await readdir("public"))
  .filter((f) => f.endsWith(".html") && !SKIP_PAGES.has(f.slice(0, -5)))
  .map((f) => f.slice(0, -5))
  .sort((a, b) => (a === "index" ? -1 : b === "index" ? 1 : a.localeCompare(b)))
  .map((n) => (n === "index" ? "/" : `/${n}`));
const entry = (path, last, image) => `  <url><loc>${SITE}${path}</loc>${last ? `<lastmod>${iso(last)}</lastmod>` : ""}${image ? `<image:image><image:loc>${esc(abs(image))}</image:loc></image:image>` : ""}</url>`;
const newest = Math.max(0, ...Object.values(next).map((m) => m.modified));
const sitemapChanged = await writeIfChanged("public/sitemap.xml", `<?xml version="1.0" encoding="UTF-8"?>
<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9" xmlns:image="http://www.google.com/schemas/sitemap-image/1.1">
${[...staticPaths.map((p) => entry(p)), entry("/blog", newest || 0), ...posts.map((p) => entry(`/blog/${p.slug}`, next[p.id].modified, p.featured_image))].join("\n")}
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

console.log(`Posts: ${posts.length} | new ${nNew} | updated ${nUpdated} | unchanged ${nSame} | removed ${nRemoved} | index ${indexChanged ? "rewritten" : "same"} | sitemap ${sitemapChanged ? "rewritten" : "same"}`);
if (existsSync(PENDING)) console.log("Next: deploy, then run with --submit");
