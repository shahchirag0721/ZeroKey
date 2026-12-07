import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
registerHooks({ resolve(specifier, context, next) {
  if (specifier === '@/lib/apiBase') return {url:'data:text/javascript,export const apiUrl = path => path;',shortCircuit:true};
  return next(specifier.startsWith('@/') ? new URL(`../src/${specifier.slice(2)}.ts`, import.meta.url).href : specifier, context);
} });
const { createVaultBootstrap, prepareRecoveryReset, verifyOriginalRecoveryKey } = await import('../src/lib/vaultCrypto.ts');
const { generateAccountKey } = await import('../src/lib/accountKey.ts');
const { commitRecoveryReset } = await import('../src/lib/recoveryReset.ts');
const { getAuthSessionGeneration, invalidateAuthSessionChecks } = await import('../src/lib/authToken.ts');
const accountKey = generateAccountKey();
const recovery = 'ABCDEF-GHJKLM-NPQRST-UVWXYZ';
const nextRecovery = 'ZYXWVU-TSRQPN-MLKJHG-FEDCBA';
const previous = await createVaultBootstrap('Synthetic original passphrase', recovery, accountKey, { memoryKib: 1024, iterations: 1, parallelism: 1 });
for (const rotate of [false, true]) {
  const masterPassword = 'Synthetic replacement passphrase Ω';
  const prepared = await prepareRecoveryReset(recovery, masterPassword, previous, accountKey, rotate ? nextRecovery : undefined);
  const { payload } = prepared;
  const committed = { ...previous, keyVersion: previous.keyVersion + 1,
    vaultKeyWrappedByMaster: payload.newVaultKeyWrappedByMaster, masterWrapNonce: payload.newMasterWrapNonce,
    masterWrapProfile: payload.masterWrapProfile,
    ...(rotate ? { vaultKeyWrappedByRecovery: payload.newVaultKeyWrappedByRecovery, recoveryWrapNonce: payload.newRecoveryWrapNonce, recoveryWrapProfile: payload.recoveryWrapProfile } : {}),
  };
  const options = { previous, prepared,
    email: 'fixture@example.test', recoverySecret: 'derived-old-fixture-proof', newAuthSecret: 'derived-fixture-proof',
    recoveryResetChallengeId: 'synthetic-one-use-challenge', ...(rotate ? {newRecoverySecret:'derived-new-fixture-proof'} : {}),
  };
  let resets = 0, reads = 0;
  const post = async (url, body) => {
    assert.ok(!Object.values(body).includes(masterPassword) && !Object.values(body).includes(recovery)
      && !Object.values(body).includes(accountKey) && !Object.values(body).includes(nextRecovery));
    if (url.endsWith('/reset')) {
      resets++;
      throw Object.assign(new Error('Synthetic lost response'), { isAxiosError: true, code: 'ECONNABORTED' });
    }
    reads++;
    assert.equal(body.recoverySecret, rotate ? options.newRecoverySecret : options.recoverySecret);
    return { data: { kdfMaterial: committed } };
  };
  assert.deepEqual(await commitRecoveryReset(options, post), committed);
  assert.equal(resets, 1); assert.equal(reads, 1);
  assert.deepEqual(await commitRecoveryReset(options, async () => ({data:{kdfMaterial:committed}})), committed);
  for (const status of [400, 401, 403, 409, 429]) {
    let calls = 0;
    const error = Object.assign(new Error('Synthetic rejection'), { isAxiosError: true, response:{status} });
    await assert.rejects(commitRecoveryReset(options, async () => { calls++; throw error; }), caught => caught === error);
    assert.equal(calls, 1);
  }
  for (const bad of [previous, {...committed,keyVersion:committed.keyVersion+1}, {...committed,rootGeneration:2},
    {...committed,kdfSalt:previous.masterWrapProfile.salt}, {...committed,argon2Iterations:2},
    {...committed,masterWrapProfile:{...committed.masterWrapProfile,generation:99}},
    {...committed,recoveryWrapNonce:committed.masterWrapNonce}]) {
    await assert.rejects(commitRecoveryReset(options, async () => ({data:{kdfMaterial:bad}})), /could not be confirmed/);
  }
  let calls = 0;
  await assert.rejects(commitRecoveryReset(options, async () => {
    if (++calls === 1) throw Object.assign(new Error(), {isAxiosError:true,response:{status:503}});
    return {data:{kdfMaterial:previous}};
  }), /could not be confirmed/);
  assert.equal(calls, 2);
  const generation = getAuthSessionGeneration();
  invalidateAuthSessionChecks();
  await assert.rejects(commitRecoveryReset({ ...options, sessionGeneration: generation }, async () => assert.fail('Stale recovery must not send a mutation')), /could not be confirmed/);
  calls = 0;
  await assert.rejects(commitRecoveryReset(options, async () => {
    calls++;
    invalidateAuthSessionChecks();
    throw Object.assign(new Error(), { isAxiosError: true, code: 'ECONNABORTED' });
  }), /could not be confirmed/);
  assert.equal(calls, 1, 'Stale recovery must not read back after a lost response');
  await assert.rejects(commitRecoveryReset(options, async () => {
    invalidateAuthSessionChecks();
    return { data: { kdfMaterial: committed } };
  }), /could not be confirmed/);
  const dialog = new AbortController();
  calls = 0;
  await assert.rejects(commitRecoveryReset({ ...options, signal: dialog.signal }, async () => {
    calls++;
    dialog.abort();
    throw Object.assign(new Error(), { isAxiosError: true, code: 'ECONNABORTED' });
  }), /could not be confirmed/);
  assert.equal(calls, 1, 'Aborted recovery must not submit a second request');
  const cooldown = Object.assign(new Error('Synthetic cooldown'), {isAxiosError:true,response:{status:429}});
  calls = 0;
  await assert.rejects(commitRecoveryReset(options, async () => {
    if (++calls === 1) throw Object.assign(new Error(), {isAxiosError:true,code:'ECONNABORTED'});
    throw cooldown;
  }), error => error === cooldown);
  assert.equal(calls, 2);
  assert.equal(await verifyOriginalRecoveryKey(masterPassword, rotate ? nextRecovery : recovery, committed, accountKey), true);
  const wrong = await prepareRecoveryReset(recovery, 'another passphrase', previous, accountKey);
  await assert.rejects(wrong.verifyCommittedRoot(committed));
}
console.log('PASS: recovery commit acknowledgement, lost response reconciliation, both root envelopes, replacement recovery proof, stale/tampered profile rejection and cooldown/auth failures without reset replay.');
