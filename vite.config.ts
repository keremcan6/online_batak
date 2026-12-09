import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist/public', emptyOutDir: true },
  server: {
    host: true,
    proxy: { '/socket.io': { target: 'http://localhost:3001', ws: true } },
  },
});
