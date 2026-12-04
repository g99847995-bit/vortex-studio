// Копирует ядро FFmpeg.wasm в public/ffmpeg, чтобы приложение (и APK) работало офлайн.
import { cpSync, mkdirSync, existsSync } from 'node:fs';

const src = 'node_modules/@ffmpeg/core/dist/esm';
if (!existsSync(src)) {
  console.warn('[copy-ffmpeg] @ffmpeg/core не найден — будет использован CDN.');
  process.exit(0);
}
mkdirSync('public/ffmpeg', { recursive: true });
for (const f of ['ffmpeg-core.js', 'ffmpeg-core.wasm']) cpSync(`${src}/${f}`, `public/ffmpeg/${f}`);
console.log('[copy-ffmpeg] ядро FFmpeg скопировано в public/ffmpeg');
