import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    environment: "node",
    include: ["src/**/*.test.{ts,tsx}"],
    restoreMocks: true,
    unstubEnvs: true,
    coverage: {
      include: ["src/**/*.{ts,tsx}"],
      // Generated shadcn code and Storybook-only files
      exclude: ["src/components/ui/**", "src/stories/**", "src/**/*.stories.tsx", "src/**/*.test.{ts,tsx}"],
    },
  },
});
