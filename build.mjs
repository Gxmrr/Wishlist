import {cp, mkdir, readFile, readdir, writeFile} from "node:fs/promises";
import {execFileSync} from "node:child_process";
import {build} from "esbuild";

const service = process.env.WISHLIST_IMPORT_ORIGIN;
if (service && new URL(service).protocol !== "https:") throw new Error("Expected HTTPS import service");
const define = {IMPORT_ORIGIN: JSON.stringify(service ? new URL(service).origin : "")};
await mkdir("dist/browser", {recursive: true});
await build({
  entryPoints: {"glass-slide": "slide.jsx", app: "public/app.js"},
  external: ["/glass-slide.js"],
  loader: {".ico": "dataurl", ".png": "dataurl"},
  outdir: "dist/browser",
  bundle: true,
  format: "esm",
  jsx: "automatic",
  minify: true,
  define: {...define, "process.env.NODE_ENV": '"production"'},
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
  "liquid-glass-license.txt": ["vendor/liquid-glass/LICENSE", "text/plain; charset=utf-8"],
};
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
