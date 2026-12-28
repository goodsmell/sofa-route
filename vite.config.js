import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';

const page = (path) => fileURLToPath(new URL(path, import.meta.url));

export default defineConfig({
  root: 'web',
  base: '/sofa-route/',
  publicDir: '../public',
  plugins: [react()],
  build: {
    outDir: '../dist',
    emptyOutDir: true,
    // 실제로 쓰는 앱과, 가짜 손님으로 눌러 보는 체험 화면
    rollupOptions: { input: { main: page('web/index.html'), demo: page('web/demo/index.html') } },
  },
});
