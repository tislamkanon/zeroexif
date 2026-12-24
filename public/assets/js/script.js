/* ==========================================================================
   script.js  |  plain JS port of the original React app (page + Dropzone + toasts)
   Edit CONFIG first. Everything else works as is.
   ========================================================================== */

// ---- CONFIG: change these when you rebrand ------------------------------
const CONFIG = {
  brandName: "ZeroExif",                         // shown in the logo and in the ZIP file name
  siteUrl: "https://zeroexif.com/",              // used by the share buttons and "copy link"
  githubUrl: "https://github.com/tislamkanon", // source link in the footer
};

// The cleaning engine is loaded only when needed (it is the largest file).
const ENGINE_URL = "/assets/engine/engine.js" 

// Read-only inspector (separate lazy file). Covers every supported format.
const INSPECT_URL = "/assets/engine/inspect.js"
const INSPECTABLE_KINDS = new Set(["jpeg", "image", "gif", "pdf", "docx", "container"]);
// PDF, DOCX and GIF have to be read whole, so very large ones are not scanned automatically.
// Every other format is read in small pieces and is safe at any size.
const WHOLE_FILE_KINDS = new Set(["gif", "pdf", "docx"]);
const AUTO_SCAN_LIMIT_BYTES = 50 * 1024 * 1024;
const CATEGORY_ORDER = ["Location", "Device", "Time", "Identity", "Software", "Hidden content"];
const RISK_LABEL = { high: "High", medium: "Medium", low: "Low" };

// ---- Limits and accepted files (port of constants.ts) --------------------
// Plan limits. The browser enforces these, so they guide honest users only.
const FREE_DAILY = 10;
const stored = (k) => { try { return JSON.parse(localStorage.getItem(k)) || {}; } catch { return {}; } };
const isPaid = () => stored("zx-plan").until > Date.now();
const maxFiles = () => (isPaid() ? 50 : 10);
// Rolling 24 hours, counted from the first clean
const usage = () => { const u = stored("zx-used"); return Date.now() - u.start < 864e5 ? u : { start: Date.now(), n: 0 }; };
const addUsage = (count) => { const u = usage(); u.n += count; try { localStorage.setItem("zx-used", JSON.stringify(u)); } catch {} };
const MAX_FILE_SIZE_MB = 100;
const MAX_FILE_SIZE_BYTES = MAX_FILE_SIZE_MB * 1024 * 1024;
// Cleaned files and the final ZIP can coexist in memory, so the whole queue is capped.
const MAX_TOTAL_FILE_SIZE_MB = 500;
const MAX_TOTAL_FILE_SIZE_BYTES = MAX_TOTAL_FILE_SIZE_MB * 1024 * 1024;

const ACCEPTED_FILE_TYPES = {
  "image/jpeg": [".jpeg", ".jpg"],
  "image/png": [".png"],
  "image/webp": [".webp"],
  "image/gif": [".gif"],
  "application/pdf": [".pdf"],
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document": [".docx"],
  "video/mp4": [".mp4"],
  "video/webm": [".webm"],
  "video/quicktime": [".mov"],
  "video/x-matroska": [".mkv"],
  "audio/wav": [".wav"],
  "audio/mpeg": [".mp3"],
  "audio/flac": [".flac"],
  "audio/aac": [".aac"],
  "audio/mp4": [".m4a"],
  "audio/x-m4a": [".m4a"],
};
const ACCEPTED_EXTENSIONS = [...new Set(Object.values(ACCEPTED_FILE_TYPES).flat())];

const KIND_BY_EXTENSION = {
  ".jpg": "jpeg", ".jpeg": "jpeg", ".png": "image", ".webp": "image", ".gif": "gif",
  ".pdf": "pdf", ".docx": "docx",
  ".mp4": "container", ".mov": "container", ".webm": "container", ".mkv": "container",
  ".mp3": "container", ".wav": "container", ".flac": "container", ".aac": "container", ".m4a": "container",
};
// Browsers report unreliable MIME types for some formats (for example .mkv), so extension decides.
function getKindForFilename(name) {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? undefined : KIND_BY_EXTENSION[name.slice(dot).toLowerCase()];
}
const getFileExtensions = () => ACCEPTED_EXTENSIONS.join(", ");
const totalSize = (files) => files.reduce((sum, f) => sum + f.size, 0);

// ---- Tiny DOM helpers ----------------------------------------------------
const $ = (id) => document.getElementById(id);
const root = document.documentElement;

// ---- Icons (Lucide, inlined) --------------------------------------------
const svg = (cls, inner) =>
  `<svg class="${cls}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${inner}</svg>`;
const ICONS = {
  file: svg("file-icon", '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/>'),
  spinner: svg("status status-processing", '<path d="M21 12a9 9 0 1 1-6.219-8.56"/>'),
  done: svg("status status-done", '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>'),
  failed: svg("status status-failed", '<circle cx="12" cy="12" r="10"/><path d="m15 9-6 6"/><path d="m9 9 6 6"/>'),
  x: svg("", '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>'),
};

// ---- Config applied to the page -----------------------------------------
document.querySelectorAll("[data-brand-name]").forEach((el) => (el.textContent = CONFIG.brandName));
document.querySelectorAll("[data-year]").forEach((el) => (el.textContent = new Date().getFullYear()));
// Optional elements use ?. so removing one from the HTML never stops the script.
const sourceLink = $("source-link");
if (sourceLink) sourceLink.href = CONFIG.githubUrl;
const copyValue = $("copy-value");
if (copyValue) copyValue.textContent = CONFIG.siteUrl;

// ==========================================================================
// THEME
// By default the page follows the browser/OS setting (handled in CSS).
// The toggle sets a manual override on <html data-theme="light|dark">.
// Toggling back to the browser's own theme removes the override, so the
// page follows the browser again.
// ==========================================================================
const THEME_KEY = "theme";
const darkQuery = matchMedia("(prefers-color-scheme: dark)");

function readTheme() {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : null;
  } catch { return null; }
}
function saveTheme(theme) {
  try {
    if (theme) localStorage.setItem(THEME_KEY, theme);
    else localStorage.removeItem(THEME_KEY);
  } catch { /* storage blocked */ }
}
function applyTheme(theme) {
  if (theme) root.dataset.theme = theme;
  else delete root.dataset.theme;
}
const isDark = () => (root.dataset.theme ? root.dataset.theme === "dark" : darkQuery.matches);

applyTheme(readTheme());

$("theme-toggle")?.addEventListener("click", () => {
  const next = isDark() ? "light" : "dark";
  const matchesBrowser = (next === "dark") === darkQuery.matches;
  const override = matchesBrowser ? null : next;
  saveTheme(override);
  applyTheme(override);
});

// ==========================================================================
// TOASTS (type: info | success | warning | error)
// ==========================================================================
function toast(type, title, description = "", duration = 5000) {
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  const t = document.createElement("div");
  t.className = "type-fluid type-sonner-title";
  t.textContent = title;
  el.appendChild(t);
  if (description) {
    const d = document.createElement("div");
    d.className = "type-fluid type-sonner-body";
    d.textContent = description;
    el.appendChild(d);
  }
  $("toaster").appendChild(el);
  setTimeout(() => {
    el.classList.add("toast-out");
    setTimeout(() => el.remove(), 260);
  }, duration);
}

const ERRORS = {
  get file_count() { return ["warning", "Too many files", `You can only queue up to ${maxFiles()} files.`]; },
  unsupported_format: ["warning", "Unsupported file format", `Supported file types: ${getFileExtensions()}`],
  file_too_large: ["warning", "File too large", `Each file can be up to ${MAX_FILE_SIZE_MB} MB.`],
  batch_too_large: ["warning", "Batch too large", `Queued files can total up to ${MAX_TOTAL_FILE_SIZE_MB} MB. Remove a file or choose a smaller batch.`],
  animated_image: ["warning", "Animated image not supported", "Animated PNG and WebP files are rejected because cleaning would flatten them to one frame."],
  general: ["error", "Something went wrong", "An error occurred while processing your files."],
  dropzone_error: ["error", "Could not queue files", "An error occurred while queuing your files."],
};
const showError = (key) => toast(...ERRORS[key]);

// ==========================================================================
// FILE QUEUE + DROPZONE
// ==========================================================================
const dropzone = $("dropzone");
const fileInput = $("file-input");
const fileList = $("file-list");
const counter = $("dz-count");
const cleanBtn = $("clean-btn");
const clearBtn = $("clear-btn");
const clearDialog = $("clear-dialog");
const baseTitle = document.title;

let files = [];        // { id, file, status: idle | processing | done | failed }
let processing = false;

fileInput.setAttribute("accept", ACCEPTED_EXTENSIONS.join(","));
$("formats").textContent = ACCEPTED_EXTENSIONS.map((e) => e.replace(/^\./, "").toUpperCase()).join(" · ");

// ==========================================================================
// INSPECTOR (read-only: shows what the cleaner can remove, never changes a file)
// ==========================================================================
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
let scanning = false;

function initialScanState(file) {
  const kind = getKindForFilename(file.name);
  if (!INSPECTABLE_KINDS.has(kind)) return "skip";
  return WHOLE_FILE_KINDS.has(kind) && file.size > AUTO_SCAN_LIMIT_BYTES ? "large" : "pending";
}

// Sequential: one file at a time. Cleaning never waits on this and never depends on it.
async function scanQueue() {
  if (scanning) return;
  scanning = true;
  try {
    const inspector = await import(INSPECT_URL);
    let next;
    while ((next = files.find((f) => f.scan === "pending"))) {
      next.scan = "scanning";
      render();
      try {
        next.report = await inspector.inspectFile(next.file);
        next.scan = next.report.status === "ok" ? "done" : "failed";
      } catch (err) {
        console.error(err);
        next.scan = "failed";
      }
      render();
    }
  } catch (err) {
    console.error(err);
    files.forEach((f) => { if (f.scan === "pending") f.scan = "failed"; });
    render();
  } finally {
    scanning = false;
  }
}

function updateSummary() {
  const el = $("risk-summary");
  if (!el) return;
  const done = files.filter((f) => f.scan === "done");
  const busy = files.some((f) => f.scan === "pending" || f.scan === "scanning");
  const high = done.reduce((n, f) => n + f.report.items.filter((i) => i.risk === "high").length, 0);
  const notInspected = files.filter((f) => f.scan === "skip" || f.scan === "failed" || f.scan === "large").length;
  const verified = files.filter((f) => f.scan === "done" && f.report?.status === "ok" && f.after?.status === "ok");
  const before = verified.reduce((n, f) => n + f.report.items.length, 0);
  const after = verified.reduce((n, f) => n + f.after.items.length, 0);
  const parts = [];
  if (verified.length && !processing) {
    parts.push(after
      ? `After cleaning: ${plural(before, "item")} found before, ${after} still found afterwards`
      : `After cleaning: ${plural(before, "item")} found before, none found afterwards in the fields checked`);
    if (notInspected) parts.push(`${plural(notInspected, "file")} not inspected`);
    el.classList.toggle("has-remain", after > 0);
  } else if (busy) {
    parts.push("Checking files...");
  } else {
    if (done.length) parts.push(high ? `${plural(high, "high-risk item")} found` : "No high-risk items found in the fields checked");
    if (notInspected) parts.push(`${plural(notInspected, "file")} not inspected`);
  }
  el.textContent = parts.join(" \u00b7 ");
  el.hidden = parts.length === 0;
  const showingVerification = verified.length > 0 && !processing;
  if (!showingVerification) el.classList.remove("has-remain");
  el.classList.toggle("has-high", !busy && !showingVerification && high > 0);
}

function buildViewButton(item) {
  if (item.scan === "skip") return null;
  if (item.scan === "failed") {
    const s = document.createElement("span");
    s.className = "type-fluid type-body-sm muted";
    s.textContent = "Can't inspect";
    return s;
  }
  if (item.scan === "large") {
    const b = document.createElement("button");
    b.type = "button";
    b.className = "btn btn-link type-fluid type-button view-btn";
    b.textContent = "Scan anyway (large file)";
    b.disabled = processing;
    b.addEventListener("click", (e) => {
      e.stopPropagation(); // do not open the file picker
      item.scan = "pending";
      render();
      scanQueue();
    });
    return b;
  }
  const b = document.createElement("button");
  b.type = "button";
  b.className = "btn btn-link type-fluid type-button view-btn";
  if (item.scan !== "done") {
    b.textContent = "Scanning...";
    b.disabled = true;
    return b;
  }
  const noun = item.after ? "Report" : "Metadata";
  b.textContent = item.open ? `Hide ${noun}` : `View ${noun}`;
  b.setAttribute("aria-expanded", String(item.open));
  b.setAttribute("aria-controls", `inspect-${item.id}`);
  b.addEventListener("mouseenter", () => showPeek(item, b));
  b.addEventListener("mouseleave", hidePeek);
  b.addEventListener("focus", () => showPeek(item, b));
  b.addEventListener("blur", hidePeek);
  b.addEventListener("click", (e) => {
    e.stopPropagation(); // do not open the file picker
    item.open = !item.open;
    hidePeek();
    render();
  });
  return b;
}

// ---- Hover preview (mouse devices only): a short glimpse of the findings ----
const canHover = matchMedia("(hover: hover) and (pointer: fine)");
const RISK_ORDER = { high: 0, medium: 1, low: 2 };
const PEEK_MAX = 4;
const peek = document.createElement("div");
peek.className = "peek";
peek.setAttribute("role", "tooltip");
document.body.appendChild(peek);

function hidePeek() { peek.classList.remove("is-on"); }

function showPeek(item, anchor) {
  if (!canHover.matches || item.open || !item.report) return;
  const { items } = item.report;
  peek.textContent = "";
  const add = (tag, cls, text, parent = peek) => {
    const n = document.createElement(tag);
    n.className = cls;
    n.textContent = text; // textContent only: values come from untrusted files
    parent.appendChild(n);
    return n;
  };
  add("p", "type-fluid type-inspect w-600",
    items.length ? `Glimpse: ${plural(items.length, "item")} found${item.after ? " before cleaning" : ""}` : "No items found in the fields checked");
  if (items.length) {
    const rows = document.createElement("div");
    rows.className = "peek-rows";
    const top = [...items].sort((a, b) => RISK_ORDER[a.risk] - RISK_ORDER[b.risk]).slice(0, PEEK_MAX);
    for (const it of top) {
      const r = document.createElement("div");
      r.className = `peek-row risk-${it.risk}`;
      add("span", "peek-label type-fluid type-inspect muted", it.label, r);
      add("span", "peek-value type-fluid type-inspect w-500", it.value, r);
      rows.appendChild(r);
    }
    peek.appendChild(rows);
    const more = items.length - top.length;
    add("p", "type-fluid type-inspect-note muted",
      more > 0 ? `+ ${more} more. Click to view all.` : "Click to view all.");
  }
  peek.classList.add("is-on");
  const a = anchor.getBoundingClientRect();
  const w = peek.offsetWidth, h = peek.offsetHeight, gap = 8;
  let left = Math.min(Math.max(8, a.right - w), window.innerWidth - w - 8);
  let top = a.bottom + gap;
  if (top + h > window.innerHeight - 8) top = Math.max(8, a.top - h - gap);
  peek.style.left = `${left}px`;
  peek.style.top = `${top}px`;
}

function buildPanel(item) {
  const { items, checked, failed = [] } = item.report;
  const el = (tag, cls, text) => {
    const n = document.createElement(tag);
    n.className = cls;
    if (text !== undefined) n.textContent = text; // textContent only: values come from untrusted files
    return n;
  };
  const panel = el("div", "inspect-panel");
  panel.id = `inspect-${item.id}`;
  panel.addEventListener("click", (e) => e.stopPropagation()); // do not open the file picker

  // Verification: the same inspector run again on the cleaned file.
  if (item.after && item.after.status === "ok") {
    const remain = item.after.items;
    const box = el("div", `verify-box ${remain.length ? "verify-remain" : "verify-ok"}`);
    box.appendChild(el("p", "type-fluid type-inspect w-600",
      `Before cleaning: ${plural(items.length, "item")} \u00b7 After cleaning: ${remain.length ? plural(remain.length, "item") : "none found in the fields checked"}`));
    if (remain.length) {
      box.appendChild(el("p", "type-fluid type-inspect muted", "These were still found in the cleaned file:"));
      const ul = el("ul", "inspect-rows");
      for (const it of remain) {
        const li = el("li", `inspect-row risk-${it.risk}`);
        li.append(
          el("span", "inspect-label type-fluid type-inspect muted", it.label),
          el("span", "inspect-value type-fluid type-inspect w-500", it.value),
          el("span", "risk-badge type-fluid type-inspect-badge", RISK_LABEL[it.risk]),
        );
        ul.appendChild(li);
      }
      box.appendChild(ul);
    }
    if (item.after.failed?.length) {
      box.appendChild(el("p", "type-fluid type-inspect-note muted", `Could not re-check: ${item.after.failed.join(", ")}.`));
    }
    panel.appendChild(box);
  }

  panel.appendChild(el("p", "type-fluid type-inspect w-600",
    items.length ? `${plural(items.length, "item")} found${item.after ? " before cleaning" : ""}` : "No items found in the fields checked"));

  for (const cat of CATEGORY_ORDER) {
    const group = items.filter((i) => i.category === cat);
    if (!group.length) continue;
    panel.appendChild(el("p", "inspect-cat type-fluid type-inspect-cat", cat));
    const ul = el("ul", "inspect-rows");
    for (const it of group) {
      const li = el("li", `inspect-row risk-${it.risk}`);
      li.append(
        el("span", "inspect-label type-fluid type-inspect muted", it.label),
        el("span", "inspect-value type-fluid type-inspect w-500", it.value),
        el("span", "risk-badge type-fluid type-inspect-badge", RISK_LABEL[it.risk]),
      );
      ul.appendChild(li);
    }
    panel.appendChild(ul);
  }

  if (failed.length) {
    panel.appendChild(el("p", "type-fluid type-inspect w-500 inspect-warn",
      `Could not read: ${failed.join(", ")}. Nothing can be said about these parts.`));
  }
  panel.appendChild(el("p", "type-fluid type-inspect-note muted",
    `Checked: ${checked.length ? checked.join(", ") : "nothing completely"}. Other fields are not listed here, so this is not proof that no other metadata exists.`));
  return panel;
}

function render() {
  hidePeek();
  fileList.textContent = "";
  for (const item of files) {
    const li = document.createElement("li");
    li.className = "file-entry";
    const row = document.createElement("div");
    row.className = "file-item";

    const icon = document.createElement("span");
    icon.innerHTML = ICONS.file;

    const name = document.createElement("span");
    name.className = "file-name type-fluid type-body-sm w-500 muted";
    name.textContent = item.file.name; // textContent: file names are never parsed as HTML

    const status = document.createElement("span");
    status.innerHTML = item.status === "processing" ? ICONS.spinner
      : item.status === "done" ? ICONS.done
      : item.status === "failed" ? ICONS.failed : "";

    const rm = document.createElement("button");
    rm.type = "button";
    rm.className = "btn btn-ghost btn-icon file-remove";
    rm.disabled = processing;
    rm.setAttribute("aria-label", `Remove ${item.file.name}`);
    rm.innerHTML = ICONS.x;
    rm.addEventListener("click", (e) => {
      e.stopPropagation(); // do not open the file picker
      files = files.filter((f) => f.id !== item.id);
      render();
    });

    const view = buildViewButton(item);
    row.append(icon, name, ...(view ? [view] : []), status, rm);
    li.appendChild(row);
    if (item.open && item.report) li.appendChild(buildPanel(item));
    fileList.appendChild(li);
  }

  const mb = totalSize(files.map((f) => f.file)) / (1024 * 1024);
  counter.textContent = `${files.length}/${maxFiles()} files · ${mb.toFixed(1)}/${MAX_TOTAL_FILE_SIZE_MB} MB`;

  dropzone.classList.toggle("is-busy", processing);
  dropzone.setAttribute("aria-disabled", String(processing));
  cleanBtn.disabled = files.length === 0 || processing;
  paintReport();
  clearBtn.disabled = files.length === 0 || processing;
  $("clean-spinner").hidden = !processing;
  document.title = processing ? "Cleaning metadata..." : baseTitle;
  updateSummary();
}

// Validates a batch, then queues it. Returns without queuing anything if any file is rejected.
function handleFiles(fileListLike) {
  try {
    const incoming = [];
    for (const file of Array.from(fileListLike)) {
      if (!getKindForFilename(file.name)) return showError("unsupported_format");
      if (file.size > MAX_FILE_SIZE_BYTES) return showError("file_too_large");
      incoming.push(file);
    }
    if (incoming.length === 0) return;

    if (files.length + incoming.length > maxFiles()) return showError("file_count");
    if (totalSize([...files.map((f) => f.file), ...incoming]) > MAX_TOTAL_FILE_SIZE_BYTES) return showError("batch_too_large");

    for (const file of incoming) {
      files.push({
        id: crypto.randomUUID(), file, status: "idle",
        scan: initialScanState(file),
        report: null, after: null, open: false,
      });
    }
    toast("success", incoming.length === 1 ? "1 File queued" : `${incoming.length} Files queued`, "", 1700);
    render();
    scanQueue();
    import(ENGINE_URL).catch(() => {}); // warm up the engine while the visitor reads the page
  } catch (err) {
    console.error(err);
    showError("dropzone_error");
  } finally {
    fileInput.value = "";
  }
}

const openPicker = () => { if (!processing) fileInput.click(); };
dropzone.addEventListener("click", openPicker);
dropzone.addEventListener("keydown", (e) => {
  if (e.target !== dropzone) return;
  if (e.key === "Enter" || e.key === " ") { e.preventDefault(); openPicker(); }
});
dropzone.addEventListener("dragover", (e) => {
  if (processing) return;
  e.preventDefault();
  dropzone.classList.add("is-over");
});
dropzone.addEventListener("dragleave", () => { if (!processing) dropzone.classList.remove("is-over"); });
dropzone.addEventListener("drop", (e) => {
  if (processing) return;
  e.preventDefault();
  dropzone.classList.remove("is-over");
  if (e.dataTransfer && e.dataTransfer.files.length > 0) handleFiles(e.dataTransfer.files);
});
fileInput.addEventListener("change", () => { if (fileInput.files) handleFiles(fileInput.files); });

// ---- Clear all dialog ----------------------------------------------------
clearBtn.addEventListener("click", () => clearDialog.showModal());
$("clear-cancel").addEventListener("click", () => clearDialog.close());
$("clear-confirm").addEventListener("click", () => { files = []; clearDialog.close(); render(); });

// ==========================================================================
// CLEANING
// ==========================================================================
function cleanedName(name) {
  const dot = name.lastIndexOf(".");
  return dot <= 0 ? `${name}_cleaned` : `${name.slice(0, dot)}_cleaned${name.slice(dot)}`;
}

// A ZIP keeps one entry per name, so two inputs that clean to the same name need unique names.
function uniqueName(name, used) {
  if (!used.has(name)) { used.add(name); return name; }
  const dot = name.lastIndexOf(".");
  const base = dot <= 0 ? name : name.slice(0, dot);
  const ext = dot <= 0 ? "" : name.slice(dot);
  let n = 2;
  while (used.has(`${base}-${n}${ext}`)) n++;
  const next = `${base}-${n}${ext}`;
  used.add(next);
  return next;
}

function download(blob, filename) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}

async function runCleaner(engine, file) {
  switch (getKindForFilename(file.name)) {
    case "jpeg": return { file: await engine.stripJpegMetadata(file) };
    case "image": {
      const status = await engine.inspectRasterAnimation(file);
      if (status === "animated") return { animated: true };
      return { file: await engine.stripImageMetadata(file, status) };
    }
    case "gif": return { file: await engine.stripGifMetadata(file) };
    case "pdf": return { file: await engine.stripPdfMetadata(file) };
    case "docx": return { file: await engine.stripDocxMetadata(file) };
    case "container": return { file: await engine.stripContainerMetadata(file) };
    default: return { unsupported: true };
  }
}

// Report button (Dash and Pro)
document.head.insertAdjacentHTML("beforeend", '<link rel="stylesheet" href="/assets/css/report.css">');
const reportBtn = Object.assign(document.createElement("button"), { type: "button", className: "btn btn-outline-strong report-btn type-fluid type-button-lg btn-fluid-pad", hidden: true });
cleanBtn.after(reportBtn);
reportBtn.addEventListener("click", async () => {
  if (!isPaid()) return location.assign("/pricing");
  reportBtn.disabled = true;
  try {
    const { downloadReport } = await import("./report.js");
    if (!(await downloadReport(files.filter((f) => f.cleaned)))) {
      localStorage.removeItem("zx-plan"); // the server says this account has no active plan
      location.assign("/pricing");
    }
  } catch (err) {
    console.error(err);
    showError("general");
  } finally {
    reportBtn.disabled = false;
  }
});
function paintReport() {
  const paid = isPaid();
  const path = paid ? "M12 4v11M7 11l5 5 5-5M5 20h14" : "M6 11h12v10H6zM8 11V7a4 4 0 0 1 8 0v4";
  reportBtn.hidden = processing || !files.some((f) => f.cleaned);
  reportBtn.innerHTML = `<svg viewBox="0 0 24 24" aria-hidden="true"><path d="${path}"/></svg>${paid ? "Download report" : "Upgrade to download report"}`;
}

async function removeMetadata() {
  if (!isPaid() && usage().n + files.length > FREE_DAILY) {
    const left = Math.max(0, FREE_DAILY - usage().n);
    return toast("warning", "Daily limit reached", `${left} free files left today. See the Pricing page for unlimited use.`, 8000);
  }
  processing = true;
  files.forEach((f) => { f.status = "idle"; f.after = null; f.cleaned = null; });
  render();
  await new Promise((r) => setTimeout(r, 1000)); // lets the spinner show, same as the original

  try {
    const engine = await import(ENGINE_URL);
    const cleaned = [];
    const usedNames = new Set();
    let failed = 0;
    let animated = 0;
    let animatedWarned = false;

    for (const item of files) {
      item.status = "processing";
      render();

      let result;
      try {
        result = await runCleaner(engine, item.file);
      } catch (err) {
        console.error(err);
        result = { file: null };
      }

      if (result.animated) {
        if (!animatedWarned) { showError("animated_image"); animatedWarned = true; }
        item.status = "failed"; failed++; animated++;
      } else if (result.unsupported) {
        showError("unsupported_format");
        item.status = "failed"; failed++;
      } else if (result.file) {
        const name = uniqueName(cleanedName(item.file.name), usedNames);
        const cleanedFile = new File([result.file], name, { type: result.file.type });
        cleaned.push(cleanedFile);
        item.cleaned = cleanedFile;
        item.status = "done";
        // Verification: run the same read-only inspector on the cleaned copy. Never blocks the download.
        if (item.scan === "done" && item.report?.status === "ok") {
          try {
            const inspector = await import(INSPECT_URL);
            item.after = await inspector.inspectFile(cleanedFile);
          } catch (err) {
            console.error("Verification failed:", err);
            item.after = null;
          }
        }
      } else {
        item.status = "failed"; failed++;
      }
      render();
    }

    addUsage(cleaned.length);

    if (cleaned.length === 1) {
      download(cleaned[0], cleaned[0].name);
    } else if (cleaned.length > 1) {
      const zip = new engine.JSZip();
      cleaned.forEach((f) => zip.file(f.name, f));
      download(await zip.generateAsync({ type: "blob" }), `${CONFIG.brandName}_cleaned.zip`);
    }

    if (failed === 0 && cleaned.length > 0) {
      toast("success", "Download ready");
    } else if (cleaned.length > 0) {
      toast("warning", `Download ready. ${failed} file${failed > 1 ? "s" : ""} failed to process`);
    } else if (animated !== failed) {
      showError("general");
    }
  } catch (err) {
    console.error("Error during metadata removal:", err);
    showError("general");
  } finally {
    processing = false;
    render();
  }
}
cleanBtn.addEventListener("click", removeMetadata);

// ==========================================================================
// SHARE, BOOKMARK, SCROLL TO TOP
// ==========================================================================
const SHARE_LINKS = {
  facebook: (u) => `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(u)}`,
  twitter: (u) => `https://twitter.com/intent/tweet?url=${encodeURIComponent(u)}`,
  reddit: (u) => `https://www.reddit.com/submit?url=${encodeURIComponent(u)}`,
  linkedin: (u) => `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent(u)}`,
};
document.querySelectorAll("[data-share]").forEach((btn) => {
  btn.addEventListener("click", () => {
    window.open(SHARE_LINKS[btn.dataset.share](CONFIG.siteUrl), "_blank", "noopener,noreferrer");
  });
});

$("copy-link").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(CONFIG.siteUrl);
  } catch (err) {
    console.error(err);
    return;
  }
  $("icon-copy").hidden = true;
  $("icon-check").hidden = false;
  setTimeout(() => { $("icon-copy").hidden = false; $("icon-check").hidden = true; }, 1500);
});

$("bookmark-btn").addEventListener("click", () => {
  toast("info", "Bookmark this page", `Press Ctrl+D (or Cmd+D on Mac) to bookmark ${CONFIG.brandName}.`, 5000);
});

$("to-top").addEventListener("click", () => window.scrollTo({ top: 0, behavior: "smooth" }));

render();