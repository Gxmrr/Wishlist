// Share one animation loop between visible, covered gifts.
const active = new Set();
const fields = new Map();
const still = matchMedia("(prefers-reduced-motion: reduce)");
let frame = 0;
let last = 0;

function tick(time) {
  frame = 0;
  if (!active.size || document.hidden || still.matches) return;
  if (time - last >= 1000 / 32) {
    last = time;
    for (const field of active) field.draw(time / 1000);
  }
  frame = requestAnimationFrame(tick);
}

function sync(field) {
  if (field.visible && !field.open && !document.hidden) {
    field.draw(performance.now() / 1000);
    active.add(field);
    if (!frame && !still.matches) frame = requestAnimationFrame(tick);
  } else active.delete(field);
}

function resync() { fields.forEach(sync); }
document.addEventListener("visibilitychange", resync);
still.addEventListener("change", resync);
document.addEventListener("wishlist-theme", () => { if (still.matches) resync(); });
const observer = new IntersectionObserver(entries => {
  for (const entry of entries) {
    const field = fields.get(entry.target);
    if (!field) continue;
    field.visible = entry.isIntersecting;
    sync(field);
  }
});

export function mountSnow(button) {
  const canvas = button.querySelector("canvas");
  const ctx = canvas.getContext("2d");
  canvas.width = 720;
  canvas.height = 540;
  ctx.scale(2, 2);
  ctx.fillStyle = "#fff";
  const random = Math.random;
  const dust = Array.from({length: 5100}, () => ({
    x: random() * 394, y: random() * 304, size: .76 + random() ** 2 * 1.17,
    phase: random() * Math.PI * 2, speed: 1.1 + random() * 2.2,
    light: .46 + random() * .54, radius: 3 + random() * 11,
  }));
  const field = {
    visible: false, open: false,
    draw(t) {
      ctx.fillStyle = getComputedStyle(button).getPropertyValue("--snow").trim() || "#fff";
      ctx.clearRect(0, 0, 360, 270);
      for (const p of dust) {
        const phase = p.phase + t * p.speed;
        const x = p.x - 17 + Math.sin(phase * .73) * p.radius;
        const y = p.y - 17 + Math.cos(phase * .52) * p.radius;
        ctx.globalAlpha = p.light * (.74 + .26 * Math.cos(phase));
        ctx.fillRect(x, y, p.size, p.size);
      }
    },
  };
  fields.set(button, field);
  observer.observe(button);
  button.addEventListener("click", event => {
    const rect = button.getBoundingClientRect();
    const x = event.detail ? event.clientX - rect.left : rect.width / 2;
    const y = event.detail ? event.clientY - rect.top : rect.height / 2;
    button.style.setProperty("--origin", x + "px " + y + "px");
    field.open = !field.open;
    button.setAttribute("aria-expanded", String(field.open));
    button.setAttribute("aria-label", field.open ? "Скрыть фото" : "Показать фото");
    sync(field);
  });
}

export function clearSnow() {
  observer.disconnect();
  fields.clear();
  active.clear();
}
