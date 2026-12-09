import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, "..");
const srcWasmDir = path.join(rootDir, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const destWasmDir = path.join(rootDir, "public", "wasm");

if (!fs.existsSync(srcWasmDir)) {
  console.warn(`[copy-mediapipe-wasm] Source directory not found: ${srcWasmDir}`);
  process.exit(0);
}

fs.rmSync(destWasmDir, { recursive: true, force: true });
fs.mkdirSync(destWasmDir, { recursive: true });
for (const entry of fs.readdirSync(srcWasmDir, { withFileTypes: true })) {
  if (entry.isFile()) {
    fs.copyFileSync(path.join(srcWasmDir, entry.name), path.join(destWasmDir, entry.name));
  }
}

console.log(`[copy-mediapipe-wasm] Synced MediaPipe WASM assets to ${destWasmDir}`);
