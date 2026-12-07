const publicKeys = new Set(['VITE_API_BASE_URL', 'VITE_ENABLE_WEB_QUICK_UNLOCK']);

export function validatePublicBuildEnv(env: Record<string, string>) {
  for (const [name, value] of Object.entries(env)) {
    if (!publicKeys.has(name)) throw new Error('An unapproved public Vite variable is configured.');
    if (name === 'VITE_ENABLE_WEB_QUICK_UNLOCK' && value && !['true', 'false', '0', '1'].includes(value)) {
      throw new Error('VITE_ENABLE_WEB_QUICK_UNLOCK must be a boolean.');
    }
    if (name !== 'VITE_API_BASE_URL' || !value) continue;
    if (value === '/api' || value === '/api/') continue;
    try {
      const url = new URL(value);
      const loopback = ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);
      if (!(url.protocol === 'https:' || loopback && url.protocol === 'http:')
        || url.username || url.password || url.search || url.hash
        || !['', '/', '/api', '/api/'].includes(url.pathname)) throw new Error();
    } catch {
      throw new Error('VITE_API_BASE_URL must be a public API base without credentials, queries, or fragments.');
    }
  }
}
