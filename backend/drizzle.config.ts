import { defineConfig } from 'drizzle-kit';

/**
 * drizzle-kit is used only at development time to generate SQL migrations from
 * the schema (`npm run db:generate`). Generated migrations are committed and
 * applied by the application at startup — no manual database changes.
 */
export default defineConfig({
  dialect: 'sqlite',
  schema: './src/infrastructure/persistence/sqlite/schema.ts',
  out: './drizzle',
});
