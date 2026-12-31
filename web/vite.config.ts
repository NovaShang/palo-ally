import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "node:path";
import { localRpcBridgePlugin } from "./localRpcBridge";

function manualChunks(id: string): string | undefined {
  if (!id.includes("node_modules")) return undefined;

  if (
    id.includes("/node_modules/react/") ||
    id.includes("/node_modules/react-dom/") ||
    id.includes("/node_modules/scheduler/")
  ) {
    return "react-vendor";
  }

  if (
    id.includes("/node_modules/@radix-ui/") ||
    id.includes("/node_modules/radix-ui/") ||
    id.includes("/node_modules/cmdk/")
  ) {
    return "radix-vendor";
  }

  if (id.includes("/node_modules/@lezer/")) {
    return "lezer-vendor";
  }

  if (id.includes("/node_modules/@codemirror/")) {
    // Keep individual language packs in their own async chunks so they load on demand
    if (id.includes("/node_modules/@codemirror/lang-")) {
      return undefined;
    }
    return "codemirror-vendor";
  }

  if (id.includes("/node_modules/katex/")) {
    return "katex-vendor";
  }

  if (
    id.includes("/node_modules/rehype-katex/") ||
    id.includes("/node_modules/remark-math/")
  ) {
    return undefined;
  }

  if (
    id.includes("/node_modules/react-markdown/") ||
    id.includes("/node_modules/remark-") ||
    id.includes("/node_modules/rehype-") ||
    id.includes("/node_modules/mdast-") ||
    id.includes("/node_modules/hast-") ||
    id.includes("/node_modules/micromark") ||
    id.includes("/node_modules/unified/") ||
    id.includes("/node_modules/unist-") ||
    id.includes("/node_modules/vfile") ||
    id.includes("/node_modules/property-information/")
  ) {
    return "markdown-vendor";
  }

  if (id.includes("/node_modules/@dnd-kit/")) {
    return "dnd-vendor";
  }

  if (id.includes("/node_modules/@noble/")) {
    return "crypto-vendor";
  }

  if (id.includes("/node_modules/lucide-react/")) {
    return "icons-vendor";
  }

  if (
    id.includes("/node_modules/zustand/") ||
    id.includes("/node_modules/clsx/") ||
    id.includes("/node_modules/tailwind-merge/") ||
    id.includes("/node_modules/class-variance-authority/")
  ) {
    return "state-vendor";
  }

  return undefined;
}

export default defineConfig({
  plugins: [react(), tailwindcss(), localRpcBridgePlugin()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks,
      },
    },
  },
  server: {
    host: "0.0.0.0",
    port: 5173,
    strictPort: true,
    allowedHosts: true,
  },
  preview: {
    host: "0.0.0.0",
    port: 4173,
    allowedHosts: true,
  },
  test: {
    environment: "jsdom",
    globals: true,
    include: ["src/**/*.test.ts", "src/**/*.test.tsx"],
  },
});
