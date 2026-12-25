import {createServer} from "node:http";
import {mkdir, readFile} from "node:fs/promises";
import {Readable} from "node:stream";
import {DatabaseSync} from "node:sqlite";
import "./build.mjs";

const {default: worker} = await import("./dist/server/index.js");
await mkdir(".data", {recursive: true});
const database = new DatabaseSync(".data/wishlist.sqlite");
if (!database.prepare("SELECT name FROM sqlite_master WHERE name = 'gifts'").get()) {
  database.exec(await readFile("drizzle/0000_gifts.sql", "utf8"));
}
if (!database.prepare("SELECT 1 FROM pragma_table_info('gifts') WHERE name = 'byn_cents'").get()) {
  database.exec("BEGIN;" + await readFile("drizzle/0001_prices.sql", "utf8") + "COMMIT;");
}
const DB = {
  prepare(sql) {
    const query = database.prepare(sql);
    let parameters = [];
    return {
      bind(...values) { parameters = values; return this; },
      all() { return {results: query.all(...parameters)}; },
      first() { return query.get(...parameters); },
      run() { return {meta: query.run(...parameters)}; },
    };
  },
};
const env = {DB, WISHLIST_OWNER_KEY: process.env.WISHLIST_OWNER_KEY || crypto.randomUUID()};
if (!process.env.WISHLIST_OWNER_KEY) console.log("Локальный ключ редактора на этот запуск:",env.WISHLIST_OWNER_KEY);
const port = Number(process.env.WISHLIST_PORT || 4173);
const host = "127.0.0.1";
createServer(async (incoming, outgoing) => {
  try {
    const method = incoming.method;
    const body = ["GET", "HEAD"].includes(method) ? undefined : Readable.toWeb(incoming);
    const request = new Request(`http://${host}:${port}${incoming.url}`, {method, body, headers: incoming.headers, duplex: "half"});
    const response = await worker.fetch(request, env);
    outgoing.writeHead(response.status, Object.fromEntries(response.headers));
    if (response.body) Readable.fromWeb(response.body).pipe(outgoing);
    else outgoing.end();
  } catch (error) {
    console.error(error);
    outgoing.writeHead(500).end();
  }
}).listen(port, host, () => console.log(`Wishlist: http://${host}:${port}`));
