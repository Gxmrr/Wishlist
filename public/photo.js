const supported = /^image\/(png|jpeg|webp|avif|gif|bmp|heic|heif)$/i;
const shortcut = /Mac|iPhone|iPad/.test(navigator.platform) ? "⌘V" : "Ctrl+V";

function transferredPhoto(transfer) {
  if (!transfer) return;
  const files = Array.from(transfer.files);
  if (!files.length) {
    for (const item of transfer.items) {
      if (item.kind === "file") files.push(item.getAsFile());
    }
  }
  return files.find(file => file && supported.test(file.type)) || files.find(Boolean);
}

async function readPhoto() {
  if (!navigator.clipboard?.read) throw new Error("Вставь фото через " + shortcut + " или выбери файл.");
  try {
    for (const item of await navigator.clipboard.read()) {
      const type = item.types.find(t => supported.test(t));
      if (type) return await item.getType(type);
    }
  } catch {
    throw new Error("Нет доступа к буферу. Нажми " + shortcut + " или выбери файл.");
  }
  throw new Error("В буфере нет фото. Скопируй картинку или сделай скриншот.");
}

export function setupPhoto(form, encode, existing) {
  const modal = form.closest("dialog");
  const field = form.querySelector(".photo-field");
  const preview = field.querySelector(".photo-preview");
  const image = preview.querySelector("img");
  const note = field.querySelector(".photo-note");
  const submit = form.querySelector('[type="submit"]');
  const controller = new AbortController();
  const {signal} = controller;
  const hint = field.querySelector(".photo-hint");
  hint.textContent = "Перетащи сюда или нажми " + shortcut;
  let generation = 0;
  let value = null; // null preserves an existing photo, an empty string clears it.
  let busy = false;
  let fromLink = false;
  let manual = !!existing;
  let original, cropped, source;
  const toggle = field.querySelector("[data-crop]");
  const scan = field.querySelector("[data-scan]");
  const api = {
    get value() { return value; },
    get signal() { return signal; },
    get busy() { return busy; },
    dispose,
    linkPhoto(url) {
      if (manual || busy || signal.aborted || (!url && !fromLink)) return false;
      fromLink = !!url;
      value = url || null;
      show(url);
      return fromLink;
    },
  };

  function show(url) {
    preview.hidden = !url;
    if (url) image.src = url;
    else image.removeAttribute("src");
  }
  show(existing);
  toggle.onclick = () => {
    const useOriginal = value === cropped;
    value = useOriginal ? original : cropped;
    show(value);
    toggle.textContent = useOriginal ? "Обрезать" : "Оригинал";
    note.hidden = false;
    note.classList.remove("invalid");
    note.textContent = useOriginal ? "Будет сохранён весь скриншот." : "Будет сохранено только фото товара.";
  };
  scan.onclick = () => replace(source, true);

  async function replace(input, force = false) {
    if (submit.disabled && !busy) return;
    const id = ++generation;
    busy = true;
    submit.disabled = true;
    note.hidden = false;
    note.textContent = "Загружаем фото…";
    note.classList.remove("invalid");
    try {
      const file = await input;
      if (signal.aborted || id !== generation) return;
      if (!file || !supported.test(file.type)) throw new Error("Выбери изображение, например PNG или JPG.");
      const encoded = await encode(file);
      if (signal.aborted || id !== generation) return;
      manual = true;
      fromLink = false;
      source = file;
      original = value = encoded;
      toggle.hidden = scan.hidden = true;
      show(value);
      note.hidden = true;
      if (api.recognize) {
        const result = await api.recognize(file, force, () => !signal.aborted && id === generation);
        if (signal.aborted || id !== generation) return;
        if (result?.crop) {
          const crop = await encode(file, result.crop);
          if (signal.aborted || id !== generation) return;
          cropped = value = crop;
          show(value);
          toggle.hidden = false;
          toggle.textContent = "Оригинал";
        } else scan.hidden = false;
      }
    } catch (error) {
      if (signal.aborted || id !== generation) return;
      note.classList.add("invalid");
      note.textContent = error.message;
    } finally {
      if (id === generation && !signal.aborted) {
        busy = false;
        submit.disabled = false;
      }
    }
  }

  for (const [action, input] of [["pick", form.elements.photo], ["camera", form.elements.camera]]) {
    field.querySelector("[data-" + action + "]").onclick = () => input.click();
    input.onchange = () => {
      const file = input.files[0];
      input.value = "";
      if (file) replace(file);
    };
  }
  field.querySelector("[data-paste]").onclick = () => replace(readPhoto());
  field.querySelector("[data-remove-photo]").onclick = () => {
    ++generation;
    busy = false;
    submit.disabled = false;
    value = "";
    manual = true;
    original = cropped = source = null;
    scan.hidden = toggle.hidden = true;
    api.onRemove?.();
    show("");
    note.hidden = true;
  };
  modal.addEventListener("paste", event => {
    const file = transferredPhoto(event.clipboardData);
    if (!file) return; // Leave pasting ordinary text into the form to the browser.
    event.preventDefault();
    replace(file);
  }, {signal});

  for (const type of ["dragenter", "dragover"]) {
    modal.addEventListener(type, event => {
      if (!event.dataTransfer.types.includes("Files")) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = "copy";
      field.classList.add("dragging");
    }, {signal});
  }
  modal.addEventListener("dragleave", event => {
    if (!modal.contains(event.relatedTarget)) field.classList.remove("dragging");
  }, {signal});
  modal.addEventListener("drop", event => {
    field.classList.remove("dragging");
    if (!event.dataTransfer.types.includes("Files")) return;
    event.preventDefault();
    replace(transferredPhoto(event.dataTransfer));
  }, {signal});
  function dispose() { controller.abort(); }
  modal.addEventListener("close", dispose, {once: true, signal});
  return api;
}
