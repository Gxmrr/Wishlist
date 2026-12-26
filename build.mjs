import {cp, mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {build} from "esbuild";

const pages = process.argv.includes("--pages");
const base = pages ? "/Wishlist/" : "/";
const api = pages ? new URL(process.env.WISHLIST_API_ORIGIN || "https://furry-winter-wishlist.gxmr.chatgpt.site") : null;
if (api && api.protocol !== "https:") throw new Error("Expected an HTTPS catalog");
const service = process.env.WISHLIST_IMPORT_ORIGIN;
if (service && new URL(service).protocol !== "https:") throw new Error("Expected HTTPS import service");
const define = {IMPORT_ORIGIN: JSON.stringify(service ? new URL(service).origin : "")};
await mkdir("dist/browser", {recursive: true});
await build({
  entryPoints: {"glass-slide": "slide.jsx", app: "public/app.js"},
  external: ["/glass-slide.js", "/Wishlist/assets/glass-slide.js"],
  loader: {".ico": "dataurl", ".png": "dataurl"},
  outdir: "dist/browser",
  bundle: true,
  format: "esm",
  jsx: "automatic",
  minify: true,
  define: {
    ...define,
    BASE_PATH: JSON.stringify(base),
    ASSET_PATH: JSON.stringify(pages ? base + "assets/" : base),
    API_ORIGIN: JSON.stringify(api?.origin || ""),
    "process.env.NODE_ENV": '"production"',
  },
});
execFileSync(process.execPath, [
  "node_modules/@tailwindcss/cli/dist/index.mjs",
  "-i", "glass.css", "-o", "dist/browser/glass.css", "--minify",
], {stdio: "inherit"});

const types = {
  "index.html": "text/html; charset=utf-8",
  "style.css": "text/css; charset=utf-8",
  "app.js": "text/javascript; charset=utf-8",
};
const sources = {
  ...Object.fromEntries(Object.entries(types).map(([name, type]) => [name, ["public/" + name, type]])),
  "app.js": ["dist/browser/app.js", types["app.js"]],
  "glass-slide.js": ["dist/browser/glass-slide.js", types["app.js"]],
  "glass.css": ["dist/browser/glass.css", types["style.css"]],
  "ui-sdk-license.txt": ["node_modules/@ui-sdk/react/LICENSE", "text/plain; charset=utf-8"],
  "liquid-glass-license.txt": ["vendor/liquid-glass/LICENSE", "text/plain; charset=utf-8"],
};
if (pages) {
  // GitHub Pages serves main at the repository root. Both entries share the same bundles.
  const destination = process.argv.includes("--publish-root") ? "." : "dist/pages";
  const assets = destination + "/assets";
  await mkdir(destination + "/gifts", {recursive: true});
  await mkdir(assets, {recursive: true});
  for (const [file, [source]] of Object.entries(sources)) {
    if (file !== "index.html") await cp(source, assets + "/" + file);
  }
  await cp("public/icons", assets, {recursive: true});
  // Pages caches assets independently. Keep the two scripts on the same revision.
  async function revision(...files) {
    const hash = createHash("sha256");
    for (const file of files) {
      const text = await readFile(sources[file][0], "utf8");
      hash.update(text.replaceAll("\r\n", "\n"));
    }
    return hash.digest("hex").slice(0, 12);
  }
  const versions = {
    "style.css": await revision("style.css"),
    "glass.css": await revision("glass.css"),
    "app.js": await revision("app.js", "glass-slide.js"),
  };
  const html = (await readFile("public/index.html", "utf8"))
    .replace(/"\/(style\.css|glass\.css|app\.js)"/g, (_, file) => `"/${file}?v=${versions[file]}"`)
    .replaceAll('href="/" data-route', 'href="' + base + '" data-route')
    .replace('href="/gifts" data-route', 'href="' + base + 'gifts/" data-route')
    .replace(/(src|srcset|href)="\/(?!Wishlist\/)/g, '$1="' + base + 'assets/')
    .replace('<title>', '<meta name="referrer" content="no-referrer">\n  <title>');
  await writeFile(destination + "/index.html", html);
  await writeFile(destination + "/gifts/index.html", html);
  const manifest = JSON.parse(await readFile("public/icons/site.webmanifest", "utf8"));
  manifest.id = manifest.scope = manifest.start_url = base;
  for (const icon of manifest.icons) icon.src = base + "assets" + icon.src;
  await writeFile(assets + "/site.webmanifest", JSON.stringify(manifest, null, 2) + "\n");
  process.exit(0);
}

const assets = Object.fromEntries(await Promise.all(Object.entries(sources).map(async ([name, [path, type]]) => [
  "/" + name, {type, body: await readFile(path, "utf8")},
])));
const iconTypes = {svg: "image/svg+xml", png: "image/png", ico: "image/x-icon", webmanifest: "application/manifest+json"};
for (const file of await readdir("public/icons")) {
  const type = iconTypes[file.split(".").pop()];
  if (type) assets["/" + file] = {type, base64: await readFile("public/icons/" + file, "base64")};
}
await mkdir("dist/server", {recursive: true});
await mkdir("dist/.openai", {recursive: true});
try {
  await cp(".openai/hosting.json", "dist/.openai/hosting.json");
} catch (error) {
  if (error.code !== "ENOENT") throw error;
}
await cp("drizzle", "dist/drizzle", {recursive: true});
const worker = (await build({entryPoints: ["worker.mjs"], define, bundle: true, format: "esm", write: false})).outputFiles[0].text;
await writeFile("dist/server/index.js", `const assets = ${JSON.stringify(assets)};\n${worker}`);

if (process.argv.includes("--railway")) {
  for (const [file,[source]] of Object.entries(sources)) await cp(source, "railway/public/" + file);
  await cp("public/icons","railway/public/icons",{recursive:true});
}
