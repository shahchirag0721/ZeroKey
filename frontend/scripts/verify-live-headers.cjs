const fs = require('node:fs');
const path = require('node:path');
const https = require('node:https');

function parseArgs(argv) {
  const urls = [];
  let jsonPath = '';

  for (let index = 0; index < argv.length; index += 1) {
    const value = String(argv[index] || '').trim();
    if (!value) continue;

    if (value === '--json') {
      const next = String(argv[index + 1] || '').trim();
      if (!next) {
        throw new Error('Missing value for --json');
      }
      jsonPath = next;
      index += 1;
      continue;
    }

    urls.push(value);
  }

  return { urls, jsonPath };
}

let parsedArgs;
try {
  parsedArgs = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
}

const { urls, jsonPath } = parsedArgs;

if (urls.length === 0) {
  console.error('Usage: node scripts/verify-live-headers.cjs <https-url> [https-url...] [--json <output-path>]');
  process.exit(1);
}

const requiredHeaders = [
  'content-security-policy',
  'strict-transport-security',
  'x-content-type-options',
  'x-frame-options',
  'permissions-policy',
  'referrer-policy',
  'cross-origin-opener-policy',
  'cross-origin-resource-policy',
];
const requiredCspTokens = [
  "default-src 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
];
const requiredHstsTokens = ['max-age=', 'includeSubDomains', 'preload'];

function isRedirectStatus(statusCode) {
  return [301, 302, 303, 307, 308].includes(Number(statusCode || 0));
}

function fetchSingle(url, method = 'HEAD') {
  return new Promise((resolve) => {
    const req = https.request(url, { method }, (res) => {
      const headers = res.headers || {};
      res.resume();
      resolve({
        url,
        method,
        statusCode: res.statusCode || 0,
        headers,
        error: null,
      });
    });

    req.setTimeout(15000, () => req.destroy(new Error('timeout')));
    req.on('error', (error) => {
      resolve({
        url,
        method,
        statusCode: 0,
        headers: {},
        error,
      });
    });
    req.end();
  });
}

async function fetchWithMethodFallback(url) {
  const headResult = await fetchSingle(url, 'HEAD');
  if (!headResult.error && ![405, 501].includes(headResult.statusCode)) {
    return headResult;
  }
  return fetchSingle(url, 'GET');
}

async function fetchHeadersWithRedirects(startUrl, maxRedirects = 5) {
  const chain = [];
  let currentUrl = startUrl;
  let depth = 0;

  while (depth <= maxRedirects) {
    const result = await fetchWithMethodFallback(currentUrl);
    chain.push(result);

    if (result.error) {
      return {
        startUrl,
        finalUrl: currentUrl,
        finalResult: result,
        chain,
      };
    }

    const location = result.headers?.location;
    if (!isRedirectStatus(result.statusCode) || !location) {
      return {
        startUrl,
        finalUrl: currentUrl,
        finalResult: result,
        chain,
      };
    }

    try {
      currentUrl = new URL(location, currentUrl).toString();
    } catch {
      return {
        startUrl,
        finalUrl: currentUrl,
        finalResult: {
          ...result,
          error: new Error(`invalid redirect location: ${location}`),
        },
        chain,
      };
    }

    depth += 1;
  }

  return {
    startUrl,
    finalUrl: currentUrl,
    finalResult: {
      url: currentUrl,
      method: 'HEAD',
      statusCode: 0,
      headers: {},
      error: new Error('too many redirects'),
    },
    chain,
  };
}

function collectResultFailures(report) {
  const failures = [];
  const { finalResult, finalUrl } = report;
  if (finalResult.error) {
    failures.push(`${finalUrl}: request error (${finalResult.error.message}).`);
    return failures;
  }

  if (finalResult.statusCode < 200 || finalResult.statusCode >= 400) {
    failures.push(`${finalUrl}: unexpected status ${finalResult.statusCode}.`);
  }

  for (const headerName of requiredHeaders) {
    const value = finalResult.headers[headerName];
    if (!value) {
      failures.push(`${finalUrl}: missing header ${headerName}.`);
    }
  }

  const csp = String(finalResult.headers['content-security-policy'] || '');
  for (const token of requiredCspTokens) {
    if (!csp.includes(token)) {
      failures.push(`${finalUrl}: CSP missing required token "${token}".`);
    }
  }
  if (csp.includes("'unsafe-inline'")) {
    failures.push(`${finalUrl}: CSP includes forbidden token 'unsafe-inline'.`);
  }
  if (csp.includes("'unsafe-eval'")) {
    failures.push(`${finalUrl}: CSP includes forbidden token 'unsafe-eval'.`);
  }

  const hsts = String(finalResult.headers['strict-transport-security'] || '');
  for (const token of requiredHstsTokens) {
    if (!hsts.includes(token)) {
      failures.push(`${finalUrl}: HSTS missing required token "${token}".`);
    }
  }

  return failures;
}

function writeJsonReport(outputPath, payload) {
  const resolvedPath = path.resolve(outputPath);
  const directory = path.dirname(resolvedPath);
  fs.mkdirSync(directory, { recursive: true });
  fs.writeFileSync(resolvedPath, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  return resolvedPath;
}

async function main() {
  const failures = [];
  const targets = [];
  for (const url of urls) {
    const report = await fetchHeadersWithRedirects(url);
    console.log(`URL=${report.startUrl}`);
    if (report.chain.length > 1) {
      const redirectChain = report.chain
        .map((entry) => `${entry.url}[${entry.method || 'HEAD'}](${entry.statusCode || 'ERR'})`)
        .join(' -> ');
      console.log(`RedirectChain=${redirectChain}`);
    }

    const { finalResult, finalUrl } = report;
    console.log(`FinalURL=${finalUrl}`);
    console.log(`FinalStatus=${finalResult.statusCode || '<error>'}`);
    console.log(`FinalMethod=${finalResult.method || '<unknown>'}`);

    if (finalResult.error) {
      console.log(`Error=${finalResult.error.message}`);
    } else {
      for (const headerName of requiredHeaders) {
        const value = finalResult.headers[headerName];
        console.log(`${headerName}: ${value ? value : '<missing>'}`);
      }
      const csp = String(finalResult.headers['content-security-policy'] || '');
      const hsts = String(finalResult.headers['strict-transport-security'] || '');
      console.log(
        `csp_forbidden_tokens: unsafe-inline=${csp.includes("'unsafe-inline'")}, unsafe-eval=${csp.includes("'unsafe-eval'")}`
      );
      console.log(
        `csp_required_tokens: ${requiredCspTokens.map((token) => `${token}=${csp.includes(token)}`).join(', ')}`
      );
      console.log(
        `hsts_required_tokens: ${requiredHstsTokens.map((token) => `${token}=${hsts.includes(token)}`).join(', ')}`
      );
    }
    console.log('---');
    const targetFailures = collectResultFailures(report);
    failures.push(...targetFailures);

    const csp = String(finalResult.headers?.['content-security-policy'] || '');
    const hsts = String(finalResult.headers?.['strict-transport-security'] || '');
    targets.push({
      startUrl: report.startUrl,
      finalUrl,
      finalStatus: finalResult.statusCode || 0,
      redirectChain: report.chain.map((entry) => ({
        url: entry.url,
        status: entry.statusCode || 0,
        method: entry.method || 'HEAD',
      })),
      finalMethod: finalResult.method || 'HEAD',
      error: finalResult.error ? finalResult.error.message : null,
      requiredHeaders: Object.fromEntries(
        requiredHeaders.map((headerName) => [headerName, finalResult.headers?.[headerName] || null]),
      ),
      cspUnsafeInline: csp.includes("'unsafe-inline'"),
      cspUnsafeEval: csp.includes("'unsafe-eval'"),
      cspRequiredTokens: Object.fromEntries(requiredCspTokens.map((token) => [token, csp.includes(token)])),
      hstsRequiredTokens: Object.fromEntries(requiredHstsTokens.map((token) => [token, hsts.includes(token)])),
      failures: targetFailures,
    });
  }

  const summary = {
    generatedAt: new Date().toISOString(),
    passed: failures.length === 0,
    targets,
    failures,
  };

  if (jsonPath) {
    const reportPath = writeJsonReport(jsonPath, summary);
    console.log(`JSON_REPORT=${reportPath}`);
  }

  if (failures.length > 0) {
    for (const failure of failures) {
      console.error(`FAIL: ${failure}`);
    }
    process.exit(1);
  }

  console.log('PASS: live header verification passed for all targets.');
}

main().catch((error) => {
  console.error(`FAIL: ${error.message}`);
  process.exit(1);
});
