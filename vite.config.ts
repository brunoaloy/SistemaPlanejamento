import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Identifica cada compilação; o servidor informa a que está no ar e as páginas abertas se atualizam.
const version = new Date().toISOString();
export default defineConfig({
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), { name: "versao", generateBundle() { this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version }) }); } }],
  server: { host: "127.0.0.1", proxy: { "/api": { target: "http://127.0.0.1:8766", changeOrigin: true } } },
  build: { outDir: "backend/dist", emptyOutDir: true }
});
