import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import path from 'path';

export default defineConfig({
  plugins: [react()],
  root: '.',
  resolve: {
    alias: {
      '@ui': path.resolve(__dirname, 'src/ui'),
    },
  },
  server: {
    port: 5174,
    allowedHosts: ['.trycloudflare.com', 'dashboard.ahaautomotive.in'],
    proxy: {
      '/api': {
        target: 'http://localhost:3200',
        changeOrigin: true,
      },
    },
  },
  build: {
    outDir: 'dist/ui',
  },
});
