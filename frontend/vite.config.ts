import path from 'node:path';
import { fileURLToPath } from 'node:url';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { inspectAttr } from 'kimi-plugin-inspect-react';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

// https://vite.dev/config/
export default defineConfig({
  base: './',
  plugins: [inspectAttr(), react()],
  build: {
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return

          if (
            id.includes('/react/') ||
            id.includes('/react-dom/') ||
            id.includes('/react-router-dom/')
          ) {
            return 'react-vendor'
          }

          if (
            id.includes('/@react-three/') ||
            id.includes('/three/') ||
            id.includes('/gsap/')
          ) {
            return 'scene-vendor'
          }

          if (
            id.includes('/jspdf/') ||
            id.includes('/fflate/')
          ) {
            return 'pdf-vendor'
          }

          if (
            id.includes('/html2canvas/') ||
            id.includes('/canvg/')
          ) {
            return 'capture-vendor'
          }

          if (
            id.includes('/recharts/')
          ) {
            return 'charts-vendor'
          }

          if (
            id.includes('/@radix-ui/') ||
            id.includes('/lucide-react/') ||
            id.includes('/sonner/') ||
            id.includes('/cmdk/') ||
            id.includes('/vaul/')
          ) {
            return 'ui-vendor'
          }

          if (
            id.includes('/react-hook-form/') ||
            id.includes('/@hookform/') ||
            id.includes('/zod/')
          ) {
            return 'forms-vendor'
          }
        },
      },
    },
  },
  server: {
    host: '0.0.0.0',
    port: 5173,
    strictPort: true,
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
});
