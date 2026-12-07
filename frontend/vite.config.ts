import path from 'node:path';
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv, type Plugin } from 'vite';
import { validatePublicBuildEnv } from './publicBuildEnv.ts';
import { inspectAttr } from 'kimi-plugin-inspect-react';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const { isHashedAsset } = createRequire(import.meta.url)('./scripts/retain-release-assets.cjs') as {
  isHashedAsset: (name: string) => boolean;
};
const workerCsp = "default-src 'none'; script-src 'self' 'wasm-unsafe-eval'; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'";

function offlineRecoveryKitReader(): Plugin {
  const fileName = 'recovery-kit-reader.html';
  const buildReader = () => import('./scripts/build-recovery-kit-reader.mjs').then(module => module.buildRecoveryKitReader());
  return {
    name: 'zerokey-offline-recovery-kit-reader',
    configureServer(server) {
      server.middlewares.use(`/${fileName}`, (_req, res, next) => {
        void buildReader().then(html => {
          res.setHeader('Content-Type', 'text/html; charset=utf-8');
          res.setHeader('Content-Disposition', `attachment; filename="${fileName}"`);
          res.setHeader('Cache-Control', 'no-store');
          res.end(html);
        }, next);
      });
    },
    async generateBundle() {
      this.emitFile({ type: 'asset', fileName, source: await buildReader() });
    },
  };
}

function serveReleaseAssets(): Plugin {
  return {
    name: 'zerokey-preview-assets',
    configurePreviewServer(server) {
      const directory = path.resolve(server.config.root, server.config.build.outDir, 'assets');
      const files = new Set(readdirSync(directory, { withFileTypes: true })
        .filter(entry => entry.isFile()).map(entry => entry.name));
      const wasmWorkers = new Set([...files].filter(name => /^vaultReadbackWorker-[\w-]{8}\.js$/.test(name)
        || (/^argon2Worker-[\w-]{8}\.js$/.test(name)
          && /openPgpArgon2id-[\w-]{8}\.js/.test(readFileSync(path.join(directory, name), 'utf8')))));
      server.middlewares.use((req, res, next) => {
        const pathname = req.url?.split('?', 1)[0] ?? '';
        if (pathname === '/recovery-kit-reader.html') {
          res.setHeader('Content-Disposition', 'attachment; filename="recovery-kit-reader.html"');
          res.setHeader('Cache-Control', 'no-store');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return next();
        }
        if (!pathname.startsWith('/assets/')) return next();
        const name = pathname.slice('/assets/'.length);
        if (files.has(name)) {
          if (wasmWorkers.has(name)) res.setHeader('Content-Security-Policy', workerCsp);
          if (isHashedAsset(name)) res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          if (name.endsWith('.js')) res.setHeader('Content-Type', 'text/javascript; charset=utf-8');
          if (name.endsWith('.wasm')) res.setHeader('Content-Type', 'application/wasm');
          res.setHeader('X-Content-Type-Options', 'nosniff');
          return next();
        }

        // The SPA fallback must never answer a missing module request with index.html.
        res.statusCode = 404;
        res.setHeader('Content-Type', 'text/plain; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.end('Asset not found.');
      });
    },
  };
}

// https://vite.dev/config/
export default defineConfig(({ command, isPreview, mode }) => {
  validatePublicBuildEnv(loadEnv(mode, __dirname, 'VITE_'));
  return {
    base: '/',
    plugins: [inspectAttr(), react(), serveReleaseAssets(), offlineRecoveryKitReader()],
    worker: { format: 'es' },
    define: {
      __ZEROKEY_RUST_VAULT_READBACK__:
        command === 'build' && process.env.ZEROKEY_RUST_VAULT_READBACK === 'candidate',
      __ZEROKEY_DOCS_PREVIEW__:
        command === 'serve' && isPreview === false && process.env.ZEROKEY_DOCS_PREVIEW === 'true',
    },
    build: {
      sourcemap: false,
      // zxcvbn ships a large dictionary payload. It is lazy-loaded by the
      // master-password policy flow, so keep the warning budget aligned to that
      // intentional on-demand security check instead of the app bootstrap chunk.
      chunkSizeWarningLimit: 900,
    },
    server: {
      host: '127.0.0.1',
      port: 5173,
      strictPort: true,
      fs: { allow: [__dirname, path.resolve(__dirname, '../backend/lib/vaultProfileContract.mjs'),
        path.resolve(__dirname, '../crypto/policy/generated-v1.mjs'),
        path.resolve(__dirname, '../backend/org/v3/organizationEnvelopePolicy.mjs'),
        path.resolve(__dirname, '../backend/org/v3/organizationSignatureContract.mjs')] },
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:5000',
          changeOrigin: true,
        },
      },
    },
    resolve: {
      preserveSymlinks: true,
      alias: {
        '@': path.resolve(__dirname, './src'),
      },
    },
  };
});
