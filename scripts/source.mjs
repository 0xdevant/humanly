import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdirSync, readdirSync, readFileSync, lstatSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { assertNoCaptures } from "./private-text.mjs";

// Package public source only. Never copy a checkout wholesale, even if its
// current index is clean. History, credentials and private captures stay out.
const files = [
  "LICENSE", ".gitignore", "README.md", "PATTERNS.md", "PRIVACY.md", "STORE.md",
  "CONTRIBUTING.md", "community/examples.json", ".github/pull_request_template.md",
  "package.json", "package-lock.json", "tsconfig.json", "wrangler.example.toml",
  "extension/manifest.json", "extension/icon.svg", "extension/toolbar.svg", "extension/THIRD_PARTY_NOTICES.txt",
  ...[16, 32, 48, 128].map(size => "extension/icon" + size + ".png"),
  "extension/src/fonts/fraunces.woff2", "extension/src/fonts/source-sans-3.woff2",
  "server/schema.sql",
  "spike/fixtures/threads.json", "spike/fixtures/adversarial.json",
];

function addCode(root, recursive) {
  for (const item of readdirSync(root, { withFileTypes: true })) {
    if (item.name.startsWith(".") || item.name === "node_modules") continue;
    const path = join(root, item.name);
    if (recursive && item.isDirectory()) addCode(path, true);
    if (item.isFile() && /\.(?:mjs|ts|css|html)$/.test(item.name)) files.push(path);
  }
}
for (const root of ["extension/src", "shared/src", "server/src"]) addCode(root, true);
for (const root of ["scripts", "spike", "tools"]) addCode(root, false);
for (const path of files) {
  assert.ok(lstatSync(path).isFile(), "Invalid source file " + path);
  if (path.endsWith(".png") || path.endsWith(".woff2")) continue;
  const body = readFileSync(path, "utf8");
  assert.doesNotMatch(body, /(?:^|\s)[A-Z0-9_]+_API_KEY\s*=\s*["']?[a-zA-Z0-9_-]{16,}|-----BEGIN (?:RSA |EC )?PRIVATE KEY-----|database_id\s*=\s*"[a-f0-9-]{36}"/m,
    "Review sensitive data in " + path);
}
files.sort();
assertNoCaptures(files);
const { version } = JSON.parse(readFileSync("package.json", "utf8"));
assert.equal(JSON.parse(readFileSync("extension/manifest.json", "utf8")).version, version);
const archive = execFileSync("zip", ["-X", "-q", "-", ...files], { maxBuffer: 16 * 1024 * 1024 });
mkdirSync("artifacts", { recursive: true });
const target = "artifacts/humanly-source-" + version + ".zip";
writeFileSync(target, archive);
execFileSync("unzip", ["-tq", target]);
assert.deepEqual(execFileSync("unzip", ["-Z1", target], { encoding: "utf8" }).trim().split("\n"), files);
console.log("Verified " + files.length + " source files in " + target);
