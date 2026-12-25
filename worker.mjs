import {dailyRate} from "./rate.mjs";
const listings = "id, title, description, market, url, byn_cents AS bynCents, rub_cents AS rubCents, (photo <> '') AS hasPhoto, reserved_by AS reservedBy, created_at AS createdAt";
const marketHosts = {
  wb: ["wildberries.ru", "wb.ru"],
  ozon: ["ozon.ru", "ozon.com"],
  other: [],
};

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function json(body, status = 200) {
  return Response.json(body, {status, headers: {"Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"}});
}

function siteOwner(request, env) {
  const key = env.WISHLIST_OWNER_KEY;
  const token = request.headers.get("Authorization")?.slice(7);
  if (!key || !token || token.length !== key.length) return false;
  let difference = 0;
  for (let index = 0; index < key.length; index++) difference |= key.charCodeAt(index) ^ token.charCodeAt(index);
  return difference === 0;
}

async function visitor(request) {
  const token = request.headers.get("X-Wishlist-Visitor");
  if (!token || !/^[a-f0-9]{48}$/.test(token)) return null;
  const hash = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(token));
  return Array.from(new Uint8Array(hash), value => value.toString(16).padStart(2, "0")).join("");
}

async function readBody(request) {
  const reader = request.body?.getReader();
  if (!reader) throw new RequestError(400, "Не удалось прочитать данные.");
  const decoder = new TextDecoder();
  let size = 0;
  let raw = "";
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > 553_000) {
      await reader.cancel();
      throw new RequestError(413, "Фото слишком большое.");
    }
    raw += decoder.decode(value, {stream: true});
  }
  try {
    return JSON.parse(raw + decoder.decode());
  } catch {
    throw new RequestError(400, "Не удалось прочитать данные.");
  }
}

function priceInCents(value) {
  if (value == null || value === "") return null;
  const normalized = String(value).trim().replace(",", ".");
  if (!/^\d{1,9}(?:\.\d{1,2})?$/.test(normalized)) {
    throw new RequestError(400, "Укажи цену с точностью до копеек, например 29,90.");
  }
  return Math.round(Number(normalized) * 100);
}

function validateGift(input) {
  const {title, description, market, url, photo} = input ?? {};
  if (typeof title !== "string" || !title.trim() || title.trim().length > 90 ||
      typeof description !== "string" || description.length > 420 ||
      !Object.hasOwn(marketHosts, market) || typeof url !== "string" || url.length > 1500 ||
      (photo !== null && (typeof photo !== "string" || photo.length > 545_000 ||
        (photo && !/^data:image\/webp;base64,[A-Za-z0-9+/]+={0,2}$/.test(photo))))) {
    throw new RequestError(400, "Проверь название, описание, магазин и фото.");
  }
  let link;
  try {
    link = new URL(url.trim());
  } catch {
    throw new RequestError(400, "Вставь полную ссылку на товар.");
  }
  if (!["http:", "https:"].includes(link.protocol) || link.username || link.password) {
    throw new RequestError(400, "Вставь ссылку, которая начинается с https:// или http://.");
  }
  if (market !== "other" && !marketHosts[market].some(host => link.hostname === host || link.hostname.endsWith("." + host))) {
    throw new RequestError(400, "Ссылка должна вести в выбранный магазин.");
  }
  return {
    details: [title.trim(), description.trim(), market, link.href, photo],
    byn: priceInCents(input.byn),
    rub: priceInCents(input.rub),
  };
}

async function getList(db, token, owner) {
  const {results} = await db.prepare(`SELECT ${listings} FROM gifts ORDER BY created_at DESC, id`).all();
  return results.map(({reservedBy, ...gift}) => ({
    ...gift,
    reserved: !!reservedBy,
    mine: !!reservedBy && (reservedBy === token || owner),
  }));
}

async function api(request, env, path) {
  const db = env.DB;
  const owner = siteOwner(request, env);
  const method = request.method;
  if (path === "/api/rate" && method === "GET") {
    // Railway can reach the central banks even when the worker's region cannot.
    // The public rate endpoint runs independently of the catalog proxy.
    if (IMPORT_ORIGIN) try {
      const upstream = await fetch(IMPORT_ORIGIN + "/api/rate", {redirect: "error"});
      if (upstream.ok) {
        const {source, date, rub, byn} = await upstream.json();
        if (rub > 0 && byn > 0 && date && source) return json({source, date, rub, byn});
      }
    } catch {}
    try { return json(await dailyRate()); }
    catch { return json({error: "Курс недоступен."}, 503); }
  }
  if (path === "/api/owner" && method === "GET") {
    if (!owner) throw new RequestError(401, "Ключ редактора не подошёл.");
    return json({ok: true});
  }
  if (path === "/api/gifts" && method === "GET") {
    return json({gifts: await getList(db, await visitor(request), owner)});
  }
  if (path === "/api/gifts" && method === "POST") {
    if (!owner) throw new RequestError(401, "Войди в редактор.");
    const data = validateGift(await readBody(request));
    const id = crypto.randomUUID();
    await db.prepare("INSERT INTO gifts (id, title, description, market, url, photo, byn_cents, rub_cents, created_at) VALUES (?, ?, ?, ?, ?, COALESCE(?, ''), ?, ?, ?)")
      .bind(id, ...data.details, data.byn, data.rub, Date.now()).run();
    return json({id}, 201);
  }
  const route = path.match(/^\/api\/gifts\/([a-f0-9-]{36})(?:\/(photo|reservation))?$/);
  if (!route) throw new RequestError(404, "Страница не найдена.");
  const [, id, action] = route;
  if (action === "photo" && method === "GET") {
    const row = await db.prepare("SELECT photo FROM gifts WHERE id = ?").bind(id).first();
    if (!row?.photo) throw new RequestError(404, "Фото не найдено.");
    const bytes = Uint8Array.from(atob(row.photo.split(",")[1]), char => char.charCodeAt(0));
    return new Response(bytes, {headers: {"Content-Type": "image/webp", "Cache-Control": "no-cache", "X-Content-Type-Options": "nosniff"}});
  }
  if (action === "reservation" && ["POST", "DELETE"].includes(method)) {
    const token = await visitor(request);
    if (!token && !owner) throw new RequestError(400, "Обнови страницу и попробуй ещё раз.");
    const update = method === "POST"
      ? await db.prepare("UPDATE gifts SET reserved_by = ? WHERE id = ? AND (reserved_by IS NULL OR reserved_by = ?)").bind(token, id, token).run()
      : await db.prepare("UPDATE gifts SET reserved_by = NULL WHERE id = ? AND (reserved_by = ? OR ? = 1)").bind(id, token, Number(owner)).run();
    if (update.meta.changes) return json({ok: true});
    const gift = await db.prepare("SELECT reserved_by FROM gifts WHERE id = ?").bind(id).first();
    if (!gift) throw new RequestError(404, "Эту карточку уже удалили.");
    if (method === "DELETE" && !gift.reserved_by) return json({ok: true});
    throw new RequestError(409, method === "POST" ? "Этот подарок уже забронировали." : "Снять эту бронь может её автор или владелец списка.");
  }
  if (action || !["PATCH", "DELETE"].includes(method)) throw new RequestError(404, "Страница не найдена.");
  if (!owner) throw new RequestError(401, "Войди в редактор.");
  let update;
  if (method === "PATCH") {
    const input = await readBody(request);
    const values = validateGift(input);
    update = await db.prepare(`UPDATE gifts SET title = ?, description = ?, market = ?, url = ?, photo = COALESCE(?, photo),
      byn_cents = CASE WHEN ? THEN ? ELSE byn_cents END,
      rub_cents = CASE WHEN ? THEN ? ELSE rub_cents END WHERE id = ?`)
      .bind(...values.details, Number("byn" in input), values.byn, Number("rub" in input), values.rub, id).run();
  } else {
    update = await db.prepare("DELETE FROM gifts WHERE id = ?").bind(id).run();
  }
  if (!update.meta.changes) throw new RequestError(404, "Эту карточку уже удалили.");
  return json({ok: true});
}


// GitHub Pages shares a public visitor API with the original site.
// CORS does not grant editor access. Mutations still require the existing tokens.
async function clientApi(request, env, path) {
  const origin = request.headers.get("Origin");
  const allowed = origin === "https://gxmrr.github.io";
  const preflight = request.method === "OPTIONS";
  if (preflight && !allowed) return json({error: "Origin not allowed"}, 403);
  let response;
  try {
    if (preflight) {
      response = new Response(null, {status: 204});
    } else if (path === "/api/import/link" || path === "/api/import/photo") {
      if (request.method !== "POST") throw new RequestError(405, "Нужен POST.");
      if (!siteOwner(request,env)) throw new RequestError(401, "Войди в редактор.");
      if (!IMPORT_ORIGIN) throw new RequestError(503, "Импорт не настроен.");
      const result = await fetch(IMPORT_ORIGIN + path, {
        method:"POST", redirect:"error", body:request.body, duplex:"half",
        headers:{"Content-Type":request.headers.get("Content-Type") || "application/octet-stream",
          Authorization:request.headers.get("Authorization")},
      });
      response = json(await result.json(),result.status);
    } else {
      response = await api(request, env, path);
    }
  } catch (error) {
    if (error instanceof RequestError) response = json({error:error.message}, error.status);
    else {
      console.error(error);
      response = json({error:"Не удалось связаться со списком. Попробуй ещё раз."}, 500);
    }
  }
  response.headers.append("Vary","Origin");
  if (allowed) {
    response.headers.set("Access-Control-Allow-Origin",origin);
    if (preflight) {
      response.headers.set("Access-Control-Allow-Methods","GET, POST, PATCH, DELETE");
      response.headers.set("Access-Control-Allow-Headers","Authorization, Content-Type, X-Wishlist-Visitor");
      response.headers.set("Access-Control-Max-Age","600");
    }
  }
  return response;
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    try {
      if (url.pathname.startsWith("/api/")) return await clientApi(request, env, url.pathname);
      if (request.method !== "GET" && request.method !== "HEAD") return json({error: "Недопустимый метод."}, 405);
      const page = ["/", "/gifts", "/gifts/"].includes(url.pathname);
      const asset = assets[page ? "/index.html" : url.pathname];
      if (!asset || typeof asset !== "object") return new Response("Страница не найдена.", {status: 404});
      const body = asset.base64 ? Uint8Array.from(atob(asset.base64), char => char.charCodeAt(0)) : asset.body;
      return new Response(request.method === "HEAD" ? null : body, {headers: {
        "Content-Type": asset.type,
        "Cache-Control": "no-cache",
        "X-Robots-Tag": "noindex, nofollow",
        "X-Content-Type-Options": "nosniff",
        "Referrer-Policy": "no-referrer",
        "Content-Security-Policy": "default-src 'self'; connect-src 'self' https://api.nbrb.by " + IMPORT_ORIGIN + "; img-src 'self' blob: data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'",
      }});
    } catch (error) {
      if (error instanceof RequestError) return json({error: error.message}, error.status);
      console.error(error);
      return json({error: "Не удалось связаться со списком. Попробуй ещё раз."}, 500);
    }
  },
};
