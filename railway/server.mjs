import {createServer} from "node:http";
import {readFile, readdir} from "node:fs/promises";
import {dailyRate} from "./rate.mjs";
import {importProduct} from "./product.mjs";
import {screenshot} from "./screenshot.mjs";
import {Readable} from "node:stream";
import {pipeline} from "node:stream/promises";

const catalog = new URL(process.env.WISHLIST_CATALOG_ORIGIN);
if (catalog.protocol !== "https:") throw new Error("Expected HTTPS catalog");
const catalogOrigin = catalog.origin;
const types = {
  "index.html": "text/html; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
  "style.css": "text/css; charset=utf-8",
  "glass-slide.js": "text/javascript; charset=utf-8",
  "glass.css": "text/css; charset=utf-8",
  "liquid-glass-license.txt": "text/plain; charset=utf-8",
};
const files = new Map();
const iconTypes = {svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", webmanifest: "application/manifest+json"};
const icons = new URL("public/icons/", import.meta.url);
for (const file of await readdir(icons)) {
  const type = iconTypes[file.split(".").pop()];
  if (type) files.set("/" + file, {type, data: await readFile(new URL(file, icons))});
}
for (const [name, type] of Object.entries(types)) {
  files.set("/" + name, {type, data: await readFile(new URL("public/" + name, import.meta.url))});
}

const endpoints = [
  [/^\/api\/owner$/, ["GET"]],
  [/^\/api\/gifts$/, ["GET", "POST"]],
  [/^\/api\/gifts\/[a-f0-9-]{36}$/, ["PATCH", "DELETE"]],
  [/^\/api\/gifts\/[a-f0-9-]{36}\/photo$/, ["GET"]],
  [/^\/api\/gifts\/[a-f0-9-]{36}\/reservation$/, ["POST", "DELETE"]],
];

function fail(response, status, error) {
  response.writeHead(status, {"Content-Type": "application/json; charset=utf-8"});
  response.end(JSON.stringify({error}));
}

let scanning = false;
async function fillGift(request, response, scan) {
  if (request.headers.origin === catalogOrigin) {
    response.setHeader("Access-Control-Allow-Origin", catalogOrigin);
    response.setHeader("Access-Control-Allow-Headers","Authorization, Content-Type");
    response.setHeader("Access-Control-Allow-Methods","POST");
    response.setHeader("Vary","Origin");
  }
  if (request.method === "OPTIONS") { response.writeHead(204).end(); return; }
  if (request.method !== "POST") return fail(response,405,"Нужен POST.");
  const authorization = request.headers.authorization;
  if (!authorization?.startsWith("Bearer ")) return fail(response,401,"Войди в редактор.");
  const auth = await fetch(catalogOrigin+"/api/owner", {
    headers:{authorization},redirect:"error",signal:AbortSignal.timeout(8000)
  });
  if (!auth.ok || (await auth.json()).ok !== true) return fail(response,401,"Войди в редактор.");
  const chunks=[];
  let length=0;
  for await (const chunk of request) {
    length+=chunk.length;
    if (length > (scan ? 10000000 : 8192)) return fail(response,413,"Слишком большой файл или ссылка.");
    chunks.push(chunk);
  }
  if (scan && scanning) return fail(response,429,"Предыдущее фото ещё обрабатывается. Попробуй через несколько секунд.");
  if (scan) scanning=true;
  try {
    const data=Buffer.concat(chunks);
    const result=scan ? await screenshot(data) : await importProduct(JSON.parse(data.toString()).url);
    response.writeHead(200,{"Content-Type":"application/json; charset=utf-8"});
    response.end(JSON.stringify(result));
  } catch {
    fail(response,422,scan ? "Не удалось прочитать скриншот." : "Магазин не отдал данные. Вставь скриншот товара.");
  } finally { if(scan)scanning=false; }
}

async function catalog(request, response, path) {
  const method = request.method === "HEAD" ? "GET" : request.method;
  if (!endpoints.some(([pattern, allowed]) => pattern.test(path) && allowed.includes(method))) {
    return fail(response, 404, "Страница не найдена.");
  }
  const headers = new Headers();
  for (const name of ["authorization", "x-wishlist-visitor", "content-type"]) {
    if (request.headers[name]) headers.set(name, request.headers[name]);
  }
  let body;
  if (["POST", "PATCH"].includes(method) && !path.endsWith("/reservation")) {
    const chunks = [];
    let size = 0;
    for await (const chunk of request) {
      size += chunk.length;
      if (size > 553000) return fail(response, 413, "Фото слишком большое.");
      chunks.push(chunk);
    }
    body = Buffer.concat(chunks);
  }
  const upstream = await fetch(catalogOrigin + path, {
    method, headers, body, redirect: "error", signal: AbortSignal.timeout(18000),
  });
  const type = upstream.headers.get("content-type") || "";
  if (!type.startsWith("application/json") && !(path.endsWith("/photo") && type === "image/webp")) {
    await upstream.body?.cancel();
    return fail(response, 502, "Список временно недоступен.");
  }
  response.writeHead(upstream.status, {"Content-Type": type});
  if (request.method === "HEAD" || !upstream.body) {
    await upstream.body?.cancel();
    return response.end();
  }
  await pipeline(Readable.fromWeb(upstream.body), response);
}

createServer(async (request, response) => {
  response.setHeader("Cache-Control", "no-store");
  response.setHeader("Referrer-Policy", "no-referrer");
  response.setHeader("X-Content-Type-Options", "nosniff");
  response.setHeader("X-Robots-Tag", "noindex, nofollow");
  response.setHeader("Content-Security-Policy", "default-src 'self'; connect-src 'self' https://api.nbrb.by; img-src 'self' blob: data: https:; style-src 'self' 'unsafe-inline'; script-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'");
  try {
    const path = request.url.split("?")[0];
    if (path === "/api/import/link" || path === "/api/import/photo") {
      return await fillGift(request,response,path.endsWith("/photo"));
    }
    if (path === "/api/rate" && request.method === "GET") {
      try {
        const data = await dailyRate();
        response.writeHead(200, {"Content-Type": "application/json; charset=utf-8"});
        return response.end(JSON.stringify(data));
      } catch { return fail(response, 503, "Курс недоступен."); }
    }
    if (path.startsWith("/api/")) return await catalog(request, response, path);
    const file = files.get(["/", "/gifts", "/gifts/"].includes(path) ? "/index.html" : path);
    if (!file || !["GET", "HEAD"].includes(request.method)) return fail(response, 404, "Страница не найдена.");
    response.writeHead(200, {"Content-Type": file.type, "Content-Length": file.data.length, "Cache-Control": "no-cache"});
    response.end(request.method === "HEAD" ? undefined : file.data);
  } catch (error) {
    console.error("Request failed", error.cause?.code || error.name);
    if (response.headersSent) response.destroy();
    else fail(response, 502, "Список временно недоступен. Попробуй ещё раз.");
  }
}).listen(Number(process.env.PORT || 8080), "0.0.0.0", () => console.log("Wishlist is ready"));
