import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { imageGalleryPlugin } from './vite-plugins/imageGalleryPlugin';

// Uses relative base ('./') so the built site works seamlessly on:
//   - https://<username>.github.io/<repo-name>/
//   - https://<username>.github.io/
//   - custom domains
// Override with VITE_BASE_PATH if you ever need an explicit subpath.
export default defineConfig({
  base: process.env.VITE_BASE_PATH || './',
  plugins: [react(), imageGalleryPlugin('images')],
  build: {
    outDir: 'dist',
    // Never base64-inline assets; keep image files completely untouched.
    assetsInlineLimit: 0,
    sourcemap: false,
  },
});
