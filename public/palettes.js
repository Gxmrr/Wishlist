export const fields = {
  bg: "Фон", panel: "Карточки", ink: "Текст", muted: "Подписи",
  accent: "Кнопки", on: "Текст кнопок", line: "Границы", headline: "Заголовки",
  price: "Цены", bar: "Шапка", tape: "Бегущая строка", snow: "Снег",
};

// Columns follow the roles above. Each row is a complete, editable palette.
function colors(row) {
  const values = row.split(" ");
  return Object.fromEntries(Object.keys(fields).map((key,i) => [key, "#" + values[i]]));
}

export const palettes = {
  "Графит": {
    dark: colors("0a0a0b 161618 f2f2f3 ababb1 e6e6ea 151516 303034 f2f2f3 f2f2f3 0a0a0b 96969e ffffff"),
    light: colors("f4f5f7 ffffff 23242a 595d67 25272e ffffff d6d8df 17191f 25272e ffffff 646771 ffffff"),
  },
  "Сирень": {
    dark: colors("171321 261f36 f6f0ff bfb2d3 c3a4ff 231637 493c60 e8daff d4bdff 1e182b b29acb f4dfff"),
    light: colors("f4efff fffbff 302340 645373 6b41ac ffffff d8c9ea 49267b 633da0 fbf8ff 71598b f4dfff"),
  },
  "Мята": {
    dark: colors("091d1b 122e29 e6fff8 a4c9bf 78e6bc 0b2b21 30514a c3ffeb 98f5d7 0c2320 80c4b5 cbfff4"),
    light: colors("e7f6f0 f8fffc 153d33 3c655b 096649 ffffff badbcf 104f40 096649 f3fcf7 416b5f cbfff4"),
  },
  "Вишня": {
    dark: colors("240f18 391c27 fff4f6 d9b2bf ff91ac 36091c 623346 ffd1dc ffafc5 2b141e d990a7 ffdcea"),
    light: colors("fff0f2 fffbfa 471729 78505e a21e4c ffffff eac6ce 831e40 9b1443 fff8f8 8a5264 ffdcea"),
  },
  "Море": {
    dark: colors("0b172a 14263e e9f4ff a7bdd9 82c6ff 0a2238 2a4364 c6e5ff 91cfff 101f34 89abcd d7f1ff"),
    light: colors("eaf4ff f8fbff 142c49 415f7c 125fad ffffff c2daef 123f74 12599f f6faff 456689 d7f1ff"),
  },
  "Бумага": {
    dark: colors("211b16 322a22 fff5e8 d4bd9f ffc57b 33200e 514235 ffe5c3 ffd197 292119 c7a783 fff0db"),
    light: colors("f9f3e7 fffdf7 3e3022 715e4b 8b471e ffffff e1d2b9 52341d 85451f fffaf0 796044 fff0db"),
  },
};

export const fonts = {
  "По умолчанию": "Arial, sans-serif", "Системный": "system-ui, sans-serif",
  "С засечками": "Georgia, serif", "Моно": "monospace",
};
export const defaults = {
  mode: "dark", palette: "Графит", dark: {}, light: {},
  radius: 16, shade: 55, opacity: 100, font: "По умолчанию", image: "", motion: true,
};

export function luminance(hex) {
  const linear = hex.slice(1).match(/../g).map(pair => {
    const v = parseInt(pair,16) / 255;
    return v <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4;
  });
  return linear[0] * .2126 + linear[1] * .7152 + linear[2] * .0722;
}
export function contrast(a,b) {
  const x = luminance(a), y = luminance(b);
  return (Math.max(x,y) + .05) / (Math.min(x,y) + .05);
}

export const isColor = value => typeof value === "string" && /^#[a-f0-9]{6}$/i.test(value);
function overrides(source) {
  return Object.fromEntries(Object.keys(fields).filter(key => isColor(source?.[key])).map(key => [key,source[key]]));
}

export function restore(value) {
  if (!value || typeof value !== "object") return structuredClone(defaults);
  const t = structuredClone(defaults);
  if (Object.hasOwn(palettes,value.palette)) t.palette = value.palette;
  if (["dark","light","auto"].includes(value.mode)) t.mode = value.mode;
  for (const mode of ["dark","light"]) t[mode] = overrides(value[mode]);
  // Older saves held literal colors at the top level. Keep even custom shades intact.
  if (isColor(value.bg)) {
    t.mode = luminance(value.bg) > .4 ? "light" : "dark";
    if (t.mode === "light") t.palette = "Бумага";
    if (value.bg === "#151020") t.palette = "Сирень";
    if (value.bg === "#091c1b") t.palette = "Мята";
    if (value.bg === "#210e16") t.palette = "Вишня";
    t[t.mode] = overrides(value);
  }
  for (const [key,min,max] of [["radius",0,44],["shade",0,100],["opacity",10,100]]) {
    const n = Number(value[key]);
    if (Number.isFinite(n)) t[key] = Math.min(max,Math.max(min,n));
  }
  if (Object.hasOwn(fonts,value.font)) t.font = value.font;
  if (typeof value.motion === "boolean") t.motion = value.motion;
  if (typeof value.image === "string" && /^data:image\/(webp|jpeg|png);base64,[a-z0-9+/=]+$/i.test(value.image)) t.image = value.image;
  return t;
}
