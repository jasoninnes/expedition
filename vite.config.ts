import { defineConfig } from 'vite';
import { CONFIG } from './src/config';

const escapeHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export default defineConfig({
  // relative asset paths, so the built game works from any folder (a sub-path on your site, itch.io, etc.)
  base: './',
  plugins: [
    // the game's name (src/config.ts) in the page itself, so the tab and the title screen show it from the very first frame
    { name: 'game-name', transformIndexHtml: (html) => html.replaceAll('%GAME_NAME%', escapeHtml(CONFIG.gameName)) },
  ],
});
