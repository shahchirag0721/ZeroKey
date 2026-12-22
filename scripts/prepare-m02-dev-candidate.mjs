// Restore the isolated M02 development-tool candidate without editing either active lock.
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const delta = JSON.parse(readFileSync(new URL('../docs/security/zerokey-v2-milestone-02/dev-lock-delta.json', import.meta.url)));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const runtime = join(root, 'runtime');
mkdirSync(runtime, { recursive: true });
assert.equal(realpathSync(runtime), runtime);
const directory = mkdtempSync(join(runtime, 'm02-dev-candidate-'));

for (const app of ['backend', 'frontend']) {
    mkdirSync(join(directory, app));
    for (const file of ['package.json', 'package-lock.json']) {
        const { before, after, entries, removed } = delta[app][file];
        const original = readFileSync(join(root, app, file));
        assert.equal(digest(original), before, 'Only apply to the recorded source manifests.');
        const data = JSON.parse(original);
        if (file === 'package-lock.json') {
            const packages = data.packages;
            for (const key of removed) delete packages[key];
            Object.assign(packages, entries);
            data.packages = Object.fromEntries(Object.keys(packages).sort().map(key => [key, packages[key]]));
        } else {
            Object.assign(data, entries);
        }
        const bytes = JSON.stringify(data, null, 2) + '\n';
        assert.equal(digest(bytes), after, 'Candidate file differs from its reviewed digest.');
        writeFileSync(join(directory, app, file), bytes, { flag: 'wx' });
        console.log(app, file, after);
    }
}
console.log(directory);
