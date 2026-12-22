import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import dts from "vite-plugin-dts";
import preserveDirectives from "rollup-preserve-directives";
import cssInjectedByJsPlugin from "vite-plugin-css-injected-by-js";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";
import metadata from "./package.json" with { type: "json" };
const { name } = metadata;

const __dirname = dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [
    react(),
    preserveDirectives(),
    tailwindcss(),
    cssInjectedByJsPlugin({ topExecutionPriority: false }),
    dts({ tsconfigPath: "tsconfig.app.json", insertTypesEntry: true }),
  ],
  resolve: {
    alias: {
      "@": resolve(__dirname, "./src"),
    },
  },
  build: {
    lib: {
      entry: resolve(__dirname, "src/index.ts"),
      name,
      fileName: name,
      // React 17 has no exports map for the extensionless JSX runtime.
      // Use Node's CommonJS resolution for SSR and keep browser imports ESM.
      formats: ["es", "cjs"],
    },
    rollupOptions: {
      external: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "use-sync-external-store/shim",
      ],
      output: {
        globals: {
          react: "React",
          "react-dom": "ReactDOM",
        },
      },
    },
    cssCodeSplit: false,
    emptyOutDir: true,
  },
});
