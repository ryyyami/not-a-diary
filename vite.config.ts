import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";

// GitHub Pages project site: https://ryyyami.github.io/not-a-diary/
export default defineConfig({
  base: "/not-a-diary/",
  plugins: [react(), tailwindcss()],
});
