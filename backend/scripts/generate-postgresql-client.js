const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const backend = path.resolve(__dirname, '..');
const prismaDir = path.join(backend, 'prisma');
const generatedSchemaDir = path.join(prismaDir, 'postgresql');
const source = fs.readFileSync(path.join(prismaDir, 'schema.prisma'), 'utf8');

if (!/^  provider = "sqlite"\r?$/m.test(source) || !/^  output     = "\.\/generated-client"\r?$/m.test(source)) {
    throw new Error('The canonical Prisma schema no longer matches the PostgreSQL generator.');
}

fs.mkdirSync(generatedSchemaDir, { recursive: true });
fs.writeFileSync(path.join(generatedSchemaDir, 'schema.prisma'), source
    .replace('provider = "sqlite"', 'provider = "postgresql"')
    .replace('output     = "./generated-client"', 'output     = "../generated-postgresql-client"'));

const result = spawnSync(process.execPath, [
    path.join(path.dirname(require.resolve('prisma/package.json')), 'build/index.js'),
    'generate', '--config', path.join(backend, 'prisma.postgresql.config.ts'),
], { cwd: backend, stdio: 'inherit' });
if (result.error) throw result.error;
process.exitCode = result.status ?? 1;
