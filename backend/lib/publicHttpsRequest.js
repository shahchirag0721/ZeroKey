const dns = require('node:dns');
const https = require('node:https');
const { BlockList, isIP } = require('node:net');

const RESERVED = new BlockList();
for (const [address, prefix] of [
    ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8],
    ['169.254.0.0', 16], ['172.16.0.0', 12], ['192.0.0.0', 24], ['192.0.2.0', 24],
    ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
    ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
]) {
    RESERVED.addSubnet(address, prefix, 'ipv4');
}
for (const [address, prefix] of [['2001::', 23], ['2001:db8::', 32], ['2002::', 16], ['3fff::', 20]]) {
    RESERVED.addSubnet(address, prefix, 'ipv6');
}
const GLOBAL_IPV6 = new BlockList();
GLOBAL_IPV6.addSubnet('2000::', 3, 'ipv6');

function isPublicAddress(address) {
    const family = isIP(address);
    if (family === 4) return !RESERVED.check(address, 'ipv4');
    return family === 6 && GLOBAL_IPV6.check(address, 'ipv6') && !RESERVED.check(address, 'ipv6');
}

function isLocalOrPrivateHost(hostname) {
    const host = String(hostname || '').toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
    if (isIP(host)) return !isPublicAddress(host);
    return !host.includes('.') || /\.(localhost|local|internal|home\.arpa)$/.test(host);
}

function parsePublicHttpsUrl(value) {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || isLocalOrPrivateHost(url.hostname)) {
        throw new Error('Outbound endpoint must be a public HTTPS URL without credentials.');
    }
    return url;
}

function lookupPublicAddresses(hostname, options, callback) {
    dns.lookup(hostname, { all: true }, (error, addresses) => {
        if (error || !addresses.length || addresses.some(({ address }) => !isPublicAddress(address))) {
            callback(new Error('Outbound endpoint did not resolve exclusively to public addresses.'));
            return;
        }
        if (options.all) callback(null, addresses);
        else callback(null, addresses[0].address, addresses[0].family);
    });
}

const MAX_BODY_BYTES = 2 * 1024 * 1024;

async function requestPublicHttps(value, { method = 'GET', headers = {}, body, signal = AbortSignal.timeout(5000) } = {}) {
    const url = parsePublicHttpsUrl(value);
    const requestHeaders = Object.fromEntries(new Headers(headers));
    for (const name of ['host', 'connection', 'content-length', 'transfer-encoding', 'upgrade', 'proxy-authorization']) {
        delete requestHeaders[name];
    }

    return new Promise((resolve, reject) => {
        const request = https.request(url, {
            method,
            headers: requestHeaders,
            agent: false,
            lookup: lookupPublicAddresses,
            rejectUnauthorized: true,
            signal,
        }, (incoming) => {
            const { statusCode, statusMessage } = incoming;
            if (!statusCode || (statusCode >= 300 && statusCode < 400)) {
                incoming.destroy();
                reject(new Error('Outbound endpoint redirected or returned an invalid response.'));
                return;
            }
            let length = 0;
            const chunks = [];
            incoming.on('data', (chunk) => {
                length += chunk.length;
                if (length > MAX_BODY_BYTES) {
                    incoming.destroy(new Error('Outbound response exceeds the size limit.'));
                    return;
                }
                chunks.push(chunk);
            });
            incoming.once('error', reject);
            incoming.once('end', () => {
                const bytes = Buffer.concat(chunks);
                resolve({
                    ok: statusCode >= 200 && statusCode < 300,
                    status: statusCode,
                    statusText: statusMessage || '',
                    text: async () => bytes.toString('utf8'),
                    json: async () => JSON.parse(bytes.toString('utf8')),
                });
            });
        });
        request.once('error', reject);
        request.end(body);
    });
}

module.exports = { isPublicAddress, isLocalOrPrivateHost, parsePublicHttpsUrl, requestPublicHttps };
