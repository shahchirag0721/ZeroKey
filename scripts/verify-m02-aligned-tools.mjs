// Exercise the changed tools without starting an application or network-facing development server.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { basename, dirname, join, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { realpathSync } from 'node:fs';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const home = realpathSync(process.argv[2]);
assert.equal(dirname(home), join(root, 'runtime'));
assert.match(basename(home), /^m02-aligned-[a-zA-Z0-9]+$/);
const dir = join(home, 'frontend');
const local = createRequire(join(dir, 'package.json'));
const installed = local('./node_modules/.package-lock.json').packages;
for (const [module, version] of Object.entries({
    'vite': '7.3.8', 'typescript-eslint': '8.77.0', 'semver': '6.3.2',
    '@typescript-eslint/typescript-estree/node_modules/minimatch': '11.0.21',
    '@typescript-eslint/typescript-estree/node_modules/semver': '7.8.6',
})) {
    assert.equal(installed['node_modules/' + module].version, version);
}
if (process.argv[3] === 'build') {
    const entry = local.resolve('vite');
    assert.ok(entry.startsWith(join(dir, 'node_modules') + sep));
    const { build } = await import(pathToFileURL(entry));
    const bundle = await build({
        root: dir, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
        plugins: [{
            name: 'm02-local-fixture',
            resolveId(id) { if (basename(id) === 'fixture') return '\0fixture.ts'; },
            load(id) { if (id === '\0fixture.ts') return 'const value = 17; export { value };'; },
        }],
        build: { write: false, minify: false, lib: { entry: 'fixture', formats: ['es'], fileName: 'fixture' } },
    });
    const output = [bundle].flat().flatMap(result => result.output);
    assert.ok(output.some(chunk => chunk.type === 'chunk' && chunk.code.includes('17') && chunk.code.includes('export')));
    console.log('PASS Vite in-memory library build');
} else {
    assert.equal(process.argv[3], 'lint');
    const { Linter } = local('eslint');
    const ts = local('typescript-eslint');
    const errors = new Linter().verify('const n: number = 2; export { n };', [{
        files: ['**/*.ts'], languageOptions: { parser: ts.parser },
        plugins: { '@typescript-eslint': ts.plugin },
        rules: { '@typescript-eslint/no-unused-vars': 'error' },
    }], { filename: 'fixture.ts' });
    assert.deepEqual(errors, []);
    const nested = createRequire(local.resolve('@typescript-eslint/typescript-estree'));
    assert.ok(nested('minimatch').minimatch('test/fixture.ts', 'test/**/*.ts'));
    assert.ok(nested('semver').satisfies(process.versions.node, '>=22'));
    assert.ok(local('semver').satisfies('7.3.8', '^7.3.0'));
    console.log('PASS TypeScript ESLint, minimatch and both frontend semver versions');
}
