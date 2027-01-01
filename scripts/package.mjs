import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { resolve } from "node:path";
import assert from "node:assert/strict";
import { assertNoCaptures } from "./private-text.mjs";

const dir = resolve("dist");
const manifest = JSON.parse(readFileSync(resolve(dir, "manifest.json"), "utf8"));
const files = [
  "manifest.json", "LICENSE", "THIRD_PARTY_NOTICES.txt",
  "icon16.png", "icon32.png", "icon48.png", "icon128.png",
  "fraunces.woff2", "source-sans-3.woff2",
  "content.css", "content.js", "background.js",
  "options.html", "options.css", "options.js",
  "demo.html", "demo.css", "demo.js",
  "popup.html", "popup.css", "popup.js",
].sort();

// Fail closed on missing or unexpected build outputs. Never append to an
// old archive, which could leave obsolete permissions or files in a release.
assert.deepEqual(readdirSync(dir).sort(), files);
assertNoCaptures(files.map(file => resolve(dir, file)));
const archive = execFileSync("zip", ["-X", "-q", "-", ...files], { cwd: dir });
mkdirSync("artifacts", { recursive: true });
const target = "artifacts/humanly-" + manifest.version + ".zip";
writeFileSync(target, archive);
execFileSync("unzip", ["-tq", target]);
assert.deepEqual(execFileSync("unzip", ["-Z1", target], { encoding: "utf8" }).trim().split("\n"), files);
console.log("Verified " + files.length + " files in " + target);
