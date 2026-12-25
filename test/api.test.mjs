import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import {DatabaseSync} from "node:sqlite";
import worker from "../dist/server/index.js";

const sql = new DatabaseSync(":memory:");
sql.exec(await readFile(new URL("../drizzle/0000_gifts.sql", import.meta.url), "utf8"));
sql.exec(await readFile(new URL("../drizzle/0001_prices.sql", import.meta.url), "utf8"));
const DB = {
  prepare(query) {
    const statement = sql.prepare(query);
    let params = [];
    return {
      bind(...values) { params = values; return this; },
      all() { return {results: statement.all(...params)}; },
      run() { return {meta: statement.run(...params)}; },
      first() { return statement.get(...params); },
    };
  },
};
const owner = crypto.randomUUID();
const visitorOne = "a".repeat(48);
const visitorTwo = "b".repeat(48);
async function request(path, {method = "GET", key, visitor = visitorOne, data} = {}) {
  const headers = {"X-Wishlist-Visitor": visitor};
  if (key) headers.Authorization = "Bearer " + key;
  if (data) headers["Content-Type"] = "application/json";
  const input = new Request("http://localhost" + path, {method, headers, body: data && JSON.stringify(data)});
  return worker.fetch(input, {DB, WISHLIST_OWNER_KEY: owner});
}

for (const path of ["/", "/gifts", "/style.css", "/app.js", "/glass.css", "/glass-slide.js"]) assert.equal((await request(path)).status, 200);
assert.match(await (await request("/")).text(), /Выбери подарок для фурри/);
assert.equal((await request("/api/owner", {key: "wrong"})).status, 401);
assert.equal((await request("/api/owner", {key: owner})).status, 200);
const cards = "/api/gifts";
const gift = {title: "Лампа", description: "Дымчатая", market: "ozon", url: "https://ozon.ru/product/test", photo: "data:image/webp;base64,QUJDRA=="};
assert.equal((await request(cards, {method: "POST", data: gift})).status, 401);
assert.equal((await request(cards, {method: "POST", key: owner, data: {...gift, market: "wb"}})).status, 400);
assert.equal((await request(cards, {method: "POST", key: owner, data: {...gift, byn:"-2"}})).status, 400);
const created = await request(cards, {method: "POST", key: owner, data: {...gift, byn:"34,50",rub:"1200.99"}});
assert.equal(created.status, 201);
const {id} = await created.json();
const path = cards + "/" + id;
assert.equal(await (await request(path + "/photo")).text(), "ABCD");
const reservation = path + "/reservation";
const results = await Promise.all([request(reservation, {method: "POST"}), request(reservation, {method: "POST", visitor: visitorTwo})]);
assert.deepEqual(results.map(result => result.status).sort(), [200, 409]);
const [first, second] = await Promise.all([request(cards), request(cards, {visitor: visitorTwo})]);
const [firstGift] = (await first.json()).gifts;
const [secondGift] = (await second.json()).gifts;
assert.equal(firstGift.reserved && secondGift.reserved, true);
assert.notEqual(firstGift.mine, secondGift.mine);
const allowed = firstGift.mine ? visitorOne : visitorTwo;
const blocked = firstGift.mine ? visitorTwo : visitorOne;
assert.equal((await request(reservation, {method: "DELETE", visitor: blocked})).status, 409);
assert.equal((await request(reservation, {method: "DELETE", visitor: allowed})).status, 200);
assert.equal((await request(path, {method: "PATCH", key: owner, data: {...gift, title: "Другая лампа", photo: null}})).status, 200);
const [updated] = (await (await request(cards)).json()).gifts;
assert.equal(updated.title, "Другая лампа");
assert.equal(updated.hasPhoto, 1);
assert.equal(updated.reserved, false);
assert.equal(updated.bynCents,3450);
assert.equal(updated.rubCents,120099);
assert.equal((await request(path, {method:"PATCH", key:owner, data:{...gift, photo:null, byn:"", rub:"800"}})).status,200);
const changed = (await (await request(cards)).json()).gifts[0];
assert.equal(changed.bynCents,null);
assert.equal(changed.rubCents,80000);
assert.equal((await request(path, {method: "DELETE", key: owner})).status, 200);
assert.deepEqual((await (await request(cards)).json()).gifts, []);
console.log("Passed: routes, owner access, product validation, photo retrieval, exclusive reservations, editing, deletion");
const origin = "https://gxmrr.github.io";
for (const [method, path, status] of [
  ["OPTIONS", "/api/gifts", 204], ["GET", "/api/gifts", 200],
  ["GET","/api/owner",401], ["POST","/api/import/link",401], ["POST","/api/gifts",401]
]) {
  const response = await worker.fetch(new Request("https://example.org" + path, {method,headers:{Origin:origin}}),{DB});
  assert.equal(response.status,status);
  assert.equal(response.headers.get("Access-Control-Allow-Origin"),origin);
  if (method === "OPTIONS") {
    assert.match(response.headers.get("Access-Control-Allow-Headers"),/X-Wishlist-Visitor/);
    assert.match(response.headers.get("Access-Control-Allow-Methods"),/DELETE/);
  }
}
const blockedOrigin = await worker.fetch(new Request("https://example.org/api/gifts", {
  method:"OPTIONS",headers:{Origin:"https://other.example.org"}
}),{DB});
assert.equal(blockedOrigin.status,403);
assert.equal(blockedOrigin.headers.get("Access-Control-Allow-Origin"),null);
