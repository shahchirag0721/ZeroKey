const WEBSITE_LIST_PREFIX = '__zerokey_login_websites_v1__:';
export const MAX_VAULT_WEBSITES = 12;

/** Single URLs retain their existing format. Multiple URLs use the same encrypted field. */
export function encodeVaultWebsites(websites: string[]): string {
  if (websites.length < 2) return websites[0] ?? '';
  return WEBSITE_LIST_PREFIX + JSON.stringify(websites);
}

export function decodeVaultWebsites(value: string): string[] {
  if (!value) return [];
  if (value.startsWith(WEBSITE_LIST_PREFIX)) {
    const websites: unknown = JSON.parse(value.slice(WEBSITE_LIST_PREFIX.length));
    if (!Array.isArray(websites) || !websites.every(website => typeof website === 'string')) {
      throw new Error('Invalid vault website list.');
    }
    return websites;
  }
  return [value];
}

/** Parse a web address for safe launch and for the local site icon. */
export function getVaultWebsiteUrl(value: string): string {
  const input = value.trim();
  if (!input) return '';
  const webScheme = /^https?:\/\//i.test(input);
  const bareHostPort = /^(?:localhost|[^\s:/?#]+\.[^\s:/?#]+):\d+(?:[/?#]|$)/i.test(input);
  if (!webScheme && /^[a-z][a-z0-9+.-]*:/i.test(input) && !bareHostPort) return '';
  const candidate = webScheme ? input : `https://${input.replace(/^\/\//, '')}`;
  try {
    const url = new URL(candidate);
    if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) return '';
    return url.href;
  } catch {
    return '';
  }
}

export function primaryVaultWebsite(websites: string[]): string {
  return websites.map(getVaultWebsiteUrl).find(Boolean) ?? '';
}

/** Only send a public hostname to the icon service, never a saved path or query. */
export function vaultWebsiteIconUrl(website: string): string {
  const url = getVaultWebsiteUrl(website);
  if (!url) return '';
  const host = new URL(url).hostname.replace(/\.$/, '');
  if (!/^(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z][a-z0-9-]*$/i.test(host)) return '';
  if (/(?:^|\.)(?:localhost|local|internal|lan|home|test|invalid|example|onion)$/.test(host)
      || host.endsWith('.home.arpa') || /(?:^|\.)example\.(?:com|net|org)$/.test(host)) return '';
  return `https://icons.bitwarden.net/${host}/icon.png`;
}
