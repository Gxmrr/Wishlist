// Original site icons cached for domains that may block or rate-limit visitors.
import wb from "./brands/wb.ico";       // https://www.wildberries.ru/favicon.ico
import avito from "./brands/avito.ico"; // https://www.avito.ru/favicon.ico
import ozon from "./brands/ozon.png";   // https://www.google.com/s2/favicons?domain=ozon.ru&sz=128

const shops = [
  {domains: ["wildberries.ru", "wb.ru"], name: "Wildberries", logo: wb, market: "wb"},
  {domains: ["wildberries.by", "wildberries.kz"], name: "Wildberries", logo: wb},
  {domains: ["ozon.ru", "ozon.com"], name: "Ozon", logo: ozon, market: "ozon"},
  {domains: ["ozon.by", "ozon.kz"], name: "Ozon", logo: ozon},
  {domains: ["avito.ru"], name: "Авито", logo: avito},
  {domains: ["market.yandex.ru", "market.yandex.by"], name: "Яндекс Маркет"},
  {domains: ["aliexpress.com", "aliexpress.ru"], name: "AliExpress"},
  {domains: ["21vek.by"], name: "21vek.by"},
  {domains: ["onliner.by"], name: "Onlíner"},
];

export function shopFor(value) {
  const text = value.trim();
  let url;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text) ? text : "https://" + text);
  } catch { return null; }
  if (!["https:", "http:"].includes(url.protocol) || url.username || url.password || url.port) return null;
  const host = url.hostname.replace(/\.$/, "");
  if (!/^(?:[a-z0-9-]+\.)+(?:[a-z]{2,}|xn--[a-z0-9-]+)$/.test(host) ||
      /\.(local|internal|localhost|lan|home|test|invalid)$/.test(host)) return null;
  url.hostname = host;
  const known = shops.find(shop => shop.domains.some(domain => host === domain || host.endsWith("." + domain)));
  return {host, url: url.href, name: known?.name ?? host.replace(/^www\./, ""),
    market: known?.market ?? "other", logo: known?.logo};
}

export function showShop(container, shop, preview = false) {
  container.replaceChildren();
  const name = document.createElement("span");
  name.textContent = shop?.name ?? "По ссылке";
  container.append(name);
  container.title = shop?.host ?? "";
  if (!shop) return;

  // Never send a product path, query or editor key to an icon provider.
  const sources = shop.logo ? [shop.logo] :
    ["/favicon.ico", "/favicon.svg", "/apple-touch-icon.png", "/favicon.png"]
      .map(path => "https://" + shop.host + path);
  const image = new Image();
  image.referrerPolicy = "no-referrer";
  image.alt = "";
  image.hidden = true;
  container.prepend(image);
  function next() {
    if (image.parentElement !== container) return;
    if (sources.length) image.src = sources.shift();
    else image.remove();
  }
  image.onerror = next;
  image.onload = () => {
    if (image.naturalWidth < 8 || image.naturalHeight < 8) return next();
    image.hidden = false;
    name.hidden = !preview;
  };
  if (preview && !shop.logo) setTimeout(next, 300);
  else next();
}
