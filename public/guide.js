const copy = document.getElementById("copylink");
copy.addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    copy.textContent = "Copied";
  } catch {
    copy.textContent = "Copy the address bar";
  }
  setTimeout(() => (copy.textContent = "Copy link"), 2000);
});
const key = `steps:${location.pathname}`;
let done = {};
try {
  done = JSON.parse(localStorage.getItem(key)) ?? {};
} catch {}
for (const box of document.querySelectorAll("[data-step]")) {
  box.checked = Boolean(done[box.dataset.step]);
  box.addEventListener("change", () => {
    done[box.dataset.step] = box.checked;
    try {
      localStorage.setItem(key, JSON.stringify(done));
    } catch {}
  });
}
for (const b of document.querySelectorAll("[data-copy], [data-copy-from]")) {
  const label = b.textContent;
  b.addEventListener("click", async () => {
    try {
      const text = b.dataset.copyFrom ? document.getElementById(b.dataset.copyFrom).textContent : await fetch(b.dataset.copy).then((r) => (r.ok ? r.text() : Promise.reject()));
      await navigator.clipboard.writeText(text);
      b.textContent = "Copied";
    } catch {
      b.textContent = "Could not copy";
    }
    setTimeout(() => (b.textContent = label), 2000);
  });
}
