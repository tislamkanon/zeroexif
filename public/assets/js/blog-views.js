// Blog view counter. Plain ES module, no Firebase SDK: it talks to the Firestore REST API.
//  - Post page: counts one view per visitor session, then shows the live number.
//  - Index and related cards: replace the build-time numbers with live ones.
// Stores nothing about the visitor. It only adds 1 to the post's `views` number.
// Needs the Firestore rule at the bottom of this file.
import { API_KEY } from "./blog-config.js";

const PROJECT = "zeroexif";
const DOC_ROOT = `projects/${PROJECT}/databases/(default)/documents`;
const BASE = `https://firestore.googleapis.com/v1/${DOC_ROOT}`;

const post = (url, body) => fetch(`${url}?key=${encodeURIComponent(API_KEY)}`, {
  method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body), keepalive: true,
}).then((r) => (r.ok ? r.json() : Promise.reject(r.status)));

export const compact = (n) => (n >= 1e6 ? (n / 1e6).toFixed(1).replace(/\.0$/, "") + "M" : n >= 1e3 ? (n / 1e3).toFixed(1).replace(/\.0$/, "") + "k" : String(n));
const show = (id, n) => document.querySelectorAll(`[data-views="${CSS.escape(id)}"]`).forEach((el) => { el.textContent = compact(n); });

// Resolves to a Map of postId -> live view count (empty if the counter is off or offline)
async function run() {
  const live = new Map();
  if (!API_KEY) return live;
  try {
    const article = document.querySelector("[data-post-id]");
    if (article) {
      const id = article.dataset.postId;
      if (/^[A-Za-z0-9_-]{1,64}$/.test(id)) {
        const flag = `zx-viewed-${id}`;
        let counted = false;
        try { counted = !!sessionStorage.getItem(flag); } catch { /* storage blocked */ }
        if (!counted && navigator.doNotTrack !== "1") {
          await post(`${BASE}:commit`, { writes: [{ transform: { document: `${DOC_ROOT}/blog_posts/${id}`, fieldTransforms: [{ fieldPath: "views", increment: { integerValue: "1" } }] } }] });
          try { sessionStorage.setItem(flag, "1"); } catch { /* ignore */ }
        }
      }
    }
    // One query returns the live counts of every published post
    const rows = await post(`${BASE}:runQuery`, { structuredQuery: {
      from: [{ collectionId: "blog_posts" }],
      where: { fieldFilter: { field: { fieldPath: "published" }, op: "EQUAL", value: { booleanValue: true } } },
      select: { fields: [{ fieldPath: "views" }] },
    } });
    for (const row of rows) {
      if (!row.document) continue;
      const id = row.document.name.split("/").pop();
      const n = Number(row.document.fields?.views?.integerValue || 0);
      live.set(id, n);
      show(id, n);
    }
  } catch { /* the counter is optional, the static numbers stay */ }
  return live;
}
export const counts = run();

/* Firestore rule that lets visitors add exactly 1 to `views` and nothing else:

   match /blog_posts/{id} {
     allow read: if resource.data.published == true || isAdmin();
     allow update: if resource.data.published == true
       && request.resource.data.diff(resource.data).affectedKeys().hasOnly(['views'])
       && request.resource.data.views == resource.data.get('views', 0) + 1;
     allow create, delete, update: if isAdmin();
   }
*/