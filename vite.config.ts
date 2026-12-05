import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import fs from 'fs';
import { defineConfig } from 'vite';

/**
 * After build: copy classic offline JS/CSS with stable paths and ensure
 * index.html loads js/app.js as a non-module script so HTML onclick handlers
 * can reach functions on window (Capacitor Android WebView).
 */
function copyClassicOfflineAssets() {
  return {
    name: 'copy-classic-offline-assets',
    closeBundle() {
      const root = path.resolve(__dirname);
      const dist = path.resolve(root, 'dist');

      const pairs: Array<[string, string]> = [
        ['js/app.js', 'js/app.js'],
        ['css/app.css', 'css/app.css'],
      ];

      for (const [srcRel, destRel] of pairs) {
        const src = path.resolve(root, srcRel);
        const dest = path.resolve(dist, destRel);
        if (!fs.existsSync(src)) continue;
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(src, dest);
      }

      const indexPath = path.resolve(dist, 'index.html');
      if (!fs.existsSync(indexPath)) return;

      let html = fs.readFileSync(indexPath, 'utf8');

      // Force a single classic defer script for the app API (global window bindings).
      // Remove prior app.js script tags (module or classic, hashed or not).
      html = html.replace(/<script\b[^>]*\bsrc=["'][^"']*app\.js[^"']*["'][^>]*>\s*<\/script>/gi, '');

      if (!html.includes('src="./js/app.js"')) {
  ¶»§q«^