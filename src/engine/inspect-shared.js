// Helpers shared by every inspector module. Read-only: nothing here modifies a file or uses the network.

export const CATEGORIES = ["Location", "Device", "Time", "Identity", "Software", "Hidden content"];
export const RISK_RANK = { high: 0, medium: 1, low: 2 };
export const MAX_VALUE = 200;

// ---- text helpers ------------------------------------------------------------
export const utf8 = (bytes) => new TextDecoder("utf-8").decode(bytes);
export const latin1 = (bytes) => new TextDecoder("iso-8859-1").decode(bytes);
export const clean = (v, max = MAX_VALUE) =>
  String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);

export const utcStamp = (d) => d.toISOString().slice(0, 19).replace("T", " ") + " UTC";
export const isoStamp = (s) => s.replace("T", " ").replace(/Z$/, " UTC");
/** "2004-11-25T23:42:54+01:00" -> "2004-11-25 23:42:54+01:00" so dates look the same everywhere. */
export const tidyDate = (s) => String(s).replace(/^(\d{4})[:-](\d{2})[:-](\d{2})[T ]/, "$1-$2-$3 ");

export function fmtBytes(n) {
  if (n >= 1024 * 1024) return `${(n / 1024 / 1024).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Decodes a text field using the ID3 / MP4 style encoding byte (0 latin1, 1 UTF-16 BOM, 2 UTF-16BE, 3 UTF-8). */
export function decodeText(bytes, encoding = 3) {
  if (encoding === 0) return latin1(bytes);
  if (encoding === 3) return utf8(bytes);
  if (encoding === 2) return new TextDecoder("utf-16be").decode(bytes);
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) return new TextDecoder("utf-16be").decode(bytes.subarray(2));
  if (bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xfe) return new TextDecoder("utf-16le").decode(bytes.subarray(2));
  return new TextDecoder("utf-16le").decode(bytes);
}

// ---- findings collector ---------------------------------------------------------
export function collector() {
  const items = [];
  const seen = new Set();
  const add = (category, label, value, risk) => {
    const v = clean(category === "Time" ? tidyDate(value) : value);
    if (!v) return;
    const l = clean(label, 80);
    const key = `${category}|${l}|${v}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ category, label: l, value: v, risk });
  };
  return { items, add };
}

/** Tracks which sections were really read (checked) and which broke (failed). */
export function tracker() {
  return Object.assign(new Set(), { failed: new Set() });
}

// One failed section must not hide the others: a section only counts as "checked" if it ran.
export async function step(checked, names, fn) {
  try {
    await fn();
    names.forEach((n) => checked.add(n));
  } catch (err) {
    console.error("Inspection step failed:", err);
    names.forEach((n) => checked.failed?.add(n));
  }
}

// ---- ranged reading (never loads a whole big file) ----------------------------------
/**
 * Returns read(start, length) -> Uint8Array. Reads the file in cached blocks, so walking
 * many small headers costs few disk reads. Large requests bypass the cache.
 */
export function makeReader(file, block = 256 * 1024) {
  let cacheStart = -1;
  let cache = null;
  return async function read(start, length) {
    if (start < 0 || start >= file.size || length <= 0) return new Uint8Array(0);
    const end = Math.min(file.size, start + length);
    if (cache && start >= cacheStart && end <= cacheStart + cache.length) {
      return cache.subarray(start - cacheStart, end - cacheStart);
    }
    if (length >= block) return new Uint8Array(await file.slice(start, end).arrayBuffer());
    const blockEnd = Math.min(file.size, start + block);
    cache = new Uint8Array(await file.slice(start, blockEnd).arrayBuffer());
    cacheStart = start;
    return cache.subarray(0, end - start);
  };
}

// ---- XML / XMP (shared by images, PDF, GIF, MP4) -------------------------------------
export function parseXml(text) {
  const doc = new DOMParser().parseFromString(text.trim(), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("XML parse error");
  return doc;
}

const RDF_NS = "http://www.w3.org/1999/02/22-rdf-syntax-ns#";
const XMP_FIELDS = {
  creator: ["Identity", "Creator", "high"],
  author: ["Identity", "Author", "high"],
  cameraownername: ["Identity", "Camera owner", "high"],
  serialnumber: ["Identity", "Serial number", "high"],
  rights: ["Identity", "Rights", "low"],
  documentid: ["Identity", "Document ID", "medium"],
  instanceid: ["Identity", "Instance ID", "medium"],
  originaldocumentid: ["Identity", "Original document ID", "medium"],
  gpslatitude: ["Location", "GPS latitude", "high"],
  gpslongitude: ["Location", "GPS longitude", "high"],
  city: ["Location", "City", "medium"],
  state: ["Location", "State or province", "medium"],
  location: ["Location", "Location", "medium"],
  country: ["Location", "Country", "low"],
  make: ["Device", "Camera make", "medium"],
  model: ["Device", "Camera model", "medium"],
  createdate: ["Time", "Date created", "medium"],
  datecreated: ["Time", "Date created", "medium"],
  modifydate: ["Time", "Date modified", "low"],
  metadatadate: ["Time", "Metadata date", "low"],
  creatortool: ["Software", "Creator tool", "low"],
  producer: ["Software", "Producer", "low"],
  history: ["Hidden content", "Edit history", "medium"],
  description: ["Hidden content", "Description", "medium"],
  title: ["Hidden content", "Title", "low"],
  subject: ["Hidden content", "Keywords", "low"],
  keywords: ["Hidden content", "Keywords", "low"],
};

function xmpValue(el) {
  const lis = el.getElementsByTagNameNS(RDF_NS, "li");
  if (lis.length) {
    if ([...lis].some((li) => li.children.length)) return `${lis.length} entries`;
    return [...lis].map((li) => li.textContent.trim()).filter(Boolean).join(", ");
  }
  return el.children.length ? "" : el.textContent.trim();
}

function addXmp(name, value, add) {
  const spec = XMP_FIELDS[name.toLowerCase()];
  if (!spec || !value) return;
  add(spec[0], spec[1], spec[0] === "Time" ? tidyDate(value) : value, spec[2]);
}

/** Throws if the packet is not well-formed XML, so the caller does not claim it was checked. */
export function xmpItems(xml, add) {
  const doc = parseXml(xml);
  for (const desc of doc.getElementsByTagNameNS(RDF_NS, "Description")) {
    for (const a of desc.attributes) {
      if (a.prefix === "xmlns" || a.name === "xmlns" || a.namespaceURI === RDF_NS) continue;
      addXmp(a.localName, a.value, add);
    }
    for (const el of desc.children) addXmp(el.localName, xmpValue(el), add);
  }
}

/** Pulls the XMP packet out of raw bytes that may have junk before or after it. */
export function extractXmpPacket(bytes) {
  const text = utf8(bytes);
  const start = text.indexOf("<x:xmpmeta");
  const end = text.lastIndexOf("</x:xmpmeta>");
  if (start < 0 || end < 0 || end < start) throw new Error("No XMP packet found");
  return text.slice(start, end + "</x:xmpmeta>".length);
}

/** "ALBUM_ARTIST" or "album artist" -> "Album artist" (labels for free-form tag names). */
export function pretty(name) {
  const t = String(name).replace(/[_-]+/g, " ").trim().toLowerCase();
  return t.charAt(0).toUpperCase() + t.slice(1);
}
