import 'dotenv/config';
import { defineConfig, env } from 'prisma/config';
import { normalizeSqliteDatabaseUrl } from './prisma/databaseUrl.js';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  datasource: {
    url: normalizeSqliteDatabaseUrl(env('DATABASE_URL')),
  },
});
