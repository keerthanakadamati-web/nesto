import { configDefaults, defineConfig, mergeConfig } from "vitest/config";
import viteConfig from "./vite.config";

export default defineConfig(async (env) => {
  const base =
    typeof viteConfig === "function" ? await viteConfig(env) : await viteConfig;
  return mergeConfig(base, {
    test: {
      exclude: [...configDefaults.exclude, "e2e/**"],
    },
  });
});
