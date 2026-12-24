// The header is dark over the hero and turns white once the hero has scrolled away.
const top = document.querySelector(".top");
const hero = document.querySelector("[data-hero]");
if (hero) {
  const update = () => top.classList.toggle("light", hero.getBoundingClientRect().bottom <= top.offsetHeight);
  addEventListener("scroll", update, { passive: true });
  addEventListener("resize", update);
  update();
}

// Pixel bars on both sides of the hero.
const canvas = document.querySelector("canvas.bars");
if (canvas) {
  const ctx = canvas.getContext("2d");
  const COL = 5; // column width
  const COLORS = { blue: "52,32,255", violet: "124,24,235", teal: "20,120,112", navy: "34,34,175" };
  // y and h are shares of the hero height, reach is a share of the width, slope is the drop per column.
  const BANDS = [
    { side: 0, y: 0.18, h: 0.13, reach: 0.075, slope: 2.4, color: "blue", a: 0.8 },
    { side: 0, y: 0.24, h: 0.05, reach: 0.145, slope: 1.7, color: "violet", a: 0.6 },
    { side: 0, y: 0.33, h: 0.06, reach: 0.09, slope: 1, color: "navy", a: 0.35 },
    { side: 0, y: 0.42, h: 0.075, reach: 0.165, slope: 0.5, color: "blue", a: 0.6 },
    { side: 0, y: 0.58, h: 0.08, reach: 0.09, slope: -0.4, color: "navy", a: 0.5 },
    { side: 0, y: 0.73, h: 0.12, reach: 0.08, slope: -1.5, color: "teal", a: 0.7 },
    { side: 1, y: 0.16, h: 0.12, reach: 0.1, slope: 2.4, color: "blue", a: 0.65 },
    { side: 1, y: 0.29, h: 0.11, reach: 0.225, slope: 1.6, color: "blue", a: 0.65 },
    { side: 1, y: 0.4, h: 0.07, reach: 0.045, slope: 0.6, color: "violet", a: 0.6 },
    { side: 1, y: 0.46, h: 0.05, reach: 0.13, slope: 0.3, color: "teal", a: 0.75 },
    { side: 1, y: 0.58, h: 0.09, reach: 0.15, slope: -0.7, color: "blue", a: 0.85 },
    { side: 1, y: 0.72, h: 0.06, reach: 0.08, slope: -1.2, color: "navy", a: 0.55 },
  ];
  let w = 0;
  let h = 0;
  const resize = () => {
    const ratio = Math.min(devicePixelRatio || 1, 2);
    w = canvas.clientWidth;
    h = canvas.clientHeight;
    canvas.width = w * ratio;
    canvas.height = h * ratio;
    ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  };
  const draw = (t) => {
    ctx.clearRect(0, 0, w, h);
    BANDS.forEach((b, n) => {
      const cols = Math.floor((b.reach * w * (1 + 0.12 * Math.sin(t / 2600 + n * 1.7))) / COL);
      for (let i = 0; i < cols; i++) {
        const step = Math.floor(i / 2) * 2; // two columns share a step, which gives the stair edge
        const x = b.side ? w - (i + 1) * COL : i * COL;
        const fade = Math.min(1, ((cols - i) / cols) * 2.2);
        const glow = 0.8 + 0.2 * Math.sin(t / 900 + n * 2.1 + i * 0.35);
        ctx.fillStyle = `rgba(${COLORS[b.color]},${b.a * fade * glow * (i % 2 ? 0.6 : 1)})`;
        ctx.fillRect(x, b.y * h + step * b.slope, COL - 1, b.h * h * (1 - (0.45 * i) / cols));
      }
    });
  };
  const still = matchMedia("(prefers-reduced-motion: reduce)");
  let last = 0;
  const loop = (t) => {
    if (t - last > 50 && canvas.getBoundingClientRect().bottom > 0) {
      last = t;
      draw(t);
    }
    if (!still.matches) requestAnimationFrame(loop);
  };
  resize();
  draw(0);
  addEventListener("resize", () => {
    resize();
    draw(last);
  });
  if (!still.matches) requestAnimationFrame(loop);
}
