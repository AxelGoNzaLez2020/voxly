// Genera la cinta de voz de la portada (2 periodos de 1440px, la animación corre -1440px sin salto)
import { readFileSync, writeFileSync } from 'node:fs';
const P = 1440, r = n => Math.round(n * 10) / 10;
const w = x => (2 * Math.PI * x) / P;
const C = x => 270 + 92 * Math.sin(w(x) + 0.6) + 22 * Math.sin(w(x) * 2 - 0.4);
const giro = x => Math.cos(w(x) + 1.1);
const W = 70, N = 24, step = 24;
function path(fn) { let y = r(fn(0)), d = `M0 ${y}`; for (let x = step; x <= 2 * P; x += step) { const ny = r(fn(x)); d += `l${step} ${r(ny - y)}`; y = ny; } return d; }
const out = [];
const top = x => C(x) - W * giro(x) - 9 * Math.sin(w(x) * 2), bot = x => C(x) + W * giro(x) + 9 * Math.sin(w(x) * 2);
let d = `M0 ${r(top(0))}`; for (let x = step; x <= 2 * P; x += step) d += `L${x} ${r(top(x))}`; for (let x = 2 * P; x >= 0; x -= step) d += `L${x} ${r(bot(x))}`;
out.push(`          <path d="${d}Z" fill="url(#vx-cinta)" opacity=".14"/>`);
for (let k = 0; k < N; k++) {
  const s = -1 + (2 * k) / (N - 1), edge = Math.abs(s) > 0.9;
  out.push(`          <path d="${path(x => C(x) + s * W * giro(x) + s * 9 * Math.sin(w(x) * 2))}" fill="none" stroke="url(#vx-cinta)" stroke-width="${edge ? 1.6 : 0.9}" opacity="${edge ? 0.9 : r(0.28 + 0.3 * (1 - Math.abs(s)))}"/>`);
}
const f = process.argv[2]; const html = readFileSync(f, 'utf8');
if (!html.includes('<!--CINTA-->')) { console.log('marker missing'); process.exit(1); }
writeFileSync(f, html.replace('<!--CINTA-->', out.join('\n')));
console.log('ok', out.length);
