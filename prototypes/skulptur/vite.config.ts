// Own config: the prototype is not part of the app build (run: see README.md).
import path from "node:path";
import { defineConfig } from "vite";

const repo = path.resolve(import.meta.dirname, "../..");

export default defineConfig({
  root: import.meta.dirname,
  publicDir: path.join(repo, "public"),
  resolve: { alias: { "@": path.join(repo, "src") } },
  server: { port: 5240, strictPort: true, fs: { allow: [repo] } },
});
