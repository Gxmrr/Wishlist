import {fields, palettes, fonts, defaults, restore, contrast, luminance} from "./palettes.js";

const root = document.documentElement;
const storage = "wishlist-theme-v1";
const system = matchMedia("(prefers-color-scheme: dark)");
const modeOf = t => t.mode === "auto" ? (system.matches ? "dark" : "light") : t.mode;
const themeColor = document.querySelector('meta[name="theme-color"]');
let saved = restore(null);
try { saved = restore(JSON.parse(localStorage.getItem(storage))); } catch {}
let draft, wall;
let version = 0;

function render(t) {
  const mode = modeOf(t);
  const c = {...palettes[t.palette][mode], ...t[mode]};
  const dark = luminance(c.bg) < .35;
  root.classList.toggle("dark", dark);
  root.classList.toggle("has-wall", !!t.image);
  root.classList.toggle("pause-tape", !t.motion);
  for (const [key,value] of Object.entries(c)) root.style.setProperty("--" + key, value);
  root.style.setProperty("--round", t.radius + "px");
  root.style.setProperty("--shade", t.shade + "%");
  root.style.setProperty("--density", t.opacity + "%");
  root.style.setProperty("--face", fonts[t.font]);
  if (wall !== t.image) {
    wall = t.image;
    root.style.setProperty("--wall", wall ? 'url("' + wall + '")' : "none");
  }
  themeColor.content = c.bar;
  document.dispatchEvent(new Event("wishlist-theme"));
  return c;
}
render(saved);

const paths = {
  light: '<use href="#mode-light"/>',
  dark: '<use href="#mode-dark"/>',
  auto: '<use href="#mode-auto"/>',
  check: '<path d="m5 12 4 4L19 6" stroke-width="2.5"/>',
  eye: '<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>',
  colors: '<circle cx="9" cy="9" r="6"/><circle cx="15" cy="15" r="6"/>',
  settings: '<path d="M3 7h3m5 0h10M3 17h10m5 0h3"/><circle cx="8.5" cy="7" r="2.5"/><circle cx="15.5" cy="17" r="2.5"/>',
  arrow: '<path d="m6 9 6 6 6-6"/>',
  photo: '<use href="#photo"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" aria-hidden="true">${paths[name]}</svg>`;
const slider = (key,label,min,max) => `<label class="slider">${label}
  <input type="range" min="${min}" max="${max}" name="${key}"><output for="theme-${key}"></output></label>`;

const modeLabels = {light:"Светлая",dark:"Тёмная",auto:"Авто"};
const panel = document.createElement("dialog");
panel.className = "theme-sheet";
panel.setAttribute("aria-label","Оформление");
panel.innerHTML = `
  <header><strong>Оформление</strong>
    <button type="button" data-exit title="Закрыть без сохранения" aria-label="Закрыть без сохранения"></button>
  </header>
  <div class="theme-body">
    <div class="modes" role="group" aria-label="Режим">
      ${Object.entries(modeLabels).map(([key,title]) =>
        `<button data-mode="${key}" ${key === "auto" ? 'title="Как в системе"' : ""}>${icon(key)}${title}</button>`).join("")}
    </div>
    <div class="palette-list" role="group" aria-label="Палитра">
      ${Object.keys(palettes).map(name => `
        <button data-palette="${name}">
          <span class="sample" aria-hidden="true"><b>Wishlist</b><i></i></span>
          <span>${name}${icon("check")}</span>
        </button>`).join("")}
    </div>
    <details>
      <summary>${icon("colors")}Цвета<span data-custom></span>${icon("arrow")}</summary>
      <div class="theme-colors">
        ${Object.entries(fields).map(([key,name]) => `<label>${name}<input type="color" name="${key}"></label>`).join("")}
      </div>
      <button data-original>Вернуть цвета палитры</button>
    </details>
    <details>
      <summary>${icon("settings")}Шрифт и карточки${icon("arrow")}</summary>
      <label>Шрифт<select name="font">${Object.keys(fonts).map(f => `<option>${f}</option>`).join("")}</select></label>
      ${slider("radius","Скругление",0,44)}
      ${slider("opacity","Непрозрачность",10,100)}
    </details>
    <details>
      <summary>${icon("photo")}Фон и движение${icon("arrow")}</summary>
      <div class="wall-buttons"><button data-pick>Выбрать фото</button><button data-clear>Убрать</button><input type="file" hidden accept="image/*"></div>
      ${slider("shade","Затемнение",0,100)}
      <label>Движение строки<input type="checkbox" name="motion"></label>
    </details>
    <p>Тема сохранится только в этом браузере.</p>
  </div>
  <div class="messages" role="status"><p data-warning></p><p data-note></p></div>
  <footer>
    <button data-reset>Сбросить</button>
    <button data-preview>${icon("eye")}<span>Просмотр</span></button>
    <button data-save>Сохранить</button>
  </footer>`;
document.body.append(panel);
const get = s => panel.querySelector(s);
const note = get("[data-note]");
const file = get('[type="file"]');
const save = get("[data-save]");
const preview = get("[data-preview]");
const body = get(".theme-body");
const controls = panel.querySelectorAll("[name]");
const samples = panel.querySelectorAll("[data-palette]");
const modes = get(".modes");
let updateModeTabs;
export function enableGlassModes(mount) {
  updateModeTabs = mount(modes, modeLabels, changeMode);
  if (panel.open) updateModeTabs(draft.mode);
}
const trigger = document.querySelector("#theme-button");
trigger.setAttribute("aria-haspopup","dialog");

function sync() {
  const t = draft;
  const mode = modeOf(t);
  const c = render(t);
  // Keep the controls legible even when a custom color has very low contrast.
  panel.dataset.scheme = mode;
  panel.style.setProperty("--highlight", palettes[t.palette][mode].accent);
  panel.style.setProperty("--highlight-ink", palettes[t.palette][mode].on);
  if (updateModeTabs) updateModeTabs(t.mode);
  else for (const button of modes.children) button.setAttribute("aria-pressed",button.dataset.mode === t.mode);
  for (const button of samples) {
    const name = button.dataset.palette;
    const active = name === t.palette;
    const sample = active ? c : palettes[name][mode];
    button.setAttribute("aria-pressed",active);
    for (const key of ["bg","headline","accent","bar","line","panel"]) {
      button.style.setProperty("--sample-" + key,sample[key]);
    }
  }
  for (const el of controls) {
    if (el.type === "checkbox") el.checked = t.motion;
    else if (el.type === "color") { if (el.value !== c[el.name]) el.value = c[el.name]; }
    else el.value = t[el.name];
    if (el.type === "range") {
      el.id = "theme-" + el.name;
      el.nextElementSibling.value = el.value + (el.name === "radius" ? " px" : "%");
    }
  }
  const changed = Object.keys(t[mode]).length > 0;
  get("[data-original]").hidden = !changed;
  get("[data-custom]").textContent = changed ? "Свои" : "";
  get("[data-clear]").hidden = get("[name=shade]").parentElement.hidden = !t.image;
  get("[name=shade]").parentElement.firstChild.textContent = root.classList.contains("dark") ? "Затемнение" : "Осветление";
  get("[data-pick]").textContent = t.image ? "Заменить фото" : "Выбрать фото";
  const pairs = [["ink","panel"],["ink","bg"],["muted","panel"],["muted","bg"],["muted","bar"],["on","accent"],
    ["headline","bg",3],["price","panel"],["tape","bg"],["headline","bar"]];
  const low = pairs.find(([a,b,min=4.5]) => contrast(c[a],c[b]) < min);
  get("[data-warning]").textContent = low ? `Низкий контраст у цветов «${fields[low[0]]}» и «${fields[low[1]]}».` : "";
}

for (const section of panel.querySelectorAll("details")) {
  section.ontoggle = () => {
    if (!section.open || !panel.open) return;
    const rect = section.getBoundingClientRect();
    const bounds = body.getBoundingClientRect();
    if (rect.bottom > bounds.bottom) {
      body.scrollTop += Math.min(rect.top - bounds.top, rect.bottom - bounds.bottom + 12);
    }
  };
}

const edits = new Map();
let scrollTop = 0;
function setPreview(active) {
  if (active) scrollTop = body.scrollTop;
  panel.classList.toggle("previewing",active);
  preview.querySelector("span").textContent = active ? "Настроить" : "Просмотр";
  preview.setAttribute("aria-pressed",active);
  if (!active) body.scrollTop = scrollTop;
}
export function openAppearance() {
  edits.clear();
  for (const section of panel.querySelectorAll("details")) section.open = false;
  draft = structuredClone(saved);
  note.textContent = "";
  scrollTop = 0;
  setPreview(false);
  sync();
  panel.showModal();
  body.scrollTop = 0;
}
trigger.onclick = openAppearance;
system.addEventListener("change", () => {
  if (panel.open) sync();
  else render(saved);
});
function changeMode(value) {
  if (!panel.open || draft.mode === value) return;
  if (!save.disabled) note.textContent = "";
  draft.mode = value;
  sync();
}
for (const button of modes.children) button.onclick = () => changeMode(button.dataset.mode);
for (const button of samples) button.onclick = () => {
  if (!save.disabled) note.textContent = "";
  edits.set(draft.palette, {dark:draft.dark, light:draft.light});
  draft.palette = button.dataset.palette;
  Object.assign(draft, edits.get(draft.palette) || {dark:{}, light:{}});
  sync();
};
panel.oninput = ({target:el}) => {
  if (!el.name) return;
  if (!save.disabled) note.textContent = "";
  if (el.type === "color") {
    const mode = modeOf(draft);
    if (el.value === palettes[draft.palette][mode][el.name]) delete draft[mode][el.name];
    else draft[mode][el.name] = el.value;
  } else if (el.type === "range") draft[el.name] = el.valueAsNumber;
  else draft[el.name] = el.type === "checkbox" ? el.checked : el.value;
  sync();
};
get("[data-original]").onclick = () => {
  draft[modeOf(draft)] = {};
  sync();
  get("summary").focus();
};
get("[data-pick]").onclick = () => file.click();
function cancelImage() {
  version++;
  save.disabled = false;
  note.textContent = "";
}
file.onchange = async () => {
  const chosen = file.files[0];
  if (!chosen) return;
  file.value = "";
  const id = ++version;
  save.disabled = true;
  note.textContent = "Загружаем фото…";
  let img;
  try {
    img = await createImageBitmap(chosen);
    if (id !== version) return;
    const canvas = document.createElement("canvas");
    const scale = Math.min(1,1920/Math.max(img.width,img.height));
    canvas.width = Math.max(1,Math.round(img.width*scale));
    canvas.height = Math.max(1,Math.round(img.height*scale));
    canvas.getContext("2d").drawImage(img,0,0,canvas.width,canvas.height);
    draft.image = canvas.toDataURL("image/jpeg",.8);
    sync();
    note.textContent = "";
  } catch {
    if (id === version) note.textContent = "Не удалось открыть фото. Попробуй JPG или PNG.";
  } finally {
    img?.close();
    if (id === version) save.disabled = false;
  }
};
get("[data-clear]").onclick = () => { cancelImage(); draft.image = ""; sync(); };
get("[data-reset]").onclick = () => {
  cancelImage();
  edits.clear();
  draft = restore(null);
  sync();
  body.scrollTop = 0;
  note.textContent = "Сброс вступит в силу после сохранения.";
};
save.onclick = () => {
  try {
    if (JSON.stringify(draft) === JSON.stringify(defaults)) localStorage.removeItem(storage);
    else localStorage.setItem(storage, JSON.stringify(draft));
    saved = draft;
    panel.close();
  } catch {
    setPreview(false);
    note.textContent = "Тема не сохранилась. Проверь доступ к хранилищу или выбери фото поменьше.";
  }
};
preview.onclick = () => setPreview(!panel.classList.contains("previewing"));
get("[data-exit]").onclick = () => panel.close();
panel.oncancel = e => {
  if (panel.classList.contains("previewing")) {
    e.preventDefault();
    setPreview(false);
  }
};
panel.onclick = e => {
  if (e.target !== panel) return;
  const r = panel.getBoundingClientRect();
  if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) return;
  if (panel.classList.contains("previewing")) setPreview(false);
  else panel.close();
};
panel.onclose = () => {
  if (panel.open) return;
  cancelImage();
  edits.clear();
  draft = null;
  render(saved);
};
