import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
// Identifica cada compilação; o servidor informa a que está no ar e as páginas abertas se atualizam.
const version = new Date().toISOString();
// Tamanho do texto e cantos seguem a aparência da conta (--fs e --canto); sem escolha, valem os números escritos no CSS. No tamanho Pequeno, nenhum texto fica abaixo de 11px.
const scale = (text: string, name: string, most = Infinity) => text.replace(/(?<![\w.-])(\d*\.?\d+)px/g, (all, size) => Number(size) > 0 && Number(size) <= most ? name === "--fs" ? `max(${Math.min(Number(size), 11)}px, calc(${size}px * var(--fs, 1)))` : `calc(${size}px * var(${name}, 1))` : all);
const appearance = {
  postcssPlugin: "aparencia",
  Declaration(node: { prop: string; value: string; source?: { input: { file?: string } } }) {
    if (node.value.includes("--fs") || node.value.includes("--canto")) return;
    if (node.prop === "font-size" || node.prop === "font") node.value = scale(node.value, "--fs");
    else if (/^border-.*radius$|^border-radius$|^--radius-/.test(node.prop)) node.value = scale(node.value, "--canto", 40);
  },
};
export default defineConfig({
  css: { postcss: { plugins: [appearance] } },
  define: { __APP_VERSION__: JSON.stringify(version) },
  plugins: [react(), { name: "versao", generateBundle() { this.emitFile({ type: "asset", fileName: "version.json", source: JSON.stringify({ version }) }); } }],
  server: { host: "127.0.0.1", proxy: { "/api": { target: "http://127.0.0.1:8766", changeOrigin: true } } },
  build: { outDir: "backend/dist", emptyOutDir: true }
});
