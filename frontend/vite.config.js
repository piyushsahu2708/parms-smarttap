import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export default defineConfig({
  plugins: [react(), tailwindcss()],

  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },

  server: {
    allowedHosts: [
      'sb-26ga568u8wst.vercel.run',
    ],
  },

  preview: {
    allowedHosts: [
      'sb-26ga568u8wst.vercel.run',
    ],
  },

  build: {
    chunkSizeWarningLimit: 1000,
  },
});