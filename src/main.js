import { FFmpeg } from '@ffmpeg/ffmpeg';
import { fetchFile, toBlobURL } from '@ffmpeg/util';
import { Capacitor } from '@capacitor/core';
import { Filesystem, Directory } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import './style.css';

const $ = id => document.getElementById(id);
const S = { media: [], clips: [], selected: null, active: null, ff: null, busy: false };
const CDN_CORE = 'https://cdn.jsdelivr.net/npm/@ffmpeg/core@0.12.10/dist/esm';

/* ---------- утилиты ---------- */
const fmt = n => {
  const t = Math.round(Math.max(0, Number(n) || 0) * 10);
  const m = Math.floor(t / 600);
  const s = (t % 600) / 10;
  return `${String(m).padStart(2, '0')}:${s.toFixed(1).padStart(4, '0')}`;
};
const status = t => { $('status').textContent = t; };
const mediaOf = id => S.media.find(x => x.id === id);
const activeClip = () => S.clips.find(c => c.id === S.active);
const clipLen = c => (c.end - c.start) / c.speed;
const round1 = n => Math.round(n * 10) / 10;

/* ---------- медиатека ---------- */
function renderMedia() {
  const box = $('media');
  box.innerHTML = '';
  if (!S.media.length) {
    box.innerHTML = '<p class="muted">Добавь видео для начала монтажа.</p>';
    return;
  }
  S.media.forEach(m => {
    const b = document.createElement('button');
    b.className = 'mediaitem' + (m.id === S.selected ? ' sel' : '');
    b.textContent = `${m.error ? '⚠' : '▶'} ${m.name}`;
    b.title = m.error ? 'Формат не поддерживается этим устройством' : m.name;
    b.onclick = () => {
      S.selected = m.id;
      S.active = null;
      showMedia(m, null);
      $('start').value = 0;
      $('end').value = round1(m.duration || 0);
      renderMedia();
      renderTrack();
    };
    box.append(b);
  });
}

/* ---------- предпросмотр ---------- */
function showMedia(m, clip) {
  const v = $('video');
  const apply = () => {
    v.currentTime = clip ? clip.start : 0;
    v.playbackRate = clip ? clip.speed : 1;
    v.muted = !!(clip && clip.mute);
  };
  if (v.dataset.id !== m.id) {
    v.dataset.id = m.id;
    v.addEventListener('loadedmetadata', apply, { once: true });
    v.src = m.url; // URL не отзываем: на него ссылаются клипы и экспорт
  } else {
    apply();
  }
  $('empty').classList.add('hidden');
  $('meta').textContent = m.name;
}

$('video').addEventListener('timeupdate', () => {
  const c = activeClip();
  const v = $('video');
  if (c && v.currentTime >= c.end) {
    v.pause();
    v.currentTime = c.start;
  }
});

/* ---------- таймлайн ---------- */
function renderTrack() {
  const box = $('track');
  box.innerHTML = '';
  $('total').textContent = fmt(S.clips.reduce((a, c) => a + clipLen(c), 0));
  if (!S.clips.length) {
    box.textContent = 'Добавь видео на таймлайн';
    return;
  }
  S.clips.forEach((c, i) => {
    const m = mediaOf(c.media);
    const b = document.createElement('button');
    b.className = 'clip' + (c.id === S.active ? ' selected' : '');
    b.textContent = `${i + 1}. ${m.name} · ${fmt(c.start)}–${fmt(c.end)}${c.speed !== 1 ? ` ×${c.speed}` : ''}${c.mute ? ' 🔇' : ''}`;
    b.onclick = () => select(c);
    box.append(b);
  });
}

function select(c) {
  S.active = c.id;
  S.selected = c.media;
  const m = mediaOf(c.media);
  showMedia(m, c);
  $('start').value = round1(c.start);
  $('end').value = round1(c.end);
  $('speed').value = String(c.speed);
  $('mute').checked = c.mute;
  renderMedia();
  renderTrack();
}

/* ---------- импорт ---------- */
$('files').onchange = e => {
  for (const f of e.target.files) {
    const m = { id: crypto.randomUUID(), file: f, url: URL.createObjectURL(f), name: f.name, duration: 0, error: false };
    S.media.push(m);
    if (f.type.startsWith('video/')) {
      const v = document.createElement('video');
      v.preload = 'metadata';
      v.onloadedmetadata = () => { m.duration = v.duration; v.removeAttribute('src'); v.load(); renderMedia(); };
      v.onerror = () => { m.error = true; status(`Не удалось прочитать «${m.name}»`); renderMedia(); };
      v.src = m.url;
    }
  }
  e.target.value = ''; // позволяет импортировать тот же файл повторно
  renderMedia();
  status('Медиа импортировано');
};

/* ---------- редактирование ---------- */
$('add').onclick = () => {
  const m = mediaOf(S.selected);
  if (!m) return status('Сначала выбери файл в медиатеке');
  if (!m.file.type.startsWith('video/')) return status('На таймлайн пока можно добавлять только видео');
  if (!m.duration) return status(m.error ? 'Этот формат не поддерживается устройством' : 'Длительность ещё загружается — подожди секунду');
  const c = { id: crypto.randomUUID(), media: m.id, start: 0, end: m.duration, speed: 1, mute: false };
  S.clips.push(c);
  select(c);
  status('Клип добавлен');
};

$('apply').onclick = () => {
  const c = activeClip();
  if (!c) return status('Сначала выбери клип на таймлайне');
  const a = +$('start').value, b = +$('end').value, m = mediaOf(c.media);
  if (!(a >= 0) || !(b > a) || b > m.duration + 0.05) return status(`Проверь границы обрезки (длительность файла: ${fmt(m.duration)})`);
  c.start = a;
  c.end = Math.min(b, m.duration);
  c.speed = +$('speed').value;
  c.mute = $('mute').checked;
  showMedia(m, c);
  renderTrack();
  status('Параметры применены');
};

$('split').onclick = () => {
  const c = activeClip();
  if (!c) return status('Выбери клип на таймлайне');
  const t = $('video').currentTime;
  if (!(t > c.start + 0.1 && t < c.end - 0.1)) return status('Поставь ползунок предпросмотра внутрь клипа');
  const second = { ...c, id: crypto.randomUUID(), start: t };
  c.end = t;
  S.clips.splice(S.clips.indexOf(c) + 1, 0, second);
  select(c);
  status('Клип разделён');
};

$('remove').onclick = () => {
  if (!S.active) return status('Сначала выбери клип');
  S.clips = S.clips.filter(c => c.id !== S.active);
  S.active = null;
  renderTrack();
};

$('clear').onclick = () => {
  if (S.clips.length > 1 && !confirm('Удалить все клипы с таймлайна?')) return;
  S.clips = [];
  S.active = null;
  renderTrack();
};

/* ---------- экспорт ---------- */
$('export').onclick = () => {
  if (!S.clips.length) return status('Добавь видео на таймлайн');
  $('msg').textContent = 'Выбери разрешение и нажми «Начать».';
  $('progress').value = 0;
  $('modal').classList.remove('hidden');
};
$('close').onclick = () => { if (!S.busy) $('modal').classList.add('hidden'); };
$('run').onclick = runExport;

async function loadFF() {
  let lastErr;
  for (const base of [`${import.meta.env.BASE_URL}ffmpeg`, CDN_CORE]) {
    const ff = new FFmpeg();
    ff.on('progress', ({ progress }) => { $('progress').value = Math.min(1, Math.max(0, progress || 0)); });
    try {
      await ff.load({
        coreURL: await toBlobURL(`${base}/ffmpeg-core.js`, 'text/javascript'),
        wasmURL: await toBlobURL(`${base}/ffmpeg-core.wasm`, 'application/wasm'),
      });
      return ff;
    } catch (e) {
      lastErr = e;
      try { ff.terminate(); } catch { /* ignore */ }
    }
  }
  throw new Error('не удалось загрузить движок FFmpeg: ' + (lastErr?.message || lastErr));
}

async function hasAudio(ff, input) {
  let log = '';
  const h = ({ message }) => { log += message + '\n'; };
  ff.on('log', h);
  try { await ff.exec(['-hide_banner', '-i', input]); } catch { /* код 1 ожидаем: выходной файл не задан */ }
  ff.off('log', h);
  return /Stream #\d+:\d+.*Audio:/.test(log);
}

async function runExport() {
  if (S.busy) return;
  S.busy = true;
  $('run').disabled = $('close').disabled = $('export').disabled = true;
  const [W, H] = $('res').value.split('x').map(Number);
  const made = [];
  try {
    $('msg').textContent = 'Загружаем движок FFmpeg…';
    if (!S.ff) S.ff = await loadFF();
    const ff = S.ff;
    const parts = [];

    for (let i = 0; i < S.clips.length; i++) {
      const c = S.clips[i], m = mediaOf(c.media);
      const ext = (m.name.split('.').pop() || 'mp4').replace(/[^a-z0-9]/gi, '') || 'mp4';
      const input = `in${i}.${ext}`, output = `part${i}.mp4`;
      $('msg').textContent = `Обработка клипа ${i + 1}/${S.clips.length}`;
      $('progress').value = 0;
      await ff.writeFile(input, await fetchFile(m.file));
      made.push(input);

      const outDur = clipLen(c).toFixed(3);
      const withAudio = !c.mute && await hasAudio(ff, input);
      const args = ['-ss', String(c.start), '-t', String(c.end - c.start), '-i', input];
      if (!withAudio) args.push('-f', 'lavfi', '-t', outDur, '-i', 'anullsrc=r=44100:cl=stereo');
      args.push(
        '-map', '0:v:0', '-map', withAudio ? '0:a:0' : '1:a:0',
        '-vf', `scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2,setsar=1,setpts=PTS/${c.speed},fps=30`,
      );
      if (withAudio && c.speed !== 1) args.push('-af', `atempo=${c.speed}`);
      args.push('-t', outDur, '-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-ar', '44100', '-ac', '2', output);

      const code = await ff.exec(args);
      if (code !== 0) throw new Error(`FFmpeg вернул код ${code} на клипе ${i + 1} (${m.name})`);
      made.push(output);
      parts.push(output);
      await ff.deleteFile(input).catch(() => {});
    }

    $('msg').textContent = 'Сборка итогового файла…';
    await ff.writeFile('list.txt', new TextEncoder().encode(parts.map(p => `file '${p}'`).join('\n')));
    made.push('list.txt', 'out.mp4');
    const code = await ff.exec(['-f', 'concat', '-safe', '0', '-i', 'list.txt', '-c', 'copy', '-movflags', '+faststart', 'out.mp4']);
    if (code !== 0) throw new Error(`не удалось склеить клипы (код ${code})`);

    const data = await ff.readFile('out.mp4');
    $('msg').textContent = 'Сохраняем файл…';
    await deliver(data, `vortex-studio-${Date.now()}.mp4`);
    $('progress').value = 1;
    $('msg').textContent = 'Экспорт завершён';
    status('Экспорт завершён');
  } catch (e) {
    $('msg').textContent = 'Ошибка экспорта: ' + (e?.message || e);
    status('Экспорт не удался — попробуй меньшее разрешение или более короткие клипы');
    if (S.ff) { try { S.ff.terminate(); } catch { /* ignore */ } S.ff = null; } // освобождаем память
  } finally {
    if (S.ff) for (const f of made) await S.ff.deleteFile(f).catch(() => {});
    S.busy = false;
    $('run').disabled = $('close').disabled = $('export').disabled = false;
  }
}

/* ---------- сохранение результата ---------- */
function toBase64(bytes) {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode.apply(null, bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function deliver(data, name) {
  if (Capacitor.isNativePlatform()) {
    // В WebView Android скачивание blob-ссылок не работает: пишем во временную папку и открываем «Поделиться».
    const CHUNK = 3 * 1024 * 1024; // кратно 3 → корректный base64 при склейке
    for (let i = 0; i < data.length; i += CHUNK) {
      const part = { path: name, data: toBase64(data.subarray(i, i + CHUNK)), directory: Directory.Cache };
      if (i === 0) await Filesystem.writeFile(part); else await Filesystem.appendFile(part);
    }
    const { uri } = await Filesystem.getUri({ path: name, directory: Directory.Cache });
    await Share.share({ title: name, files: [uri], dialogTitle: 'Сохранить или отправить видео' });
  } else {
    const url = URL.createObjectURL(new Blob([data], { type: 'video/mp4' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

renderMedia();
renderTrack();
