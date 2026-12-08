import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

// base "./" — panel działa z dowolnego katalogu na Hostingerze (np. public_html/panel)
export default defineConfig({ plugins: [react()], base: "./" });
