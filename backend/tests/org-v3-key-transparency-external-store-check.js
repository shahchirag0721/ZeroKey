const assert = require('node:assert/strict');
const fs = require('node:fs/promises');
const path = require('node:path');

const {
    appendKeyTransparencyRootAnchor,
    resolveKeyTransparencyRootContractFromMetadata,
} = require('../org/v3/keyTransparency');
const {
    appendOrganizationRootAnchorToExternalStore,
    loadOrganizationRootContractFromExternalStore,
    buildRootContractInclusionProof,
} = require('../org/v3/keyTransparencyExternalStore');

function buildTmpStoreDir() {
    return path.resolve(
        __dirname,
        `../runtime/test-org-v3-root-contract-store-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
    );
}

async function run() {
    const organizationId = `org_ext_store_${Date.now().toString(36)}`;
    const storeDir = buildTmpStoreDir();
    const nowA = new Date('2026-05-21T08:00:00.000Z').toISOString();
    const nowB = new Date('2026-05-21T08:05:00.000Z').toISOString();

    try {
        const emptyLoad = await loadOrganizationRootContractFromExternalStore(organizationId, {
            storeDir,
            nowIso: nowA,
            fallbackRootHash: 'root-bootstrap',
        });
        assert.equal(emptyLoad.ok, true, 'empty external store load should succeed');
        assert.equal(emptyLoad.storageMode, 'external_empty', 'missing store should report empty mode');
        assert.equal(emptyLoad.anchorCount, 0, 'missing store should have zero anchors');
        assert.equal(emptyLoad.latestRootHash, 'root-bootstrap', 'missing store should use fallback root hash');

        const rootV1 = 'root-hash-v1';
        const baseContract = resolveKeyTransparencyRootContractFromMetadata({}, {
            nowIso: nowA,
            fallbackRootHash: rootV1,
        });
        const anchorV1 = appendKeyTransparencyRootAnchor(baseContract, {
            rootHash: rootV1,
            source: 'test_bootstrap',
            memberId: 'mem_owner',
            actorMemberId: 'mem_owner',
            keyPurpose: 'encryption',
            reason: 'bootstrap',
            logLength: 1,
            nowIso: nowA,
        });
        assert.equal(anchorV1.ok, true, 'v1 root anchor should be created');

        const appendV1 = await appendOrganizationRootAnchorToExternalStore(
            organizationId,
            anchorV1.anchor,
            { storeDir, nowIso: nowA }
        );
        assert.equal(appendV1.ok, true, 'external append should persist v1 anchor');
        assert.equal(appendV1.alreadyAppended, false, 'first append should not be duplicate');
        assert.equal(
            String(appendV1.rootContract?.latestRootHash || ''),
            rootV1,
            'external contract should point to v1 root hash'
        );

        const appendV1Duplicate = await appendOrganizationRootAnchorToExternalStore(
            organizationId,
            anchorV1.anchor,
            { storeDir, nowIso: nowA }
        );
        assert.equal(appendV1Duplicate.ok, true, 'duplicate append should not fail');
        assert.equal(appendV1Duplicate.alreadyAppended, true, 'duplicate anchor append should be idempotent');

        const rootV2 = 'root-hash-v2';
        const anchorV2 = appendKeyTransparencyRootAnchor(anchorV1.contract, {
            rootHash: rootV2,
            source: 'test_rotate',
            memberId: 'mem_owner',
            actorMemberId: 'mem_owner',
            keyPurpose: 'encryption',
            reason: 'rotate',
            logLength: 2,
            nowIso: nowB,
        });
        assert.equal(anchorV2.ok, true, 'v2 root anchor should be created');

        const appendV2 = await appendOrganizationRootAnchorToExternalStore(
            organizationId,
            anchorV2.anchor,
            { storeDir, nowIso: nowB }
        );
        assert.equal(appendV2.ok, true, 'external append should persist v2 anchor');
        assert.equal(appendV2.alreadyAppended, false, 'v2 append should be a new anchor');
        assert.equal(
            String(appendV2.rootContract?.latestRootHash || ''),
            rootV2,
            'external contract should advance to v2 root hash'
        );

        const loaded = await loadOrganizationRootContractFromExternalStore(organizationId, {
            storeDir,
            nowIso: nowB,
            fallbackRootHash: rootV2,
        });
        assert.equal(loaded.ok, true, 'external contract reload should succeed');
        assert.equal(loaded.storageMode, 'external', 'external store with anchors should report external mode');
        assert.equal(loaded.anchorCount, 2, 'external contract should preserve two anchors');
        assert.equal(loaded.parseErrorCount, 0, 'external contract should parse without record errors');
        assert.equal(loaded.latestRootHash, rootV2, 'external contract should return latest v2 root');

        const v1InclusionProof = buildRootContractInclusionProof(loaded.rootContract, rootV1, {
            nowIso: nowB,
        });
        assert.equal(v1InclusionProof.ok, true, 'inclusion proof should resolve for historical anchored root');
        assert.equal(v1InclusionProof.proofType, 'hash_chain_append_only_v1', 'proof type should identify chain format');
        assert.equal(v1InclusionProof.isLatestRoot, false, 'historical root should not be latest after rotation');
        assert.equal(v1InclusionProof.anchorIndex, 1, 'historical root should map to first anchor index');
        assert.equal(v1InclusionProof.pathLength, 2, 'historical root inclusion path should connect to latest anchor');

        const latestInclusionProof = buildRootContractInclusionProof(loaded.rootContract, rootV2, {
            nowIso: nowB,
        });
        assert.equal(latestInclusionProof.ok, true, 'inclusion proof should resolve for latest root');
        assert.equal(latestInclusionProof.isLatestRoot, true, 'latest root proof should mark latest flag');
        assert.equal(latestInclusionProof.pathLength, 1, 'latest root inclusion path should contain single anchor');
    } finally {
        await fs.rm(storeDir, { recursive: true, force: true }).catch(() => null);
    }

    console.log('PASS: organization v3 key transparency external root-contract store checks verified');
}

run().catch((error) => {
    console.error(`FAIL: ${error.stack || error.message}`);
    process.exitCode = 1;
});
