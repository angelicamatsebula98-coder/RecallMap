import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// Dev: npm start serves the UI at http://localhost:5173/ and proxies /api.
// Build: assets are emitted for the XAMPP path http://localhost/Recall_Map/.
export default defineConfig(({ command }) => {
  const base = command === "build" ? "/Recall_Map/" : "/";
  return {
    base,
    plugins: [react()],
    server: {
      port: 5173,
      proxy: {
        [`${base}api`]: {
          target: "http://localhost:3001",
          rewrite: (path) => path.replace(base, "/")
        }
      }
    }
  };
});