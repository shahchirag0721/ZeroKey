// Restore either isolated M02 dependency candidate without editing the active locks.
import { createHash } from 'node:crypto';
import { mkdtempSync, mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import assert from 'node:assert/strict';

import { retainedInputs } from './m02-retained-locks.mjs';

const root = realpathSync(fileURLToPath(new URL('..', import.meta.url)));
const aligned = process.argv[2] === '--aligned';
assert.equal(process.argv.length, aligned ? 3 : 2, 'Expected no argument or --aligned.');
const fileName = aligned ? 'aligned-lock-delta.json' : 'dev-lock-delta.json';
const delta = JSON.parse(readFileSync(join(root, 'docs/security/zerokey-v2-milestone-02', fileName)));
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const runtime = join(root, 'runtime');
mkdirSync(runtime, { recursive: true });
assert.equal(realpathSync(runtime), runtime);
const directory = mkdtempSync(join(runtime, aligned ? 'm02-aligned-' : 'm02-dev-candidate-'));

for (const app of ['backend', 'frontend']) {
    const source = retainedInputs(root, app);
    mkdirSync(join(directory, app));
    for (const file of ['package.json', 'package-lock.json']) {
        const { before, after, entries, removed } = delta[app][file];
        const original = source[file];
        assert.equal(digest(original), before, 'Only apply to the recorded source manifests.');
        const data = JSON.parse(original);
        if (file === 'package-lock.json') {
            const packages = data.packages;
            for (const key of removed) delete packages[key];
            Object.assign(packages, entries);
            data.packages = Object.fromEntries(Object.keys(packages).sort().map(key => [key, packages[key]]));
        } else {
            const { scripts, ...fields } = entries;
            Object.assign(data, fields);
            if (scripts) Object.assign(data.scripts, scripts);
        }
        const bytes = JSON.stringify(data, null, 2) + '\n';
        assert.equal(digest(bytes), after, 'Candidate file differs from its reviewed digest.');
        writeFileSync(join(directory, app, file), bytes, { flag: 'wx' });
        console.log(app, file, after);
    }
}
console.log(directory);
