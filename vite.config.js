import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function soundManifestPlugin() {
  return {
    name: 'maze-sound-manifest',
    transformIndexHtml() {
      const soundsDir = path.resolve(__dirname, 'public', 'sounds');
      const files = {};

      if (fs.existsSync(soundsDir)) {
        for (const entry of fs.readdirSync(soundsDir)) {
          if (/\.(mp3|ogg|wav)$/i.test(entry)) {
            const key = path.basename(entry, path.extname(entry)).toLowerCase();
            files[key] = entry;
          }
        }
        const manifestPath = path.join(soundsDir, 'manifest.json');
        if (fs.existsSync(manifestPath)) {
          try {
            const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
            if (parsed && typeof parsed.files === 'object' && parsed.files) {
              Object.assign(files, parsed.files);
            }
          } catch {
            // Ignore malformed optional manifest.json
          }
        }
      }

      return [
        {
          tag: 'script',
          injectTo: 'head',
          children: `window.__MAZE_SOUND_FILES__ = ${JSON.stringify(files)};`,
        },
      ];
    },
  };
}

export default defineConfig({
  base: './',
  plugins: [soundManifestPlugin()],
  build: {
    target: 'es2022',
  },
});
