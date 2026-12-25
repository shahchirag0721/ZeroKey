import assert from 'node:assert/strict';
import { test } from 'node:test';
import { clientDependencyGraphs } from './m02-website-harness.mjs';

const root = '/fixture/frontend';
const install = '/fixture/isolated';
const noble = install + '/node_modules/@noble/hashes/argon2.js';
const axios = install + '/node_modules/axios/index.js';
const argon = 'src/workers/argon2Worker.ts';
const vault = 'src/workers/vaultReadbackWorker.ts';

function fixture(client) {
    const graphs = clientDependencyGraphs(root, install, client);
    const main = 'scripts/fixtures/m02-' + client + '-entry.mjs';
    const [entry] = graphs.plugins;
    const [a] = graphs.workerPlugins();
    const [v] = graphs.workerPlugins();
    entry.moduleParsed({ id: root + '/' + main, isEntry: true });
    entry.moduleParsed({ id: axios });
    entry.moduleParsed({ id: noble });
    a.moduleParsed({ id: root + '/' + argon, isEntry: true });
    return { graphs, main, a, v };
}

test('separate worker graphs record only their own packages', () => {
    const { graphs, main, a, v } = fixture('settings');
    a.moduleParsed({ id: noble.replaceAll('/', '\\') });
    v.moduleParsed({ id: root + '/' + vault, isEntry: true });
    assert.deepEqual(graphs.receipt(), {
        [main]: ['@noble/hashes', 'axios'], [argon]: ['@noble/hashes'], [vault]: [],
    });
});

test('main Noble import cannot satisfy a missing worker or its Noble requirement', () => {
    const { graphs, a, v } = fixture('recovery');
    assert.throws(() => graphs.receipt(), /Unexpected dependencies for src\/workers\/argon2Worker/);
    a.moduleParsed({ id: noble });
    assert.throws(() => graphs.receipt(), /Missing graph for src\/workers\/vaultReadbackWorker/);
    v.moduleParsed({ id: root + '/' + vault, isEntry: true });
    v.moduleParsed({ id: axios });
    assert.throws(() => graphs.receipt(), /Unexpected dependencies for src\/workers\/vaultReadbackWorker/);
});

test('reject checkout, nested and unexpected package paths in each graph', () => {
    const { graphs, a, v } = fixture('recovery');
    for (const plugin of [graphs.plugins[0], a, v]) {
        for (const id of [
            noble.replace(install, root),
            install + '/node_modules/axios/node_modules/@noble/hashes/argon2.js',
            install + '/node_modules/@noble/hashes/../../other/index.js',
            install + '/node_modules/axios-other/index.js',
        ]) assert.throws(() => plugin.moduleParsed({ id }), /Unexpected dependency location/);
    }
});

test('reject a worker with the wrong source directory or duplicate identity', () => {
    const { v } = fixture('settings');
    assert.throws(() => v.moduleParsed({ id: install + '/' + vault, isEntry: true }), /Unexpected client entry/);
    assert.throws(() => v.moduleParsed({ id: root + '/' + argon, isEntry: true }), /Duplicate client entry/);
});
