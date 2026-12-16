import { copyFile, mkdir, cp } from "node:fs/promises";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const publicRoot = resolve(projectRoot, "public");
const browserFiles = [
  "SharedClosetScreen.css",
  "SharedClosetScreen.html",
  "SharedClosetScreen.js",
  "TodayScreen.css",
  "TodayScreen.js",
  "constants.js",
  "firebase.js",
  "outfitStorage.js",
  "outfitStorageCore.js",
  "recommendations.js",
  "sharedCloset.js",
  "weather.js",
];

await mkdir(publicRoot, { recursive: true });
for (const file of browserFiles) {
  await copyFile(resolve(projectRoot, file), resolve(publicRoot, file));
}
await copyFile(resolve(projectRoot, "TodayScreen.html"), resolve(publicRoot, "TodayScreen.html"));
await copyFile(resolve(projectRoot, "TodayScreen.html"), resolve(publicRoot, "index.html"));
console.log("Built GitHub Pages files in public/.");

await cp(resolve(projectRoot,"assets"), resolve(publicRoot,"assets"), {recursive:true});
