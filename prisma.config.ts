import { existsSync } from "node:fs";
import { defineConfig } from "prisma/config";

// Prisma does not load .env by itself when a config file is present.
// Variables already set in the environment take precedence.
if (existsSync(".env")) process.loadEnvFile(".env");

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: {
    path: "prisma/migrations",
    seed: "tsx prisma/seed.ts",
  },
});
