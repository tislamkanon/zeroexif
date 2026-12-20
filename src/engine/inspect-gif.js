// GIF inspector: walks the same block structure the GIF stripper walks and lists the
// extension blocks it removes (comments, plain text, XMP and other application data).
import { latin1, extractXmpPacket, xmpItems, step, clean } from "./inspect-shared.js";

/** Reads a chain of data sub-blocks, returning the joined data and the position after the terminator. */
function readSubBlocks(bytes, pos) {
  const chunks = [];
  while (pos < bytes.length) {
    const size = bytes[pos];
    if (size === 0) return { data: joinChunks(chunks), end: pos + 1 };
    if (pos + 1 + size > bytes.length) return null;
    chunks.push(bytes.subarray(pos + 1, pos + 1 + size));
    pos += 1 + size;
  }
  return null;
}

function joinChunks(chunks) {
  const out = new Uint8Array(chunks.reduce((n, c) => n + c.length, 0));
  let p = 0;
  for (const c of chunks) { out.set(c, p); p += c.length; }
  return out;
}

function scanGif(bytes) {
  if (bytes.length < 13) throw new Error("Not a GIF");
  const sig = latin1(bytes.subarray(0, 6));
  if (sig !== "GIF87a" && sig !== "GIF89a") throw new Error("Not a GIF");

  const found = { comments: [], plainText: [], xmp: [], apps: [] };
  const lsd = bytes[10];
  let o = 13 + (lsd & 0x80 ? 3 * (1 << ((lsd & 0x07) + 1)) : 0);

  try {
  while (o < bytes.length) {
    const block = bytes[o];
    if (block === 0x3b) break; // trailer
    if (block === 0x21) {
      const label = bytes[o + 1];
      if (label === 0xff) {
        // Application extension: 11-byte header (8 identifier + 3 authentication code), then sub-blocks.
        const headerSize = bytes[o + 2];
        const ident = latin1(bytes.subarray(o + 3, o + 3 + headerSize));
        const afterHeader = o + 3 + headerSize;
        // The XMP packet is stored as raw bytes followed by a "magic trailer" that makes the
        // sub-block chain terminate. Find the end the same way the stripper does.
        let pos = afterHeader;
        let ended = false;
        while (pos < bytes.length) {
          const size = bytes[pos];
          pos += 1 + size;
          if (size === 0) { ended = true; break; }
        }
        if (!ended || pos > bytes.length) throw new Error("Truncated GIF extension");
        if (!/^(NETSCAPE|ANIMEXTS)/.test(ident)) {
          if (ident.startsWith("XMP Data")) found.xmp.push(bytes.subarray(afterHeader, pos));
          else found.apps.push(clean(ident, 40));
        }
        o = pos;
        continue;
      }
      const sub = readSubBlocks(bytes, o + 2 + (label === 0x01 ? 1 + bytes[o + 2] : 0));
      if (!sub) throw new Error("Truncated GIF extension");
      if (label === 0xfe) found.comments.push(latin1(sub.data));
      else if (label === 0x01) found.plainText.push(latin1(sub.data));
      o = sub.end;
      continue;
    }
    if (block === 0x2c) {
      // Image descriptor, optional local color table, LZW data. Skipped, never decoded.
      if (o + 11 > bytes.length) throw new Error("Truncated GIF frame");
      const packed = bytes[o + 9];
      let pos = o + 10 + (packed & 0x80 ? 3 * (1 << ((packed & 0x07) + 1)) : 0) + 1;
      while (pos < bytes.length) {
        const size = bytes[pos];
        pos += 1 + size;
        if (size === 0) break;
      }
      o = pos;
      continue;
    }
    throw new Error("Unknown GIF block");
  }
  } catch (err) {
    // Keep what was found before the damage; the caller reports the sections as not fully checked.
    console.error("GIF scan stopped early:", err);
    found.error = err;
  }
  return found;
}

export async function inspectGif(file, add, checked) {
  const found = await (async () => scanGif(new Uint8Array(await file.arrayBuffer())))().catch((err) => {
    console.error("GIF scan failed:", err);
    checked.failed.add("GIF extensions");
    checked.failed.add("XMP");
    return null;
  });
  if (!found) return;

  await step(checked, ["GIF extensions"], async () => {
    found.comments.forEach((c) => add("Hidden content", "GIF comment", c, "medium"));
    found.plainText.forEach((t) => add("Hidden content", "Plain text overlay", t, "medium"));
    found.apps.forEach((a) => add("Hidden content", "Application data", a, "low"));
    if (found.error) throw found.error;
  });
  await step(checked, ["XMP"], async () => {
    found.xmp.forEach((raw) => xmpItems(extractXmpPacket(raw), add));
    if (found.error) throw found.error;
  });
}
