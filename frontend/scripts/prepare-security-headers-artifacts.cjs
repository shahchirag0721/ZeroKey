const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const DIST = path.join(ROOT, 'dist');

const artifacts = [
  {
    source: path.join(ROOT, 'deploy', 'security-headers', 'netlify', '_headers'),
    target: path.join(DIST, '_headers'),
    label: 'netlify/pages _headers',
  },
  {
    source: path.join(ROOT, 'deploy', 'security-headers', 'cloudflare', 'response-headers-template.json'),
    target: path.join(DIST, 'cloudflare-response-headers-template.json'),
    label: 'cloudflare response-header template',
  },
  {
    source: path.join(ROOT, 'vercel.json'),
    target: path.join(DIST, 'vercel.json'),
    label: 'vercel headers and routing config',
  },
];

function assertBuildOutputExists() {
  if (!fs.existsSync(DIST)) {
    throw new Error(`Build output missing: ${DIST}. Run "npm run build" first.`);
  }
}

function copyArtifact({ source, target, label }) {
  if (!fs.existsSync(source)) {
    throw new Error(`Missing source artifact (${label}): ${source}`);
  }
  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.copyFileSync(source, target);
  // The manifest is publicly served. Keep local checkout paths out of it.
  return {
    label,
    source: path.relative(ROOT, source).split(path.sep).join('/'),
    target: path.relative(DIST, target).split(path.sep).join('/'),
  };
}

function writeManifest(records) {
  const manifestPath = path.join(DIST, 'security-headers-artifacts.json');
  const payload = {
    generatedAt: process.env.SOURCE_DATE_EPOCH === undefined ? new Date().toISOString()
      : new Date(Number(process.env.SOURCE_DATE_EPOCH) * 1000).toISOString(),
    artifacts: records,
  };
  fs.writeFileSync(manifestPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return manifestPath;
}

function main() {
  assertBuildOutputExists();
  const epoch = process.env.SOURCE_DATE_EPOCH;
  if (epoch !== undefined && (!/^(0|[1-9]\d*)$/.test(epoch) || Number(epoch) > 8640000000000)) {
    throw new Error('Invalid SOURCE_DATE_EPOCH.');
  }
  const records = artifacts.map(copyArtifact);
  const manifestPath = writeManifest(records);

  for (const record of records) {
    console.log(`COPIED: ${record.label} -> ${record.target}`);
  }
  console.log(`MANIFEST=${manifestPath}`);
  console.log('PASS: security header deployment artifacts prepared in dist/');
}

try {
  main();
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
}
