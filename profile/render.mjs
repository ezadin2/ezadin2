// Draws every card twice (light + dark) into profile/cards/ and writes README.md.
// Run: node profile/render.mjs
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import subsetFont from 'subset-font';
import * as SI from 'simple-icons';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const CARDS = path.join(here, 'cards');
const cfg = JSON.parse(await fs.readFile(path.join(here, 'config.json'), 'utf8'));

let data = null;
try {
  data = JSON.parse(await fs.readFile(path.join(here, 'data', 'github.json'), 'utf8'));
} catch {
  console.log('No fetched data found. Using sample data (cards will say "Sample data").');
}
const SAMPLE = !data;

// ------------------------------------------------------------------ theme
const THEMES = {
  light: { bg: '#FBF3EC', bd: '#EAD3CC', tx: '#1E0B0C', t2: '#7A5E5A', stops: ['#F1E2DD', '#F7C6BF', '#F08A80', '#E1141A', '#9A0B10'] },
  dark: { bg: '#140A0B', bd: '#2E1A1C', tx: '#FBF3EC', t2: '#A98F8B', stops: ['#24100F', '#5A0D12', '#9A1218', '#E1141A', '#FF5A5E'] }
};

const hex2rgb = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
const rgb2hex = (r) => '#' + r.map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
function shades7(stops) {
  const out = [];
  for (let i = 0; i < 7; i++) {
    const pos = (i * 4) / 6;
    const a = Math.floor(pos), b = Math.min(4, a + 1), f = pos - a;
    const ca = hex2rgb(stops[a]), cb = hex2rgb(stops[b]);
    out.push(rgb2hex(ca.map((v, k) => v + (cb[k] - v) * f)));
  }
  return out;
}

// ------------------------------------------------------------------ helpers
const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const f1 = (n) => Math.round(n * 100) / 100;

function mulberry32(a) {
  return () => {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const seedOf = (s) => parseInt(crypto.createHash('sha1').update(s).digest('hex').slice(0, 8), 16);

function wrap(s, max) {
  const lines = [];
  let cur = '';
  for (const w of s.split(' ')) {
    if ((cur + ' ' + w).trim().length > max) { lines.push(cur); cur = w; }
    else cur = (cur + ' ' + w).trim();
  }
  if (cur) lines.push(cur);
  return lines;
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const fmtDate = (iso) => {
  const [y, m, d] = iso.split('-').map(Number);
  return `${MONTHS[m - 1]} ${d}, ${y}`;
};
const fmtNum = (n) => n.toLocaleString('en-US');

// fonts (read once, subset per card)
const fontDir = path.join(ROOT, 'node_modules/@fontsource/jetbrains-mono/files');
const FONT = {
  400: await fs.readFile(path.join(fontDir, 'jetbrains-mono-latin-400-normal.woff2')),
  700: await fs.readFile(path.join(fontDir, 'jetbrains-mono-latin-700-normal.woff2'))
};
const fontCache = new Map();
async function subsetB64(weight, chars) {
  const key = weight + ':' + chars;
  if (!fontCache.has(key)) {
    const buf = await subsetFont(FONT[weight], chars, { targetFormat: 'woff2' });
    fontCache.set(key, Buffer.from(buf).toString('base64'));
  }
  return fontCache.get(key);
}

// icons
const ICONS_BY_TITLE = new Map(
  Object.values(SI).filter((v) => v && v.title && v.path).map((v) => [v.title.toLowerCase(), v])
);
const LINE_ICONS = {
  linkedin: 'M4 4h16v16H4z M8 10.5V17 M8 7.2v.2 M12 17v-6.5 M12 13c0-2.6 5-3 5 0v4',
  generic: 'M4 4h16v16H4z M8 9h8 M8 12.5h8 M8 16h5'
};
function iconFor(nameOrKey) {
  if (SI[nameOrKey]) return { path: SI[nameOrKey].path, color: SI[nameOrKey].hex };
  const byTitle = ICONS_BY_TITLE.get(String(nameOrKey).toLowerCase());
  if (byTitle) return { path: byTitle.path, color: byTitle.hex };
  const line = LINE_ICONS[String(nameOrKey).toLowerCase()] || LINE_ICONS.generic;
  return { line };
}

// ------------------------------------------------------------------ Card builder
const KEYFRAMES = `
@keyframes fade{0%{opacity:0}4%{opacity:1}86%{opacity:1}93%,100%{opacity:0}}
@keyframes pop{0%{opacity:0;transform:scale(.2)}3%{opacity:1;transform:scale(1.18)}6%{transform:scale(1)}86%{opacity:1;transform:scale(1)}93%,100%{opacity:0;transform:scale(.2)}}
@keyframes drop{0%{opacity:0;transform:translateY(-24px)}5%{opacity:1;transform:translateY(0)}86%{opacity:1;transform:translateY(0)}93%,100%{opacity:0;transform:translateY(-24px)}}
@keyframes flip{0%{opacity:0;transform:scaleX(0)}5%{opacity:1;transform:scaleX(1)}86%{opacity:1;transform:scaleX(1)}93%,100%{opacity:0;transform:scaleX(0)}}
@keyframes draw{0%{transform:scaleY(0)}16%{transform:scaleY(1)}86%{transform:scaleY(1);opacity:1}93%,100%{transform:scaleY(1);opacity:0}}
@keyframes sweep{0%,14%{transform:translateX(-200px);opacity:0}16%{opacity:1}34%{transform:translateX(900px);opacity:1}36%,100%{transform:translateX(900px);opacity:0}}`;

class Card {
  constructor(name, w, h, themeName, { period = 12, sample = false, label = '' } = {}) {
    this.name = name; this.w = w; this.h = h; this.themeName = themeName;
    this.T = THEMES[themeName]; this.sh = shades7(this.T.stops);
    this.period = period; this.sample = sample; this.label = label;
    this.body = []; this.chars = new Set(' 0123456789.,-:/()'); this.delays = new Set([0]);
    this.defs = [];
  }
  d(t) { const k = Math.max(0, Math.round(t * 20)); this.delays.add(k); return 'd' + k; }
  cls(base, anim, delay) { return [base, anim, anim ? this.d(delay || 0) : ''].filter(Boolean).join(' '); }
  add(s) { this.body.push(s); }
  rect(x, y, w, h, { c = '', rx = 0, anim = '', delay = 0, extra = '' } = {}) {
    this.add(`<rect x="${f1(x)}" y="${f1(y)}" width="${f1(w)}" height="${f1(h)}"${rx ? ` rx="${rx}"` : ''} class="${this.cls(c, anim, delay)}"${extra ? ' ' + extra : ''}/>`);
  }
  text(x, y, str, { size = 16, c = 'tx', weight = 400, anchor = 'start', anim = '', delay = 0 } = {}) {
    for (const ch of String(str)) this.chars.add(ch);
    this.add(`<text x="${f1(x)}" y="${f1(y)}" font-size="${size}"${weight === 700 ? ' font-weight="700"' : ''}${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''} class="${this.cls(c, anim, delay)}">${esc(str)}</text>`);
  }
  icon(key, x, y, size, { c = 'ac', color = '', anim = '', delay = 0 } = {}) {
    const ic = iconFor(key); const k = size / 24;
    const cl = this.cls('', anim, delay).trim();
    const transform = `translate(${f1(x)} ${f1(y)}) scale(${f1(k)})`;
    if (ic.path) {
      const hasColor = /^([0-9a-f]{6})$/i.test(color);
      const fill = hasColor ? ` fill="#${color}"` : '';
      const iconClass = hasColor ? '' : c;
      this.add(`<g transform="${transform}"><path d="${ic.path}"${fill} class="${iconClass}${cl ? ' ' + cl : ''}"/></g>`);
    }
    else {
      const stroke = c === 'tx' ? ` style="stroke:${this.T.tx}"` : '';
      this.add(`<g transform="${transform}"><path d="${ic.line}" class="ln${cl ? ' ' + cl : ''}" fill="none"${stroke}/></g>`);
    }
  }
  frame() {
    return `<rect x=".75" y=".75" width="${this.w - 1.5}" height="${this.h - 1.5}" rx="16" class="bg bd"/>`;
  }
  async toSVG() {
    const T = this.T, sh = this.sh;
    if (this.sample) {
      for (const ch of 'Sample data') this.chars.add(ch);
      this.add(`<text x="${this.w - 24}" y="34" font-size="13" text-anchor="end" class="t2">Sample data</text>`);
    }
    const chars = [...this.chars].join('');
    const [b400, b700] = await Promise.all([subsetB64(400, chars), subsetB64(700, chars)]);
    const ac = this.themeName === 'dark' ? T.stops[4] : T.stops[3];
    const delayCss = [...this.delays].sort((a, b) => a - b).map((k) => `.d${k}{animation-delay:${k / 20}s}`).join('');
    const css = `
@font-face{font-family:JB;font-weight:400;src:url(data:font/woff2;base64,${b400}) format("woff2")}
@font-face{font-family:JB;font-weight:700;src:url(data:font/woff2;base64,${b700}) format("woff2")}
text{font-family:JB,"JetBrains Mono",ui-monospace,Menlo,Consolas,monospace}
.bg{fill:${T.bg}}.bd{stroke:${T.bd};stroke-width:1.5}.tx{fill:${T.tx}}.t2{fill:${T.t2}}.ac{fill:${ac}}
.ln{stroke:${ac};stroke-width:1.8;stroke-linecap:round;stroke-linejoin:round}
.tile{fill:${sh[0]};stroke:${T.bd};stroke-width:1.5}
${sh.map((c, i) => `.s${i}{fill:${c}}`).join('')}
.fade,.pop,.drop,.flip,.draw,.sweep{animation-duration:var(--p);animation-timing-function:ease-out;animation-iteration-count:infinite;animation-fill-mode:both}
.fade{animation-name:fade}.pop{animation-name:pop}.drop{animation-name:drop}.flip{animation-name:flip}.draw{animation-name:draw}.sweep{animation-name:sweep;opacity:0}
.pop,.flip,.drop{transform-box:fill-box;transform-origin:center}
.draw{transform-box:fill-box;transform-origin:top}
${KEYFRAMES}
${delayCss}
@media (prefers-reduced-motion:reduce){.fade,.pop,.drop,.flip,.draw,.sweep{animation:none!important}.sweep{opacity:0}}`.replace(/\n+/g, '\n');
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${this.w} ${this.h}" width="${this.w}" height="${this.h}" role="img" aria-label="${esc(this.label || this.name)}" style="--p:${this.period}s">
<style>${css}</style>
<defs>${this.defs.join('')}</defs>
${this.frame()}
${this.body.join('\n')}
</svg>
`;
  }
}

// ------------------------------------------------------------------ pixel font (5x7)
const FONT57 = {
  A: '01110,10001,10001,11111,10001,10001,10001', B: '11110,10001,10001,11110,10001,10001,11110',
  C: '01110,10001,10000,10000,10000,10001,01110', D: '11110,10001,10001,10001,10001,10001,11110',
  E: '11111,10000,10000,11110,10000,10000,11111', F: '11111,10000,10000,11110,10000,10000,10000',
  G: '01110,10001,10000,10111,10001,10001,01111', H: '10001,10001,10001,11111,10001,10001,10001',
  I: '01110,00100,00100,00100,00100,00100,01110', J: '00111,00010,00010,00010,00010,10010,01100',
  K: '10001,10010,10100,11000,10100,10010,10001', L: '10000,10000,10000,10000,10000,10000,11111',
  M: '10001,11011,10101,10101,10001,10001,10001', N: '10001,11001,10101,10011,10001,10001,10001',
  O: '01110,10001,10001,10001,10001,10001,01110', P: '11110,10001,10001,11110,10000,10000,10000',
  Q: '01110,10001,10001,10001,10101,10010,01101', R: '11110,10001,10001,11110,10100,10010,10001',
  S: '01111,10000,10000,01110,00001,00001,11110', T: '11111,00100,00100,00100,00100,00100,00100',
  U: '10001,10001,10001,10001,10001,10001,01110', V: '10001,10001,10001,10001,10001,01010,00100',
  W: '10001,10001,10001,10101,10101,11011,10001', X: '10001,10001,01010,00100,01010,10001,10001',
  Y: '10001,10001,01010,00100,00100,00100,00100', Z: '11111,00001,00010,00100,01000,10000,11111',
  0: '01110,10011,10101,10101,11001,10001,01110', 1: '00100,01100,00100,00100,00100,00100,01110',
  2: '01110,10001,00001,00110,01000,10000,11111', 3: '11110,00001,00001,01110,00001,00001,11110',
  4: '00010,00110,01010,10010,11111,00010,00010', 5: '11111,10000,11110,00001,00001,10001,01110',
  6: '00110,01000,10000,11110,10001,10001,01110', 7: '11111,00001,00010,00100,01000,01000,01000',
  8: '01110,10001,10001,01110,10001,10001,01110', 9: '01110,10001,10001,01111,00001,00010,01100',
  ' ': '00000,00000,00000,00000,00000,00000,00000'
};

// ------------------------------------------------------------------ avatar -> 40x40 grid
function hatCells() {
  const g = Array.from({ length: 40 }, () => Array(40).fill(0));
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      const dx = x - 19.5;
      const brim = (dx / 18.5) ** 2 + ((y - 27.5) / 6) ** 2 <= 1;
      const dome = (dx / 10.5) ** 2 + ((y - 23) / 13) ** 2 <= 1 && y <= 25;
      if (brim) g[y][x] = y > 28 ? 2 : 3;
      if (dome) {
        g[y][x] = dx < -3 && y < 19 ? 5 : 4;
        if (y >= 20 && y <= 23) g[y][x] = 6;
      }
    }
  }
  return g;
}

async function loadAvatar() {
  const file = path.resolve(ROOT, cfg.avatar || 'profile/avatar.jpg');
  if (!fsSync.existsSync(file)) {
    console.log('No avatar found at ' + path.relative(ROOT, file) + ', drawing a pixel straw hat instead.');
    return { type: 'hat', cells: hatCells() };
  }
  const { data: buf } = await sharp(file).rotate()
    .resize(40, 40, { fit: 'cover', position: sharp.strategy.attention })
    .flatten({ background: '#ffffff' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
  const px = (i) => [buf[i * 3], buf[i * 3 + 1], buf[i * 3 + 2]];
  const lum = (i) => 0.299 * buf[i * 3] + 0.587 * buf[i * 3 + 1] + 0.114 * buf[i * 3 + 2];
  // background colour = median of the border pixels
  const border = [];
  for (let k = 0; k < 40; k++) border.push(k, 39 * 40 + k, k * 40, k * 40 + 39);
  const med = [0, 1, 2].map((ch) => {
    const v = border.map((i) => buf[i * 3 + ch]).sort((a, b) => a - b);
    return v[Math.floor(v.length / 2)];
  });
  const near = (i) => {
    const p = px(i);
    return Math.hypot(p[0] - med[0], p[1] - med[1], p[2] - med[2]) < 42;
  };
  // flood fill the background from the edges
  const isBg = new Uint8Array(1600);
  const stack = border.filter(near);
  stack.forEach((i) => (isBg[i] = 1));
  while (stack.length) {
    const i = stack.pop();
    const x = i % 40, y = (i / 40) | 0;
    for (const [nx, ny] of [[x + 1, y], [x - 1, y], [x, y + 1], [x, y - 1]]) {
      if (nx < 0 || ny < 0 || nx > 39 || ny > 39) continue;
      const j = ny * 40 + nx;
      if (!isBg[j] && near(j)) { isBg[j] = 1; stack.push(j); }
    }
  }
  const subj = [];
  for (let i = 0; i < 1600; i++) if (!isBg[i]) subj.push(lum(i));
  subj.sort((a, b) => a - b);
  const lo = subj[Math.floor(subj.length * 0.04)] ?? 0;
  const hi = subj[Math.floor(subj.length * 0.96)] ?? 255;
  const t = new Float32Array(1600);
  for (let i = 0; i < 1600; i++) t[i] = isBg[i] ? -1 : Math.min(1, Math.max(0, (lum(i) - lo) / Math.max(1, hi - lo)));
  return { type: 'photo', t };
}

function avatarLevels(av, themeName) {
  if (av.type === 'hat') return av.cells;
  const g = [];
  for (let y = 0; y < 40; y++) {
    const row = [];
    for (let x = 0; x < 40; x++) {
      const v = av.t[y * 40 + x];
      if (v < 0) row.push(0);
      else row.push(themeName === 'dark' ? 1 + Math.round(v * 5) : 1 + Math.round((1 - v) * 5));
    }
    g.push(row);
  }
  return g;
}

// ------------------------------------------------------------------ data helpers
function sampleDays() {
  const rnd = mulberry32(seedOf('sample-' + cfg.username));
  const today = new Date();
  today.setUTCHours(0, 0, 0, 0);
  const days = [];
  const start = new Date(today.getTime() - 364 * 86400000);
  let streak = 0;
  for (let i = 0; i < 365; i++) {
    const dt = new Date(start.getTime() + i * 86400000);
    const wd = dt.getUTCDay();
    let r = rnd();
    if (streak > 0 && rnd() < 0.6) r = Math.max(r, 0.5);
    const active = r > (wd === 0 || wd === 6 ? 0.62 : 0.34);
    streak = active ? streak + 1 : 0;
    const count = active ? Math.floor(rnd() * rnd() * 14) + 1 : 0;
    const level = count === 0 ? 0 : count < 3 ? 1 : count < 6 ? 2 : count < 10 ? 3 : 4;
    days.push({ date: dt.toISOString().slice(0, 10), count, level });
  }
  return days;
}

const DATA = data || {
  stats: { commits: 120, prs: 18, issues: 6, stars: 25, repos: 24 },
  total: 0,
  languages: [
    { name: 'JavaScript', size: 620 }, { name: 'C++', size: 180 }, { name: 'CSS', size: 90 },
    { name: 'HTML', size: 70 }, { name: 'C', size: 40 }
  ],
  days: sampleDays()
};
if (!data) DATA.total = DATA.days.reduce((a, d) => a + d.count, 0);

function streaks(days) {
  let best = { len: 0, s: 0, e: -1 }, cur = null;
  const runs = [];
  for (let i = 0; i < days.length; i++) {
    if (days[i].count > 0) {
      if (!cur) cur = { s: i, e: i };
      cur.e = i;
    } else if (cur) { runs.push(cur); cur = null; }
  }
  if (cur) runs.push(cur);
  for (const r of runs) {
    const len = r.e - r.s + 1;
    if (len > best.len) best = { len, s: r.s, e: r.e };
  }
  const last = runs[runs.length - 1];
  let current = { len: 0, s: -1, e: -1 };
  if (last && (last.e === days.length - 1 || last.e === days.length - 2)) current = { len: last.e - last.s + 1, s: last.s, e: last.e };
  return { best, current };
}

// ------------------------------------------------------------------ CARDS
const av = await loadAvatar();

function header(theme) {
  const c = new Card('header', 1280, 420, theme, { period: 14, label: `${cfg.name} - ${cfg.role}` });
  const sh = c.sh;
  const rnd = mulberry32(seedOf('header-' + cfg.username));

  // --- left: photo as a 40x40 grid
  const pitch = 9.5, size = 7.6, ax = 40, ay = 20;
  c.defs.push(`<pattern id="e1" width="${pitch}" height="${pitch}" patternUnits="userSpaceOnUse"><rect width="${size}" height="${size}" rx="2" class="s0"/></pattern>`);
  c.rect(ax, ay, 40 * pitch, 40 * pitch, { extra: 'fill="url(#e1)"' });
  const lv = avatarLevels(av, theme);
  for (let y = 0; y < 40; y++) {
    for (let x = 0; x < 40; x++) {
      if (!lv[y][x]) continue;
      c.rect(ax + x * pitch, ay + y * pitch, size, size, { c: 's' + lv[y][x], rx: 2, anim: 'pop', delay: ((x + y) / 78) * 2.4 });
    }
  }

  // --- right: the name on a contribution-style grid
  const name = String(cfg.name).toUpperCase().slice(0, 8);
  const letters = [...name];
  const cols = letters.length * 6 - 1 + 2;
  const rows = 11;
  const gx = 470, gy = 38;
  const gp = Math.min(22, (1240 - gx) / cols);
  const gs = gp * 0.8;
  c.defs.push(`<pattern id="e2" width="${f1(gp)}" height="${f1(gp)}" patternUnits="userSpaceOnUse"><rect width="${f1(gs)}" height="${f1(gs)}" rx="3" class="s0"/></pattern>`);
  c.rect(gx, gy, cols * gp, rows * gp, { extra: 'fill="url(#e2)"' });

  const lit = new Set();
  letters.forEach((ch, li) => {
    const bm = (FONT57[ch] || FONT57[' ']).split(',');
    for (let r = 0; r < 7; r++) for (let k = 0; k < 5; k++) if (bm[r][k] === '1') lit.add(`${2 + li * 6 + k},${2 + r}`);
  });
  const weights = [0, 0, 0, 1, 1, 2, 3];
  for (let r = 0; r < rows; r++) {
    for (let col = 0; col < cols; col++) {
      const v = rnd();
      const lvl = v < 0.46 ? 0 : v < 0.74 ? 1 : v < 0.92 ? 2 : 3;
      if (lvl) c.rect(gx + col * gp, gy + r * gp, gs, gs, { c: 's' + lvl, rx: 3 });
    }
  }
  const clip = [];
  const litList = [...lit].map((k) => k.split(',').map(Number)).sort((a, b) => a[0] - b[0]);
  for (const [col, r] of litList) {
    c.rect(gx + col * gp, gy + r * gp, gs, gs, { c: 's6', rx: 3, anim: 'pop', delay: 1.0 + col * 0.045 + r * 0.01 });
    clip.push(`<rect x="${f1(gx + col * gp)}" y="${f1(gy + r * gp)}" width="${f1(gs)}" height="${f1(gs)}" rx="3"/>`);
  }
  c.defs.push(`<clipPath id="nm">${clip.join('')}</clipPath>`);
  c.defs.push(`<linearGradient id="sw" x1="0" x2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset=".5" stop-color="#fff" stop-opacity="${theme === 'dark' ? 0.55 : 0.7}"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>`);
  c.add(`<g clip-path="url(#nm)"><rect x="${gx}" y="${gy}" width="190" height="${rows * gp}" fill="url(#sw)" class="sweep" style="animation-delay:2.4s"/></g>`);

  const ty = gy + rows * gp + 44;
  c.text(gx, ty, cfg.role, { size: 22, weight: 700, anim: 'fade', delay: 1.2 });
  c.rect(gx, ty + 24, 12, 12, { c: 's6', rx: 3, anim: 'pop', delay: 1.4 });
  c.text(gx + 24, ty + 35, cfg.location, { size: 17, c: 't2', anim: 'fade', delay: 1.5 });
  return c;
}

function about(theme) {
  const items = cfg.about;
  const lineH = 54;
  const c = new Card('about', 1280, 112 + items.length * lineH, theme, { period: 12, label: 'About me as a git log' });
  for (let i = 0; i < 3; i++) c.rect(32 + i * 20, 26, 12, 12, { c: 's' + (2 + i), rx: 3 });
  c.text(112, 38, `~/${cfg.username}  git log --graph --oneline`, { size: 15, c: 't2' });
  const y0 = 100;
  c.rect(60.5, y0, 3, (items.length - 1) * lineH, { c: 's3', anim: 'draw', delay: 0.3 });
  items.forEach((it, i) => {
    const y = y0 + i * lineH;
    const delay = 0.4 + i * 0.55;
    const hash = crypto.createHash('sha1').update(it.msg + it.date).digest('hex').slice(0, 7);
    c.rect(53, y - 9, 18, 18, { c: i === 0 ? 's6' : 's4', rx: 4, anim: 'pop', delay });
    c.text(100, y + 6, hash, { size: 18, c: 'ac', weight: 700, anim: 'fade', delay });
    let x = 100 + 7 * 10.8 + 18;
    if (i === 0) {
      const ref = '(HEAD -> main)';
      c.text(x, y + 6, ref, { size: 18, c: 'ac', weight: 700, anim: 'fade', delay });
      x += ref.length * 10.8 + 16;
    }
    c.text(x, y + 6, it.msg, { size: 18, anim: 'fade', delay });
    c.text(1240, y + 6, it.date, { size: 16, c: 't2', anchor: 'end', anim: 'fade', delay });
  });
  return c;
}

function stack(theme) {
  const items = cfg.stack.slice(0, 16);
  const perRow = 8, gap = 14, pad = 40;
  const tw = (1280 - pad * 2 - gap * (perRow - 1)) / perRow, th = 116;
  const rows = Math.ceil(items.length / perRow);
  const c = new Card('stack', 1280, 84 + rows * (th + gap) + 14, theme, { period: 12, label: 'Tech stack' });
  c.text(pad, 46, '~/stack', { size: 18, weight: 700 });
  items.forEach((name, i) => {
    const col = i % perRow, row = Math.floor(i / perRow);
    const x = pad + col * (tw + gap), y = 70 + row * (th + gap);
    const delay = i * 0.13;
    c.add(`<g class="${c.cls('', 'flip', delay).trim()}">`);
    c.rect(x, y, tw, th, { c: 'tile', rx: 12 });
    c.icon(name, x + tw / 2 - 22, y + 20, 44, { c: 'tx', color: iconFor(name).color });
    c.text(x + tw / 2, y + th - 20, name, { size: 15, anchor: 'middle' });
    c.add('</g>');
  });
  return c;
}

function stats(theme) {
  const c = new Card('stats', 630, 340, theme, { period: 12, sample: SAMPLE, label: 'GitHub stats' });
  c.text(36, 46, '~/stats', { size: 18, weight: 700 });
  const S = DATA.stats;
  const cols = [['commits', S.commits], ['PRs', S.prs], ['issues', S.issues], ['stars', S.stars], ['repos', S.repos]];
  const slot = (630 - 72) / 5, bw = 46, bh = 15, bg = 4, base = 268;
  const blocks = (v) => (v <= 0 ? 0 : Math.min(10, 1 + Math.floor(Math.log10(v) * 3)));
  cols.forEach(([label, v], i) => {
    const cx = 36 + slot * i + slot / 2;
    const n = blocks(v);
    for (let j = 0; j < n; j++) {
      const y = base - (j + 1) * (bh + bg) + bg;
      const lvl = 2 + Math.min(4, Math.floor(j / 2.2));
      c.rect(cx - bw / 2, y, bw, bh, { c: 's' + lvl, rx: 3, anim: 'drop', delay: 0.3 + i * 0.22 + j * 0.07 });
    }
    const topY = base - n * (bh + bg) + bg;
    c.text(cx, topY - 12, fmtNum(v), { size: 20, weight: 700, anchor: 'middle', anim: 'fade', delay: 0.5 + i * 0.22 + n * 0.07 });
    c.text(cx, base + 28, label, { size: 15, c: 't2', anchor: 'middle' });
  });
  c.text(36, 322, 'commits, PRs, issues: last 12 months · log scale', { size: 12, c: 't2' });
  return c;
}

function languages(theme) {
  const c = new Card('languages', 630, 340, theme, { period: 12, sample: SAMPLE, label: 'Top languages' });
  c.text(36, 46, '~/languages', { size: 18, weight: 700 });
  const all = DATA.languages;
  const total = all.reduce((a, l) => a + l.size, 0) || 1;
  const top = all.slice(0, 5).map((l) => ({ name: l.name, pct: (l.size / total) * 100 }));
  const rest = 100 - top.reduce((a, l) => a + l.pct, 0);
  if (all.length > 5 && rest > 0.5) top.push({ name: 'Other', pct: rest });
  // largest-remainder to 100 squares
  const counts = top.map((l) => Math.floor(l.pct));
  let left = 100 - counts.reduce((a, b) => a + b, 0);
  top.map((l, i) => [l.pct - Math.floor(l.pct), i]).sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (left > 0) { counts[i]++; left--; } });
  const lvls = [6, 5, 4, 3, 2, 1];
  const gx = 36, gy = 76, p = 24, s = 20;
  c.defs.push(`<pattern id="e3" width="${p}" height="${p}" patternUnits="userSpaceOnUse"><rect width="${s}" height="${s}" rx="3" class="s0"/></pattern>`);
  c.rect(gx, gy, 10 * p, 10 * p, { extra: 'fill="url(#e3)"' });
  let idx = 0;
  counts.forEach((n, li) => {
    for (let k = 0; k < n; k++, idx++) {
      const x = idx % 10, y = Math.floor(idx / 10);
      c.rect(gx + x * p, gy + y * p, s, s, { c: 's' + lvls[li], rx: 3, anim: 'pop', delay: 0.2 + idx * 0.022 });
    }
  });
  top.forEach((l, i) => {
    const y = 100 + i * 36;
    c.rect(318, y - 14, 18, 18, { c: 's' + lvls[i], rx: 4, anim: 'fade', delay: 0.4 + i * 0.2 });
    c.text(346, y, l.name, { size: 16, anim: 'fade', delay: 0.4 + i * 0.2 });
    c.text(594, y, l.pct.toFixed(1) + '%', { size: 16, c: 't2', anchor: 'end', anim: 'fade', delay: 0.4 + i * 0.2 });
  });
  c.text(318, 322, '1 square = 1% of my code', { size: 12, c: 't2' });
  return c;
}

function streak(theme) {
  const days = DATA.days;
  const c = new Card('streak', 1280, 322, theme, { period: 14, sample: SAMPLE, label: 'Contribution streak' });
  c.text(40, 46, '~/streak', { size: 18, weight: 700 });
  const gx = 40, gy = 92, p = 17, s = 14;
  const first = new Date(days[0].date + 'T00:00:00Z').getUTCDay();
  const pos = (i) => ({ col: Math.floor((i + first) / 7), row: (i + first) % 7 });
  const lvlMap = [0, 1, 3, 4, 6];
  const { best, current } = streaks(days);
  let lastMonth = -1;
  days.forEach((d, i) => {
    const { col, row } = pos(i);
    const m = Number(d.date.slice(5, 7)) - 1;
    if (row === 0 || i === 0) {
      if (m !== lastMonth && col * p < 880) { c.text(gx + col * p, gy - 14, MONTHS[m], { size: 12, c: 't2' }); lastMonth = m; }
    }
    c.rect(gx + col * p, gy + row * p, s, s, { c: 's' + lvlMap[d.level], rx: 3 });
  });
  // longest streak lights up day by day
  if (best.len > 0) {
    for (let i = best.s; i <= best.e; i++) {
      const { col, row } = pos(i);
      const k = i - best.s;
      c.rect(gx + col * p - 1, gy + row * p - 1, s + 2, s + 2, { c: 's5', rx: 3, anim: 'pop', delay: 2 + (k / Math.max(1, best.len - 1)) * 3.6, extra: `stroke="${c.T.tx}" stroke-width="1.5"` });
    }
  }
  // legend
  const lx = gx + 53 * p - 5 * 22 - 70;
  c.text(lx, gy + 7 * p + 30, 'Less', { size: 12, c: 't2' });
  [0, 1, 3, 4, 6].forEach((l, i) => c.rect(lx + 42 + i * 20, gy + 7 * p + 19, 14, 14, { c: 's' + l, rx: 3 }));
  c.text(lx + 42 + 5 * 20 + 6, gy + 7 * p + 30, 'More', { size: 12, c: 't2' });
  c.text(gx, gy + 7 * p + 30, 'outlined squares = longest streak', { size: 12, c: 't2' });

  // numbers on the right
  const rx = 990;
  const range = (r) => (r.len ? `${fmtDate(days[r.s].date)} - ${fmtDate(days[r.e].date)}` : 'no active streak');
  const blocks = [
    [fmtNum(DATA.total), 'total contributions', 'last 12 months'],
    [String(current.len), 'current streak (days)', range(current)],
    [String(best.len), 'longest streak (days)', range(best)]
  ];
  blocks.forEach(([n, l, r], i) => {
    const y = 98 + i * 76;
    const delay = 0.8 + i * 0.4;
    c.text(rx, y, n, { size: 34, weight: 700, c: 'ac', anim: 'fade', delay });
    c.text(rx, y + 24, l, { size: 14, anim: 'fade', delay });
    c.text(rx, y + 43, r, { size: 12, c: 't2', anim: 'fade', delay });
  });
  return c;
}

function projectsHead(theme) {
  const c = new Card('projects', 1280, 92, theme, { period: 12, label: 'Projects' });
  c.text(40, 54, '~/projects', { size: 22, weight: 700 });
  const rnd = mulberry32(seedOf('ph'));
  for (let i = 0; i < 24; i++) {
    const lv = [0, 1, 2, 3, 4, 6][Math.floor(rnd() * 6)];
    c.rect(1240 - (24 - i) * 22 + 6, 40, 16, 16, { c: 's' + lv, rx: 3, anim: 'pop', delay: i * 0.06 });
  }
  return c;
}

function project(theme, p, i) {
  const c = new Card('project-' + (i + 1), 630, 190, theme, { period: 12, label: `${p.name}: ${p.desc}` });
  const base = i * 0.15;
  c.rect(36, 36, 16, 16, { c: 's6', rx: 4, anim: 'pop', delay: base });
  c.text(64, 51, p.name, { size: 22, weight: 700, anim: 'fade', delay: base });
  // arrow
  c.add(`<path d="M578 38 L594 38 L594 54 M594 38 L576 56" class="ln ${c.d(base + 0.2)} fade" fill="none"/>`);
  wrap(p.desc, 58).slice(0, 2).forEach((l, k) => c.text(36, 90 + k * 24, l, { size: 15, c: 'tx', anim: 'fade', delay: base + 0.3 + k * 0.1 }));
  c.rect(36, 144, 14, 14, { c: 's5', rx: 3, anim: 'pop', delay: base + 0.5 });
  c.text(58, 156, p.language, { size: 14, c: 't2', anim: 'fade', delay: base + 0.5 });
  let x = 58 + p.language.length * 8.4 + 28;
  for (const t of p.tags.slice(0, 3)) {
    const w = t.length * 7.8 + 20;
    c.rect(x, 140, w, 24, { c: 'tile', rx: 6, anim: 'fade', delay: base + 0.7 });
    c.text(x + w / 2, 156, t, { size: 13, anchor: 'middle', anim: 'fade', delay: base + 0.7 });
    x += w + 8;
  }
  return c;
}

function link(theme, l, i) {
  const c = new Card('link-' + (i + 1), 300, 88, theme, { period: 12, label: `${l.label} ${l.handle}` });
  const d = i * 0.2;
  c.rect(20, 16, 56, 56, { c: 'tile', rx: 12, anim: 'pop', delay: d });
  c.icon(l.icon, 34, 30, 28, { c: 'tx', color: iconFor(l.icon).color, anim: 'pop', delay: d + 0.1 });
  c.text(92, 44, l.label, { size: 20, weight: 700, anim: 'fade', delay: d + 0.2 });
  c.text(92, 64, l.handle, { size: 13, c: 't2', anim: 'fade', delay: d + 0.25 });
  return c;
}

function footer(theme) {
  const c = new Card('footer', 1280, 176, theme, { period: 12, label: 'git push origin main, everything up-to-date' });
  c.text(40, 56, '$', { size: 22, c: 'ac', weight: 700 });
  c.text(66, 56, 'git push origin main', { size: 22, anim: 'fade', delay: 0.2 });
  const n = 48, p = 24, s = 18, x0 = 40, y = 84;
  c.defs.push(`<pattern id="e4" width="${p}" height="${p}" patternUnits="userSpaceOnUse"><rect width="${s}" height="${s}" rx="3" class="s0"/></pattern>`);
  c.rect(x0, y, n * p, p, { extra: 'fill="url(#e4)"' });
  for (let i = 0; i < n; i++) c.rect(x0 + i * p, y, s, s, { c: 's' + (2 + Math.min(4, Math.floor((i / n) * 5))), rx: 3, anim: 'pop', delay: 0.9 + i * 0.055 });
  c.text(40, 148, 'Everything up-to-date', { size: 20, weight: 700, c: 'ac', anim: 'fade', delay: 3.9 });
  c.text(1240, 148, `github.com/${cfg.username}`, { size: 14, c: 't2', anchor: 'end', anim: 'fade', delay: 4.1 });
  return c;
}

// ------------------------------------------------------------------ run
await fs.rm(CARDS, { recursive: true, force: true });
await fs.mkdir(CARDS, { recursive: true });

const builders = [
  ['header', header], ['about', about], ['stack', stack], ['stats', stats], ['languages', languages],
  ['streak', streak], ['projects', projectsHead], ['footer', footer]
];
cfg.projects.slice(0, 6).forEach((p, i) => builders.push([`project-${i + 1}`, (t) => project(t, p, i)]));
cfg.links.slice(0, 4).forEach((l, i) => builders.push([`link-${i + 1}`, (t) => link(t, l, i)]));

let totalBytes = 0;
for (const [name, fn] of builders) {
  for (const theme of ['light', 'dark']) {
    const svg = await (fn(theme)).toSVG();
    await fs.writeFile(path.join(CARDS, `${name}-${theme}.svg`), svg);
    totalBytes += svg.length;
  }
}
console.log(`Wrote ${builders.length * 2} cards (${Math.round(totalBytes / 1024)} KB) to profile/cards/`);

// README
const pic = (n, { w = '100%', alt, href } = {}) => {
  const img = `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${n}-dark.svg"><img src="profile/cards/${n}-light.svg" width="${w}" alt="${esc(alt)}"></picture>`;
  return href ? `<a href="${esc(href)}">${img}</a>` : img;
};
const L = [];
L.push('<div align="center">', '');
L.push(pic('header', { alt: `${cfg.name} - ${cfg.role}` }), '');
L.push(pic('about', { alt: 'About me, written as a git log' }), '');
L.push(pic('stack', { alt: 'Tech stack: ' + cfg.stack.join(', ') }), '');
L.push(pic('stats', { w: '49%', alt: 'GitHub stats as towers of blocks' }));
L.push(pic('languages', { w: '49%', alt: 'Most used languages, 100 squares' }), '');
L.push(pic('streak', { alt: 'Contribution graph with my longest streak lit up' }), '');
L.push(pic('projects', { alt: 'Projects' }), '');
cfg.projects.slice(0, 6).forEach((p, i) => {
  L.push(pic(`project-${i + 1}`, { w: '49%', alt: `${p.name}: ${p.desc}`, href: p.url }));
  if (i % 2 === 1) L.push('');
});
cfg.links.slice(0, 4).forEach((l) => {
  const i = cfg.links.indexOf(l);
  L.push(pic(`link-${i + 1}`, { w: '23%', alt: `${l.label}: ${l.handle}`, href: l.url }));
});
L.push('', pic('footer', { alt: 'git push origin main. Everything up-to-date' }), '', '</div>', '');
await fs.writeFile(path.join(ROOT, 'README.md'), L.join('\n'));
console.log('Wrote README.md');
