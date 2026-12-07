const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const frontend = path.join(__dirname, '..');
const dist = path.join(frontend, 'dist');

const html = fs.readFileSync(path.join(dist, 'index.html'), 'utf8');
const references = Array.from(
  html.matchAll(/<(?:script|link)\b[^>]*\b(?:src|href)="([^"]+)"/g),
  ([, url]) => url,
).filter((url) => /\.(?:js|css)$/.test(url));

assert.ok(references.some((url) => url.endsWith('.js')), 'Expected a JavaScript entry point');
assert.ok(references.some((url) => url.endsWith('.css')), 'Expected a stylesheet entry point');
for (const url of references) {
  assert.match(url, /^\/assets\/[^/]+$/, 'Build assets must resolve from the site root');
  assert.ok(fs.existsSync(path.join(dist, url.slice(1))), 'The referenced build asset must exist');
}

const vercelConfig = JSON.parse(fs.readFileSync(path.join(frontend, 'vercel.json'), 'utf8'));
const shippedVercelConfig = JSON.parse(fs.readFileSync(path.join(dist, 'vercel.json'), 'utf8'));
assert.deepEqual(shippedVercelConfig, vercelConfig, 'Build must ship the current Vercel config');
const vercelFallbacks = vercelConfig.rewrites
  .filter(({ destination }) => destination === '/index.html')
  .map(({ source }) => new RegExp('^' + source + '$'));

const redirectRules = fs.readFileSync(path.join(dist, '_redirects'), 'utf8')
  .split(/\r?\n/)
  .map((line) => line.trim())
  .filter((line) => line && !line.startsWith('#'))
  .map((line) => line.split(/\s+/))
  .filter(([, target, status]) => target === '/index.html' && status === '200')
  .map(([source]) => source);

const matchesRedirectRule = (pathname) => redirectRules.some((source) =>
  source.endsWith('/*') ? pathname.startsWith(source.slice(0, -1)) : pathname === source,
);

const publicPaths = [
  '/login', '/login/2fa', '/register', '/signup',
  '/pricing', '/pricing/auth', '/pricing/checkout', '/sales', '/contact',
  '/docs', '/docs/zero-knowledge-and-encryption', '/features/password-generator',
  '/terms', '/privacy', '/share/example-token', '/dashboard', '/dashboard/vault',
];

for (const pathname of publicPaths) {
  assert.ok(vercelFallbacks.some((rule) => rule.test(pathname)), 'Vercel must serve ' + pathname);
  assert.ok(matchesRedirectRule(pathname), 'The shipped redirects must serve ' + pathname);
}

for (const pathname of ['/api', '/api/auth/login', '/assets', ...references, '/brand/favicon-32.png']) {
  assert.ok(!vercelFallbacks.some((rule) => rule.test(pathname)), 'Vercel must exclude ' + pathname);
  assert.ok(!matchesRedirectRule(pathname), 'The shipped redirects must exclude ' + pathname);
}

for (const file of fs.readdirSync(path.join(dist, 'assets')).filter((name) => name.endsWith('.js'))) {
  const source = fs.readFileSync(path.join(dist, 'assets', file), 'utf8');
  assert.doesNotMatch(source, /\bdocsPreview\b/, 'Production JavaScript must omit the docs preview switch');
}

console.log('PASS: Root build assets, deployment rewrites, and production preview exclusion verified.');
