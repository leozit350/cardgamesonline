import { defineConfig } from "vite";
import preact from "@preact/preset-vite";

export default defineConfig({
  base: process.env.VITE_BASE || "/",
  plugins: [preact()],
  build: { target: "es2022" },
  // Bot workers import the game engines: ES module workers allow code splitting.
  worker: { format: "es" },
});
