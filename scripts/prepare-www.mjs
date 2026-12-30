import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const outDir = path.join(root, "www");

const ENTRIES = [
  "index.html",
  "manifest.webmanifest",
  "assets",
  "css",
  "js"
];

fs.rmSync(outDir, { recursive: true, force: true });
fs.mkdirSync(outDir, { recursive: true });

for (const entry of ENTRIES) {
  const src = path.join(root, entry);
  const dst = path.join(outDir, entry);
  if (!fs.existsSync(src)) {
    throw new Error(`Missing required web asset: ${entry}`);
  }
  fs.cpSync(src, dst, { recursive: true });
}

// Verify bundled Supabase SDK exists inside www/ so APK works completely offline
const bundledSdk = path.join(outDir, "js", "vendor", "supabase.js");
if (!fs.existsSync(bundledSdk)) {
  throw new Error("Missing bundled js/vendor/supabase.js in www/");
}

console.log(`Prepared clean Capacitor www/ directory (${ENTRIES.join(", ")})`);
