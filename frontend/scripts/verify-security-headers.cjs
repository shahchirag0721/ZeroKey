const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const TARGETS = [
  {
    type: 'vercel',
    path: path.join(ROOT, 'vercel.json'),
  },
  {
    type: 'netlify',
    path: path.join(ROOT, 'deploy', 'security-headers', 'netlify', '_headers'),
  },
  {
    type: 'nginx',
    path: path.join(ROOT, 'deploy', 'security-headers', 'nginx', 'frontend-security-headers.conf'),
  },
  {
    type: 'cloudflare',
    path: path.join(ROOT, 'deploy', 'security-headers', 'cloudflare', 'response-headers-template.json'),
  },
];

const REQUIRED_SECURITY_HEADERS = [
  'content-security-policy',
  'strict-transport-security',
  'referrer-policy',
  'x-content-type-options',
  'x-frame-options',
  'permissions-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
];

function readFileOrThrow(filePath) {
  if (!fs.existsSync(filePath)) {
    throw new Error(`Missing header config file: ${filePath}`);
  }
  return fs.readFileSync(filePath, 'utf8');
}

function normalizeHeaderName(name) {
  return String(name || '').trim().toLowerCase();
}

function toHeaderMap(entries) {
  const map = new Map();
  for (const [rawName, rawValue] of entries) {
    const name = normalizeHeaderName(rawName);
    const value = String(rawValue || '').trim();
    if (!name || !value) continue;
    map.set(name, value);
  }
  return map;
}

function extractNetlifyHeaders(content) {
  const entries = [];
  for (const line of String(content || '').split(/\r?\n/)) {
    const match = line.match(/^\s*([A-Za-z-]+):\s*(.+?)\s*$/);
    if (!match) continue;
    entries.push([match[1], match[2]]);
  }
  return toHeaderMap(entries);
}

function extractNginxHeaders(content) {
  const entries = [];
  const regex = /add_header\s+([A-Za-z-]+)\s+"([^"]+)"/gi;
  let match = regex.exec(content);
  while (match) {
    entries.push([match[1], match[2]]);
    match = regex.exec(content);
  }
  return toHeaderMap(entries);
}

function extractVercelHeaders(content, filePath) {
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error(`${filePath}: invalid JSON (${error.message}).`);
  }

  const rules = Array.isArray(parsed?.headers) ? parsed.headers : [];
  const entries = [];
  for (const rule of rules) {
    const headers = Array.isArray(rule?.headers) ? rule.headers : [];
    for (const header of headers) {
      entries.push([header?.key, header?.value]);
    }
  }
  return toHeaderMap(entries);
}

function extractCloudflareHeaders(content, filePath) {
  let parsed;
  try {
    parsed = JSON.parse(content);
  } catch (error) {
    throw new Error(`${filePath}: invalid JSON (${error.message}).`);
  }

  const entries = [];
  if (Array.isArray(parsed?.headers)) {
    for (const header of parsed.headers) {
      entries.push([header?.name, header?.value]);
    }
  } else if (parsed?.headers && typeof parsed.headers === 'object') {
    for (const [name, value] of Object.entries(parsed.headers)) {
      entries.push([name, value]);
    }
  }
  return toHeaderMap(entries);
}

function extractHeaderMap(target, content) {
  if (target.type === 'netlify') return extractNetlifyHeaders(content);
  if (target.type === 'nginx') return extractNginxHeaders(content);
  if (target.type === 'vercel') return extractVercelHeaders(content, target.path);
  if (target.type === 'cloudflare') return extractCloudflareHeaders(content, target.path);
  throw new Error(`Unsupported target type: ${target.type}`);
}

function assertRequiredHeaders(headerMap, filePath, failures) {
  for (const headerName of REQUIRED_SECURITY_HEADERS) {
    if (!headerMap.get(headerName)) {
      failures.push(`${filePath}: missing required header "${headerName}".`);
    }
  }
}

function assertCsp(csp, filePath, failures) {
  const requiredTokens = [
    "default-src 'self'",
    "base-uri 'none'",
    "object-src 'none'",
    "frame-ancestors 'none'",
    "require-trusted-types-for 'script'",
  ];
  for (const token of requiredTokens) {
    if (!csp.includes(token)) {
      failures.push(`${filePath}: CSP missing required token "${token}".`);
    }
  }

  const directives = csp.split(';').map((directive) => directive.trim().replace(/\s+/g, ' '));
  const scriptPolicies = directives.filter((directive) => /^script-src(?: |$)/.test(directive));
  if (scriptPolicies.length !== 1 || scriptPolicies[0] !== "script-src 'self'") {
    failures.push(`${filePath}: document CSP must allow only same-origin scripts.`);
  }
  const trustedTypes = directives.filter((directive) => /^trusted-types(?: |$)/.test(directive));
  if (trustedTypes.length !== 1 || trustedTypes[0] !== 'trusted-types default dompurify') {
    failures.push(`${filePath}: Trusted Types must allow exactly the frontend default and DOMPurify policies.`);
  }
  const connectionPolicies = directives.filter((directive) => /^connect-src(?: |$)/.test(directive));
  if (connectionPolicies.length !== 1 || connectionPolicies[0] !== "connect-src 'self'") {
    failures.push(`${filePath}: default CSP must allow connections only to the frontend origin.`);
  }

  const forbiddenTokens = ["'unsafe-inline'", "'unsafe-eval'"];
  for (const token of forbiddenTokens) {
    if (csp.includes(token)) {
      failures.push(`${filePath}: CSP contains forbidden token "${token}".`);
    }
  }
}

function assertHsts(hsts, filePath, failures) {
  const requiredTokens = ['max-age=', 'includeSubDomains', 'preload'];
  for (const token of requiredTokens) {
    if (!hsts.includes(token)) {
      failures.push(`${filePath}: HSTS missing required token "${token}".`);
    }
  }
}

function main() {
  const failures = [];
  let vercelHeaders;

  for (const target of TARGETS) {
    const content = readFileOrThrow(target.path);
    const headerMap = extractHeaderMap(target, content);
    assertRequiredHeaders(headerMap, target.path, failures);
    if (target.type === 'vercel') {
      vercelHeaders = headerMap;
    } else {
      for (const header of REQUIRED_SECURITY_HEADERS) {
        if (headerMap.get(header) !== vercelHeaders.get(header)) {
          failures.push(`${target.path}: header "${header}" differs from frontend/vercel.json.`);
        }
      }
    }

    const csp = String(headerMap.get('content-security-policy') || '');
    const hsts = String(headerMap.get('strict-transport-security') || '');

    if (!csp) {
      failures.push(`${target.path}: unable to parse CSP policy.`);
      continue;
    }
    if (!hsts) {
      failures.push(`${target.path}: unable to parse HSTS policy.`);
      continue;
    }

    assertCsp(csp, target.path, failures);
    assertHsts(hsts, target.path, failures);
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAIL: ${failure}`);
    }
    process.exit(1);
  }

  console.log('PASS: frontend security header templates verified across Netlify/Nginx/Vercel/Cloudflare.');
}

try {
  main();
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
}
