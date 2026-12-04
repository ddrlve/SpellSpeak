import { copyFileSync, createReadStream, existsSync, mkdirSync, statSync } from "node:fs";
import { dirname, join, normalize, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig, type Plugin } from "vite";

const here = dirname(fileURLToPath(import.meta.url));
const ORT_FILES = ["ort-wasm-simd-threaded.wasm", "ort-wasm-simd-threaded.mjs"];

/** onnxruntime-web loads its .wasm at run time; serve a copy from public/ort/. */
function copyOrtWasm(): Plugin {
  return {
    name: "copy-ort-wasm",
    buildStart() {
      const out = join(here, "public", "ort");
      mkdirSync(out, { recursive: true });
      for (const f of ORT_FILES) copyFileSync(join(here, "node_modules/onnxruntime-web/dist", f), join(out, f));
    },
  };
}

/** Dev only: serve ../models at /local-models/ so the app runs without internet. */
function localModels(): Plugin {
  const root = resolve(here, "../models");
  return {
    name: "local-models",
    apply: "serve",
    configureServer(server) {
      server.middlewares.use("/local-models/", (req, res, next) => {
        const path = normalize(join(root, decodeURIComponent((req.url ?? "").split("?")[0])));
        if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) return next();
        res.setHeader("Content-Length", statSync(path).size);
        createReadStream(path).pipe(res);
      });
    },
  };
}

// Cross origin isolation lets onnxruntime use several threads. "credentialless"
// still allows the model download from Hugging Face (a CORS request).
const isolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "credentialless",
};

export default defineConfig({
  plugins: [copyOrtWasm(), localModels()],
  server: { headers: isolation },
  preview: { headers: isolation },
  worker: { format: "es" },
  build: { target: "es2022" },
});
