import { defineConfig } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => ({
  base: process.env.VITE_BASE_PATH || "/",
  server: {
    host: "::",
    port: 8080,
  },
  plugins: [react(), mode === "development" && componentTagger()].filter(Boolean),
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  optimizeDeps: {
    exclude: ["lucide-react"],
  },
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, "/");
          if (!normalized.includes("node_modules")) return;

          if (normalized.includes("@mediapipe/tasks-vision")) return "mediapipe";
          if (normalized.includes("@tensorflow/tfjs-backend-webgl")) return "tfjs-webgl";
          if (normalized.includes("@tensorflow/tfjs-backend-cpu")) return "tfjs-cpu";
          if (normalized.includes("@tensorflow/tfjs-converter")) return "tfjs-converter";
          if (
            normalized.includes("@tensorflow/tfjs-core") ||
            normalized.includes("@tensorflow/tfjs/")
          ) {
            return "tfjs-core";
          }
          if (normalized.includes("@tensorflow-models/pose-detection")) return "pose-detection";
          if (normalized.includes("recharts") || normalized.includes("d3-")) return "charts";
          if (normalized.includes("framer-motion")) return "motion";
          if (normalized.includes("@supabase")) return "supabase";
          if (normalized.includes("@radix-ui")) return "radix-ui";
          if (
            normalized.includes("/react-dom/") ||
            normalized.includes("/react-router") ||
            normalized.includes("/node_modules/react/")
          ) {
            return "react-vendor";
          }
        },
      },
    },
  },
}));
