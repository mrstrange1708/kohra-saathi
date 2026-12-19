import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { VitePWA } from 'vite-plugin-pwa';

export default defineConfig({
  plugins: [react(), VitePWA({
    registerType: 'autoUpdate',
    strategies: 'injectManifest', srcDir: 'src', filename: 'sw.ts',
    manifest: { name: 'कोहरा साथी · Kohra Saathi', short_name: 'कोहरा साथी', description: 'Fog co-driver for truck drivers', theme_color: '#0b0f14', background_color: '#0b0f14',
      display: 'standalone', orientation: 'portrait', start_url: '/', icons: [{ src: '/icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        { src: '/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any maskable' }, { src: '/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any maskable' }] },
    injectManifest: { globPatterns: ['**/*.{js,css,html,svg,png,webmanifest}'] },
  })],
});
