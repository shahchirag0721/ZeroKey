const { parseArgs } = require('node:util');
const { generateSecret } = require('../lib/secretSecurity');
const { createPrivateDirectory, writeExclusiveSecretFile } = require('../lib/privateSecretFiles');

const {
    REQUIRED_PRODUCTION_SECRETS,
    LEGACY_SECRET_KEYS,
    REQUIRED_PRODUCTION_MODES,
    REQUIRED_PRODUCTION_BOOLEAN_FLAGS,
} = require('../lib/productionSecurityConfig');

function buildEnvLines() {
    const lines = [
        '# Generated ZeroKey production secret skeleton',
        '# Copy these values into your secret manager. Do not commit real values.',
        `# Generated at ${new Date().toISOString()}`,
        '',
        'NODE_ENV=production',
        'APP_ORIGINS=https://app.zerokey.com',
        'DATABASE_URL=postgresql://USER:PASSWORD@HOST:5432/zerokey',
        '',
        '# Required high-entropy secrets',
        'AUTH_VERIFIER_PEPPER_VERSION=v1',
        'EMAIL_ENCRYPTION_KEY_VERSION=v1',
        'DATA_AT_REST_KEY_VERSION=v1',
    ];

    for (const key of REQUIRED_PRODUCTION_SECRETS) {
        lines.push(`${key}=${generateSecret()}`);
    }

    lines.push('', '# Required production enforcement modes');
    for (const [key, value] of Object.entries(REQUIRED_PRODUCTION_MODES)) {
        lines.push(`${key}=${value}`);
    }

    lines.push('', '# Required organization v3 enforcement flags');
    for (const key of REQUIRED_PRODUCTION_BOOLEAN_FLAGS) {
        lines.push(`${key}=true`);
    }

    lines.push(
        '',
        '# Keep legacy rotation values empty unless you are actively rotating from a previous real secret.',
    );
    for (const key of LEGACY_SECRET_KEYS) {
        lines.push(`${key}=`);
    }

    return lines;
}

try {
    const { values } = parseArgs({ options: { 'out-dir': { type: 'string' } } });
    if (!values['out-dir']) throw new Error();
    const directory = createPrivateDirectory(values['out-dir']);
    writeExclusiveSecretFile(directory, '.env.generated', buildEnvLines().join('\n') + '\n');
    console.log('Generated secret configuration in the specified private directory.');
} catch {
    console.error('Secret generation stopped. Provide --out-dir and a new private directory.');
    process.exitCode = 1;
}
