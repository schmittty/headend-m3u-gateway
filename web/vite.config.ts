import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      '/api': 'http://localhost:8888',
      '/streams': 'http://localhost:8888',
      '/playlist.m3u': 'http://localhost:8888',
      '/playlist.m3u8': 'http://localhost:8888',
      '/epg.xml': 'http://localhost:8888',
      '/hdhr': 'http://localhost:8888',
      '/branding': 'http://localhost:8888',
    },
  },
});
