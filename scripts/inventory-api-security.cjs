// Inventory Express registrations from source without starting the server or loading credentials.
const fs = require('node:fs');
const path = require('node:path');
const { METHODS } = require('node:http');
const ts = require('../frontend/node_modules/typescript');

const root = path.resolve(__dirname, '..');
const methods = new Set(METHODS.map(method => method.toLowerCase()));
const rows = [];
const mounts = [];
const publicProofs = {
    '/api/billing/webhooks/provider': 'Billing provider signature',
};

function visitCalls(file, receiver, visit) {
    const source = ts.createSourceFile(file, fs.readFileSync(path.join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
    function walk(node) {
        if (ts.isCallExpression(node) && ts.isPropertyAccessExpression(node.expression)
            && ts.isIdentifier(node.expression.expression) && node.expression.expression.text === receiver) {
            visit(node.expression.name.text, node.arguments, source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1, source);
        }
        ts.forEachChild(node, walk);
    }
    walk(source);
}

function literalPaths(node) {
    if (!node) return [];
    if (ts.isStringLiteralLike(node)) return [node.text];
    if (ts.isArrayLiteralExpression(node) && node.elements.every(ts.isStringLiteralLike)) return node.elements.map(element => element.text);
    return [];
}

function recordMethod(file, prefix, method, args, line, source) {
    if (method === 'route' || method === 'all') throw new Error('Review chained or all-method registration at ' + file + ':' + line);
    if (!methods.has(method) || args.length < 2) return;
    const registeredPaths = literalPaths(args[0]);
    if (!registeredPaths.length) throw new Error('Unresolved API registration at ' + file + ':' + line);
    const names = args.slice(1, -1).map(arg => {
        if (ts.isIdentifier(arg)) return arg.text;
        return arg.getText(source).replace(/\s+/g, ' ');
    });
    const session = names.includes('auth') || names.includes('authenticate');
    for (const routePath of registeredPaths) {
        const endpoint = prefix && routePath === '/' ? prefix : prefix + routePath;
        const admission = session ? 'Explicit session middleware' : publicProofs[endpoint] || 'Review route admission';
        rows.push([method.toUpperCase(), endpoint, file, line, admission, names]);
    }
}

const server = 'backend/server.js';
const view = fs.readFileSync(path.join(root, server), 'utf8');
const serverAst = ts.createSourceFile(server, view, ts.ScriptTarget.Latest, true);
const mountDeclaration = serverAst.statements.filter(ts.isVariableStatement)
    .flatMap(statement => [...statement.declarationList.declarations])
    .find(declaration => declaration.name.getText(serverAst) === 'apiRouters');
if (!mountDeclaration?.initializer || !ts.isArrayLiteralExpression(mountDeclaration.initializer)) throw new Error('Missing API router bindings');
for (const entry of mountDeclaration.initializer.elements) {
    if (!ts.isArrayLiteralExpression(entry) || entry.elements.length !== 2) throw new Error('Unresolved API router binding');
    const [prefix, router] = entry.elements;
    if (!ts.isStringLiteralLike(prefix) || !ts.isIdentifier(router)) throw new Error('Unresolved API router binding');
    const binding = view.match(new RegExp('(?:const|let)\\s+' + router.text + "\\s*=\\s*require\\(['\"]\\./(routes/[^'\"]+)['\"]\\)"));
    if (!binding) throw new Error('Unresolved API router binding ' + router.text);
    mounts.push([prefix.text, 'backend/' + binding[1] + '.js']);
}
visitCalls(server, 'app', (method, args, line, source) => {
    const prefixes = literalPaths(args[0]);
    if (method === 'use' && prefixes.some(prefix => prefix.startsWith('/api/'))) {
        throw new Error('Use apiRouters for API mounts at ' + server + ':' + line);
    }
    recordMethod(server, '', method, args, line, source);
});
for (const [prefix, file] of mounts) {
    visitCalls(file, 'router', (method, args, line, source) => {
        if (method === 'use' && args.some(ts.isIdentifier)) throw new Error('Review nested middleware at ' + file + ':' + line);
        recordMethod(file, prefix, method, args, line, source);
    });
}
rows.sort((a, b) => a[1].localeCompare(b[1]) || a[0].localeCompare(b[0]));
const policies = {};
const caseInsensitiveKeys = new Set();
for (const [method, route, , , , middleware] of rows) {
    const key = method + ' ' + route;
    if (caseInsensitiveKeys.has(key.toLowerCase())) throw new Error('Duplicate API registration: ' + key);
    caseInsensitiveKeys.add(key.toLowerCase());
    policies[key] = middleware;
}
const policyFile = path.join(root, 'backend/lib/apiRoutePolicies.json');
const mode = process.argv[2];
if (mode === '--write-policy' || mode === '--check-policy') {
    if (mode === '--write-policy') {
        const entries = Object.entries(policies).map(([key, value]) => '  ' + JSON.stringify(key) + ': ' + JSON.stringify(value));
        fs.writeFileSync(policyFile, '{\n' + entries.join(',\n') + '\n}\n');
    }
    const { assertPolicyDefinitions } = require('../backend/lib/apiRoutePolicy');
    assertPolicyDefinitions(policies);
    const approved = JSON.parse(fs.readFileSync(policyFile, 'utf8'));
    const changed = [...new Set([...Object.keys(policies), ...Object.keys(approved)])]
        .filter(key => JSON.stringify(policies[key]) !== JSON.stringify(approved[key]));
    if (changed.length) throw new Error('API policy drift: ' + changed.join(', '));
    console.log(`Verified ${rows.length} classified routes across ${mounts.length} API mounts.`);
    process.exit(0);
}
const columns = ['Method', 'Route', 'Source', 'Line', 'Admission source indicator', 'Route middleware'];
const evidenceFile = process.argv[3];
if (evidenceFile === '--runtime-results') {
    if (!process.argv[4]) throw new Error('Supply at least one isolated API result file.');
    const runtimeResults = new Map();
    for (const report of process.argv.slice(4)) {
        const evidenceLine = fs.readFileSync(path.resolve(report), 'utf8').trimEnd().split(/\r?\n/).pop();
        const runtime = JSON.parse(evidenceLine);
        if (runtime.scope !== 'disposable-sqlite' || !runtime.evidence || runtime.scenarios !== Object.keys(runtime.evidence).length) {
            throw new Error('Invalid isolated API evidence');
        }
        for (const [key, evidence] of Object.entries(runtime.evidence)) {
            if (!Object.hasOwn(policies, key) || typeof evidence !== 'string') throw new Error('Invalid runtime evidence for ' + key);
            runtimeResults.set(key, [...(runtimeResults.get(key) || []), evidence]);
        }
    }
    const { publicAdmissions, requiresSessionCsrf } = require('../backend/lib/apiRoutePolicy');
    columns.push('CSRF', 'Resource and tenant scope', 'JSON body size limit', 'Runtime status', 'Observed scenarios', 'Remaining scenario coverage');
    for (const row of rows) {
        const [method, route] = row;
        const key = method + ' ' + route;
        const evidence = runtimeResults.get(key)?.join(' ');
        row[4] = publicAdmissions[key] || 'Authenticated user session';
        const scope = /\/:orgId(?:\/|$)/.test(route) ? 'Active organization membership and organization session. Handler permissions require separate review.'
            : route.startsWith('/api/share/public/') ? 'Share token context' : 'Handler-specific ownership and resource rules require separate review';
        const remaining = [
            'Authorized and invalid-input handler behavior',
            'Applicable roles, resource ownership, account isolation and tenant isolation',
            'Request and response schema, sensitive-data disclosure and rate limits',
            'Conflicting inputs, transaction outcomes and concurrent operations',
        ];
        if (Object.hasOwn(publicAdmissions, key)) remaining[0] = 'Applicable valid and invalid proofs, tokens, signatures or challenge states';
        row.push(requiresSessionCsrf(method, route) ? 'Session-bound token required' : 'Safe read or reviewed session-free write', scope,
            '1 MiB global JSON parser', evidence ? 'PARTIALLY VERIFIED' : 'PENDING', evidence || '',
            'Except for observations recorded in this row, unverified dimensions are ' + remaining.join(' | '));
    }
} else if (evidenceFile) {
    const evidence = fs.readFileSync(path.resolve(evidenceFile), 'utf8');
    const verified = new Set();
    for (const line of evidence.split(/\r?\n/)) {
        if (!line.startsWith('| ')) continue;
        const label = line.split('|')[1];
        for (const [, method, route] of label.matchAll(/\b(GET|POST|PUT|PATCH|DELETE)\s+(\/[\w/:.-]*)/g)) {
            verified.add(method + ' ' + route);
        }
    }
    columns.push('Mapped runtime evidence');
    for (const row of rows) {
        const result = verified.delete(row[0] + ' ' + row[1]);
        row.push(result ? 'Scoped isolated checks passed' : 'No scoped result mapped');
    }
    if (verified.size) throw new Error('Runtime evidence contains unregistered routes: ' + [...verified].join(', '));
}
for (const row of rows) row[5] = row[5].join(' | ');
const quote = field => '"' + String(field).replaceAll('"', '""') + '"';
const csv = [columns, ...rows].map(row => row.map(quote).join(',')).join('\n') + '\n';
const destination = process.argv[2];
if (destination) {
    fs.writeFileSync(path.resolve(destination), csv);
    console.log(JSON.stringify({
        routes: rows.length,
        mounts: mounts.length,
        explicitSession: Object.values(policies).filter(middleware => middleware[0] === 'auth').length,
        sessionFree: Object.values(policies).filter(middleware => middleware[0] !== 'auth').length,
    }));
} else {
    process.stdout.write(csv);
}
