function converted(text, rate) {
  const value = text.replace(/\s/g, "").replace(",", ".");
  if (!/^\d{1,9}(?:\.\d{0,2})?$/.test(value)) return "";
  // Integer kopecks and the banks' four decimal places avoid floating-point half-cent errors.
  const cents = Math.round(Number(value) * 100);
  const numerator = BigInt(cents) * BigInt(Math.round(rate.byn * 10000));
  const divisor = BigInt(Math.round(rate.rub * 10000));
  const result = (numerator + divisor / 2n) / divisor;
  return (Number(result) / 100).toFixed(2).replace(".", ",");
}

export function setupPrices(form) {
  const {rub, byn} = form.elements;
  const info = form.querySelector(".rate-info");
  const reset = form.querySelector(".rate-reset");
  let mode = byn.value ? "saved" : "auto";
  let rate;
  let loading;
  let freshUntil = 0;

  function update() {
    if (mode === "auto") byn.value = rate ? converted(rub.value, rate) : "";
    reset.hidden = mode === "auto" && !!rate;
    reset.textContent = rate ? "По курсу" : "Повторить";
    if (rate) {
      const day = rate.date.split("-").reverse().join(".");
      const amount = (rate.byn * 100 / rate.rub).toFixed(4).replace(".", ",");
      info.textContent = rate.source + " · " + day + " · 100 ₽ = " + amount + " ";
      info.insertAdjacentHTML("beforeend", '<svg class="byn-sign" role="img" aria-label="Белорусский рубль"><use href="#belarus-ruble"/></svg>');
    } else {
      info.textContent = "Курс недоступен. Можно ввести цену вручную.";
    }
  }

  async function refreshRate() {
    if (loading) return loading;
    rate = null;
    reset.hidden = true;
    info.textContent = "Загружаем курс…";
    if (mode === "auto") byn.value = "";
    const control = new AbortController();
    const timer = setTimeout(() => control.abort(), 10000);
    loading = fetch(API_ORIGIN + "/api/rate", {cache: "no-store", signal: control.signal})
      .then(response => {
        if (!response.ok) throw new Error("Rate unavailable");
        return response.json();
      })
      .catch(async () => {
        const day = new Date(Date.now() + 10800000).toISOString().slice(0, 10);
        const url = "https://api.nbrb.by/exrates/rates/RUB?parammode=2&ondate=" + day;
        const response = await fetch(url, {credentials: "omit", signal: control.signal});
        if (!response.ok) return null;
        const data = await response.json();
        if (data.Cur_Abbreviation !== "RUB" || data.Date.slice(0, 10) !== day) return null;
        return {source: "НБ РБ", date: day, rub: data.Cur_Scale, byn: data.Cur_OfficialRate};
      })
      .then(data => {
        if (data?.rub > 0 && data.byn > 0) rate = data;
      })
      .catch(() => {})
      .finally(() => {
        clearTimeout(timer);
        loading = null;
        freshUntil = rate ? Math.floor((Date.now() + 10800000) / 86400000 + 1) * 86400000 - 10800000 : Date.now() + 60000;
        update();
      });
    return loading;
  }

  rub.addEventListener("input", () => {
    if (mode === "manual") return;
    mode = "auto";
    if (Date.now() >= freshUntil) refreshRate();
    else update();
  });
  byn.addEventListener("input", () => {
    mode = "manual";
    if (!loading) update();
  });
  reset.addEventListener("click", () => {
    if (!rate || Date.now() >= freshUntil) return refreshRate();
    mode = "auto";
    update();
  });
  refreshRate();
  return async () => {
    if (mode === "auto" && rub.value) {
      if (loading) await loading;
      else if (Date.now() >= freshUntil) await refreshRate();
    }
  };
}
