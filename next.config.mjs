import { fileURLToPath } from "node:url";
import { dirname } from "node:path";

const projectRoot = dirname(fileURLToPath(import.meta.url));

/** @type {import('next').NextConfig} */
const nextConfig = {
  reactStrictMode: true,
  // Pin the workspace root to this project. A stray lockfile at C:\Users\marsh
  // otherwise makes Next infer the wrong root (which broke Tailwind config
  // discovery). Keeps tracing + config resolution scoped to the app.
  outputFileTracingRoot: projectRoot,
};

export default nextConfig;
