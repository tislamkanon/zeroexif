// Contact form and support tickets. Saves to Firestore "tickets", read by the admin Support page.
import { API_KEY } from "./blog-config.js";
const URL_ = "https://firestore.googleapis.com/v1/projects/zeroexif/databases/(default)/documents/tickets";
const $ = (id) => document.getElementById(id);
const form = $("contact-form"), f = form.elements, status = $("contact-status");
// Phosphor icons (MIT), inline so nothing loads from another server
const I = {
  chat: '<path d="M128,24A104,104,0,0,0,36.18,176.88L24.83,210.93a16,16,0,0,0,20.24,20.24l34.05-11.35A104,104,0,1,0,128,24Zm0,192a87.87,87.87,0,0,1-44.06-11.81,8,8,0,0,0-6.54-.67L40,216,52.47,178.6a8,8,0,0,0-.66-6.54A88,88,0,1,1,128,216Z"/>',
  shield: '<path d="M208,40H48A16,16,0,0,0,32,56v56c0,52.72,25.52,84.67,46.93,102.19,23.06,18.86,46,25.26,47,25.53a8,8,0,0,0,4.2,0c1-.27,23.91-6.67,47-25.53C198.48,196.67,224,164.72,224,112V56A16,16,0,0,0,208,40Zm0,72c0,37.07-13.66,67.16-40.6,89.42A129.3,129.3,0,0,1,128,223.62a128.25,128.25,0,0,1-38.92-21.81C61.82,179.51,48,149.3,48,112l0-56,160,0ZM82.34,141.66a8,8,0,0,1,11.32-11.32L112,148.69l50.34-50.35a8,8,0,0,1,11.32,11.32l-56,56a8,8,0,0,1-11.32,0Z"/>',
  bulb: '<path d="M176,232a8,8,0,0,1-8,8H88a8,8,0,0,1,0-16h80A8,8,0,0,1,176,232Zm40-128a87.55,87.55,0,0,1-33.64,69.21A16.24,16.24,0,0,0,176,186v6a16,16,0,0,1-16,16H96a16,16,0,0,1-16-16v-6a16,16,0,0,0-6.23-12.66A87.59,87.59,0,0,1,40,104.49C39.74,56.83,78.26,17.14,125.88,16A88,88,0,0,1,216,104Zm-16,0a72,72,0,0,0-73.74-72c-39,.92-70.47,33.39-70.26,72.39a71.65,71.65,0,0,0,27.64,56.3A32,32,0,0,1,96,186v6h64v-6a32.15,32.15,0,0,1,12.47-25.35A71.65,71.65,0,0,0,200,104Zm-16.11-9.34a57.6,57.6,0,0,0-46.56-46.55,8,8,0,0,0-2.66,15.78c16.57,2.79,30.63,16.85,33.44,33.45A8,8,0,0,0,176,104a9,9,0,0,0,1.35-.11A8,8,0,0,0,183.89,94.66Z"/>',
  pen: '<path d="M227.31,73.37,182.63,28.68a16,16,0,0,0-22.63,0L36.69,152A15.86,15.86,0,0,0,32,163.31V208a16,16,0,0,0,16,16H92.69A15.86,15.86,0,0,0,104,219.31L227.31,96a16,16,0,0,0,0-22.63ZM92.69,208H48V163.31l88-88L180.69,120ZM192,108.68,147.31,64l24-24L216,84.68Z"/>',
  case: '<path d="M216,56H176V48a24,24,0,0,0-24-24H104A24,24,0,0,0,80,48v8H40A16,16,0,0,0,24,72V200a16,16,0,0,0,16,16H216a16,16,0,0,0,16-16V72A16,16,0,0,0,216,56ZM96,48a8,8,0,0,1,8-8h48a8,8,0,0,1,8,8v8H96ZM216,72v41.61A184,184,0,0,1,128,136a184.07,184.07,0,0,1-88-22.38V72Zm0,128H40V131.64A200.19,200.19,0,0,0,128,152a200.25,200.25,0,0,0,88-20.37V200ZM104,112a8,8,0,0,1,8-8h32a8,8,0,0,1,0,16H112A8,8,0,0,1,104,112Z"/>',
  file: '<path d="M213.66,82.34l-56-56A8,8,0,0,0,152,24H56A16,16,0,0,0,40,40V216a16,16,0,0,0,16,16H200a16,16,0,0,0,16-16V88A8,8,0,0,0,213.66,82.34ZM160,51.31,188.69,80H160ZM200,216H56V40h88V88a8,8,0,0,0,8,8h48V216Z"/>',
  bolt: '<path d="M215.79,118.17a8,8,0,0,0-5-5.66L153.18,90.9l14.66-73.33a8,8,0,0,0-13.69-7l-112,120a8,8,0,0,0,3,13l57.63,21.61L88.16,238.43a8,8,0,0,0,13.69,7l112-120A8,8,0,0,0,215.79,118.17ZM109.37,214l10.47-52.38a8,8,0,0,0-5-9.06L62,132.71l84.62-90.66L136.16,94.43a8,8,0,0,0,5,9.06l52.8,19.8Z"/>',
  eye: '<path d="M247.31,124.76c-.35-.79-8.82-19.58-27.65-38.41C194.57,61.26,162.88,48,128,48S61.43,61.26,36.34,86.35C17.51,105.18,9,124,8.69,124.76a8,8,0,0,0,0,6.5c.35.79,8.82,19.57,27.65,38.4C61.43,194.74,93.12,208,128,208s66.57-13.26,91.66-38.34c18.83-18.83,27.3-37.61,27.65-38.4A8,8,0,0,0,247.31,124.76ZM128,192c-30.78,0-57.67-11.19-79.93-33.25A133.47,133.47,0,0,1,25,128,133.33,133.33,0,0,1,48.07,97.25C70.33,75.19,97.22,64,128,64s57.67,11.19,79.93,33.25A133.46,133.46,0,0,1,231.05,128C223.84,141.46,192.43,192,128,192Zm0-112a48,48,0,1,0,48,48A48.05,48.05,0,0,0,128,80Zm0,80a32,32,0,1,1,32-32A32,32,0,0,1,128,160Z"/>',
  down: '<path d="M224,144v64a8,8,0,0,1-8,8H40a8,8,0,0,1-8-8V144a8,8,0,0,1,16,0v56H208V144a8,8,0,0,1,16,0Zm-101.66,5.66a8,8,0,0,0,11.32,0l40-40a8,8,0,0,0-11.32-11.32L136,124.69V32a8,8,0,0,0-16,0v92.69L93.66,98.34a8,8,0,0,0-11.32,11.32Z"/>',
  key: '<path d="M216.57,39.43A80,80,0,0,0,83.91,120.78L28.69,176A15.86,15.86,0,0,0,24,187.31V216a16,16,0,0,0,16,16H72a8,8,0,0,0,8-8V208H96a8,8,0,0,0,8-8V184h16a8,8,0,0,0,5.66-2.34l9.56-9.57A79.73,79.73,0,0,0,160,176h.1A80,80,0,0,0,216.57,39.43ZM224,98.1c-1.09,34.09-29.75,61.86-63.89,61.9H160a63.7,63.7,0,0,1-23.65-4.51,8,8,0,0,0-8.84,1.68L116.69,168H96a8,8,0,0,0-8,8v16H72a8,8,0,0,0-8,8v16H40V187.31l58.83-58.82a8,8,0,0,0,1.68-8.84A63.72,63.72,0,0,1,96,95.92c0-34.14,27.81-62.8,61.9-63.89A64,64,0,0,1,224,98.1ZM192,76a12,12,0,1,1-12-12A12,12,0,0,1,192,76Z"/>',
  user: '<path d="M230.92,212c-15.23-26.33-38.7-45.21-66.09-54.16a72,72,0,1,0-73.66,0C63.78,166.78,40.31,185.66,25.08,212a8,8,0,1,0,13.85,8c18.84-32.56,52.14-52,89.07-52s70.23,19.44,89.07,52a8,8,0,1,0,13.85-8ZM72,96a56,56,0,1,1,56,56A56.06,56.06,0,0,1,72,96Z"/>',
  card: '<path d="M224,48H32A16,16,0,0,0,16,64V192a16,16,0,0,0,16,16H224a16,16,0,0,0,16-16V64A16,16,0,0,0,224,48Zm0,16V88H32V64Zm0,128H32V104H224v88Zm-16-24a8,8,0,0,1-8,8H168a8,8,0,0,1,0-16h32A8,8,0,0,1,208,168Zm-64,0a8,8,0,0,1-8,8H120a8,8,0,0,1,0-16h16A8,8,0,0,1,144,168Z"/>',
  back: '<path d="M232,144a64.07,64.07,0,0,1-64,64H80a8,8,0,0,1,0-16h88a48,48,0,0,0,0-96H51.31l34.35,34.34a8,8,0,0,1-11.32,11.32l-48-48a8,8,0,0,1,0-11.32l48-48A8,8,0,0,1,85.66,45.66L51.31,80H168A64.07,64.07,0,0,1,232,144Z"/>',
  bug: '<path d="M144,92a12,12,0,1,1,12,12A12,12,0,0,1,144,92ZM100,80a12,12,0,1,0,12,12A12,12,0,0,0,100,80Zm116,64A87.76,87.76,0,0,1,213,167l22.24,9.72A8,8,0,0,1,232,192a7.89,7.89,0,0,1-3.2-.67L207.38,182a88,88,0,0,1-158.76,0L27.2,191.33A7.89,7.89,0,0,1,24,192a8,8,0,0,1-3.2-15.33L43,167A87.76,87.76,0,0,1,40,144v-8H16a8,8,0,0,1,0-16H40v-8a87.76,87.76,0,0,1,3-23L20.8,79.33a8,8,0,1,1,6.4-14.66L48.62,74a88,88,0,0,1,158.76,0l21.42-9.36a8,8,0,0,1,6.4,14.66L213,89.05a87.76,87.76,0,0,1,3,23v8h24a8,8,0,0,1,0,16H216ZM56,120H200v-8a72,72,0,0,0-144,0Zm64,95.54V136H56v8A72.08,72.08,0,0,0,120,215.54ZM200,144v-8H136v79.54A72.08,72.08,0,0,0,200,144Z"/>',
};
const PLAN = ["plan", "Plan", ["Dash (48 hours)", "Pro monthly", "Pro yearly"]], DATE = ["date", "Payment date", "date"], TX = ["transaction", "Transaction or receipt ID", "From your receipt email"];
const TYPE = ["filetype", "File type", "For example JPG or MP4"], SIZE = ["filesize", "File size", "For example 40 MB"];
// [group, topic, icon, extra fields]
const TOPICS = {
  contact: [["General", "General question", "chat"], ["General", "Privacy or data request", "shield"], ["General", "Feature request", "bulb"], ["General", "Blog correction", "pen", [["page", "Article link", "https://"]]], ["General", "Business or advertising", "case", [["company", "Company", "Company name"]]]],
  support: [
    ["Billing", "Payment issue", "card", [PLAN, DATE, TX]], ["Billing", "Refund request", "back", [PLAN, DATE, TX]], ["Billing", "Plan not activated or limit wrong", "bolt", [PLAN, DATE, TX]],
    ["Files", "File not accepted or too large", "file", [TYPE, SIZE]], ["Files", "Cleaning failed or froze", "bug", [TYPE, SIZE]], ["Files", "Cleaned file will not open or looks different", "down", [TYPE, SIZE]], ["Files", "Metadata still found after cleaning", "eye", [TYPE, ["field", "Field still showing", "For example GPS or Author"]]],
    ["Account", "Sign in or password", "key", [["method", "How you sign in", ["Email and password", "Google"]]]], ["Account", "Account settings or deletion", "user"],
    ["Website", "Website bug or display problem", "bug", [["page", "Which page", "For example Pricing"], ["device", "Device", ["Phone", "Tablet", "Computer"]]]], ["Website", "Other technical problem", "chat"],
  ],
};
const svg = (n) => `<svg class="ci" viewBox="0 0 256 256" aria-hidden="true">${I[n]}</svg>`;
let user = null, plan = "free", authApi = null;

function extras() {
  const row = TOPICS[f.kind.value].find((t) => t[1] === f.topic?.value);
  $("extra").innerHTML = (row?.[3] || []).map(([name, label, hint]) => `<label>${label}${Array.isArray(hint) ? `<select name="${name}">${hint.map((o) => `<option>${o}</option>`).join("")}</select>` : `<input name="${name}" maxlength="120" ${hint === "date" ? 'type="date"' : `placeholder="${hint}"`}>`}</label>`).join("");
  $("picked").innerHTML = row ? svg(row[2]) + row[1] : "Choose a topic";
}
function sync() {
  const support = f.kind.value === "support";
  let group = "";
  $("topics").innerHTML = TOPICS[f.kind.value].map(([g, t, icon]) => `${g !== group ? `<h3>${(group = g)}</h3>` : ""}<label><input type="radio" name="topic" value="${t}">${svg(icon)}<span>${t}</span></label>`).join("");
  $("gate").hidden = !support || !!user;
  $("fields").hidden = support && !user;
  $("account").hidden = !support || !user;
  $("who").hidden = support;
  if (user) $("account").textContent = `Signed in as ${user.email} (${plan} plan)`;
  f.name.required = f.email.required = !support;
  form.querySelector(".send").textContent = support ? "Open ticket" : "Send message";
  extras();
}
// Sign-in code loads only for people who need it
async function loadAuth() {
  if (authApi) return;
  authApi = await import("/assets/auth/auth.js");
  authApi.watch(async (u) => {
    user = u;
    if (u) try { plan = (await authApi.getProfile(u.uid))?.plan || "free"; } catch { plan = "unknown"; }
    sync();
  });
}
form.addEventListener("change", (e) => {
  if (e.target.name === "kind") { sync(); if (f.kind.value === "support") loadAuth().catch(() => (status.textContent = "Sign in could not load. Please refresh.")); }
  if (e.target.name === "topic") { extras(); $("pick").open = false; }
});
document.addEventListener("click", (e) => { if (!e.target.closest("#pick")) $("pick").open = false; });
form.querySelectorAll("[data-go]").forEach((b) => b.addEventListener("click", () => $(b.dataset.go).click()));
if (location.hash === "#support") { form.querySelector("[value=support]").checked = true; loadAuth().catch(console.error); }
sync();

form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const support = f.kind.value === "support", topic = f.topic.value;
  if (f.website.value || (support && !user)) return;
  if (!topic) { $("pick").open = true; return void (status.textContent = "Please choose a topic."); }
  if (!form.checkValidity()) return form.reportValidity();
  let last = 0;
  try { last = +localStorage.getItem("zx-sent") || 0; } catch { /* storage blocked */ }
  if (Date.now() - last < 60000) return void (status.textContent = "Please wait a minute before sending another message.");
  let message = f.message.value.trim();
  $("extra").querySelectorAll("input, select").forEach((x) => { if (x.value.trim()) message += `\n${x.parentElement.firstChild.textContent}: ${x.value.trim()}`; });
  if (support) message += `\n\nAccount: ${user.uid}\nPlan: ${plan}\nEmail verified: ${user.emailVerified ? "yes" : "no"}\nBrowser: ${navigator.userAgent}`;
  const data = { name: support ? user.name || "" : f.name.value.trim(), email: support ? user.email : f.email.value.trim(), uid: support ? user.uid : "", subject: topic, message, status: "open", priority: /payment|refund|plan not|deletion|data request/i.test(topic) ? "High" : "Medium", assignee: "", source: support ? "support" : "contact" };
  const fields = Object.fromEntries(Object.entries(data).map(([k, v]) => [k, { stringValue: v }]));
  fields.createdAt = { integerValue: String(Date.now()) };
  const button = form.querySelector(".send");
  button.disabled = true;
  status.textContent = "Sending…";
  try {
    const headers = { "Content-Type": "application/json" };
    if (support) headers.Authorization = `Bearer ${await authApi.idToken()}`; // the rules check the account
    const res = await fetch(`${URL_}?key=${API_KEY}`, { method: "POST", headers, body: JSON.stringify({ fields }) });
    if (!res.ok) throw new Error(res.status);
    const ref = (await res.json()).name.split("/").pop().slice(0, 6).toUpperCase();
    try { localStorage.setItem("zx-sent", Date.now()); } catch { /* storage blocked */ }
    form.reset();
    if (support) form.querySelector("[value=support]").checked = true;
    sync();
    status.textContent = `Thanks, we received it. Your reference is ${ref}.`;
  } catch (err) {
    console.error("Ticket not saved:", err);
    status.textContent = `That did not send (${err.message}). Please try again or email hello@zeroexif.com.`;
  }
  button.disabled = false;
});
// Results pop up as the same toast the home page uses
const toaster = Object.assign(document.createElement("div"), { className: "toaster" });
toaster.setAttribute("role", "region");
toaster.setAttribute("aria-live", "polite");
document.body.append(toaster);

function toast(type, title, description) {
  const el = document.createElement("div");
  el.className = `toast toast-${type}`;
  el.append(Object.assign(document.createElement("div"), { className: "type-fluid type-sonner-title", textContent: title }),
    Object.assign(document.createElement("div"), { className: "type-fluid type-sonner-body", textContent: description }));
  toaster.append(el);
  setTimeout(() => { el.classList.add("toast-out"); setTimeout(() => el.remove(), 260); }, 7000);
}

new MutationObserver(() => {
  const text = status.textContent;
  status.dataset.type = text ? "wait" : "";
  if (!text || text.startsWith("Sending")) return;
  if (text.startsWith("Thanks")) toast("success", "Message sent", text);
  else toast("error", "Not sent", text);
  status.textContent = "";
}).observe(status, { childList: true });