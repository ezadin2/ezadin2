// Builds a local preview page that shows the README in light and dark.
//   node profile/preview.mjs            -> profile/preview.html (open it in a browser)
//   node profile/preview.mjs --inline   -> a single self-contained file (images embedded)
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(here, '..');
const inline = process.argv.includes('--inline');
const readme = await fs.readFile(path.join(ROOT, 'README.md'), 'utf8');

const src = async (rel) => {
  if (!inline) return rel.replace(/^profile\//, '');
  const svg = await fs.readFile(path.join(ROOT, rel));
  return 'data:image/svg+xml;base64,' + svg.toString('base64');
};

const re = /<picture><source[^>]*srcset="([^"]+)"><img src="([^"]+)" width="([^"]+)" alt="([^"]*)"><\/picture>/g;
let html = readme.replace(/<\/?div[^>]*>/g, '');
const jobs = [...html.matchAll(re)];
for (const m of jobs) {
  const [whole, dark, light, w, alt] = m;
  const tag = `<img class="lt" src="${await src(light)}" width="${w}" alt="${alt}"><img class="dk" src="${await src(dark)}" width="${w}" alt="${alt}">`;
  html = html.replace(whole, tag);
}
html = html.replace(/\n\n+/g, '\n');

const page = `<!doctype html>
<html lang="en"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Profile preview</title>
<meta name="claude:search" content="A preview of a GitHub profile README built from animated contribution-square cards: a pixel-art header, a git log about section, tech stack tiles, stat towers, a language grid, a contribution streak, projects, links and a git push footer. Toggle between GitHub dark and light mode. Looks like a red and black GitHub contribution graph.">
<style>
  body{margin:0;font:14px system-ui,sans-serif;transition:background .2s;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px);box-sizing:border-box}
  body.dark{background:#0d1117;color:#e6edf3}body.light{background:#fff;color:#1f2328}
  .bar{position:sticky;top:0;z-index:5;display:flex;gap:12px;align-items:center;justify-content:center;padding:10px;border-bottom:1px solid #8884;backdrop-filter:blur(8px);background:#8881}
  button{font:inherit;padding:6px 14px;border-radius:6px;border:1px solid #8886;background:transparent;color:inherit;cursor:pointer}
  button.on{background:#e1141a;border-color:#e1141a;color:#fff}
  main{max-width:888px;margin:0 auto;padding:24px 32px 64px;text-align:center}
  main img{vertical-align:top;margin:3px 0}
  body.dark .lt,body.light .dk{display:none}
  small{opacity:.7}
</style></head>
<body class="dark">
<div class="bar"><span>GitHub README preview</span>
<button id="d" class="on">Dark</button><button id="l">Light</button>
<small>cards loop every 12 to 14 seconds</small></div>
<main>
${html}
</main>
<script>
const b=document.body,d=document.getElementById('d'),l=document.getElementById('l');
const set=t=>{b.className=t;d.className=t==='dark'?'on':'';l.className=t==='light'?'on':''};
d.onclick=()=>set('dark');l.onclick=()=>set('light');
</script>
</body></html>`;
const out = inline ? path.join(ROOT, 'preview-inline.html') : path.join(here, 'preview.html');
await fs.writeFile(out, page);
console.log('Preview written to ' + path.relative(ROOT, out) + (inline ? ' (self-contained)' : ' - open it in your browser'));
