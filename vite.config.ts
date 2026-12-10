import { defineConfig } from "vite";
import { fileURLToPath } from "node:url";

const page = (name: string) => fileURLToPath(new URL(name, import.meta.url));

export default defineConfig({
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    watch: { ignored: ["**/src-tauri/**"] }
  },
  build: {
    target: ["chrome109", "safari15"],
    assetsInlineLimit: 0,
    rollupOptions: {
      // panel.html is a second top-level page: the settings window loads it as
      // its own WebviewUrl::App entry.
      input: { main: page("index.html"), panel: page("panel.html") }
    }
  }
});
