// WebM / Matroska inspector. Reads Info, Tracks, Tags, Chapters and Attachments headers
// (the elements the Matroska stripper neutralizes) plus Info fields it leaves alone.
// Media clusters are skipped by size and never read.
import { readEbmlVint, isEbmlUnknownSize } from "./binary.ts";
import { makeReader, utf8, fmtBytes, utcStamp, pretty } from "./inspect-shared.js";

const ID = {
  EBML: 0x1a45dfa3, SEGMENT: 0x18538067, INFO: 0x1549a966, TRACKS: 0x1654ae6b, TAGS: 0x1254c367,
  CHAPTERS: 0x1043a770, ATTACHMENTS: 0x1941a469, CLUSTER: 0x1f43b675,
  TITLE: 0x7ba9, MUXING_APP: 0x4d80, WRITING_APP: 0x5741, DATE_UTC: 0x4461, SEGMENT_FILENAME: 0x7384,
  TRACK_ENTRY: 0xae, TRACK_NAME: 0x536e, TRACK_LANGUAGE: 0x22b59c,
  TAG: 0x7373, SIMPLE_TAG: 0x67c8, TAG_NAME: 0x45a3, TAG_STRING: 0x4487,
  CHAPTER_ATOM: 0xb6, CHAP_STRING: 0x85,
  ATTACHED_FILE: 0x61a7, FILE_NAME: 0x466e, FILE_MIME: 0x4660, FILE_DATA: 0x465c,
};
const MAX_INFO = 1024 * 1024;
const MAX_TRACKS = 8 * 1024 * 1024;
const MAX_TAGS = 16 * 1024 * 1024;

// ---- element reading ---------------------------------------------------------------
function parseHeader(bytes, offset, limit) {
  const idV = readEbmlVint(bytes, offset, true);
  if (!idV) return null;
  const sizeV = readEbmlVint(bytes, offset + idV.length, false);
  if (!sizeV) return null;
  const unknown = isEbmlUnknownSize(sizeV.value, sizeV.length);
  const payloadStart = offset + idV.length + sizeV.length;
  const payloadEnd = unknown ? limit : payloadStart + sizeV.value;
  if (payloadEnd > limit || payloadEnd < payloadStart) return null;
  return { id: idV.value, payloadStart, payloadEnd, unknown };
}

function* childrenOf(bytes, start, end) {
  let o = start;
  while (o < end) {
    const el = parseHeader(bytes, o, end);
    if (!el) throw new Error("Invalid Matroska element");
    yield el;
    o = el.payloadEnd;
  }
}

const textOf = (bytes, el) => utf8(bytes.subarray(el.payloadStart, el.payloadEnd));

// ---- section parsers -------------------------------------------------------------------
function parseInfo(bytes, add) {
  for (const el of childrenOf(bytes, 0, bytes.length)) {
    if (el.id === ID.TITLE) add("Hidden content", "Title", textOf(bytes, el), "low");
    else if (el.id === ID.MUXING_APP) add("Software", "Muxing application", textOf(bytes, el), "low");
    else if (el.id === ID.WRITING_APP) add("Software", "Writing application", textOf(bytes, el), "low");
    else if (el.id === ID.SEGMENT_FILENAME) add("Hidden content", "Original segment file name", textOf(bytes, el), "medium");
    else if (el.id === ID.DATE_UTC && el.payloadEnd - el.payloadStart === 8) {
      // Signed 64-bit nanoseconds since 2001-01-01T00:00:00 UTC
      const view = new DataView(bytes.buffer, bytes.byteOffset + el.payloadStart, 8);
      const ms = Number(view.getBigInt64(0) / 1000000n);
      add("Time", "Recording date (DateUTC)", utcStamp(new Date(Date.UTC(2001, 0, 1) + ms)), "medium");
    }
  }
}

function parseTracks(bytes, add) {
  for (const track of childrenOf(bytes, 0, bytes.length)) {
    if (track.id !== ID.TRACK_ENTRY) continue;
    const inner = bytes.subarray(track.payloadStart, track.payloadEnd);
    for (const el of childrenOf(inner, 0, inner.length)) {
      if (el.id === ID.TRACK_NAME) add("Hidden content", "Track name", textOf(inner, el), "low");
      else if (el.id === ID.TRACK_LANGUAGE) add("Hidden content", "Track language", textOf(inner, el), "low");
    }
  }
}

const TAG_SKIP = /^(BPS|DURATION|NUMBER_OF_FRAMES|NUMBER_OF_BYTES|_STATISTICS_TAGS)(-|$)/i;
function tagSpec(name) {
  const n = name.toUpperCase();
  if (/^_STATISTICS_WRITING_APP/.test(n)) return ["Software", "Writing application (statistics)", "low"];
  if (/^_STATISTICS_WRITING_DATE_UTC/.test(n)) return ["Time", "Writing date (statistics)", "medium"];
  if (/^(ARTIST|ACTOR|DIRECTOR|PRODUCER|COMPOSER|WRITTEN_BY|LEAD_PERFORMER|PERFORMER|AUTHOR|CREATOR)$/.test(n)) return ["Identity", pretty(name), "high"];
  if (/^(DATE|DATE_RECORDED|DATE_RELEASED|DATE_ENCODED|DATE_TAGGED|DATE_DIGITIZED|CREATION_TIME)$/.test(n)) return ["Time", pretty(name), "medium"];
  if (/^(ENCODER|ENCODED_BY|WRITING_FRONTEND|SOFTWARE)$/.test(n)) return ["Software", pretty(name), "low"];
  if (/^(LOCATION|RECORDING_LOCATION|GPS|COUNTRY|CITY)/.test(n)) return ["Location", pretty(name), "high"];
  if (/^(COMMENT|DESCRIPTION|SYNOPSIS|SUMMARY|NOTES)$/.test(n)) return ["Hidden content", pretty(name), "medium"];
  return ["Hidden content", `Tag: ${pretty(name)}`, "low"];
}

function parseTags(bytes, add) {
  const walkSimple = (buf) => {
    let name = "";
    let value = "";
    for (const el of childrenOf(buf, 0, buf.length)) {
      if (el.id === ID.TAG_NAME) name = textOf(buf, el);
      else if (el.id === ID.TAG_STRING) value = textOf(buf, el);
      else if (el.id === ID.SIMPLE_TAG) walkSimple(buf.subarray(el.payloadStart, el.payloadEnd));
    }
    if (name && value && !TAG_SKIP.test(name)) {
      const [category, label, risk] = tagSpec(name);
      add(category, label, value, risk);
    }
  };
  for (const tag of childrenOf(bytes, 0, bytes.length)) {
    if (tag.id !== ID.TAG) continue;
    const inner = bytes.subarray(tag.payloadStart, tag.payloadEnd);
    for (const el of childrenOf(inner, 0, inner.length)) {
      if (el.id === ID.SIMPLE_TAG) walkSimple(inner.subarray(el.payloadStart, el.payloadEnd));
    }
  }
}

function parseChapters(bytes, add) {
  const titles = [];
  const walk = (buf) => {
    for (const el of childrenOf(buf, 0, buf.length)) {
      if (el.id === ID.CHAP_STRING) titles.push(textOf(buf, el));
      else if (el.payloadEnd > el.payloadStart && el.id !== ID.CHAP_STRING) {
        // Descend into edition, atom and display containers only (cheap and bounded).
        if (el.id === 0x45b9 || el.id === ID.CHAPTER_ATOM || el.id === 0x80) walk(buf.subarray(el.payloadStart, el.payloadEnd));
      }
    }
  };
  walk(bytes);
  if (titles.length) add("Hidden content", "Chapter titles", `${titles.length} chapters: ${titles.slice(0, 5).join(", ")}`, "medium");
  else add("Hidden content", "Chapters", "Chapter data present", "low");
}

async function parseAttachments(read, start, end, add) {
  let o = start;
  for (let guard = 0; o < end; guard++) {
    if (guard > 10000) throw new Error("Too many attachments");
    const head = await read(o, 4096);
    const el = parseHeader(head, 0, Number.MAX_SAFE_INTEGER);
    if (!el) throw new Error("Invalid attachment element");
    const absEnd = o + el.payloadEnd;
    if (absEnd > end) throw new Error("Attachment exceeds container");
    if (el.id === ID.ATTACHED_FILE) {
      let name = "";
      let mime = "";
      let size = absEnd - (o + el.payloadStart);
      let p = el.payloadStart;
      while (p < head.length && p < el.payloadEnd) {
        const c = parseHeader(head, p, Number.MAX_SAFE_INTEGER);
        if (!c) break;
        if (c.id === ID.FILE_DATA) { size = c.payloadEnd - c.payloadStart; break; }
        if (c.payloadEnd > head.length) break;
        if (c.id === ID.FILE_NAME) name = textOf(head, c);
        else if (c.id === ID.FILE_MIME) mime = textOf(head, c);
        p = c.payloadEnd;
      }
      add("Hidden content", "Attachment", `${name || "unnamed"}${mime ? ` (${mime})` : ""}, ${fmtBytes(size)}`, "medium");
    }
    o = absEnd;
  }
}

export async function inspectMatroska(file, add, checked) {
  const read = makeReader(file, 64 * 1024);
  const headerOf = async (pos, limit) => {
    const h = parseHeader(await read(pos, 16), 0, Number.MAX_SAFE_INTEGER);
    if (!h) return null;
    return { id: h.id, payloadStart: pos + h.payloadStart, payloadEnd: h.unknown ? limit : pos + h.payloadEnd, unknown: h.unknown };
  };

  const first = await headerOf(0, file.size);
  if (!first || first.id !== ID.EBML || first.payloadEnd > file.size) throw new Error("Not a Matroska/WebM file");
  const seg = await headerOf(first.payloadEnd, file.size);
  if (!seg || seg.id !== ID.SEGMENT) throw new Error("No Segment element");
  const segEnd = Math.min(seg.payloadEnd, file.size);

  const seen = { info: false, tracks: false, tags: false, chapters: false, attachments: false };
  const errors = { info: null, tracks: null, tags: null, chapters: null, attachments: null };
  let complete = true;
  let o = seg.payloadStart;

  const load = async (el, cap) => {
    if (el.payloadEnd - el.payloadStart > cap) throw new Error("Element too large to read");
    return new Uint8Array(await file.slice(el.payloadStart, el.payloadEnd).arrayBuffer());
  };
  const section = async (key, fn) => {
    seen[key] = true;
    try { await fn(); } catch (err) { console.error(`Matroska ${key} failed:`, err); errors[key] = err; }
  };

  // Fail soft: a damaged or truncated file still reports the sections that were read before the damage.
  try {
  for (let guard = 0; o < segEnd; guard++) {
    if (guard > 100000) throw new Error("Too many Segment children");
    const el = await headerOf(o, segEnd);
    if (!el || el.payloadEnd > segEnd) throw new Error("Invalid Segment child");
    if (el.id === ID.CLUSTER && el.unknown) { complete = false; break; } // live stream: cannot skip by size
    if (el.unknown) throw new Error("Unknown-size element");
    if (el.id === ID.INFO) await section("info", async () => parseInfo(await load(el, MAX_INFO), add));
    else if (el.id === ID.TRACKS) await section("tracks", async () => parseTracks(await load(el, MAX_TRACKS), add));
    else if (el.id === ID.TAGS) await section("tags", async () => parseTags(await load(el, MAX_TAGS), add));
    else if (el.id === ID.CHAPTERS) await section("chapters", async () => parseChapters(await load(el, MAX_TAGS), add));
    else if (el.id === ID.ATTACHMENTS) await section("attachments", () => parseAttachments(read, el.payloadStart, el.payloadEnd, add));
    o = el.payloadEnd;
  }
  } catch (err) {
    console.error("Matroska walk stopped early:", err);
    complete = false;
  }

  // A section is "checked" if it was parsed, or if the whole Segment was walked and it is simply absent.
  const verdict = (key, names) => {
    const ok = !errors[key] && (seen[key] || complete);
    names.forEach((n) => (ok ? checked.add(n) : checked.failed.add(n)));
  };
  verdict("info", ["Segment info"]);
  verdict("tracks", ["Track names"]);
  verdict("tags", ["Tags"]);
  verdict("chapters", ["Chapters"]);
  verdict("attachments", ["Attachments"]);
}
