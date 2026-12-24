const form = document.getElementById("ask");
const msg = document.getElementById("formmsg");
form.addEventListener("submit", async (e) => {
  e.preventDefault();
  const button = form.querySelector("button");
  button.disabled = true;
  msg.textContent = "Starting…";
  try {
    const r = await fetch("/api/generate", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ input: form.input.value }) });
    const body = await r.json();
    if (body.slug) return void (location.href = `/g/${body.slug}`);
    if (body.job) return void (location.href = `/run/${body.job}`);
    msg.textContent = body.error;
  } catch {
    msg.textContent = "The server could not be reached. Try again.";
  }
  button.disabled = false;
});
addEventListener("pageshow", () => (form.querySelector("button").disabled = false));
