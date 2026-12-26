import {shopFor, showShop} from "./shops.js";
import {setupPrices} from "./prices.js";
import {mountSnow, clearSnow} from "./snow.js";
import {setupPhoto} from "./photo.js";
import {setupImport} from "./import.js";
import {openAppearance, enableGlassModes} from "./theme.js";

const select = selector => document.querySelector(selector);
const modal = select("#modal");
const modalBody = select("#modal-body");
const cards = select("#cards");
const belarusRuble = '<svg class="byn-sign" role="img" aria-label="Белорусский рубль"><title>Белорусский рубль</title><use href="#belarus-ruble"/></svg>';
// GitHub Pages shares storage with other projects. Keep editor access in memory there.
const home = BASE_PATH;
const catalog = home + (API_ORIGIN ? "gifts/" : "gifts");
let ownerKey = API_ORIGIN ? "" : sessionStorage.getItem("wishlist-owner") || "";
let visitor = localStorage.getItem("wishlist-visitor");
if (!visitor) {
  visitor = Array.from(crypto.getRandomValues(new Uint8Array(24)), value => value.toString(16).padStart(2, "0")).join("");
  localStorage.setItem("wishlist-visitor", visitor);
}

let gifts = [];
let filter = "all";
let updateHeader, updateFilters;
let loaded = false;
let loadError = false;
let renderedSnapshot = "";
let fetchVersion = 0;
let photoVersion = 0;
let toastTimer;
let isCatalog = false;
let disposeSlide;
let disposeButtons = [];
let booking = false;
const glass = import(ASSET_PATH + "glass-slide.js" + new URL(import.meta.url).search).catch(error => {
  console.error("Liquid Glass did not load.", error);
});
let slideVersion = 0;

async function updateSlide() {
  const version = ++slideVersion;
  if (isCatalog) {
    disposeSlide?.();
    disposeSlide = undefined;
    return;
  }
  if (disposeSlide) return;
  try {
    const {mountSlide} = await glass;
    if (version === slideVersion) disposeSlide = mountSlide(select("#glass-slide"), () => route(catalog));
  } catch (error) {
    console.error("Liquid Glass did not load.", error);
  }
}

function icon(name) {
  return `<svg class="icon" aria-hidden="true"><use href="#${name}"/></svg>`;
}

async function api(path, options = {}) {
  const headers = {"X-Wishlist-Visitor": visitor};
  const key = options.key ?? ownerKey;
  if (key) headers.Authorization = "Bearer " + key;
  if (options.data) headers["Content-Type"] = "application/json";
  const response = await fetch(API_ORIGIN + "/api" + path, {credentials:"omit", redirect:"error", method: options.method, headers, body: options.data && JSON.stringify(options.data)});
  const result = await response.json();
  if (!response.ok) throw Object.assign(new Error(result.error), {status: response.status});
  return result;
}

function toast(text) {
  const element = select("#toast");
  element.textContent = text;
  element.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { element.hidden = true; }, 3400);
}

function setOwner(key) {
  ownerKey = key;
  if (!API_ORIGIN) {
    if (key) sessionStorage.setItem("wishlist-owner", key);
    else sessionStorage.removeItem("wishlist-owner");
  }
  const label = editorLabel();
  if (updateHeader) updateHeader(label);
  else {
    select("#editor-button span").textContent = label;
    select("#editor-button").setAttribute("aria-label", label);
  }
  select("#add-card").hidden = !key;
}

function route(path, push = true, focus = true) {
  const next = path === home + "gifts" || path === home + "gifts/" || path === home + "gifts/index.html";
  if (push && location.pathname !== path) history.pushState(null, "", path);
  isCatalog = next;
  select("#cover").hidden = next;
  select("#catalog").hidden = !next;
  document.title = next ? "Подарки · Wishlist" : "Wishlist";
  if (focus) select(next ? "#catalog-title" : "#cover-title").focus();
  if (next) refresh();
  updateSlide();
}

document.querySelectorAll("[data-route]").forEach(link => {
  link.addEventListener("click", event => {
    if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    route(link.pathname);
  });
});
window.addEventListener("popstate", () => route(location.pathname, false));

function render() {
  if (booking) return;
  const snapshot = JSON.stringify([gifts, filter, loaded, loadError, photoVersion, Boolean(ownerKey)]);
  if (snapshot === renderedSnapshot) return;
  renderedSnapshot = snapshot;
  const shown = gifts.filter(gift => filter === "all" || gift.reserved === (filter === "reserved"));
  if (updateFilters) updateFilters(filter, gifts.length);
  else select("#all-count").textContent = gifts.length;
  const empty = select("#empty");
  empty.hidden = shown.length > 0;
  select("#retry").hidden = !loadError;
  const title = select("#empty-title");
  const copy = select("#empty-copy");
  copy.hidden = !loaded || loadError || gifts.length > 0;
  title.textContent = loadError ? "Список не загрузился" : !loaded ? "Загружаем список…" :
    !gifts.length ? "Подарков пока нет" : filter === "reserved" ? "Пока без брони" : "Все подарки в резерве";
  copy.textContent = ownerKey ? "Добавь первую карточку с подарком." : "Подарки появятся здесь, когда список заполнят.";
  disposeButtons.forEach(dispose => dispose());
  disposeButtons = [];
  clearSnow();
  cards.replaceChildren(...shown.map(renderCard));
}

function renderCard(gift) {
  const card = document.createElement("article");
  const shop = shopFor(gift.url);
  card.className = "card" + (gift.reserved ? " reserved" : "");
  card.innerHTML = `
    <div class="card-media">
      ${icon("gift")}
      ${gift.hasPhoto ? '<img alt="" loading="lazy">' : ""}
      ${gift.reserved ? `<button type="button" class="frost" aria-expanded="false" aria-label="Показать фото"><span><canvas aria-hidden="true"></canvas></span></button><span class="reservation-tag">${icon("snow")} В резерве</span>` : ""}
      ${ownerKey ? `<button type="button" class="icon-button edit-card" aria-label="Редактировать карточку">${icon("edit")}</button>` : ""}
    </div>
    <div class="card-details">
      <h2></h2><div class="prices"></div><p></p>
      <div class="card-actions">
        <div class="market-action">
          <a class="button secondary market" target="_blank" rel="noopener noreferrer">
            <span class="market-tag"></span>${icon("external")}
          </a>
        </div>
        ${!gift.reserved || gift.mine ? `<button type="button" class="button ${gift.reserved ? "secondary" : "primary"} reserve">${gift.reserved ? "Снять бронь" : "Забронировать"}</button>` : ""}
      </div>
    </div>`;
  card.querySelector("h2").textContent = gift.title;
  const prices = card.querySelector(".prices");
  for (const [amount, unit] of [[gift.rubCents, "₽"], [gift.bynCents, belarusRuble]]) {
    if (amount == null) continue;
    const price = document.createElement("span");
    const digits = amount % 100 ? 2 : 0;
    price.textContent = (amount / 100).toLocaleString("ru-RU", {minimumFractionDigits: digits}) + " ";
    price.insertAdjacentHTML("beforeend", unit);
    prices.append(price);
  }
  const description = card.querySelector("p");
  description.textContent = gift.description;
  description.hidden = !gift.description;
  const link = card.querySelector(".market");
  link.href = gift.url;
  link.setAttribute("aria-label", "Открыть товар в магазине " + (shop?.name ?? ""));
  if (shop) showShop(link.querySelector(".market-tag"), shop);
  else link.querySelector(".market-tag").textContent = "Магазин";
  const photo = card.querySelector(".card-media img");
  if (photo) {
    photo.src = API_ORIGIN + `/api/gifts/${gift.id}/photo?v=${photoVersion}`;
    photo.addEventListener("error", () => { photo.hidden = true; });
  }
  const frost = card.querySelector(".frost");
  if (frost) mountSnow(frost);
  card.querySelector(".edit-card")?.addEventListener("click", () => editGift(gift));
  card.querySelector(".reserve")?.addEventListener("click", () => reserveGift(gift));
  enhanceActions(card, gift);
  return card;
}

async function enhanceActions(card, gift) {
  const module = await glass;
  if (!module || !card.isConnected) return;
  disposeButtons.push(module.mountMarket(card.querySelector(".market-action")));
  if (gift.reserved) return;
  const container = document.createElement("div");
  container.className = "book";
  card.querySelector(".reserve").replaceWith(container);

  async function book() {
    if (booking) throw new Error("Дождись завершения бронирования.");
    booking = true;
    cards.inert = true;
    ++fetchVersion;
    try {
      await api("/gifts/" + gift.id + "/reservation", {method: "POST"});
    } catch (error) {
      booking = false;
      cards.inert = false;
      throw error;
    }
  }

  function booked() {
    // Keep the live control mounted through the checkmark and the outgoing wave.
    const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
    setTimeout(() => {
      gift.reserved = gift.mine = true;
      booking = false;
      cards.inert = false;
      render();
      refresh();
      toast("Подарок в резерве.");
    }, reduced ? 0 : 1350);
  }

  disposeButtons.push(module.mountReserve(container, book, booked, error => {
    toast(error.message || "Не удалось забронировать подарок.");
    refresh();
  }));
}

async function refresh() {
  if (booking) return;
  const version = ++fetchVersion;
  try {
    const result = await api("/gifts");
    if (version !== fetchVersion) return;
    gifts = result.gifts;
    loaded = true;
    loadError = false;
  } catch {
    if (version !== fetchVersion) return;
    loadError = true;
  }
  render();
}

function changeFilter(value) {
  if (filter === value) return;
  filter = value;
  if (!updateFilters) {
    document.querySelectorAll("[data-filter]").forEach(control =>
      control.setAttribute("aria-pressed", String(control.dataset.filter === value)));
  }
  render();
}
document.querySelectorAll("[data-filter]").forEach(button =>
  button.addEventListener("click", () => changeFilter(button.dataset.filter)));
select("#retry").addEventListener("click", refresh);
window.addEventListener("focus", () => { if (isCatalog) refresh(); });
setInterval(() => { if (isCatalog && !document.hidden) refresh(); }, 20000);
async function copyListLink() {
  const link = location.origin + home;
  try {
    await navigator.clipboard.writeText(link);
    toast("Ссылка на список скопирована.");
  } catch {
    openModal("Ссылка на список", '<label class="field">Ссылка<input type="url" readonly></label>');
    const input = modalBody.querySelector("input");
    input.value = link;
    input.select();
  }
}
select("#copy-link").addEventListener("click", copyListLink);

function openModal(title, content) {
  select("#modal-title").textContent = title;
  modalBody.innerHTML = content;
  if (!modal.open) modal.showModal();
  modalBody.querySelector("[autofocus]")?.focus();
}

select("#close-modal").addEventListener("click", () => modal.close());
modal.addEventListener("click", event => {
  if (event.target !== modal) return;
  const box = modal.getBoundingClientRect();
  if (event.clientX < box.left || event.clientX > box.right || event.clientY < box.top || event.clientY > box.bottom) modal.close();
});

function handleForm(task) {
  const form = modalBody.querySelector("form");
  form.addEventListener("submit", async event => {
    event.preventDefault();
    const buttons = [...form.querySelectorAll("button")];
    const error = form.querySelector(".form-error");
    buttons.forEach(button => { button.disabled = true; });
    error.hidden = true;
    try {
      await task(form);
    } catch (reason) {
      if (reason.status === 401 && ownerKey) setOwner("");
      error.textContent = reason.message;
      error.hidden = false;
    } finally {
      buttons.forEach(button => { button.disabled = false; });
    }
  });
  return form;
}

const errorSlot = '<p class="form-error" role="alert" hidden></p>';

function editorLabel() { return ownerKey ? "Редактор включён" : "Редактор"; }
function openEditor() {
  if (ownerKey) {
    openModal("Редактор", `<p>Добавляй подарки и редактируй карточки в каталоге.</p>
      <div class="form-actions"><button id="logout" class="button secondary" type="button">Выйти</button><button id="to-editor" class="button primary" type="button">К подаркам</button></div>`);
    select("#logout").addEventListener("click", () => { setOwner(""); modal.close(); render(); refresh(); });
    select("#to-editor").addEventListener("click", () => { modal.close(); route(catalog); });
    return;
  }
  openModal("Вход в редактор", `<form>
    <label class="field">Ключ владельца<input name="key" type="password" required maxlength="128" autocomplete="current-password" autofocus></label>
    ${errorSlot}<div class="form-actions"><button class="button primary" type="submit">Войти</button></div></form>`);
  handleForm(async form => {
    const key = new FormData(form).get("key").trim();
    await api("/owner", {key});
    setOwner(key);
    modal.close();
    route(catalog);
  });
}
select("#editor-button").addEventListener("click", openEditor);

select("#add-card").addEventListener("click", () => editGift());

async function encodePhoto(file, crop) {
  if (file.size > 25_000_000) throw new Error("Выбери фото размером до 25 МБ.");
  let bitmap;
  try { bitmap = await createImageBitmap(file); }
  catch { throw new Error("Не удалось открыть фото. Подойдут JPG, PNG или WebP."); }
  try {
    const canvas = document.createElement("canvas");
    const {x,y,w,h} = crop || {x:0,y:0,w:1,h:1};
    const width = bitmap.width * w, height = bitmap.height * h;
    const scale = Math.min(1, 940 / Math.max(width, height));
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    canvas.getContext("2d").drawImage(bitmap, x*bitmap.width, y*bitmap.height, width, height, 0, 0, canvas.width, canvas.height);
    for (const quality of [.84, .67, .48, .32]) {
      const photo = canvas.toDataURL("image/webp", quality);
      if (photo.length <= 545000 && photo.startsWith("data:image/webp;")) return photo;
    }
    throw new Error("Фото слишком большое. Попробуй картинку поменьше.");
  } finally { bitmap.close(); }
}

function editGift(gift) {
  const title = gift ? "Редактировать подарок" : "Добавить подарок";
  openModal(title, `<form>
    <div class="form-line">
      <label class="field">Ссылка на товар<input name="url" inputmode="url" autocapitalize="none" spellcheck="false" maxlength="1500" placeholder="Вставь ссылку на товар" required autofocus></label>
      <div class="field">Магазин<output class="shop-preview" aria-label="Магазин" aria-live="polite"></output></div>
    </div>
    <div class="import-row"><span class="import-info" role="status">Вставь ссылку или скриншот для автозаполнения</span><button type="button" class="rate-reset" data-retry-import hidden>Повторить</button></div>
    <label class="field">Название<input name="title" maxlength="90" required placeholder="Например, настольная лампа"></label>
    <div class="price-fields">
      <label class="field">Цена, ₽<input name="rub" inputmode="decimal" maxlength="12" placeholder="850"></label>
      <label class="field"><span>Цена, ${belarusRuble}</span><input name="byn" aria-label="Цена в белорусских рублях" inputmode="decimal" maxlength="12" placeholder="29,90"></label>
    </div>
    <div class="rate-row"><span class="rate-info" aria-live="polite"></span><button class="rate-reset" type="button" hidden>По курсу</button></div>
    <label class="field">Описание<textarea name="description" maxlength="420" rows="3" placeholder="Цвет, размер или другие пожелания"></textarea></label>
    <div class="field photo-field" role="group" aria-label="Фото">
      <div class="photo-caption">Фото <span class="photo-hint">Перетащи сюда или нажми Ctrl+V</span></div>
      <div class="photo-drop">
        <input name="photo" type="file" accept="image/jpeg,image/png,image/webp,image/avif" hidden>
        <input name="camera" type="file" accept="image/*" capture="environment" hidden>
        <button type="button" class="button secondary" data-pick>${icon("photo")}Выбрать файл</button>
        <button type="button" class="button secondary" data-paste>${icon("paste")}Вставить</button>
        <button type="button" class="button secondary" data-camera aria-label="Сделать фото" title="Сделать фото">${icon("camera")}</button>
      </div>
      <div class="photo-preview" hidden><img alt="Предпросмотр фото"><div class="photo-actions">
        <button class="rate-reset" type="button" data-crop hidden>Оригинал</button>
        <button class="rate-reset" type="button" data-scan hidden>Распознать</button>
        <button class="button secondary" type="button" data-remove-photo>Убрать фото</button>
      </div></div>
      <span class="photo-note" role="status" hidden></span>
    </div>
    ${errorSlot}
    <div class="form-actions">
      ${gift ? '<button class="button secondary danger" type="button" data-delete>Удалить</button>' : ""}
      <button class="button primary" type="submit">Сохранить</button>
    </div>
  </form>`);
  const form = handleForm(async current => {
    await settlePrices();
    const fields = new FormData(current);
    const shop = shopFor(fields.get("url"));
    if (!shop) throw new Error("Проверь ссылку на товар. Например, https://www.avito.ru/…");
    await api(gift ? "/gifts/" + gift.id : "/gifts", {
      method: gift ? "PATCH" : "POST",
      data: {
        title: fields.get("title"), description: fields.get("description"),
        byn: fields.get("byn").replace(/\s/g, ""), rub: fields.get("rub").replace(/\s/g, ""),
        market: shop.market, url: shop.url,
        photo: photo.value,
      },
    });
    photoVersion++;
    modal.close();
    toast(gift ? "Карточка обновлена." : "Подарок добавлен.");
    changeFilter("all");
    await refresh();
  });
  const photo = setupPhoto(form, encodePhoto, gift?.hasPhoto ? API_ORIGIN + `/api/gifts/${gift.id}/photo?v=${photoVersion}` : "");
  if (gift) {
    for (const field of ["title", "description", "url"]) form.elements[field].value = gift[field];
    for (const currency of ["rub", "byn"]) {
      const cents = gift[currency + "Cents"];
      if (cents != null) form.elements[currency].value = String(cents / 100).replace(".", ",");
    }
  }
  const settlePrices = setupPrices(form);
  const shopPreview = form.querySelector(".shop-preview");
  function updateShop() {
    const shop = shopFor(form.elements.url.value);
    if (shopPreview.title !== (shop?.host ?? "") || !shopPreview.childElementCount) {
      showShop(shopPreview, shop, true);
    }
  }
  form.elements.url.addEventListener("input", updateShop);
  updateShop();
  setupImport(form, photo, updateShop, () => ownerKey);
  form.querySelector("[data-delete]")?.addEventListener("click", () => {
    photo.dispose();
    openModal("Удалить подарок?", `<form><p data-gift></p>${errorSlot}
      <div class="form-actions"><button class="button secondary" type="button" data-cancel>Отмена</button><button class="button primary" type="submit">Удалить</button></div></form>`);
    modalBody.querySelector("[data-gift]").textContent = gift.title;
    modalBody.querySelector("[data-cancel]").addEventListener("click", () => editGift(gift));
    handleForm(async () => {
      await api("/gifts/" + gift.id, {method: "DELETE"});
      modal.close();
      await refresh();
      toast("Подарок удалён.");
    });
  });
}

function reserveGift(gift) {
  const action = gift.reserved ? "Снять бронь" : "Забронировать";
  openModal(action + "?", `<form><p data-gift></p>${errorSlot}
    <div class="form-actions"><button class="button secondary" type="button" data-cancel>Отмена</button><button class="button primary" type="submit">${action}</button></div></form>`);
  modalBody.querySelector("[data-gift]").textContent = gift.title;
  modalBody.querySelector("[data-cancel]").addEventListener("click", () => modal.close());
  handleForm(async () => {
    try {
      await api("/gifts/" + gift.id + "/reservation", {method: gift.reserved ? "DELETE" : "POST"});
    } catch (error) {
      await refresh();
      throw error;
    }
    modal.close();
    await refresh();
    toast(gift.reserved ? "Бронь снята." : "Подарок в резерве.");
  });
}

setOwner(ownerKey);
route(location.pathname, false, false);

// Native controls remain usable while the optional glass bundle loads.
glass.then(module => {
  if (!module) return;
  updateHeader = module.mountHeader(select(".top-actions"), openAppearance, openEditor);
  updateHeader(editorLabel());
  module.mountCopy(select(".copy-action"), copyListLink);
  updateFilters = module.mountFilters(select(".filters"), changeFilter);
  updateFilters(filter, gifts.length);
  enableGlassModes(module.mountModes);
});
