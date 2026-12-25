let cached;
let pending;

// Both banks use UTC+3. Invalidate even a fresh cache entry at local midnight.
const today = () => new Date(Date.now() + 10800000).toISOString().slice(0, 10);

async function read(url, json) {
  const control = new AbortController();
  const timer = setTimeout(() => control.abort(), 3600);
  try {
    const result = await fetch(url, {signal: control.signal, redirect: "error"});
    if (!result.ok) throw new Error("Rate service unavailable");
    return await (json ? result.json() : result.text());
  } finally { clearTimeout(timer); }
}

function quote(source, date, rub, byn, day, maxAge) {
  const age = (Date.parse(day) - Date.parse(date)) / 86400000;
  if (!(age >= 0 && age <= maxAge && rub > 0 && byn > 0 && Number.isFinite(rub) && Number.isFinite(byn))) {
    throw new Error("Invalid or expired rate");
  }
  return {source, date, rub, byn};
}

async function loadRate(day) {
  try {
    const data = await read("https://api.nbrb.by/exrates/rates/RUB?parammode=2&ondate=" + day, true);
    if (data.Cur_Abbreviation !== "RUB") throw new Error("Wrong currency");
    return quote("НБ РБ", data.Date.slice(0, 10), data.Cur_Scale, data.Cur_OfficialRate, day, 0);
  } catch {
    // The Bank of Russia quotes the inverse pair and retains the last business day's rate.
    const xml = await read("https://www.cbr.ru/scripts/XML_daily.asp", false);
    const [, d, m, y] = xml.match(/<ValCurs Date="(\d\d)\.(\d\d)\.(\d{4})"/) || [];
    const entry = xml.split("</Valute>").find(row => row.includes("<CharCode>BYN</CharCode>"));
    const rub = Number(entry?.match(/<Value>([\d,]+)<\/Value>/)?.[1].replace(",", "."));
    const byn = Number(entry?.match(/<Nominal>(\d+)<\/Nominal>/)?.[1]);
    return quote("ЦБ РФ", y + "-" + m + "-" + d, rub, byn, day, 10);
  }
}

export async function dailyRate() {
  const day = today();
  if (cached?.day === day && Date.now() < cached.until) return cached.value;
  if (pending?.day === day) return pending.promise;
  const promise = loadRate(day).then(value => {
    cached = {value, day, until: Date.now() + (value.source === "НБ РБ" ? 3600000 : 300000)};
    return value;
  }).finally(() => { if (pending?.day === day) pending = null; });
  pending = {day, promise};
  return promise;
}
