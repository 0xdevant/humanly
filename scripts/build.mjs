import { tsImport } from "tsx/esm/api";
import { build } from "vite";
import { resolve, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { copyFileSync, mkdirSync, rmSync, readFileSync, existsSync, writeFileSync } from "node:fs";

const here = dirname(fileURLToPath(import.meta.url));
const ext = resolve(here, "../extension");
const out = resolve(here, "../dist");

/**
 * Each extension entry is built in its own pass.
 *
 * A single multi-entry Rollup build hoists shared modules into chunks, and a
 * content script cannot import a chunk at runtime — it is injected as a plain
 * script, not a module, so the import fails silently and the script never
 * runs. Separate passes force every entry to be self-contained.
 *
 * Readability over minification is deliberate: Chrome Web Store review
 * requires the extension's full functionality to be discernible from the
 * submitted source.
 */
const shared = {
  emptyOutDir: false,
  minify: false,
  target: "chrome116",
};

rmSync(out, { recursive: true, force: true });
mkdirSync(out, { recursive: true });

// Content script — IIFE. Injected as a classic script, so no module syntax
// may survive into the output.
await build({
  root: ext,
  configFile: false,
  build: {
    ...shared,
    outDir: out,
    lib: {
      entry: resolve(ext, "src/content/index.ts"),
      formats: ["iife"],
      name: "Humanly",
      fileName: () => "content.js",
    },
  },
});

// Service worker — ES module, as declared by "type": "module" in the manifest.
await build({
  root: ext,
  configFile: false,
  build: {
    ...shared,
    outDir: out,
    lib: {
      entry: resolve(ext, "src/background/index.ts"),
      formats: ["es"],
      fileName: () => "background.js",
    },
  },
});

// Options page — rooted at its own directory so the HTML lands at dist/
//rather than dist/src/options/, which is where the manifest expects it.
await build({
  root: resolve(ext, "src/options"),
  configFile: false,
  build: {
    ...shared,
    outDir: out,
    rollupOptions: {
      input: resolve(ext, "src/options/options.html"),
      output: {
        entryFileNames: "options.js",
        assetFileNames: "[name][extname]",
      },
    },
  },
});

// Popup — same treatment as the options page: rooted at its own directory so
// the HTML lands at dist/ where the manifest expects it.
await build({
  root: resolve(ext, "src/popup"),
  configFile: false,
  build: {
    ...shared,
    outDir: out,
    rollupOptions: {
      input: resolve(ext, "src/popup/popup.html"),
      output: { entryFileNames: "popup.js", assetFileNames: "[name][extname]" },
    },
  },
});

copyFileSync(resolve(here, "../LICENSE"), resolve(out, "LICENSE"));
copyFileSync(resolve(ext, "THIRD_PARTY_NOTICES.txt"), resolve(out, "THIRD_PARTY_NOTICES.txt"));
copyFileSync(resolve(ext, "manifest.json"), resolve(out, "manifest.json"));
copyFileSync(resolve(ext, "src/content/content.css"), resolve(out, "content.css"));
for (const size of [16, 32, 48, 128]) {
  copyFileSync(resolve(ext, `icon${size}.png`), resolve(out, `icon${size}.png`));
}

// The sandboxed sample page uses the same scorer and UI as the content script.
await build({
  root: ext,
  configFile: false,
  build: {
    ...shared,
    outDir: out,
    lib: {
      entry: resolve(ext, "src/demo/demo.ts"),
      formats: ["iife"],
      name: "HumanlyDemo",
      fileName: () => "demo.js",
    },
  },
});
// Vite emits the two shared fonts with the options and popup bundles.
copyFileSync(resolve(ext, "src/demo/demo.html"), resolve(out, "demo.html"));
const demoStyles = ["fonts/typography.css", "palette.css", "demo/demo.css"]
  .map(file => readFileSync(resolve(ext, "src", file), "utf8")).join("\n");
writeFileSync(resolve(out, "demo.css"), demoStyles);

// One offline copy for people who want to try the rules before installing.
// Keep the extension page itself free of inline scripts.
const read = name => readFileSync(resolve(out, name), "utf8");
// The standalone demos have no adjacent font files. Include the licenses
// alongside the embedded bytes, even when the HTML travels on its own.
const standaloneCSS = name => read(name).replace(/url\(["']?(?:\.?\/)?([\w-]+\.woff2)["']?\)/g,
  (_, file) => 'url("data:font/woff2;base64,' + readFileSync(resolve(out, file)).toString("base64") + '")');
const notices = "/*\n" + read("THIRD_PARTY_NOTICES.txt") + "\n*/\n";
const demo = read("demo.html")
  .replace(/<link rel="stylesheet" href="(content|demo).css">/g,
    (_, file) => "<style>" + (file === "demo" ? notices : "") + standaloneCSS(file + ".css") + "</style>")
  .replace('src="icon48.png"', () => 'src="data:image/png;base64,' + readFileSync(resolve(out, "icon48.png")).toString("base64") + '"')
  .replace('<script src="demo.js"></script>', () =>
    "<script>" + read("demo.js").replace(/<\/script/gi, "<\\/script") + "</script>");
mkdirSync(resolve(here, "../artifacts"), { recursive: true });
writeFileSync(resolve(here, "../artifacts/try-humanly.html"), demo);

// Use the same report controls in an offline walkthrough. The demo lives
// outside dist, with no worker or network access, even for form submissions.
const previewBuild = await build({
  root: ext,
  configFile: false,
  build: { ...shared, write: false,
    lib: { entry: resolve(ext, "src/demo/feedback.ts"), formats: ["iife"], name: "ReportDemo" } },
});
const previewScript = [previewBuild].flat()[0].output[0].code;
const popup = read("popup.html");
const buttons = popup.slice(popup.indexOf('<div class="community'), popup.indexOf("<footer"));
const review = popup.slice(popup.indexOf('<div id="review"'), popup.indexOf("</body>"))
  .replace(/<p class="note">Remove private details\.[^<]*<\/p>/,
    '<p class="note">This is a local preview. The installed extension asks for confirmation before sharing with human reviewers.</p>')
  .replace(">Send report<", ">Preview report contents<");
const walkthrough = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'unsafe-inline'; form-action 'none'">
<title>Try community reports · Humanly</title>
<style>${notices + standaloneCSS("popup.css")}
body.detached { width:420px; padding-top:clamp(18px,5vh,60px); }
header .note { margin:14px 0 20px; }
pre { white-space:pre-wrap; overflow-wrap:anywhere; padding:12px; background:var(--surface); border-radius:10px; }
</style></head>
<body class="detached"><header><div class="brand"><span>Humanly</span></div>
<p class="note"><b>Offline demo</b> · Try a fictional reply and see what a report would contain. Nothing leaves this page. Reload to clear the demo.</p></header>
<main id="controls">${buttons}</main>${review}
<section hidden><h2>Report contents</h2><pre id="payload"></pre></section>
<script>${previewScript.replace(/<\/script/gi, "<\\/script")}</script></body></html>`;
writeFileSync(resolve(here, "../artifacts/try-community-reports.html"), walkthrough);

// --- post-build verification ---------------------------------------------
// Chrome reports a dangling manifest reference as a load failure with little
// detail, and a content script that imports a chunk fails silently at runtime.
// Both are cheap to catch here and expensive to debug in the browser.
const manifest = JSON.parse(readFileSync(resolve(out, "manifest.json"), "utf8"));
// The community server has its own host permission, separate from feed
// pages and optional model providers. Fail on a partially configured fork.
const sites = new Set(manifest.content_scripts.flatMap(cs => cs.matches));
const services = manifest.host_permissions.filter(host => !sites.has(host));
if (services.length !== 1) throw new Error("Expected one community server permission");
const service = new URL(services[0]);
if (services[0] !== service.origin + "/*" || service.hostname.includes("*") ||
    !(service.protocol === "https:" || (service.protocol === "http:" &&
      ["localhost", "127.0.0.1"].includes(service.hostname)))) {
  throw new Error("Choose a specific HTTPS origin or a loopback development server");
}
const { API_ORIGIN } = await tsImport("../extension/src/config.ts", import.meta.url);
const configured = new URL(API_ORIGIN);
if (configured.origin !== API_ORIGIN || configured.protocol !== service.protocol ||
    configured.hostname !== service.hostname) {
  throw new Error("Check the community server in extension/src/config.ts and extension/manifest.json");
}

const referenced = [
  manifest.background.service_worker,
  ...manifest.content_scripts.flatMap((cs) => [...(cs.js ?? []), ...(cs.css ?? [])]),
  manifest.options_ui?.page,
  manifest.action?.default_popup,
  ...Object.values(manifest.icons ?? {}),
  ...Object.values(manifest.action?.default_icon ?? {}),
].filter(Boolean);

const missing = referenced.filter((file) => !existsSync(resolve(out, file)));
if (missing.length) {
  console.error(`\nManifest references missing files: ${missing.join(", ")}`);
  process.exit(1);
}

for (const script of manifest.content_scripts.flatMap((cs) => cs.js ?? [])) {
  const source = readFileSync(resolve(out, script), "utf8");
  if (/^\s*(import|export)\s/m.test(source)) {
    console.error(
      `\n${script} contains module syntax. Content scripts are injected as ` +
        `classic scripts — this will fail silently at runtime.`,
    );
    process.exit(1);
  }
}

console.log(`\nBuilt to dist/ — ${referenced.length} manifest references resolve.`);
