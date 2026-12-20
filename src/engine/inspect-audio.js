// Audio inspectors: MP3 / AAC (ID3v2, ID3v1, APEv2), FLAC (Vorbis comments, pictures, application
// blocks) and WAV (LIST/INFO, bext, id3, XMP and iXML chunks). Mirrors what the strippers remove.
// Only headers and tag regions are read; audio frames are never loaded.
import { matchesAscii, readUint32BE, readUint32LE, readSynchsafeUint32 } from "./binary.ts";
import {
  makeReader, utf8, latin1, decodeText, fmtBytes, step, pretty, extractXmpPacket, xmpItems,
} from "./inspect-shared.js";

const MAX_TAG = 16 * 1024 * 1024;

// ======================= ID3v2 =======================
const V22_IDS = {
  TT2: "TIT2", TT1: "TIT1", TT3: "TIT3", TP1: "TPE1", TP2: "TPE2", TP3: "TPE3", TP4: "TPE4", TAL: "TALB",
  TYE: "TYER", TDA: "TDAT", TIM: "TIME", TCO: "TCON", TCM: "TCOM", TXT: "TEXT", TOA: "TOPE", TEN: "TENC",
  TSS: "TSSE", TCR: "TCOP", TPB: "TPUB", TRC: "TSRC", COM: "COMM", ULT: "USLT", PIC: "APIC", TXX: "TXXX",
  WXX: "WXXX", UFI: "UFID", GEO: "GEOB",
};
const TEXT_FRAMES = {
  TIT1: ["Hidden content", "Content group", "low"], TIT2: ["Hidden content", "Title", "low"],
  TIT3: ["Hidden content", "Subtitle", "low"], TALB: ["Hidden content", "Album", "low"],
  TCON: ["Hidden content", "Genre", "low"],
  TPE1: ["Identity", "Artist", "high"], TPE2: ["Identity", "Album artist", "high"],
  TPE3: ["Identity", "Conductor", "medium"], TPE4: ["Identity", "Remixer", "medium"],
  TCOM: ["Identity", "Composer", "medium"], TEXT: ["Identity", "Lyricist", "medium"],
  TOPE: ["Identity", "Original artist", "medium"], TOWN: ["Identity", "File owner", "high"],
  TRSN: ["Identity", "Radio station", "medium"], TRSO: ["Identity", "Radio station owner", "medium"],
  TPUB: ["Identity", "Publisher", "medium"], TCOP: ["Identity", "Copyright", "low"],
  TSRC: ["Identity", "Recording code (ISRC)", "medium"],
  TYER: ["Time", "Year", "low"], TDAT: ["Time", "Date", "medium"], TIME: ["Time", "Time", "medium"],
  TDRC: ["Time", "Recording date", "medium"], TDRL: ["Time", "Release date", "medium"],
  TDEN: ["Time", "Encoding date", "medium"], TDTG: ["Time", "Tagging date", "medium"],
  TDOR: ["Time", "Original release date", "low"], TORY: ["Time", "Original release year", "low"],
  TRDA: ["Time", "Recording dates", "medium"],
  TENC: ["Software", "Encoded by", "low"], TSSE: ["Software", "Encoding software", "low"],
};
const TEXT_SKIP = new Set(["TRCK", "TPOS", "TBPM", "TKEY", "TLEN", "TLAN", "TMED", "TFLT", "TCMP", "TSIZ", "TSO2", "TSOA", "TSOP", "TSOT", "TSOC", "TSST", "TMOO", "TOAL", "TOFN", "TOLY", "TDLY", "TPRO", "TCAT"]);

function splitNull(bytes, encoding) {
  // Finds the end of a null-terminated string (2-byte terminator for UTF-16).
  const wide = encoding === 1 || encoding === 2;
  for (let i = 0; i < bytes.length; i += wide ? 2 : 1) {
    if (bytes[i] === 0 && (!wide || bytes[i + 1] === 0)) return { text: decodeText(bytes.subarray(0, i), encoding), rest: bytes.subarray(i + (wide ? 2 : 1)) };
  }
  return { text: decodeText(bytes, encoding), rest: new Uint8Array(0) };
}

function parseId3v2(bytes, add) {
  const version = bytes[3];
  if (![2, 3, 4].includes(version)) throw new Error(`Unsupported ID3v2.${version}`);
  const flags = bytes[5];
  const tagEnd = Math.min(bytes.length, 10 + readSynchsafeUint32(bytes, 6));
  let o = 10;
  if (flags & 0x40 && version >= 3) o += version === 4 ? readSynchsafeUint32(bytes, 10) : 4 + readUint32BE(bytes, 10);
  const idLen = version === 2 ? 3 : 4;
  const hdrLen = version === 2 ? 6 : 10;

  while (o + hdrLen <= tagEnd) {
    if (bytes[o] === 0) break; // padding
    let id = latin1(bytes.subarray(o, o + idLen));
    const size = version === 2
      ? (bytes[o + 3] << 16) | (bytes[o + 4] << 8) | bytes[o + 5]
      : version === 4 ? readSynchsafeUint32(bytes, o + 4) : readUint32BE(bytes, o + 4);
    const start = o + hdrLen;
    const end = start + size;
    if (end > tagEnd) throw new Error("ID3 frame exceeds tag size");
    if (version === 2) id = V22_IDS[id] ?? id;
    const payload = bytes.subarray(start, end);
    handleFrame(id, payload, add);
    o = end;
  }
}

function handleFrame(id, p, add) {
  if (!p.length) return;
  if (id === "TXXX" || id === "WXXX") {
    const enc = id === "TXXX" ? p[0] : p[0];
    const { text: desc, rest } = splitNull(p.subarray(1), enc);
    const value = id === "TXXX" ? decodeText(rest, enc).replace(/\0+$/, "") : latin1(rest);
    if (value) add("Hidden content", `Tag: ${desc || id}`, value, "low");
  } else if (id[0] === "T" && TEXT_FRAMES[id]) {
    const text = decodeText(p.subarray(1), p[0]).split("\0").filter(Boolean).join(", ");
    add(TEXT_FRAMES[id][0], TEXT_FRAMES[id][1], text, TEXT_FRAMES[id][2]);
  } else if (id[0] === "T" && !TEXT_SKIP.has(id)) {
    add("Hidden content", `Tag: ${id}`, decodeText(p.subarray(1), p[0]).replace(/\0+/g, ", "), "low");
  } else if (id === "COMM" || id === "USLT") {
    const enc = p[0];
    const { text: desc, rest } = splitNull(p.subarray(4), enc);
    const value = decodeText(rest, enc);
    add("Hidden content", id === "COMM" ? "Comment" : "Lyrics", value, "medium");
    if (desc && id === "COMM" && !/^iTun/.test(desc)) add("Hidden content", `Comment label`, desc, "low");
  } else if (id === "APIC") {
    const enc = p[0];
    const mime = splitNull(p.subarray(1), 0);
    const afterType = mime.rest.subarray(1);
    const desc = splitNull(afterType, enc);
    add("Hidden content", "Embedded picture", `${mime.text || "image"}, ${fmtBytes(desc.rest.length)}${desc.text ? `, ${desc.text}` : ""}`, "low");
  } else if (id === "PRIV") {
    const owner = splitNull(p, 0);
    add("Hidden content", `Private data: ${owner.text}`, `${fmtBytes(owner.rest.length)}`, "low");
  } else if (id === "UFID") {
    const owner = splitNull(p, 0);
    add("Identity", "Unique file ID", `${owner.text} (${latin1(owner.rest).slice(0, 40)})`, "medium");
  } else if (id === "GEOB") {
    const enc = p[0];
    const mime = splitNull(p.subarray(1), 0);
    const name = splitNull(mime.rest, enc);
    add("Hidden content", "Embedded object", `${name.text || mime.text || "unnamed"}, ${fmtBytes(name.rest.length)}`, "medium");
  } else if (id === "POPM") {
    const email = splitNull(p, 0).text;
    if (email) add("Identity", "Rating email", email, "medium");
  } else if (id[0] === "W") {
    add("Hidden content", `Link: ${id}`, latin1(p), "low");
  } else if (id === "CHAP" || id === "CTOC") {
    add("Hidden content", "Chapter data", `${id} frame`, "low");
  }
}

// ======================= ID3v1 / APEv2 =======================
function parseId3v1(b, add) {
  const field = (s, e) => latin1(b.subarray(s, e)).replace(/\0.*$/s, "").trim();
  add("Hidden content", "Title", field(3, 33), "low");
  add("Identity", "Artist", field(33, 63), "high");
  add("Hidden content", "Album", field(63, 93), "low");
  add("Time", "Year", field(93, 97), "low");
  add("Hidden content", "Comment", field(97, b[125] === 0 && b[126] !== 0 ? 125 : 127), "medium");
}

function apeSpec(key) {
  const k = key.toLowerCase();
  if (/^(artist|album artist|composer|performer|conductor|lyricist|author)$/.test(k)) return ["Identity", pretty(key), "high"];
  if (/^(year|date|recording date)$/.test(k)) return ["Time", pretty(key), "medium"];
  if (/^(software|encoder|tool)$/.test(k)) return ["Software", pretty(key), "low"];
  if (/^(comment|description|notes)$/.test(k)) return ["Hidden content", pretty(key), "medium"];
  if (/^(isrc|publisher|label|copyright)$/.test(k)) return ["Identity", pretty(key), "medium"];
  return ["Hidden content", `Tag: ${pretty(key)}`, "low"];
}

function parseApe(tag, itemCount, add) {
  let o = 0;
  for (let i = 0; i < itemCount && o + 9 <= tag.length; i++) {
    const vsize = readUint32LE(tag, o);
    const flags = readUint32LE(tag, o + 4);
    let k = o + 8;
    while (k < tag.length && tag[k] !== 0) k++;
    if (k >= tag.length) throw new Error("Invalid APE item");
    const key = latin1(tag.subarray(o + 8, k));
    const vStart = k + 1;
    if (vStart + vsize > tag.length) throw new Error("Invalid APE item size");
    if ((flags & 6) === 2) add("Hidden content", `Binary item: ${key}`, fmtBytes(vsize), "low");
    else { const [c, l, r] = apeSpec(key); add(c, l, utf8(tag.subarray(vStart, vStart + vsize)).replace(/\0/g, ", "), r); }
    o = vStart + vsize;
  }
}

/** Shared by MP3 and AAC: leading ID3v2, trailing ID3v1 and APEv2. */
async function inspectTags(file, add, checked) {
  const read = makeReader(file, 64 * 1024);
  let leadingEnd = 0;

  await step(checked, ["ID3v2 tag"], async () => {
    const head = await read(0, 10);
    if (head.length < 10 || !matchesAscii(head, 0, "ID3")) return;
    const size = readSynchsafeUint32(head, 6);
    const total = 10 + size + (head[5] & 0x10 ? 10 : 0);
    if (total > file.size) throw new Error("ID3v2 size exceeds file");
    if (size > MAX_TAG) throw new Error("ID3v2 tag too large to read");
    leadingEnd = total;
    parseId3v2(new Uint8Array(await file.slice(0, 10 + size).arrayBuffer()), add);
  });

  let id3v1 = null;
  await step(checked, ["ID3v1 tag"], async () => {
    if (file.size - leadingEnd < 128) return;
    const tail = await read(file.size - 128, 128);
    if (matchesAscii(tail, 0, "TAG")) { id3v1 = file.size - 128; parseId3v1(tail, add); }
  });

  await step(checked, ["APEv2 tag"], async () => {
    let before = id3v1 ?? file.size;
    if (id3v1 !== null && id3v1 - leadingEnd >= 227 && matchesAscii(await read(id3v1 - 227, 4), 0, "TAG+")) before = id3v1 - 227;
    if (before - leadingEnd < 32) return;
    const footer = await read(before - 32, 32);
    if (!matchesAscii(footer, 0, "APETAGEX")) return;
    const size = readUint32LE(footer, 12); // size of items + footer (not the header)
    const count = readUint32LE(footer, 16);
    if (size < 32 || size > MAX_TAG || before - size < leadingEnd) throw new Error("Invalid APE tag size");
    const items = new Uint8Array(await file.slice(before - size, before - 32).arrayBuffer());
    parseApe(items, count, add);
  });
}

export const inspectMp3 = (file, add, checked) => inspectTags(file, add, checked);

export async function inspectAac(file, add, checked) {
  await inspectTags(file, add, checked);
  // The AAC stripper also clears an encoder identifier (Lavc...) carried in the first audio frame.
  await step(checked, ["Encoder identifier"], async () => {
    const read = makeReader(file, 64 * 1024);
    let start = 0;
    const head = await read(0, 10);
    if (head.length >= 10 && matchesAscii(head, 0, "ID3")) start = 10 + readSynchsafeUint32(head, 6) + (head[5] & 0x10 ? 10 : 0);
    const frame = latin1(await read(start, 512));
    const m = /Lav[cf][\x20-\x7e]{0,24}/.exec(frame);
    if (m) add("Software", "Encoder identifier in audio", m[0], "low");
  });
}

// ======================= FLAC =======================
function vorbisSpec(key) {
  const k = key.toUpperCase();
  if (/^(ARTIST|ALBUMARTIST|PERFORMER|CONDUCTOR|AUTHOR|CREATOR)$/.test(k)) return ["Identity", pretty(key), "high"];
  if (/^(COMPOSER|LYRICIST|ARRANGER|PRODUCER|ENSEMBLE)$/.test(k)) return ["Identity", pretty(key), "medium"];
  if (/^(ORGANIZATION|LABEL|PUBLISHER|ISRC|CONTACT)$/.test(k)) return ["Identity", pretty(key), "medium"];
  if (k === "COPYRIGHT") return ["Identity", pretty(key), "low"];
  if (/^(DATE|YEAR|ORIGINALDATE|RELEASEDATE)$/.test(k)) return ["Time", pretty(key), "medium"];
  if (/^(ENCODER|ENCODED-BY|ENCODING|SOFTWARE|ENCODER_OPTIONS)$/.test(k)) return ["Software", pretty(key), "low"];
  if (/^(LOCATION|GPS|RECORDING_LOCATION)/.test(k)) return ["Location", pretty(key), "high"];
  if (/^(COMMENT|DESCRIPTION|LYRICS|UNSYNCEDLYRICS|NOTES)$/.test(k)) return ["Hidden content", pretty(key), "medium"];
  if (/^(TITLE|ALBUM|GENRE|VERSION)$/.test(k)) return ["Hidden content", pretty(key), "low"];
  return null;
}
const VORBIS_SKIP = /^(TRACKNUMBER|TRACKTOTAL|TOTALTRACKS|DISCNUMBER|DISCTOTAL|TOTALDISCS|REPLAYGAIN_|R128_|BPM|LANGUAGE)/i;

function parseVorbisComment(b, add) {
  let o = 0;
  const vlen = readUint32LE(b, o); o += 4;
  if (o + vlen + 4 > b.length) throw new Error("Invalid Vorbis comment");
  add("Software", "Encoder (vendor string)", utf8(b.subarray(o, o + vlen)), "low");
  o += vlen;
  const count = readUint32LE(b, o); o += 4;
  for (let i = 0; i < count; i++) {
    if (o + 4 > b.length) throw new Error("Invalid Vorbis comment list");
    const len = readUint32LE(b, o); o += 4;
    if (o + len > b.length) throw new Error("Invalid Vorbis comment length");
    const text = utf8(b.subarray(o, o + len)); o += len;
    const eq = text.indexOf("=");
    if (eq < 1) continue;
    const key = text.slice(0, eq);
    const value = text.slice(eq + 1);
    if (VORBIS_SKIP.test(key)) continue;
    const spec = vorbisSpec(key);
    if (spec) add(spec[0], spec[1], value, spec[2]);
    else add("Hidden content", `Tag: ${pretty(key)}`, value, "low");
  }
}

export async function inspectFlac(file, add, checked) {
  const read = makeReader(file, 64 * 1024);
  const magic = await read(0, 4);
  if (!matchesAscii(magic, 0, "fLaC")) throw new Error("Not a FLAC file");
  let o = 4;
  let ok = true;
  const blocks = [];
  for (let guard = 0; ; guard++) {
    if (guard > 1000 || o + 4 > file.size) { ok = false; break; }
    const h = await read(o, 4);
    const isLast = (h[0] & 0x80) !== 0;
    const type = h[0] & 0x7f;
    const len = (h[1] << 16) | (h[2] << 8) | h[3];
    const start = o + 4;
    if (start + len > file.size || type === 127) { ok = false; break; }
    blocks.push({ type, start, len });
    o = start + len;
    if (isLast) break;
  }

  await step(checked, ["Vorbis comments", "Pictures", "Application blocks"], async () => {
    for (const b of blocks) {
      if (b.type === 4) {
        if (b.len > MAX_TAG) throw new Error("Vorbis comment too large");
        parseVorbisComment(new Uint8Array(await file.slice(b.start, b.start + b.len).arrayBuffer()), add);
      } else if (b.type === 6) {
        const p = await read(b.start, Math.min(b.len, 4096));
        const mimeLen = readUint32BE(p, 4);
        const mime = latin1(p.subarray(8, 8 + mimeLen));
        const descLen = readUint32BE(p, 8 + mimeLen);
        const desc = utf8(p.subarray(12 + mimeLen, 12 + mimeLen + descLen));
        const dataLen = readUint32BE(p, 12 + mimeLen + descLen + 16);
        add("Hidden content", "Embedded picture", `${mime || "image"}, ${fmtBytes(dataLen)}${desc ? `, ${desc}` : ""}`, "low");
      } else if (b.type === 2) {
        const id = latin1(await read(b.start, 4));
        add("Hidden content", `Application data: ${id}`, fmtBytes(b.len), "low");
      }
    }
    // Blocks before the damage are reported above; absence after it cannot be claimed.
    if (!ok) throw new Error("Invalid FLAC metadata chain");
  });
}

// ======================= WAV =======================
const INFO_TAGS = {
  IART: ["Identity", "Artist", "high"], IENG: ["Identity", "Engineer", "high"], ITCH: ["Identity", "Technician", "high"],
  ISRC: ["Identity", "Source", "medium"], ICMS: ["Identity", "Commissioned by", "medium"], ICOP: ["Identity", "Copyright", "low"],
  ICMT: ["Hidden content", "Comment", "medium"], INAM: ["Hidden content", "Name", "low"], IGNR: ["Hidden content", "Genre", "low"],
  IPRD: ["Hidden content", "Product", "low"], IKEY: ["Hidden content", "Keywords", "low"], ISBJ: ["Hidden content", "Subject", "low"],
  ICRD: ["Time", "Creation date", "medium"], ISFT: ["Software", "Software", "low"],
  IARL: ["Location", "Archival location", "medium"], ICNT: ["Location", "Country", "low"],
};

function parseInfoList(b, add) {
  let o = 4; // after "INFO"
  while (o + 8 <= b.length) {
    const id = latin1(b.subarray(o, o + 4));
    const size = readUint32LE(b, o + 4);
    if (o + 8 + size > b.length) throw new Error("Invalid INFO sub-chunk");
    const text = latin1(b.subarray(o + 8, o + 8 + size)).replace(/\0.*$/s, "");
    const spec = INFO_TAGS[id];
    if (spec) add(spec[0], spec[1], text, spec[2]);
    else if (text) add("Hidden content", `Info tag: ${id}`, text, "low");
    o += 8 + size + (size & 1);
  }
}

function parseBext(b, add) {
  const field = (s, e) => latin1(b.subarray(s, Math.min(e, b.length))).replace(/\0.*$/s, "").trim();
  add("Hidden content", "Broadcast description", field(0, 256), "medium");
  add("Identity", "Originator", field(256, 288), "high");
  add("Identity", "Originator reference", field(288, 320), "medium");
  const date = field(320, 330);
  const time = field(330, 338);
  if (date) add("Time", "Origination date", `${date} ${time}`.trim(), "medium");
}

export async function inspectWav(file, add, checked) {
  const read = makeReader(file, 64 * 1024);
  const head = await read(0, 12);
  if (head.length < 12 || !matchesAscii(head, 0, "RIFF") || !matchesAscii(head, 8, "WAVE")) throw new Error("Not a WAV file");

  const chunks = [];
  let o = 12;
  let complete = true;
  for (let guard = 0; o < file.size; guard++) {
    if (guard > 50000) { complete = false; break; }
    const h = await read(o, 12);
    if (h.length < 8) break;
    const id = latin1(h.subarray(0, 4));
    const size = readUint32LE(h, 4);
    if (o + 8 + size > file.size) { complete = false; break; }
    chunks.push({ id, start: o + 8, size, listType: id === "LIST" ? latin1(h.subarray(8, 12)) : "" });
    o += 8 + size + (size & 1);
  }

  const load = async (c, cap = MAX_TAG) => {
    if (c.size > cap) throw new Error(`${c.id} chunk too large`);
    return new Uint8Array(await file.slice(c.start, c.start + c.size).arrayBuffer());
  };

  // Chunks read before any damage are reported; a damaged chunk list means absence cannot be claimed.
  const needComplete = () => { if (!complete) throw new Error("Chunk list incomplete"); };
  await step(checked, ["LIST/INFO tags"], async () => {
    for (const c of chunks.filter((x) => x.id === "LIST" && x.listType === "INFO")) parseInfoList(await load(c, 1024 * 1024), add);
    needComplete();
  });
  await step(checked, ["bext chunk"], async () => {
    for (const c of chunks.filter((x) => x.id === "bext")) parseBext(await load(c, 64 * 1024), add);
    needComplete();
  });
  await step(checked, ["ID3 chunk"], async () => {
    for (const c of chunks.filter((x) => x.id.toLowerCase() === "id3 ")) {
      const b = await load(c);
      if (matchesAscii(b, 0, "ID3")) parseId3v2(b, add);
    }
    needComplete();
  });
  await step(checked, ["XMP and iXML chunks"], async () => {
    for (const c of chunks) {
      if (c.id === "_PMX") xmpItems(extractXmpPacket(await load(c, MAX_TAG)), add);
      else if (c.id === "iXML") add("Hidden content", "iXML metadata chunk", `${fmtBytes(c.size)} (production notes, scene and user fields)`, "medium");
    }
    needComplete();
  });
}
