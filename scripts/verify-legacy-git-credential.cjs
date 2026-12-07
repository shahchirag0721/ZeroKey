const { execFileSync } = require('node:child_process');
const { readFileSync } = require('node:fs');
const { resolve } = require('node:path');
const { parseEnv } = require('node:util');
const {
    legacySecretAliases,
    production,
    readLegacySecretValues,
    secretValue,
    splitSecretList,
} = require('../backend/lib/secretSecurity');

const root = resolve(__dirname, '..');
const auditedBlob = '32210c83c1984d0e8f7368180bde81f1217827f1:docs/security/zerokey_security_audit.md';
const roles = ['JWT_SECRET', 'EMAIL_LOOKUP_PEPPER', 'EMAIL_ENCRYPTION_KEY'];
const auditedAssignmentStartLine = 34;
const minimumRuntimeLength = 16;

function compareLegacyCredential(audit, environment) {
    const assignments = roles.map(role => {
        const hits = [...audit.matchAll(new RegExp('^' + role + '=([^\\s]+)\\r?$', 'gm'))];
        if (hits.length !== 1) throw new Error('Unexpected historical credential evidence');
        return hits[0][1];
    });
    if (new Set(assignments).size !== 1 || !assignments[0]) {
        throw new Error('Historical credential assignments do not agree');
    }
    const historicalValue = assignments[0];
    const jwt = secretValue('JWT_SECRET', environment);
    const canUseDevelopmentFallback = !production(environment) && jwt.length >= minimumRuntimeLength;

    return roles.map(role => {
        const primary = secretValue(role, environment);
        const legacyAliasConfigured = legacySecretAliases(role)
            .some(alias => splitSecretList(environment[alias]).includes(historicalValue));
        const usesEmailFallback = role !== 'JWT_SECRET' && primary.length < minimumRuntimeLength
            && canUseDevelopmentFallback;
        return {
            role,
            effectiveConfigured: primary.length >= minimumRuntimeLength || usesEmailFallback,
            primaryMatches: primary === historicalValue,
            legacyAliasConfigured,
            eligibleEmailLegacyAliasMatches: role !== 'JWT_SECRET'
                && readLegacySecretValues(role, environment).includes(historicalValue),
            emailFallbackMatches: usesEmailFallback && jwt === historicalValue,
        };
    });
}

if (require.main === module) {
    try {
        const environmentFile = process.argv[2] || resolve(root, 'backend', '.env');
        const environment = { ...parseEnv(readFileSync(environmentFile, 'utf8')), ...process.env };
        const audit = execFileSync('git', ['--no-replace-objects', 'show', auditedBlob], {
            cwd: root,
            encoding: 'utf8',
            stdio: ['ignore', 'pipe', 'pipe'],
            windowsHide: true,
        });
        // The pinned audit also contains a separate remediation example.
        const startIndex = auditedAssignmentStartLine - 1;
        const assignments = audit.split(/\r?\n/).slice(startIndex, startIndex + roles.length).join('\n');
        const rolesChecked = compareLegacyCredential(assignments, environment);
        console.log(JSON.stringify({ rolesChecked }, null, 2));
        if (rolesChecked.some(role => role.primaryMatches || role.legacyAliasConfigured)) {
            process.exitCode = 1;
        } else if (rolesChecked.some(role => !role.effectiveConfigured)) {
            process.exitCode = 2;
        }
    } catch {
        console.error('The read-only comparison could not finish. Check access to the approved runtime environment file and the audited Git baseline.');
        process.exitCode = 2;
    }
}

module.exports = { compareLegacyCredential };
