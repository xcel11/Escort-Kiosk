import { mkdir, readFile, writeFile, cp } from "node:fs/promises";

const files = {
  "/": ["index.html", "text/html"],
  "/style.css": ["style.css", "text/css"],
  "/kiosk.js": ["kiosk.js", "text/javascript"],
};
const assets = {};
for (const [path, [source, type]] of Object.entries(files)) {
  assets[path] = [await readFile(source, "utf8"), type];
}
await mkdir("dist/server", { recursive: true });
await mkdir("dist/.openai", { recursive: true });
await cp(".openai/hosting.json", "dist/.openai/hosting.json");
await cp("drizzle", "dist/drizzle", { recursive: true });
const worker = await readFile("hosted/worker.mjs", "utf8");
await writeFile("dist/server/index.js", "const assets = " + JSON.stringify(assets) + ";\n" + worker);
