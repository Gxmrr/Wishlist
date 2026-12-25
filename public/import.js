import {shopFor} from "./shops.js";

const host = API_ORIGIN || IMPORT_ORIGIN;
const prompt = "Вставь ссылку или скриншот для автозаполнения";

export function setupImport(form, photo, updateShop, owner) {
  const {url, title, rub, byn} = form.elements;
  const info = form.querySelector(".import-info");
  const retry = form.querySelector("[data-retry-import]");
  const submit = form.querySelector('[type="submit"]');
  const manual = new Set([title,rub,byn].filter(el=>el.value));
  const filled = new Map();
  let urlFromScan = false;
  let timer, linking, scanning;

  for (const field of [title,rub,byn]) {
    field.addEventListener("input",event=>{
      if (event.isTrusted) {
        manual.add(field);
        filled.delete(field);
      }
    });
  }

  function put(field, value, source) {
    if (!value || manual.has(field) || (source==="link" && filled.get(field)==="scan")) return;
    field.value = field === title ? String(value) : String(value).replace(".", ",");
    filled.set(field,source);
    field.dispatchEvent(new Event("input",{bubbles:true}));
  }
  function clear(source) {
    for (const [field, origin] of filled) {
      if (source !== origin) continue;
      field.value = "";
      filled.delete(field);
      field.dispatchEvent(new Event("input",{bubbles:true}));
    }
  }
  function apply(result,source) {
    put(title,result.title,source);
    put(rub,result.rub,source);
    if (result.byn && !rub.value) put(byn,result.byn,source);
  }
  async function request(kind, body, controller) {
    const timeout = setTimeout(()=>controller.abort(),kind==="link" ? 23000 : 35000);
    try {
      const response = await fetch(host+"/api/import/"+kind,{
        method:"POST", signal:controller.signal, redirect:"error", credentials:"omit",
        headers:{Authorization:"Bearer "+owner(), "Content-Type":kind==="link"?"application/json":"application/octet-stream"},
        body,
      });
      if (!response.ok) throw new Error("Import failed");
      return await response.json();
    } finally { clearTimeout(timeout); }
  }
  function cancelLink() {
    clearTimeout(timer);
    linking?.abort();
    linking = null;
    retry.hidden = true;
  }
  photo.signal.addEventListener("abort",()=>{cancelLink(); scanning?.abort();},{once:true});
  photo.onRemove = () => {
    scanning?.abort();
    scanning = null;
    info.textContent = prompt;
  };

  function schedule() {
    cancelLink();
    urlFromScan = false;
    clear("link");
    photo.linkPhoto(null);
    const shop = shopFor(url.value);
    info.textContent = prompt;
    if (!shop) return;
    const address = new URL(shop.url);
    if (address.pathname === "/" && !address.search) return;
    const original = url.value;
    timer = setTimeout(async ()=>{
      const job = linking = new AbortController();
      if (!scanning) info.textContent = "Получаю данные товара…";
      try {
        const data = await request("link",JSON.stringify({url:shop.url}),job);
        if (linking!==job || original!==url.value || (submit.disabled && !photo.busy)) return;
        apply(data,"link");
        if (data.photo) photo.linkPhoto(data.photo);
        if (!data.title && !data.photo && !data.rub && !data.byn) throw new Error();
        if (!scanning) info.textContent = !data.rub && !data.byn && !rub.value && !byn.value ?
          "Магазин не указал цену. Введи её или вставь скриншот." : "Проверь данные товара перед сохранением.";
      } catch {
        if (linking!==job || scanning) return;
        info.textContent = "Магазин не отдал данные. Вставь скриншот или заполни поля вручную.";
        retry.hidden = false;
      } finally { if (linking===job) linking=null; }
    },550);
  }
  url.addEventListener("input",schedule);
  retry.onclick = schedule;

  photo.recognize = async (file,force,current) => {
    scanning?.abort();
    const job = scanning = new AbortController();
    try {
      const bitmap = await createImageBitmap(file);
      const {width:w,height:h} = bitmap;
      bitmap.close();
      if (!current()) return;
      if (!force && (Math.max(w,h)<600 || (file.type!=="image/png" && Math.max(w/h,h/w)<1.45))) return;
      if (file.size>10000000) {
        info.textContent = "Для распознавания нужен скриншот до 10 МБ.";
        return;
      }
      info.textContent = "Читаю скриншот и ищу фото товара…";
      retry.hidden = true;
      const data = await request("photo",file,job);
      if (!current()) return;
      if (!data.title && !data.rub && !data.url) {
        info.textContent = "Данные товара не найдены. Фото оставлено целиком.";
        return;
      }
      clear("scan");
      if (data.url && (!url.value || urlFromScan)) {
        url.value = data.url;
        urlFromScan = true;
        updateShop();
      }
      apply(data,"scan");
      info.textContent = data.crop ? "Проверь название, цену и границы фото." : "Проверь распознанные данные. Фото оставлено целиком.";
      if (!url.value) info.textContent += " Добавь ссылку.";
      return data;
    } catch {
      if (current()) info.textContent = "Не удалось распознать товар. Фото оставлено целиком.";
    } finally { if (scanning===job) scanning=null; }
  };
}
