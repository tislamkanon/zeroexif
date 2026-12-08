// Read-only metadata inspector. Mirrors the strippers (JPEG segments, PNG/WebP chunks,
// PDF info + XMP + trailer ID, DOCX docProps + sanitizer attributes) but never modifies
// a file and never touches the network. The .ts strippers are not imported or changed.
//
// inspectFile(file) -> { status: "ok" | "failed" | "unsupported", items, checked }
//   items:   [{ category, label, value, risk }]  risk = "high" | "medium" | "low"
//   checked: names of the places that were actually read, for honest UI wording
import { parse as parseExif } from "exifr";
import { PDFDocument, PDFName, PDFRawStream, decodePDFRawStream } from "pdf-lib";
import JSZip from "jszip";
import { matchesAscii, readUint32BE, readUint32LE } from "./binary.ts";

const CATEGORIES = ["Location", "Device", "Time", "Identity", "Software", "Hidden content"];
const RISK_RANK = { high: 0, medium: 1, low: 2 };
const MAX_VALUE = 200;
const JPEG_SCAN_LIMIT = 8 * 1024 * 1024; // JPEG metadata always sits before the image data

// ---- helpers --------------------------------------------------------------
const utf8 = (bytes) => new TextDecoder("utf-8").decode(bytes);
const latin1 = (bytes) => new TextDecoder("iso-8859-1").decode(bytes);
const clean = (v, max = MAX_VALUE) => String(v ?? "").replace(/[\u0000-\u001f\u007f]+/g, " ").trim().slice(0, max);

function collector() {
  const items = [];
  const seen = new Set();
  const add = (category, label, value, risk) => {
    const v = clean(value);
    if (!v) return;
    const l = clean(label, 80);
    const key = `${category}|${l}|${v}`;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ category, label: l, value: v, risk });
  };
  return { items, add };
}

// One failed section must not hide the others: a section only counts as "checked" if it ran.
async function step(checked, names, fn) {
  try {
    await fn();
    names.forEach((n) => checked.add(n));
  } catch (err) {
    console.error("Inspection step failed:", err);
  }
}

const utcStamp = (d) => d.toISOString().slice(0, 19).replace("T", " ") + " UTC";
const isoStamp = (s) => s.replace("T", " ").replace(/Z$/, " UTC");

function parseXml(text) {
  const doc = new DOMParser().parseFromString(text.trim(), "application/xml");
  if (doc.getElementsByTagName("parsererror").length) throw new Error("XML parse error");
  return doc;
}

// ---- XMP (shared by images and PDF) ----------------------------------------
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
  if (spec && value) add(spec[0], spec[1], value, spec[2]);
}

/** Throws if the packet is not well-formed XML, so the caller does not claim it was checked. */
function xmpItems(xml, add) {
  const doc = parseXml(xml);
  for (const desc of doc.getElementsByTagNameNS(RDF_NS, "Description")) {
    for (const a of desc.attributes) {
      if (a.prefix === "xmlns" || a.name === "xmlns" || a.namespaceURI === RDF_NS) continue;
      addXmp(a.localName, a.value, add);
    }
    for (const el of desc.children) addXmp(el.localName, xmpValue(el), add);
  }
}

// ---- EXIF / GPS / IPTC via exifr ---------------------------------------------
const EXIFR_OPTIONS = {
  ifd0: true, exif: true, gps: true, iptc: true,
  xmp: false, icc: false, jfif: false, ihdr: false, interop: false,
  mergeOutput: false, translateKeys: true, translateValues: false, reviveValues: true,
  sanitize: false, // keep MakerNote so its presence can be reported (only its size is shown)
  silentErrors: true,
};

const EXIF_FIELDS = {
  Make: ["Device", "Camera make", "medium"],
  Model: ["Device", "Camera model", "medium"],
  HostComputer: ["Device", "Host device", "medium"],
  LensMake: ["Device", "Lens make", "low"],
  LensModel: ["Device", "Lens model", "low"],
  BodySerialNumber: ["Identity", "Camera serial number", "high"],
  SerialNumber: ["Identity", "Camera serial number", "high"],
  LensSerialNumber: ["Identity", "Lens serial number", "medium"],
  CameraOwnerName: ["Identity", "Camera owner", "high"],
  OwnerName: ["Identity", "Camera owner", "high"],
  Artist: ["Identity", "Artist", "high"],
  XPAuthor: ["Identity", "Author", "high"],
  ImageUniqueID: ["Identity", "Unique image ID", "medium"],
  Copyright: ["Identity", "Copyright", "low"],
  DateTimeOriginal: ["Time", "Date taken", "medium"],
  CreateDate: ["Time", "Date digitized", "medium"],
  DateTimeDigitized: ["Time", "Date digitized", "medium"],
  ModifyDate: ["Time", "Date modified", "low"],
  OffsetTimeOriginal: ["Time", "UTC offset", "low"],
  Software: ["Software", "Software", "low"],
  ProcessingSoftware: ["Software", "Processing software", "low"],
  ImageDescription: ["Hidden content", "Description", "medium"],
  UserComment: ["Hidden content", "User comment", "medium"],
  XPComment: ["Hidden content", "Comment", "medium"],
  XPTitle: ["Hidden content", "Title", "low"],
  XPSubject: ["Hidden content", "Subject", "low"],
  XPKeywords: ["Hidden content", "Keywords", "low"],
  MakerNote: ["Hidden content", "Manufacturer notes", "medium"],
};

// IPTC key names vary by exifr version, so match on lowercase letters and digits only.
const IPTC_FIELDS = {
  byline: ["Identity", "Photographer", "high"],
  bylinetitle: ["Identity", "Photographer title", "low"],
  credit: ["Identity", "Credit", "medium"],
  source: ["Identity", "Source", "medium"],
  writereditor: ["Identity", "Caption writer", "medium"],
  contact: ["Identity", "Contact", "medium"],
  copyrightnotice: ["Identity", "Copyright", "low"],
  city: ["Location", "City", "medium"],
  provincestate: ["Location", "State or province", "medium"],
  sublocation: ["Location", "Sublocation", "medium"],
  countryprimarylocationname: ["Location", "Country", "low"],
  datecreated: ["Time", "Date created", "medium"],
  captionabstract: ["Hidden content", "Caption", "medium"],
  caption: ["Hidden content", "Caption", "medium"],
  keywords: ["Hidden content", "Keywords", "low"],
  headline: ["Hidden content", "Headline", "low"],
  objectname: ["Hidden content", "Title", "low"],
  specialinstructions: ["Hidden content", "Special instructions", "low"],
};

function fieldText(key, v) {
  if (v == null) return "";
  if (v instanceof Date) return Number.isNaN(v.getTime()) ? "" : v.toISOString().slice(0, 19).replace("T", " ");
  if (typeof v === "string" || typeof v === "number") return String(v);
  const isBytes = v instanceof Uint8Array;
  if (key === "MakerNote" && (isBytes || Array.isArray(v))) return `Present (${v.length} bytes)`;
  if (key === "UserComment" && isBytes) return utf8(v.subarray(8)); // 8-byte charset prefix
  if (key.startsWith("XP") && (isBytes || (Array.isArray(v) && typeof v[0] === "number"))) {
    return new TextDecoder("utf-16le").decode(Uint8Array.from(v)).replace(/\0+$/, "");
  }
  if (Array.isArray(v)) return v.filter((x) => typeof x === "string" || typeof x === "number").join(", ");
  return "";
}

function dms(v, ref) {
  if (!Array.isArray(v) || v.length < 3) return null;
  const n = v[0] + v[1] / 60 + v[2] / 3600;
  return ref === "S" || ref === "W" ? -n : n;
}

function gpsItems(gps, add) {
  const lat = Number.isFinite(gps.latitude) ? gps.latitude : dms(gps.GPSLatitude, gps.GPSLatitudeRef);
  const lon = Number.isFinite(gps.longitude) ? gps.longitude : dms(gps.GPSLongitude, gps.GPSLongitudeRef);
  if (Number.isFinite(lat) && Number.isFinite(lon)) {
    add("Location", "GPS coordinates", `${lat.toFixed(5)}, ${lon.toFixed(5)}`, "high");
  }
  if (typeof gps.GPSAltitude === "number") add("Location", "GPS altitude", `${Math.round(gps.GPSAltitude)} m`, "medium");
  if (typeof gps.GPSImgDirection === "number") add("Location", "Camera direction", `${Math.round(gps.GPSImgDirection)} degrees`, "medium");
}

async function exifItems(input, add) {
  const out = await parseExif(input, EXIFR_OPTIONS);
  if (!out) return;
  for (const block of [out.ifd0, out.exif]) {
    if (!block) continue;
    for (const [key, [category, label, risk]] of Object.entries(EXIF_FIELDS)) {
      if (block[key] !== undefined) add(category, label, fieldText(key, block[key]), risk);
    }
  }
  if (out.gps) gpsItems(out.gps, add);
  if (out.iptc) {
    for (const [key, value] of Object.entries(out.iptc)) {
      const spec = IPTC_FIELDS[key.toLowerCase().replace(/[^a-z0-9]/g, "")];
      if (spec) add(spec[0], spec[1], fieldText(key, value), spec[2]);
    }
  }
}

// ---- Image containers ----------------------------------------------------------
const XMP_NS = "http://ns.adobe.com/xap/1.0/";

function scanJpeg(bytes) {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) throw new Error("Not a JPEG");
  const out = { comments: [], xmp: [] };
  let o = 2;
  while (o + 4 <= bytes.length) {
    if (bytes[o] !== 0xff) break;
    const marker = bytes[o + 1];
    if (marker === 0xff) { o += 1; continue; }
    if (marker === 0xda || marker === 0xd9) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { o += 2; continue; }
    const len = (bytes[o + 2] << 8) | bytes[o + 3];
    if (len < 2 || o + 2 + len > bytes.length) break;
    const start = o + 4;
    const end = o + 2 + len;
    if (marker === 0xfe) out.comments.push(latin1(bytes.subarray(start, end)));
    else if (marker === 0xe1 && matchesAscii(bytes, start, XMP_NS)) out.xmp.push(utf8(bytes.subarray(start + XMP_NS.length + 1, end)));
    o = end;
  }
  return out;
}

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const PNG_TEXT = {
  author: ["Identity", "Author", "high"],
  copyright: ["Identity", "Copyright", "low"],
  software: ["Software", "Software", "low"],
  "creation time": ["Time", "Creation time", "medium"],
};

function readPngText(type, data) {
  const nul = data.indexOf(0);
  if (nul < 1) return null;
  const keyword = latin1(data.subarray(0, nul));
  if (type === "tEXt") return { keyword, value: latin1(data.subarray(nul + 1)) };
  if (type === "zTXt") return { keyword, compressed: true };
  // iTXt: keyword\0 flag method lang\0 translated\0 text
  if (data[nul + 1] === 1) return { keyword, compressed: true };
  const langEnd = data.indexOf(0, nul + 3);
  if (langEnd < 0) return null;
  const transEnd = data.indexOf(0, langEnd + 1);
  if (transEnd < 0) return null;
  return { keyword, value: utf8(data.subarray(transEnd + 1)) };
}

function scanPng(bytes) {
  if (bytes.length < 8 || PNG_SIG.some((b, i) => bytes[i] !== b)) throw new Error("Not a PNG");
  const out = { exif: null, xmp: [], text: [] };
  let o = 8;
  while (o + 12 <= bytes.length) {
    const len = readUint32BE(bytes, o);
    const start = o + 8;
    const end = start + len;
    if (end + 4 > bytes.length) break;
    if (matchesAscii(bytes, o + 4, "eXIf")) {
      out.exif = bytes.subarray(start, end);
    } else {
      const type = ["tEXt", "zTXt", "iTXt"].find((t) => matchesAscii(bytes, o + 4, t));
      const t = type && readPngText(type, bytes.subarray(start, end));
      if (t) {
        if (t.keyword === "XML:com.adobe.xmp" && t.value) out.xmp.push(t.value);
        else out.text.push(t);
      }
    }
    o = end + 4;
  }
  return out;
}

function scanWebp(bytes) {
  if (bytes.length < 12 || !matchesAscii(bytes, 0, "RIFF") || !matchesAscii(bytes, 8, "WEBP")) throw new Error("Not a WebP");
  const out = { exif: null, xmp: [], text: [] };
  let o = 12;
  while (o + 8 <= bytes.length) {
    const size = readUint32LE(bytes, o + 4);
    const start = o + 8;
    const end = start + size;
    if (end > bytes.length) break;
    if (matchesAscii(bytes, o, "EXIF")) {
      let data = bytes.subarray(start, end);
      if (matchesAscii(data, 0, "Exif\0\0")) data = data.subarray(6);
      out.exif = data;
    } else if (matchesAscii(bytes, o, "XMP ")) {
      out.xmp.push(utf8(bytes.subarray(start, end)));
    }
    o = end + (size & 1);
  }
  return out;
}

function addTextChunk(t, add) {
  const value = t.compressed ? "Present (compressed, contents not shown)" : t.value;
  const spec = PNG_TEXT[t.keyword.toLowerCase()];
  if (spec) add(spec[0], spec[1], value, spec[2]);
  else add("Hidden content", `Text chunk: ${t.keyword}`, value, "medium");
}

async function inspectJpeg(file, add, checked) {
  const head = new Uint8Array(await file.slice(0, JPEG_SCAN_LIMIT).arrayBuffer());
  let seg = null;
  await step(checked, ["JPEG comments"], async () => {
    seg = scanJpeg(head);
    seg.comments.forEach((c) => add("Hidden content", "JPEG comment", c, "medium"));
  });
  await step(checked, ["XMP"], async () => {
    if (!seg) throw new Error("No segment scan");
    seg.xmp.forEach((xml) => xmpItems(xml, add));
  });
  await step(checked, ["EXIF", "GPS", "IPTC"], () => exifItems(head, add));
}

async function inspectRaster(file, ext, add, checked) {
  const bytes = new Uint8Array(await file.arrayBuffer());
  let found = null;
  await step(checked, ext === ".png" ? ["PNG text chunks"] : [], async () => {
    found = ext === ".png" ? scanPng(bytes) : scanWebp(bytes);
    found.text.forEach((t) => addTextChunk(t, add));
  });
  if (!found) return;
  await step(checked, ["XMP"], async () => found.xmp.forEach((xml) => xmpItems(xml, add)));
  await step(checked, ["EXIF", "GPS"], async () => {
    if (found.exif) await exifItems(found.exif, add);
  });
}

// ---- PDF --------------------------------------------------------------------------
async function inspectPdf(file, add, checked) {
  // Same load options as stripPdfMetadata, so a file that cannot be loaded there fails here too.
  const doc = await PDFDocument.load(await file.arrayBuffer(), { updateMetadata: false });

  await step(checked, ["Document info"], async () => {
    add("Identity", "Author", doc.getAuthor(), "high");
    add("Software", "Creator application", doc.getCreator(), "low");
    add("Software", "Producer", doc.getProducer(), "low");
    const created = doc.getCreationDate();
    const modified = doc.getModificationDate();
    if (created) add("Time", "Date created", utcStamp(created), "medium");
    if (modified) add("Time", "Date modified", utcStamp(modified), "medium");
    add("Hidden content", "Title", doc.getTitle(), "low");
    add("Hidden content", "Subject", doc.getSubject(), "low");
    add("Hidden content", "Keywords", doc.getKeywords(), "low");
  });

  await step(checked, ["XMP"], async () => {
    const meta = doc.catalog.lookup(PDFName.of("Metadata"));
    if (meta === undefined) return;
    if (!(meta instanceof PDFRawStream)) throw new Error("Unsupported XMP stream type");
    xmpItems(utf8(decodePDFRawStream(meta).decode()), add);
  });

  await step(checked, ["Document ID"], async () => {
    if (doc.context.trailerInfo?.ID) add("Identity", "Document ID", "Present (can link copies to this file)", "low");
  });
}

// ---- DOCX -------------------------------------------------------------------------
async function readXml(zip, path) {
  const entry = zip.file(path);
  return entry ? parseXml(await entry.async("string")) : null;
}
const local = (doc, name) => doc.getElementsByTagNameNS("*", name)[0]?.textContent?.trim() ?? "";

async function inspectDocx(file, add, checked) {
  const zip = await JSZip.loadAsync(file);
  if (!zip.file("word/document.xml")) throw new Error("Invalid DOCX structure");

  await step(checked, ["Core properties"], async () => {
    const doc = await readXml(zip, "docProps/core.xml");
    if (!doc) return;
    add("Identity", "Author", local(doc, "creator"), "high");
    add("Identity", "Last modified by", local(doc, "lastModifiedBy"), "high");
    add("Time", "Date created", isoStamp(local(doc, "created")), "medium");
    add("Time", "Date modified", isoStamp(local(doc, "modified")), "medium");
    add("Time", "Last printed", isoStamp(local(doc, "lastPrinted")), "low");
    for (const [name, label] of [["title", "Title"], ["subject", "Subject"], ["description", "Description"], ["keywords", "Keywords"], ["category", "Category"]]) {
      add("Hidden content", label, local(doc, name), "low");
    }
  });

  await step(checked, ["App properties"], async () => {
    const doc = await readXml(zip, "docProps/app.xml");
    if (!doc) return;
    add("Software", "Application", local(doc, "Application"), "low");
    add("Software", "Application version", local(doc, "AppVersion"), "low");
    add("Software", "Template", local(doc, "Template"), "low");
    add("Identity", "Company", local(doc, "Company"), "medium");
    add("Identity", "Manager", local(doc, "Manager"), "medium");
    const minutes = local(doc, "TotalTime");
    if (minutes) add("Time", "Total editing time", `${minutes} minutes`, "low");
  });

  await step(checked, ["Custom properties"], async () => {
    const doc = await readXml(zip, "docProps/custom.xml");
    if (!doc) return;
    for (const p of doc.getElementsByTagNameNS("*", "property")) {
      add("Hidden content", `Custom property: ${p.getAttribute("name") ?? ""}`, p.firstElementChild?.textContent, "medium");
    }
  });

  await step(checked, ["Page thumbnail"], async () => {
    if (zip.file(/^docProps\/thumbnail\./i).length) add("Hidden content", "Page preview thumbnail", "Embedded image of page 1", "medium");
  });

  // Same attribute families that sanitizeWordprocessingXml clears, read from every word/*.xml part.
  await step(checked, ["Authors and revision IDs"], async () => {
    const authors = new Set();
    const rsids = new Set();
    let accountIds = 0;
    let dates = 0;
    let unreadable = 0;
    for (const entry of zip.file(/^word\/.*\.xml$/i)) {
      let doc;
      try { doc = parseXml(await entry.async("string")); } catch { unreadable++; continue; }
      for (const el of doc.getElementsByTagName("*")) {
        if (el.localName === "rsid" && el.attributes.length) rsids.add(el.attributes[0].value);
        for (const a of el.attributes) {
          const n = a.localName;
          if (n === "author") { if (a.value) authors.add(a.value); }
          else if (n === "userId" || n === "personId" || n === "providerId") { if (a.value) accountIds++; }
          else if (n === "date" || n === "dateUtc") dates++;
          else if (n.startsWith("rsid") && a.value) rsids.add(a.value);
        }
      }
    }
    [...authors].slice(0, 10).forEach((name) => add("Identity", "Author in tracked changes or comments", name, "high"));
    if (authors.size > 10) add("Identity", "More authors", `${authors.size - 10} more`, "high");
    if (accountIds) add("Identity", "Account identifiers", `${accountIds} found`, "high");
    if (dates) add("Time", "Revision timestamps", `${dates} in tracked changes and comments`, "medium");
    if (rsids.size) add("Hidden content", "Editing session IDs", `${rsids.size} distinct`, "low");
    if (unreadable) throw new Error(`${unreadable} Word part(s) could not be parsed`);
  });
}

// ---- Public entry -----------------------------------------------------------------
export async function inspectFile(file) {
  const dot = file.name.lastIndexOf(".");
  const ext = dot === -1 ? "" : file.name.slice(dot).toLowerCase();
  const { items, add } = collector();
  const checked = new Set();

  try {
    if (ext === ".jpg" || ext === ".jpeg") await inspectJpeg(file, add, checked);
    else if (ext === ".png" || ext === ".webp") await inspectRaster(file, ext, add, checked);
    else if (ext === ".pdf") await inspectPdf(file, add, checked);
    else if (ext === ".docx") await inspectDocx(file, add, checked);
    else return { status: "unsupported", items: [], checked: [] };
  } catch (err) {
    // Fail soft: an unreadable file is reported as "failed" and can still be cleaned.
    console.error("Inspection failed:", err);
  }

  items.sort(
    (a, b) =>
      CATEGORIES.indexOf(a.category) - CATEGORIES.indexOf(b.category) || RISK_RANK[a.risk] - RISK_RANK[b.risk],
  );
  return { status: checked.size ? "ok" : "failed", items, checked: [...checked] };
}
