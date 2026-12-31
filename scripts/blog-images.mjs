// Saves every blog image into the site as WebP, in a full and a 600px size.
// Names: <post-slug>_zeroexif.webp, then <post-slug>-2_zeroexif.webp and so on.
// Sources: uploads from the editor (blog_images in Firestore) and old external links.
import { mkdir, writeFile, readFile, readdir, unlink } from "node:fs/promises";
import { existsSync } from "node:fs";
import sharp from "sharp";

const DIR = "public/assets/images/blog";
const WEB = "/assets/images/blog";
const MADE = "scripts/blog-images.json"; // file name -> source it was made from. Commit this file.
const UPLOAD = /^(?:https:\/\/(?:www\.)?zeroexif\.com)?\/assets\/images\/blog\/([a-z0-9]+)\.webp$/;

export async function localImages(posts, readUpload) {
  await mkdir(DIR, { recursive: true });
  let made = {};
  try { made = JSON.parse(await readFile(MADE, "utf8")); } catch { /* first run */ }
  const now = {};        // what this run uses
  const info = new Map(); // local path -> { small, width, height, blur }
  const done = new Map(); // original src -> local path

  async function localize(src, name) {
    src = String(src || "").replace(/&amp;/g, "&");
    if (done.has(src)) return done.get(src);
    const upload = src.match(UPLOAD);
    if (!upload && !/^https?:\/\//i.test(src)) return src;
    const full = `${DIR}/${name}.webp`, small = `${DIR}/${name}-600.webp`;
    try {
      // rebuilt only when missing or when the post now uses a different picture
      if (made[name] !== src || !existsSync(full) || !existsSync(small)) {
        let input;
        if (upload) {
          const data = await readUpload(upload[1]);
          if (!data) throw new Error("upload not found in blog_images");
          input = Buffer.from(data.split(",")[1], "base64");
        } else {
          const res = await fetch(src, { signal: AbortSignal.timeout(30000) });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          input = Buffer.from(await res.arrayBuffer());
        }
        const save = async (path, width) => writeFile(path, await sharp(input).rotate().resize({ width, withoutEnlargement: true }).webp({ quality: 78 }).toBuffer());
        await save(full, 1200);
        await save(small, 600);
        console.log(`Image saved: ${full}`);
      }
      const { width, height } = await sharp(full).metadata();
      const tiny = await sharp(small).resize({ width: 24 }).webp({ quality: 40 }).toBuffer();
      const path = `${WEB}/${name}.webp`;
      info.set(path, { small: `${WEB}/${name}-600.webp`, width, height, blur: `data:image/webp;base64,${tiny.toString("base64")}` });
      now[name] = src;
      done.set(src, path);
      return path;
    } catch (err) {
      console.warn(`  Warning: image not saved, keeping the old link (${src}): ${err.message}`);
      return src;
    }
  }

  for (const p of posts) {
    if (p.featured_image) p.featured_image = await localize(p.featured_image, `${p.slug}_zeroexif`);
    let n = 1;
    for (const [, src] of [...String(p.content || "").matchAll(/<img[^>]+src="([^"]+)"/gi)]) {
      const local = await localize(src, `${p.slug}-${++n}_zeroexif`);
      if (local !== src) p.content = p.content.split(`src="${src}"`).join(`src="${local}"`);
    }
  }

  // Remove files this script made earlier that no post uses now (including the old code-style names)
  for (const file of await readdir(DIR)) {
    const name = file.replace(/(-600)?\.webp$/, "");
    if (name !== file && !now[name] && (made[name] || /^[a-f0-9]{16}$/.test(name))) await unlink(`${DIR}/${file}`);
  }
  await writeFile(MADE, JSON.stringify(now, null, 2) + "\n");
  return info;
}