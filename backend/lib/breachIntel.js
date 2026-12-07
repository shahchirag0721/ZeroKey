const { readLimitedResponseText, discardResponseBody } = require('./responseBodyLimit');

const HIBP_BASE_URL = 'https://haveibeenpwned.com/api/v3';
const HIBP_TIMEOUT_MS = 12_000;
const HIBP_RESPONSE_LIMIT = 2 * 1024 * 1024;

const PUBLIC_BREACH_ARCHIVE = [
    {
        id: 'linkedin-2012',
        name: 'LinkedIn 2012',
        date: 'May 2012',
        affected: '164M accounts',
        description: 'Email addresses and passwords leaked',
        dataTypes: ['Email', 'Passwords', 'Usernames'],
    },
    {
        id: 'dropbox-2012',
        name: 'Dropbox 2012',
        date: 'July 2012',
        affected: '68M accounts',
        description: 'Email addresses and hashed passwords leaked',
        dataTypes: ['Email', 'Passwords'],
    },
    {
        id: 'adobe-2013',
        name: 'Adobe 2013',
        date: 'October 2013',
        affected: '153M accounts',
        description: 'Emails, encrypted passwords, and password hints exposed',
        dataTypes: ['Email', 'Passwords', 'Hints'],
    },
    {
        id: 'canva-2019',
        name: 'Canva 2019',
        date: 'May 2019',
        affected: '139M accounts',
        description: 'Email addresses, names, and password hashes leaked',
        dataTypes: ['Email', 'Names', 'Passwords'],
    },
];

function deriveSeverity(leakedData = []) {
    const normalized = leakedData.map((entry) => String(entry).toLowerCase());
    if (normalized.some((entry) => entry.includes('password'))) {
        return 'high';
    }
    if (normalized.some((entry) => entry.includes('phone') || entry.includes('address') || entry.includes('location'))) {
        return 'medium';
    }
    return 'low';
}

function deriveAction(leakedData = []) {
    const normalized = leakedData.map((entry) => String(entry).toLowerCase());
    if (normalized.some((entry) => entry.includes('password'))) {
        return 'change_password';
    }
    return 'monitor';
}

async function scanWithHibp(email) {
    const apiKey = (process.env.HIBP_API_KEY || '').trim();
    if (!apiKey || typeof fetch !== 'function') {
        return null;
    }

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), HIBP_TIMEOUT_MS);
    try {
        const url = `${HIBP_BASE_URL}/breachedaccount/${encodeURIComponent(email)}?truncateResponse=false`;
        const response = await fetch(url, {
            headers: {
                'hibp-api-key': apiKey,
                'user-agent': 'ZeroKey-BreachMonitor/1.0',
            },
            redirect: 'error',
            signal: controller.signal,
        });

        if (response.status === 404) {
            await discardResponseBody(response);
            return { provider: 'hibp', incidents: [] };
        }

        if (!response.ok) {
            await discardResponseBody(response);
            throw new Error(`HIBP scan failed (${response.status})`);
        }

        const payload = JSON.parse(await readLimitedResponseText(response, HIBP_RESPONSE_LIMIT));
        if (!Array.isArray(payload)
            || payload.some((entry) => !entry || typeof (entry.Title || entry.Name) !== 'string')) {
            throw new Error('HIBP returned an invalid breach response.');
        }

        const incidents = payload.map((entry) => {
            const leakedData = Array.isArray(entry.DataClasses)
                ? entry.DataClasses.slice(0, 12)
                : ['Email'];
            return {
                sourceName: entry.Title || entry.Name || 'Unknown Breach',
                sourceDomain: entry.Domain || null,
                sourceDate: entry.BreachDate || null,
                severity: deriveSeverity(leakedData),
                leakedData,
                action: deriveAction(leakedData),
            };
        });

        return { provider: 'hibp', incidents };
    } finally {
        clearTimeout(timeout);
    }
}

async function scanEmailForBreaches(email) {
    try {
        const result = await scanWithHibp(email);
        if (result) return result;
    } catch {
        // Keep prior findings and timestamps when the provider is unavailable.
    }
    return { provider: 'unavailable', incidents: [] };
}

function getPublicBreachArchive() {
    return PUBLIC_BREACH_ARCHIVE;
}

module.exports = {
    getPublicBreachArchive,
    scanEmailForBreaches,
};
