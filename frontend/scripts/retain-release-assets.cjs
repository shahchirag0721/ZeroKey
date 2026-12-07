const { createHash } = require('node:crypto');
const { copyFileSync, constants, existsSync, readFileSync, readdirSync, realpathSync } = require('node:fs');
const path = require('node:path');
const { parseArgs } = require('node:util');

const hashedAssetName = /^.+-[A-Za-z0-9_-]{8}\.(?:js|wasm|css|json|woff2?|ttf|png|jpeg|jpg|svg|webp|avif|gif|ico)$/i;
const isHashedAsset = (name) => hashedAssetName.test(name);

function hash(file) {
  return createHash('sha256').update(readFileSync(file)).digest('hex');
}

function assetDirectory(release) {
  const dir = realpathSync(release);
  if (!existsSync(path.join(dir, 'index.html'))) throw new Error('Expected a built ZeroKey frontend directory.');
  return realpathSync(path.join(dir, 'assets'));
}

function main() {
  const { values } = parseArgs({ options: {
    candidate: { type: 'string' }, previous: { type: 'string', multiple: true },
  } });
  if (!values.candidate || !values.previous?.length) throw new Error('Provide the candidate and at least one verified prior build.');
  const candidate = assetDirectory(values.candidate);
  let retained = 0;

  for (const release of values.previous) {
    const previous = assetDirectory(release);
    if (previous === candidate) throw new Error('The candidate must be distinct from the prior build.');
    for (const entry of readdirSync(previous, { withFileTypes: true })) {
      if (!entry.isFile() || !isHashedAsset(entry.name)) continue;
      const source = path.join(previous, entry.name);
      const target = path.join(candidate, entry.name);
      if (existsSync(target)) {
        if (hash(target) !== hash(source)) throw new Error(`Hashed build asset collision for ${entry.name}.`);
        continue;
      }
      copyFileSync(source, target, constants.COPYFILE_EXCL);
      retained++;
    }
  }
  console.log(`PASS: Retained ${retained} immutable assets for tabs running verified previous builds.`);
}

if (require.main === module) {
  try {
    main();
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}

module.exports = { isHashedAsset };
