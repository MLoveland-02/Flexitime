import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

// Point Tailwind at THIS project's config explicitly. Next inferred the
// workspace root as C:\Users\marsh (a stray lockfile lives there), which made
// the default config discovery miss tailwind.config.ts and drop theme.extend.
const configPath = join(dirname(fileURLToPath(import.meta.url)), "tailwind.config.ts");

/** @type {import('postcss-load-config').Config} */
const config = {
  plugins: {
    tailwindcss: { config: configPath },
    autoprefixer: {},
  },
};

export default config;
