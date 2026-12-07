import { defineConfig } from 'prisma/config';

// Client generation only needs the schema and must work without a database URL.
export default defineConfig({ schema: 'prisma/schema.prisma' });
