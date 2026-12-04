import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { VitePWA } from "vite-plugin-pwa";

export default defineConfig(({ mode }) => {
  const isDevelopment = mode === "development";
  const appName = isDevelopment
    ? "Switchear Admin (Desarrollo)"
    : "Switchear Administración";

  return {
    plugins: [
      react(),
      VitePWA({
        registerType: "autoUpdate",
        devOptions: {
          enabled: true,
          type: "module",
        },
        includeAssets: [
          "favicon.svg",
          "apple-touch-icon.png",
          "pwa-icon-192.png",
          "pwa-icon-512.png",
        ],
        manifest: {
          id: isDevelopment ? "/admin-development" : "/admin",
          name: appName,
          short_name: isDevelopment ? "Admin Dev" : "Switchear Admin",
          description: "Panel de administración de Switchear",
          lang: "es",
          theme_color: "#0b1220",
          background_color: "#0b1220",
          display: "standalone",
          start_url: isDevelopment ? "/?app=development" : "/",
          scope: "/",
          icons: [
            {
              src: "/pwa-icon-192.png",
              sizes: "192x192",
              type: "image/png",
              purpose: "any",
            },
            {
              src: "/pwa-icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "maskable",
            },
            {
              src: "/pwa-icon-512.png",
              sizes: "512x512",
              type: "image/png",
              purpose: "any",
            },
          ],
        },
      }),
    ],
    server: {
      host: true,
      port: 5174,
      strictPort: true,
      proxy: {
        "/api": {
          target: "http://localhost:4000",
          changeOrigin: true,
        },
        "/socket.io": {
          target: "http://localhost:4000",
          changeOrigin: true,
          ws: true,
        },
      },
    },
  };
});
