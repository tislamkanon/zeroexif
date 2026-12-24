// Cleaning report (PDF), built in the browser. No libraries, nothing is uploaded.
const LOGO = "/assets/images/zeroexif-logo-black.svg";
const INK = "0.07 0.07 0.07", GREY = "0.42 0.42 0.42", LINE = "0.88 0.87 0.84", SOFT = "0.97 0.96 0.93";
const GREEN = "0.04 0.48 0.24", ORANGE = "0.72 0.30 0.02", RED = "0.78 0.05 0.08";
const RISK = { high: RED, medium: ORANGE, low: GREY };

// Asks Firestore for the plan, so editing localStorage is not enough.
export async function hasPaidPlan() {
  const api = await import("/assets/auth/auth.js");
  const user = await new Promise((resolve) => {
    let stop, done = false;
    stop = api.watch((u) => { if (done) return; done = true; resolve(u); setTimeout(() => stop?.()); });
  });
  const p = user && await api.getProfile(user.uid);
  return !!p && p.plan === "pro" && (!p.planUntil || p.planUntil > Date.now());
}

const clean = (s) => String(s ?? "").replace(/\s+/g, " ").replace(/[^\x20-\x7e\xa0-\xff]/g, "?");
const esc = (s) => clean(s).replace(/[\\()]/g, "\\$&");
const sha = async (file) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", await file.arrayBuffer()))]
  .map((b) => b.toString(16).padStart(2, "0")).join("");
const key = (i) => `${i.category}|${i.label}|${i.value}`;

// Rough Helvetica line breaking
function wrap(s, width, size, max = 4) {
  const n = Math.max(4, Math.floor(width / (size * 0.53)));
  const lines = clean(s).match(new RegExp(`.{1,${n}}(\\s|$)|.{1,${n}}`, "g")) || [""];
  if (lines.length > max) lines.splice(max - 1, lines.length, lines[max - 1].slice(0, n - 3) + "...");
  return lines.map((l) => l.trim());
}

async function logo() {
  try {
    const img = new Image();
    img.src = LOGO;
    await img.decode();
    const c = Object.assign(document.createElement("canvas"), { width: 940, height: 180 }); // same ratio as the SVG
    const g = c.getContext("2d");
    g.fillStyle = "#fff";
    g.fillRect(0, 0, c.width, c.height);
    g.drawImage(img, 0, 0, c.width, c.height);
    return { data: atob(c.toDataURL("image/jpeg", 0.95).split(",")[1]), w: c.width, h: c.height };
  } catch {
    return null; // the report still works, with the name as text
  }
}

function pdf(pages, img) {
  const objs = ["<</Type/Catalog/Pages 2 0 R>>", "",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica/Encoding/WinAnsiEncoding>>",
    "<</Type/Font/Subtype/Type1/BaseFont/Helvetica-Bold/Encoding/WinAnsiEncoding>>"];
  if (img) objs.push(`<</Type/XObject/Subtype/Image/Width ${img.w}/Height ${img.h}/ColorSpace/DeviceRGB/BitsPerComponent 8/Filter/DCTDecode/Length ${img.data.length}>>stream\n${img.data}\nendstream`);
  const xo = img ? "/XObject<</Logo 5 0 R>>" : "";
  const kids = pages.map((body) => {
    const n = objs.length + 1;
    objs.push(`<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Resources<</Font<</F1 3 0 R/F2 4 0 R>>${xo}>>/Contents ${n + 1} 0 R>>`,
      `<</Length ${body.length}>>stream\n${body}\nendstream`);
    return `${n} 0 R`;
  });
  objs[1] = `<</Type/Pages/Kids[${kids.join(" ")}]/Count ${kids.length}>>`;
  let out = "%PDF-1.4\n";
  const at = objs.map((o, i) => { const pos = out.length; out += `${i + 1} 0 obj\n${o}\nendobj\n`; return pos; });
  const xref = out.length;
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${at.map((p) => String(p).padStart(10, "0") + " 00000 n \n").join("")}trailer\n<</Size ${objs.length + 1}/Root 1 0 R>>\nstartxref\n${xref}\n%%EOF`;
  return new Blob([Uint8Array.from(out, (c) => c.charCodeAt(0))], { type: "application/pdf" });
}

export async function downloadReport(items) {
  if (!(await hasPaidPlan())) return false;
  const img = await logo();
  const pages = [];
  let body = "", y = 0;

  const rect = (x, top, w, h, color) => { body += `${color} rg ${x} ${top - h} ${w} ${h} re f\n`; };
  const text = (s, x, ty, size = 10, bold = false, color = INK) => {
    body += `BT /F${bold ? 2 : 1} ${size} Tf ${color} rg ${x} ${ty} Td (${esc(s)}) Tj ET\n`;
  };
  const newPage = () => { if (body) pages.push(body); body = ""; y = 800; };
  const room = (h) => { if (y - h < 80) { newPage(); return true; } return false; };

  // Header
  newPage();
  if (img) body += `q 157 0 0 30 40 ${y - 24} cm /Logo Do Q\n`;
  else text("ZeroExif", 40, y - 18, 22, true);
  text("Cleaning certificate", 420, y - 8, 14, true);
  text(new Date().toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short" }), 420, y - 23, 9, false, GREY);
  y -= 42;
  rect(40, y, 515, 2, INK);
  y -= 18;

  // Summary
  let found = 0, left = 0, unchecked = 0;
  for (const i of items) {
    if (i.report?.status === "ok" && i.after?.status === "ok") { found += i.report.items.length; left += i.after.items.length; }
    else unchecked++;
  }
  [["Files", items.length, INK], ["Items found", found, INK], ["Removed", Math.max(0, found - left), GREEN], ["Remaining", left, left ? ORANGE : GREEN]]
    .forEach(([label, value, color], n) => {
      const x = 40 + n * 131;
      rect(x, y, 122, 54, SOFT);
      text(value, x + 12, y - 27, 22, true, color);
      text(label, x + 12, y - 43, 9, false, GREY);
    });
  y -= 72;
  if (unchecked) { text(`${unchecked} file(s) not fully checked and not counted above.`, 40, y, 9, false, ORANGE); y -= 16; }

  const cols = [[48, 82, "Category"], [134, 100, "Item"], [238, 190, "Value"], [434, 44, "Risk"], [488, 62, "Status"]];
  const head = () => {
    rect(40, y, 515, 20, INK);
    for (const [x, , title] of cols) text(title, x, y - 13, 9, true, "1 1 1");
    y -= 20;
  };

  for (const item of items) {
    const before = item.report?.status === "ok" ? item.report.items : [];
    const after = item.after?.status === "ok" ? item.after.items : null;
    const kept = new Set((after || []).map(key));
    const rows = before.map((f) => [f, !after ? "Found" : kept.has(key(f)) ? "Remaining" : "Removed"]);
    for (const f of after || []) if (!before.some((b) => key(b) === key(f))) rows.push([f, "Remaining"]);

    const [state, color] = !after || item.report?.status !== "ok" ? ["Not fully checked", ORANGE]
      : after.length ? [`${after.length} item(s) remaining`, ORANGE] : ["No items found after cleaning", GREEN];

    room(150);
    y -= 10;
    for (const l of wrap(item.file.name, 515, 13, 3)) { text(l, 40, y - 10, 13, true); y -= 17; }
    text(state, 40, y - 9, 10, true, color);
    y -= 20;
    for (const [label, file] of [["Original", item.file], ["Cleaned", item.cleaned]]) {
      text(label, 40, y - 8, 8, false, GREY);
      text(`SHA-256  ${await sha(file)}`, 90, y - 8, 8);
      y -= 13;
    }
    y -= 8;

    if (rows.length) head();
    rows.forEach(([f, status], n) => {
      const cells = [f.category, f.label, f.value].map((v, c) => wrap(v, cols[c][1], 8.5));
      const h = Math.max(...cells.map((c) => c.length)) * 11 + 10;
      if (room(h)) head();
      if (n % 2) rect(40, y, 515, h, SOFT);
      cells.forEach((lines, c) => lines.forEach((l, j) => text(l, cols[c][0], y - 13 - j * 11, 8.5)));
      text(f.risk, cols[3][0], y - 13, 8.5, true, RISK[f.risk] || GREY);
      text(status, cols[4][0], y - 13, 8.5, true, status === "Removed" ? GREEN : ORANGE);
      y -= h;
      rect(40, y + 0.5, 515, 0.5, LINE);
    });
    if (item.report?.failed?.length) {
      for (const l of wrap(`Could not read: ${item.report.failed.join(", ")}`, 515, 9)) { room(14); text(l, 40, y - 12, 9, false, ORANGE); y -= 13; }
    }
    y -= 14;
  }

  // Closing brand panel
  room(78);
  rect(40, y, 515, 70, SOFT);
  text("A healthier habit for sharing online.", 54, y - 20, 12, true);
  text("This file was cleaned on your device. ZeroExif did not upload or store it.", 54, y - 36, 9);
  text("Covers metadata in the fields checked, not visible content such as faces or text.", 54, y - 49, 9, false, GREY);
  text("zeroexif.com   |   hello@zeroexif.com", 54, y - 62, 9, true);
  pages.push(body);

  // Footer on every page
  const done = pages.map((p, n) => {
    body = p;
    rect(40, 52, 515, 0.5, LINE);
    text("ZeroExif  |  Private metadata remover  |  zeroexif.com", 40, 38, 8, false, GREY);
    text(`Page ${n + 1} of ${pages.length}`, 505, 38, 8, false, GREY);
    return body;
  });

  const a = document.createElement("a");
  a.href = URL.createObjectURL(pdf(done, img));
  a.download = `zeroexif-report-${new Date().toISOString().slice(0, 10)}.pdf`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
  return true;
}