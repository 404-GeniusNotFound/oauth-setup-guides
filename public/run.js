const box = document.querySelector("[data-job]");
const log = document.getElementById("log");
const clock = document.getElementById("clock");
const started = Date.now();
const timer = setInterval(() => (clock.textContent = `${Math.round((Date.now() - started) / 1000)} seconds on this page`), 1000);
const fail = (text) => {
  clearInterval(timer);
  source.close();
  clock.textContent = "Stopped";
  document.getElementById("why").textContent = text;
  document.getElementById("failed").hidden = false;
};
const source = new EventSource(`/api/jobs/${box.dataset.job}/events`);
source.onopen = () => (log.textContent = ""); // the server replays all events on reconnect
source.onmessage = (m) => {
  const e = JSON.parse(m.data);
  if (e.type === "done") {
    source.close();
    location.replace(`/g/${e.slug}`);
  } else if (e.type === "failed") fail(e.message);
  else {
    const li = document.createElement("li");
    li.className = e.stage;
    li.textContent = e.message;
    log.append(li);
  }
};
source.onerror = () => {
  if (source.readyState === EventSource.CLOSED) fail("This run is no longer available. Start it again.");
};
