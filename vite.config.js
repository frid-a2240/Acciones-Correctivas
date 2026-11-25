import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// Prefijo de la sub-aplicación en IIS (http://gacenssv03/Acciones-Correctivas/). Debe coincidir con el alias en IIS y con BASE_PATH del web.config.
const PREFIJO_IIS = '/Acciones-Correctivas/';

export default defineConfig(({ command }) => ({
  base: command === 'build' ? PREFIJO_IIS : '/',
  root: 'client',
  plugins: [react()],
  build: { outDir: '../dist', emptyOutDir: true },
  server: {
    port: 5190, // puerto fijo del CAPA (5173/5174 y 5180 los usan otros sistemas)
    strictPort: true,
    host: true,
    proxy: {
      '/api': 'http://localhost:4000',
      '/uploads': 'http://localhost:4000',
      '/firmas': 'http://localhost:4000',
    },
  },
}));
