import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  envDir: '..',
  server: { port: 3000, strictPort: true },
  // host: true also serves other devices on the same network (phone access).
  preview: { port: 3000, strictPort: true, host: true },
  build: { chunkSizeWarningLimit: 900 },
});
