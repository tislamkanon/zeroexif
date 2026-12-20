// MP4 / MOV / M4A inspector. Walks the same boxes the ISOBMFF stripper neutralizes
// (udta, meta, timestamps in mvhd/tkhd/mdhd, timed metadata tracks) plus XMP in uuid boxes.
// Only box headers are read from disk; the big `mdat` media box is never loaded.
import { matchesAscii, readUint32BE, readUint64BE, readUint16BE } from "./binary.ts";
import {
  makeReader, utf8, latin1, decodeText, utcStamp, fmtBytes, step, clean,
  extractXmpPacket, xmpItems,
} from "./inspect-shared.js";

const MAX_MOOV = 48 * 1024 * 1024;
const MAX_TOP_BOX = 16 * 1024 * 1024;
const MAX_TOP_LEVEL_BOXES = 200000;
const XMP_UUID = "be7acfcb97a942e89c71999491e3afac";

const fourcc = (b, o) => String.fromCharCode(b[o], b[o + 1], b[o + 2], b[o + 3]);
const hex = (b) => [...b].map((x) => x.toString(16).padStart(2, "0")).join("");

// ---- box reading (in memory) ---------------------------------------------------
function readBoxBounds(bytes, offset, rangeEnd) {
  if (offset + 8 > rangeEnd) return null;
  const size32 = readUint32BE(bytes, offset);
  const type = fourcc(bytes, offset + 4);
  let headerLength = 8;
  let boxEnd;
  if (size32 === 1) {
    if (offset + 16 > rangeEnd) return null;
    const large = readUint64BE(bytes, offset + 8);
    if (large === null) return null;
    headerLength = 16;
    boxEnd = offset + large;
  } else if (size32 === 0) {
    boxEnd = rangeEnd;
  } else {
    boxEnd = offset + size32;
  }
  if (boxEnd > rangeEnd || boxEnd <= offset) return null;
  return { type, headerLength, boxEnd, offset, start: offset + headerLength };
}

function children(bytes, start, end) {
  const out = [];
  let o = start;
  while (o < end) {
    const box = readBoxBounds(bytes, o, end);
    if (!box) throw new Error("Invalid MP4 box structure");
    out.push(box);
    o = box.boxEnd;
  }
  return out;
}

// ---- values ---------------------------------------------------------------------
// MP4 dates count seconds from 1904-01-01 UTC.
function qtDate(secs) {
  if (!secs) return null;
  const unix = secs - 2082844800;
  if (unix <= 0 || unix > 4102444800) return null;
  return utcStamp(new Date(unix * 1000));
}

function readTimes(bytes, box) {
  const v = bytes[box.start];
  const f = v === 1 ? 8 : 4;
  if (box.start + 4 + f * 2 > box.boxEnd) return null;
  const rd = (o) => (v === 1 ? readUint64BE(bytes, o) : readUint32BE(bytes, o));
  return { created: rd(box.start + 4), modified: rd(box.start + 4 + f) };
}

/** ISO 6709 location string such as "+23.8103+090.4125+025.000/" (decimal, DDMM or DDMMSS). */
function parseIso6709(text) {
  const m = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)?\/?$/.exec(text.trim());
  if (!m) return null;
  const conv = (s, degDigits) => {
    const sign = s[0] === "-" ? -1 : 1;
    const [int, frac = ""] = s.slice(1).split(".");
    if (int.length <= degDigits) return sign * parseFloat(s.slice(1));
    const deg = parseInt(int.slice(0, degDigits), 10);
    const rest = int.slice(degDigits);
    const min = parseInt(rest.slice(0, 2), 10);
    const sec = rest.length > 2 ? parseFloat(rest.slice(2) + (frac ? "." + frac : "")) : 0;
    const minFrac = rest.length > 2 ? 0 : parseFloat("0." + (frac || "0"));
    return sign * (deg + (min + minFrac) / 60 + sec / 3600);
  };
  const lat = conv(m[1], 2);
  const lon = conv(m[2], 3);
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) return null;
  return { lat, lon, alt: m[3] ? parseFloat(m[3]) : null };
}

function addLocation(text, add, label = "GPS coordinates") {
  const loc = parseIso6709(text);
  if (loc) {
    add("Location", label, `${loc.lat.toFixed(5)}, ${loc.lon.toFixed(5)}`, "high");
    if (loc.alt !== null) add("Location", "GPS altitude", `${Math.round(loc.alt)} m`, "medium");
  } else {
    add("Location", label, text, "high");
  }
}

// ---- name tables ------------------------------------------------------------------
// [category, label, risk] keyed by the 3 characters after the (c) symbol (byte 0xA9).
const QT_TEXT = {
  nam: ["Hidden content", "Title", "low"], ART: ["Identity", "Artist", "high"],
  alb: ["Hidden content", "Album", "low"], day: ["Time", "Date", "medium"],
  too: ["Software", "Encoding tool", "low"], swr: ["Software", "Software", "low"],
  enc: ["Software", "Encoded by", "low"], mak: ["Device", "Device make", "medium"],
  mod: ["Device", "Device model", "medium"], cmt: ["Hidden content", "Comment", "medium"],
  des: ["Hidden content", "Description", "medium"], wrt: ["Identity", "Writer", "medium"],
  aut: ["Identity", "Author", "high"], cpy: ["Identity", "Copyright", "low"],
  grp: ["Hidden content", "Grouping", "low"], gen: ["Hidden content", "Genre", "low"],
  lyr: ["Hidden content", "Lyrics", "medium"], dir: ["Identity", "Director", "medium"],
  prd: ["Identity", "Producer", "medium"], prf: ["Identity", "Performer", "high"],
  src: ["Identity", "Source", "medium"], hst: ["Device", "Host computer", "medium"],
  url: ["Hidden content", "URL", "medium"], inf: ["Hidden content", "Information", "medium"],
};
const ILST_OTHER = {
  aART: ["Identity", "Album artist", "high"], cprt: ["Identity", "Copyright", "low"],
  desc: ["Hidden content", "Description", "medium"], ldes: ["Hidden content", "Long description", "medium"],
  covr: ["Hidden content", "Cover art", "low"], purd: ["Time", "Purchase date", "medium"],
  ownr: ["Identity", "Account owner", "high"], apID: ["Identity", "Account ID", "high"],
  perf: ["Identity", "Performer", "high"],
};
const GPP_TEXT = {
  titl: ["Hidden content", "Title", "low"], dscp: ["Hidden content", "Description", "medium"],
  cprt: ["Identity", "Copyright", "low"], perf: ["Identity", "Performer", "high"],
  auth: ["Identity", "Author", "high"], albm: ["Hidden content", "Album", "low"],
};
const MDTA_KEYS = {
  "com.apple.quicktime.make": ["Device", "Device make", "medium"],
  "com.apple.quicktime.model": ["Device", "Device model", "medium"],
  "com.apple.quicktime.software": ["Software", "Software", "low"],
  "com.apple.quicktime.creationdate": ["Time", "Creation date", "medium"],
  "com.apple.quicktime.author": ["Identity", "Author", "high"],
  "com.apple.quicktime.artist": ["Identity", "Artist", "high"],
  "com.apple.quicktime.title": ["Hidden content", "Title", "low"],
  "com.apple.quicktime.description": ["Hidden content", "Description", "medium"],
  "com.apple.quicktime.comment": ["Hidden content", "Comment", "medium"],
  "com.apple.quicktime.location.name": ["Location", "Place name", "medium"],
  "com.apple.quicktime.location.role": ["Location", "Place role", "low"],
  "com.apple.quicktime.location.body": ["Location", "Place body", "low"],
  "com.apple.quicktime.location.date": ["Time", "Location date", "medium"],
};

// ---- meta / ilst -----------------------------------------------------------------------
function dataValue(bytes, dataBox) {
  const flags = (bytes[dataBox.start + 1] << 16) | (bytes[dataBox.start + 2] << 8) | bytes[dataBox.start + 3];
  const payload = bytes.subarray(dataBox.start + 8, dataBox.boxEnd);
  if (flags === 1) return { text: utf8(payload) };
  if (flags === 21 || flags === 22) {
    let n = 0;
    for (const b of payload.subarray(0, 6)) n = n * 256 + b;
    return { text: String(n) };
  }
  if (flags === 13 || flags === 14 || flags === 27) return { picture: payload.length };
  return { bytes: payload.length };
}

function parseMeta(bytes, meta, add) {
  // `meta` is a full box in MP4 (4 bytes of version/flags first) but not always in QuickTime.
  const full = !matchesAscii(bytes, meta.start + 4, "hdlr") && matchesAscii(bytes, meta.start + 8, "hdlr");
  const kids = children(bytes, meta.start + (full ? 4 : 0), meta.boxEnd);
  const keys = [];
  const keysBox = kids.find((k) => k.type === "keys");
  if (keysBox) {
    let o = keysBox.start + 8;
    while (o + 8 <= keysBox.boxEnd) {
      const size = readUint32BE(bytes, o);
      if (size < 8 || o + size > keysBox.boxEnd) break;
      keys.push(latin1(bytes.subarray(o + 8, o + size)));
      o += size;
    }
  }
  const ilst = kids.find((k) => k.type === "ilst");
  if (!ilst) return;
  for (const item of children(bytes, ilst.start, ilst.boxEnd)) {
    const subs = children(bytes, item.start, item.boxEnd);
    const dataBox = subs.find((s) => s.type === "data");
    if (!dataBox) continue;
    const val = dataValue(bytes, dataBox);
    const isIndex = keys.length && readUint32BE(bytes, item.offset + 4) >= 1 && readUint32BE(bytes, item.offset + 4) <= keys.length && !/^[\x20-\x7e\xa9]{4}$/.test(item.type);
    if (isIndex) {
      const key = keys[readUint32BE(bytes, item.offset + 4) - 1];
      if (key === "com.apple.quicktime.location.ISO6709" && val.text) { addLocation(val.text, add); continue; }
      const spec = MDTA_KEYS[key];
      if (spec) add(spec[0], spec[1], val.text ?? "", spec[2]);
      else add("Hidden content", `Tag: ${key}`, val.text ?? (val.picture ? `Picture (${fmtBytes(val.picture)})` : `${val.bytes ?? 0} bytes`), "low");
      continue;
    }
    if (item.type === "----") {
      const name = subs.find((s) => s.type === "name");
      const label = name ? utf8(bytes.subarray(name.start + 4, name.boxEnd)) : "custom";
      add("Hidden content", `Tag: ${label}`, val.text ?? `${val.bytes ?? 0} bytes`, "low");
      continue;
    }
    const code = item.type.charCodeAt(0) === 0xa9 ? item.type.slice(1) : null;
    const spec = code ? QT_TEXT[code] : ILST_OTHER[item.type];
    const shown = val.picture ? `Picture (${fmtBytes(val.picture)})` : val.text ?? `${val.bytes ?? 0} bytes`;
    if (code === "xyz" && val.text) addLocation(val.text, add);
    else if (spec) add(spec[0], spec[1], shown, spec[2]);
    else add("Hidden content", `Tag: ${item.type.replace(/\xa9/g, "(c)")}`, shown, "low");
  }
}

// ---- udta ---------------------------------------------------------------------------------
function parseUdta(bytes, udta, add) {
  for (const box of children(bytes, udta.start, udta.boxEnd)) {
    const { type } = box;
    if (type === "meta") { parseMeta(bytes, box, add); continue; }
    if (type === "XMP_") { xmpItems(extractXmpPacket(bytes.subarray(box.start, box.boxEnd)), add); continue; }
    if (type.charCodeAt(0) === 0xa9) {
      // QuickTime text atom: 2-byte length, 2-byte language, then text
      const textLen = readUint16BE(bytes, box.start);
      const text = utf8(bytes.subarray(box.start + 4, Math.min(box.boxEnd, box.start + 4 + textLen)));
      const code = type.slice(1);
      if (code === "xyz") addLocation(text, add);
      else if (QT_TEXT[code]) add(QT_TEXT[code][0], QT_TEXT[code][1], text, QT_TEXT[code][2]);
      else add("Hidden content", `Tag: (c)${code}`, text, "low");
      continue;
    }
    if (GPP_TEXT[type]) {
      const text = decodeText(bytes.subarray(box.start + 6, box.boxEnd), bytes[box.start + 6] === 0xfe || bytes[box.start + 6] === 0xff ? 1 : 3);
      add(GPP_TEXT[type][0], GPP_TEXT[type][1], text, GPP_TEXT[type][2]);
      continue;
    }
    if (type === "loci") {
      // 3GPP location: ver/flags(4) lang(2) name\0 role(1) lon(16.16) lat(16.16) alt(16.16)
      let o = box.start + 6;
      while (o < box.boxEnd && bytes[o] !== 0) o++;
      const name = utf8(bytes.subarray(box.start + 6, o));
      o += 2; // terminator + role
      const fx = (p) => { const n = readUint32BE(bytes, p); return (n > 0x7fffffff ? n - 0x100000000 : n) / 65536; };
      if (o + 8 <= box.boxEnd) add("Location", "GPS coordinates", `${fx(o + 4).toFixed(5)}, ${fx(o).toFixed(5)}`, "high");
      if (name) add("Location", "Place name", name, "medium");
      continue;
    }
    if (["free", "skip", "wide", "pnot"].includes(type)) continue;
    add("Hidden content", `Metadata box: ${type.replace(/\xa9/g, "(c)")}`, `${fmtBytes(box.boxEnd - box.start)}`, "low");
  }
}

// ---- moov ---------------------------------------------------------------------------------
function walkMoov(bytes, moov, add) {
  const dates = new Set();
  const timeItem = (label, secs, risk) => {
    const stamp = qtDate(secs);
    if (stamp && !dates.has(`${label}|${secs}`)) { dates.add(`${label}|${secs}`); add("Time", label, stamp, risk); }
  };
  const seenSecs = new Set();
  const trackTime = (label, secs) => {
    if (!secs || seenSecs.has(secs)) return;
    seenSecs.add(secs);
    timeItem(label, secs, "low");
  };
  const out = { timedTracks: [] };

  for (const box of children(bytes, moov.start, moov.boxEnd)) {
    if (box.type === "mvhd") {
      const t = readTimes(bytes, box);
      if (t) {
        timeItem("Container created", t.created, "medium");
        if (t.modified !== t.created) timeItem("Container modified", t.modified, "medium");
        seenSecs.add(t.created); seenSecs.add(t.modified);
      }
    } else if (box.type === "udta") parseUdta(bytes, box, add);
    else if (box.type === "meta") parseMeta(bytes, box, add);
    else if (box.type === "trak") {
      for (const tb of children(bytes, box.start, box.boxEnd)) {
        if (tb.type === "tkhd") { const t = readTimes(bytes, tb); if (t) { trackTime("Track created", t.created); trackTime("Track modified", t.modified); } }
        else if (tb.type === "udta") parseUdta(bytes, tb, add);
        else if (tb.type === "meta") parseMeta(bytes, tb, add);
        else if (tb.type === "mdia") {
          let handler = null;
          for (const mb of children(bytes, tb.start, tb.boxEnd)) {
            if (mb.type === "mdhd") { const t = readTimes(bytes, mb); if (t) { trackTime("Track created", t.created); trackTime("Track modified", t.modified); } }
            else if (mb.type === "hdlr") handler = fourcc(bytes, mb.start + 8);
            else if (mb.type === "udta") parseUdta(bytes, mb, add);
            else if (mb.type === "meta") parseMeta(bytes, mb, add);
            else if (mb.type === "minf" && handler === "meta") {
              // Name the sample format of the timed metadata track (for example "mebx" or "gpmd").
              try {
                const stbl = children(bytes, mb.start, mb.boxEnd).find((b) => b.type === "stbl");
                const stsd = stbl && children(bytes, stbl.start, stbl.boxEnd).find((b) => b.type === "stsd");
                if (stsd) out.timedTracks.push(fourcc(bytes, stsd.start + 12));
              } catch { out.timedTracks.push("unknown"); }
            }
          }
          if (handler === "meta" && !out.timedTracks.length) out.timedTracks.push("unknown");
        }
      }
    }
  }
  return out;
}

export async function inspectIsobmff(file, add, checked) {
  const read = makeReader(file, 64 * 1024);

  // 1. Walk top-level box headers only (never reads media data). A damaged box list stops the walk
  //    but does not hide a `moov` box that was already found.
  const top = [];
  let topComplete = true;
  let o = 0;
  for (let guard = 0; o < file.size; guard++) {
    if (guard > MAX_TOP_LEVEL_BOXES) { topComplete = false; break; }
    const head = await read(o, 16);
    if (head.length < 8) break;
    const size32 = readUint32BE(head, 0);
    let len;
    if (size32 === 1) len = head.length >= 16 ? readUint64BE(head, 8) : null;
    else if (size32 === 0) len = file.size - o;
    else len = size32;
    if (len === null || len < 8 || o + len > file.size) { topComplete = false; break; }
    top.push({ type: fourcc(head, 4), offset: o, headerLength: size32 === 1 ? 16 : 8, length: len });
    o += len;
  }
  if (!top.some((b) => b.type === "moov")) throw new Error("No moov box");

  const load = async (b, cap) => {
    if (b.length > cap) throw new Error(`${b.type} box too large to read`);
    return new Uint8Array(await file.slice(b.offset, b.offset + b.length).arrayBuffer());
  };

  // 2. Movie header, timestamps, metadata boxes and timed metadata tracks (moov).
  let timed = [];
  await step(checked, ["Movie header and timestamps", "Metadata boxes"], async () => {
    for (const b of top.filter((x) => x.type === "moov")) {
      const bytes = await load(b, MAX_MOOV);
      timed.push(...walkMoov(bytes, readBoxBounds(bytes, 0, bytes.length), add).timedTracks);
    }
  });
  await step(checked, ["Timed metadata tracks"], async () => {
    // Only claimed as checked when the moov walk above succeeded.
    if (!checked.has("Metadata boxes")) throw new Error("moov not parsed");
    timed.forEach((t) => add("Hidden content", "Timed metadata track", `Sample format: ${clean(t, 20)} (can hold location or sensor data over time)`, "medium"));
  });

  // 3. Top-level meta, udta and uuid boxes (including XMP).
  await step(checked, ["Top-level metadata and XMP"], async () => {
    for (const b of top) {
      if (b.type === "meta" || b.type === "udta") {
        const bytes = await load(b, MAX_TOP_BOX);
        const box = readBoxBounds(bytes, 0, bytes.length);
        if (b.type === "meta") parseMeta(bytes, box, add); else parseUdta(bytes, box, add);
      } else if (b.type === "uuid") {
        const bytes = await load(b, MAX_TOP_BOX);
        const id = hex(bytes.subarray(b.headerLength, b.headerLength + 16));
        if (id === XMP_UUID) xmpItems(extractXmpPacket(bytes.subarray(b.headerLength + 16)), add);
        else add("Hidden content", "Vendor data box (uuid)", `${fmtBytes(b.length)}, id ${id.slice(0, 8)}...`, "low");
      }
    }
    if (!topComplete) throw new Error("Top-level box list incomplete");
  });
}
