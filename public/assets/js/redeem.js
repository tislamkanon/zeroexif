// Redeem box on the pricing page
const box = document.getElementById("redeem");
const input = box.querySelector("input"), button = box.querySelector("button"), msg = box.querySelector("[role=status]");
const say = (text, ok) => { msg.textContent = text; msg.className = ok ? "ok" : "bad"; };

async function run() {
  const code = input.value.trim().toUpperCase();
  if (!/^[A-Z0-9-]{4,30}$/.test(code)) return say("Enter a valid code.");
  if (localStorage.getItem("zx-auth") !== "1") {
    say("Sign up or sign in first, then press Redeem.");
    return document.getElementById("auth-signup")?.click();
  }
  button.disabled = true;
  say("Checking...", true);
  try {
    const api = await import("/assets/auth/auth.js");
    const user = await new Promise((resolve) => {
      let stop, done = false;
      stop = api.watch((u) => { if (done) return; done = true; resolve(u); setTimeout(() => stop?.()); });
    });
    if (!user) return say("Please sign in again.");
    const until = await api.redeem(user.uid, user.email, code);
    localStorage.setItem("zx-plan", JSON.stringify({ until }));
    input.value = "";
    say(`Done. Unlimited access until ${new Date(until).toLocaleDateString("en-GB")}.`, true);
  } catch (e) {
    console.error(e);
    say(e.friendly ? e.message : "Could not redeem. Please try again.");
  } finally {
    button.disabled = false;
  }
}
button.addEventListener("click", run);
input.addEventListener("keydown", (e) => { if (e.key === "Enter") run(); });
