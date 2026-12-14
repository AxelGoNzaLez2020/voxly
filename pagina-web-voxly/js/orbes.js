// Los orbes de voz de la sección #voces (js/voces.js los crea y les dice qué hacer). Cada orbe es un disco plano y
// mate dibujado en WebGL, sin reflejo ni brillo de vidrio: manchas de color que se funden como un líquido (ruido
// fbm de tres octavas, las finas apenas, sobre coordenadas deformadas por otro ruido) y giran despacio, con grano de película que
// cambia en cada cuadro, una zona apenas más clara arriba a la izquierda y un leve oscurecido hacia el borde.
// Un <canvas> por orbe, cada uno con su semilla.
// Estados, con transiciones de unos 300 ms: en reposo se mueve lento; hablando va más rápido y se deforma más según
// el volumen (0 a 1); escuchando late suave; pensando gira algo más rápido.
// Respaldo: si el navegador no da WebGL o rechaza el sombreador, el mismo dibujo se pinta quieto en un canvas 2D.
// Sin script, el CSS de la página le da un degradé mate.
// Rendimiento: hasta 2 píxeles por píxel de pantalla, un solo requestAnimationFrame para todos los orbes, nada se
// dibuja fuera de pantalla (IntersectionObserver), el tamaño se ajusta 100 ms después del último cambio y el
// contexto se libera al salir de la página. Con movimiento reducido, o en pausa, queda un cuadro quieto.
// El reloj es performance.now(). Script clásico: funciona también con la página abierta como archivo.
(() => {
  'use strict';
  const BASE = 0.12;            // velocidad del líquido en reposo, en unidades de ruido por segundo
  const GIRO = 0.05;            // giro en reposo, en radianes por segundo
  const GIRO_PIENSA = 0.42;     // pensando
  const DEFORMA = 0.6;          // cuánto deforma el segundo ruido al primero, en reposo
  const DEFORMA_HABLA = 0.9;    // lo que suma hablando con el volumen al máximo
  const GRANO = 0.07;           // el grano de película (de un extremo al otro)
  const TAU = 100;              // ms: un estado nuevo llega al 95% en unos 300 ms
  const TAU_COLOR = 150;        // ms: un color nuevo, en unos 450 ms
  const reducido = matchMedia('(prefers-reduced-motion: reduce)');
  const densidad = () => Math.min(2, window.devicePixelRatio || 1);
  const hex = (h) => { const n = parseInt(h.slice(1), 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };

  // ---------------------------------------------------------------- los sombreadores (GLSL ES 1.00)
  const VERT = [
    'attribute vec2 aPos;',
    'varying vec2 vPos;',
    'void main() {',
    '  vPos = aPos;',
    '  gl_Position = vec4(aPos, 0.0, 1.0);',
    '}',
  ].join('\n');
  const FRAG = [
    '#ifdef GL_FRAGMENT_PRECISION_HIGH',
    'precision highp float;',
    '#else',
    'precision mediump float;',
    '#endif',
    'varying vec2 vPos;',
    'uniform vec2 uTam;',
    'uniform float uEsc;',
    'uniform float uT;',
    'uniform float uGiro;',
    'uniform float uDeforma;',
    'uniform vec2 uSemilla;',
    'uniform float uGrano;',
    'uniform float uCuadro;',
    'uniform float uLuz;',
    'uniform vec3 uC0;',
    'uniform vec3 uC1;',
    'uniform vec3 uC2;',
    'uniform vec3 uC3;',
    'float azar(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }',
    'vec2 pendiente(vec2 c) { float a = 6.2831853 * azar(c); return vec2(cos(a), sin(a)); }',
    // ruido simplex 2D
    'float simplex(vec2 p) {',
    '  vec2 i = floor(p + (p.x + p.y) * 0.3660254);',
    '  vec2 a = p - i + (i.x + i.y) * 0.2113249;',
    '  float m = step(a.y, a.x);',
    '  vec2 o = vec2(m, 1.0 - m);',
    '  vec2 b = a - o + 0.2113249;',
    '  vec2 c = a - 0.5773503;',
    '  vec3 h = max(0.5 - vec3(dot(a, a), dot(b, b), dot(c, c)), 0.0);',
    '  h = h * h;',
    '  h = h * h;',
    '  return 70.0 * dot(h, vec3(dot(a, pendiente(i)), dot(b, pendiente(i + o)), dot(c, pendiente(i + 1.0))));',
    '}',
    // cada octava, el doble de fina y girada
    'const mat2 OCTAVA = mat2(1.6, 1.2, -1.2, 1.6);',
    'float fbm3(vec2 p) {',
    '  float s = 0.5 * simplex(p);',
    '  p = OCTAVA * p + 7.1;',
    '  s += 0.15 * simplex(p);',
    '  p = OCTAVA * p + 3.7;',
    '  s += 0.045 * simplex(p);',
    '  return s * 1.4388;',
    '}',
    'void main() {',
    '  float rad = length(vPos);',
    // el borde: 1,5 px de pantalla de transición, el resto transparente
    '  float alfa = clamp((1.0 - rad) * 0.5 * uTam.x / (1.5 * uEsc), 0.0, 1.0);',
    '  alfa = alfa * alfa * (3.0 - 2.0 * alfa);',
    '  if (alfa <= 0.0) { gl_FragColor = vec4(0.0); return; }',
    '  float cg = cos(uGiro);',
    '  float sg = sin(uGiro);',
    '  vec2 p = mat2(cg, sg, -sg, cg) * vPos * 0.52 + uSemilla;',
    // el líquido: el ruido final lee coordenadas que otro ruido va corriendo, así las manchas se estiran y se funden
    '  vec2 q = vec2(fbm3(p + vec2(0.8, 0.3) * uT), fbm3(p + vec2(5.2, 1.3) + vec2(-0.4, 0.7) * uT));',
    '  float f = fbm3(p + uDeforma * q + vec2(0.2, -0.5) * uT);',
    '  float v = clamp(0.5 + 0.70 * f, 0.0, 1.0);',
    // cuatro tonos, mezclados sin cortes
    '  vec3 col = mix(uC0, uC1, smoothstep(0.0, 0.42, v));',
    '  col = mix(col, uC2, smoothstep(0.30, 0.78, v));',
    '  col = mix(col, uC3, smoothstep(0.66, 1.05, v));',
    '  col = mix(col, uC2, 0.18 * smoothstep(0.2, 0.9, length(q)));',
    // una zona apenas más clara arriba a la izquierda y el borde apenas más oscuro
    '  float luz = 1.0 - smoothstep(0.0, 1.4, length(vPos - vec2(-0.45, 0.5)));',
    '  col = mix(col, uC3, 0.16 * luz + uLuz);',
    '  col *= 1.0 - 0.08 * smoothstep(0.6, 1.0, rad);',
    // el grano, distinto en cada cuadro
    '  col += (azar(gl_FragCoord.xy + vec2(uCuadro * 7.0, uCuadro * 13.0)) - 0.5) * uGrano;',
    '  gl_FragColor = vec4(clamp(col, 0.0, 1.0) * alfa, alfa);',
    '}',
  ].join('\n');

  const programa = (gl) => {
    const parte = (tipo, src) => {
      const s = gl.createShader(tipo);
      if (!s) return null;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (gl.getShaderParameter(s, gl.COMPILE_STATUS)) return s;
      if (!gl.isContextLost()) console.warn('orbes: el sombreador no compiló; queda el dibujo quieto.', gl.getShaderInfoLog(s) || '');
      gl.deleteShader(s);
      return null;
    };
    const v = parte(gl.VERTEX_SHADER, VERT);
    const f = v && parte(gl.FRAGMENT_SHADER, FRAG);
    if (!v || !f) { if (v) gl.deleteShader(v); return null; }
    const p = gl.createProgram();
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.bindAttribLocation(p, 0, 'aPos');
    gl.linkProgram(p);
    gl.deleteShader(v);
    gl.deleteShader(f);
    if (gl.getProgramParameter(p, gl.LINK_STATUS)) return p;
    if (!gl.isContextLost()) console.warn('orbes: el sombreador no enlazó; queda el dibujo quieto.', gl.getProgramInfoLog(p) || '');
    gl.deleteProgram(p);
    return null;
  };

  // ---------------------------------------------------------------- el respaldo: el mismo dibujo, quieto, en 2D
  // (otro azar que el del sombreador, más rápido en JavaScript: la textura es la misma, las manchas no)
  const GX = new Float32Array(256), GY = new Float32Array(256);
  for (let i = 0; i < 256; i++) { GX[i] = Math.cos(i / 128 * Math.PI); GY[i] = Math.sin(i / 128 * Math.PI); }
  const azar = (x, y) => {
    let h = (Math.imul(x, 374761393) + Math.imul(y, 668265263)) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return (h ^ (h >>> 16)) & 255;
  };
  const simplex = (px, py) => {
    const s = (px + py) * 0.3660254;
    const ix = Math.floor(px + s), iy = Math.floor(py + s);
    const t = (ix + iy) * 0.2113249;
    const ax = px - ix + t, ay = py - iy + t;
    const ox = ax >= ay ? 1 : 0, oy = 1 - ox;
    const bx = ax - ox + 0.2113249, by = ay - oy + 0.2113249;
    const cx = ax - 0.5773503, cy = ay - 0.5773503;
    let n = 0, h, g;
    h = 0.5 - ax * ax - ay * ay; if (h > 0) { h *= h; g = azar(ix, iy); n += h * h * (ax * GX[g] + ay * GY[g]); }
    h = 0.5 - bx * bx - by * by; if (h > 0) { h *= h; g = azar(ix + ox, iy + oy); n += h * h * (bx * GX[g] + by * GY[g]); }
    h = 0.5 - cx * cx - cy * cy; if (h > 0) { h *= h; g = azar(ix + 1, iy + 1); n += h * h * (cx * GX[g] + cy * GY[g]); }
    return 70 * n;
  };
  const fbm3 = (x, y) => {
    let s = 0.5 * simplex(x, y), a = 0.15;
    for (const k of [7.1, 3.7]) {
      const nx = 1.6 * x - 1.2 * y + k, ny = 1.2 * x + 1.6 * y + k;
      x = nx; y = ny;
      s += a * simplex(x, y);
      a *= 0.3;
    }
    return s * 1.4388;
  };
  const suave = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
  const mezcla = (c, d, k) => { c[0] += (d[0] - c[0]) * k; c[1] += (d[1] - c[1]) * k; c[2] += (d[2] - c[2]) * k; };
  const pintar2d = (ctx, W, H, st, sem) => {
    const img = ctx.createImageData(W, H), d = img.data;
    const [c0, c1, c2, c3] = st.col;
    const cg = Math.cos(st.giro), sg = Math.sin(st.giro), R = W / 2, t = st.t, k = st.def;
    const col = [0, 0, 0];
    for (let y = 0; y < H; y++) {
      for (let x = 0; x < W; x++) {
        const vx = (x + 0.5 - R) / R, vy = (R - y - 0.5) / R;
        const rad = Math.hypot(vx, vy);
        let alfa = (1 - rad) * R / (1.5 * st.esc);
        if (alfa <= 0) continue;
        alfa = Math.min(1, alfa); alfa = alfa * alfa * (3 - 2 * alfa);
        const px = (cg * vx - sg * vy) * 0.52 + sem[0], py = (sg * vx + cg * vy) * 0.52 + sem[1];
        const qx = fbm3(px + 0.8 * t, py + 0.3 * t), qy = fbm3(px + 5.2 - 0.4 * t, py + 1.3 + 0.7 * t);
        const v = Math.min(1, Math.max(0, 0.5 + 0.70 * fbm3(px + k * qx + 0.2 * t, py + k * qy - 0.5 * t)));
        col[0] = c0[0]; col[1] = c0[1]; col[2] = c0[2];
        mezcla(col, c1, suave(0, 0.42, v));
        mezcla(col, c2, suave(0.30, 0.78, v));
        mezcla(col, c3, suave(0.66, 1.05, v));
        mezcla(col, c2, 0.18 * suave(0.2, 0.9, Math.hypot(qx, qy)));
        mezcla(col, c3, 0.16 * (1 - suave(0, 1.4, Math.hypot(vx + 0.45, vy - 0.5))));
        const os = 1 - 0.08 * suave(0.6, 1, rad);
        const g = (azar(x, y + 4099) / 255 - 0.5) * GRANO;
        const i = (y * W + x) * 4;
        d[i] = Math.min(1, Math.max(0, col[0] * os + g)) * 255;
        d[i + 1] = Math.min(1, Math.max(0, col[1] * os + g)) * 255;
        d[i + 2] = Math.min(1, Math.max(0, col[2] * os + g)) * 255;
        d[i + 3] = alfa * 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  };

  // ---------------------------------------------------------------- un solo reloj para todos los orbes
  const todos = new Set();
  let raf = 0, antes = 0;
  const latido = () => {
    raf = 0;
    const ahora = performance.now();
    const dt = Math.min(64, Math.max(0, ahora - antes));
    antes = ahora;
    let otra = false;
    for (const o of todos) if (o.paso(dt, ahora)) otra = true;
    if (otra) raf = requestAnimationFrame(latido);
  };
  const despertar = () => { if (!raf) { antes = performance.now(); raf = requestAnimationFrame(latido); } };
  let medida = 0;
  const remedir = () => { clearTimeout(medida); medida = setTimeout(() => { todos.forEach((o) => o.medir()); despertar(); }, 100); };
  addEventListener('resize', remedir);
  reducido.addEventListener('change', () => { todos.forEach((o) => o.marcar()); despertar(); });
  addEventListener('pagehide', (e) => { if (!e.persisted) todos.forEach((o) => o.soltar()); });

  // ---------------------------------------------------------------- un orbe
  function crear(host, { semilla = 0 } = {}) {
    if (!host) return null;
    // con el líquido ya formado desde el primer cuadro, y cada semilla en otro lugar del ruido
    const sem = [((semilla * 0.618034) % 1) * 17, ((semilla * 0.414214) % 1) * 13];
    const st = {
      t: 3 + (semilla % 7) * 0.37, giro: (semilla % 13) * 0.48, cuadro: 0, esc: 1,
      vel: 1, def: DEFORMA, gvel: GIRO, luz: 0, hab: 0, esc2: 0, volS: 0,
      ritmo: 1, habla: false, vol: 0, escucha: false, piensaHasta: 0,
      col: null, obj: null, visto: false, pausa: false, sucio: true, w: 0,
    };
    let modo = 'nada', cv = null, gl = null, P = null, U = null, ctx = null, perdido = false, listo = false;

    const lienzo = () => {
      const c = document.createElement('canvas');
      c.className = 'vx-orb__gl';
      c.setAttribute('aria-hidden', 'true');
      host.prepend(c);
      return c;
    };
    const prepararGL = () => {
      P = programa(gl);
      if (!P) return false;
      gl.useProgram(P);
      U = {};
      for (const n of ['uTam', 'uEsc', 'uT', 'uGiro', 'uDeforma', 'uSemilla', 'uGrano', 'uCuadro', 'uLuz', 'uC0', 'uC1', 'uC2', 'uC3']) U[n] = gl.getUniformLocation(P, n);
      const b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b);
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      gl.uniform2f(U.uSemilla, sem[0], sem[1]);
      gl.uniform1f(U.uGrano, GRANO);
      return true;
    };
    const iniciarGL = () => {
      cv = lienzo();
      try { gl = cv.getContext('webgl', { alpha: true, premultipliedAlpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'low-power' }); } catch (e) { gl = null; }
      if (gl && prepararGL()) {
        cv.addEventListener('webglcontextlost', (e) => { e.preventDefault(); perdido = true; listo = false; host.classList.remove('is-orbe'); });
        cv.addEventListener('webglcontextrestored', () => { if (prepararGL()) { perdido = false; st.sucio = true; despertar(); } });
        modo = 'gl';
        return true;
      }
      if (gl) { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); }
      gl = null;
      cv.remove();
      return false;
    };
    const iniciar2D = () => {
      cv = lienzo();
      ctx = cv.getContext('2d');
      if (ctx) { modo = '2d'; return true; }
      cv.remove();
      return false;
    };

    const quieto = () => st.pausa || reducido.matches || modo === '2d';
    const medir = () => {
      if (!cv) return;
      const w = host.clientWidth;
      if (w < 2) { st.w = 0; return; }
      st.esc = modo === '2d' ? 1 : densidad();
      const W = Math.max(2, Math.round(w * st.esc));
      if (cv.width !== W || cv.height !== W) { cv.width = W; cv.height = W; st.sucio = true; }
      st.w = W;
    };
    const dibujar = () => {
      if (modo === '2d') pintar2d(ctx, cv.width, cv.height, st, sem);
      else {
        gl.viewport(0, 0, cv.width, cv.height);
        gl.uniform2f(U.uTam, cv.width, cv.height);
        gl.uniform1f(U.uEsc, st.esc);
        gl.uniform1f(U.uT, st.t);
        gl.uniform1f(U.uGiro, st.giro);
        gl.uniform1f(U.uDeforma, st.def);
        gl.uniform1f(U.uCuadro, st.cuadro);
        gl.uniform1f(U.uLuz, st.luz);
        gl.uniform3fv(U.uC0, st.col[0]);
        gl.uniform3fv(U.uC1, st.col[1]);
        gl.uniform3fv(U.uC2, st.col[2]);
        gl.uniform3fv(U.uC3, st.col[3]);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
      }
      // el degradé del CSS se va recién con el primer cuadro dibujado
      if (!listo) { listo = true; host.classList.add('is-orbe'); }
    };
    const paso = (dt, ahora) => {
      if (modo === 'nada' || perdido || !st.visto || !st.w || !st.col) return false;
      if (quieto()) {
        if (st.obj !== st.col) { st.col = st.obj.map((c) => c.slice()); st.obj = st.col; st.sucio = true; }
        if (st.sucio) { st.sucio = false; dibujar(); }
        return false;
      }
      const k = 1 - Math.exp(-dt / TAU);
      const piensa = ahora < st.piensaHasta;
      st.hab += ((st.habla ? 1 : 0) - st.hab) * k;
      st.esc2 += ((st.escucha && !st.habla ? 1 : 0) - st.esc2) * k;
      st.volS += (st.vol - st.volS) * (1 - Math.exp(-dt / 60));
      const pulso = 0.5 - 0.5 * Math.cos(ahora / 1600 * Math.PI * 2);
      st.vel += (st.ritmo * (1 + st.hab * (0.6 + 1.6 * st.volS)) - st.vel) * k;
      st.def += (DEFORMA + st.hab * DEFORMA_HABLA * st.volS + st.esc2 * 0.3 * pulso - st.def) * k;
      st.gvel += ((piensa ? GIRO_PIENSA : GIRO * (1 + st.hab)) * st.ritmo - st.gvel) * k;
      st.luz += (st.esc2 * 0.06 * pulso + st.hab * 0.05 * st.volS - st.luz) * k;
      st.t += dt / 1000 * BASE * st.vel;
      st.giro = (st.giro + dt / 1000 * st.gvel) % (Math.PI * 2);
      st.cuadro = (st.cuadro + 1) % 61;
      if (st.obj !== st.col) {
        const kc = 1 - Math.exp(-dt / TAU_COLOR);
        let lejos = 0;
        st.col.forEach((c, i) => { mezcla(c, st.obj[i], kc); lejos = Math.max(lejos, Math.abs(c[0] - st.obj[i][0]), Math.abs(c[1] - st.obj[i][1]), Math.abs(c[2] - st.obj[i][2])); });
        if (lejos < 0.002) st.obj = st.col;
      }
      dibujar();
      return true;
    };

    if (!iniciarGL()) iniciar2D();
    if (modo === 'nada') return null;
    host.dataset.orbe = modo;   // "gl" o "2d" (el respaldo)
    medir();
    const io = new IntersectionObserver((es) => { st.visto = es[es.length - 1].isIntersecting; if (st.visto) { st.sucio = true; despertar(); } }, { rootMargin: '80px' });
    io.observe(host);
    let espera = 0;
    const ro = new ResizeObserver(() => { clearTimeout(espera); espera = setTimeout(() => { medir(); despertar(); }, 100); });
    ro.observe(host);

    const orbe = {
      paso, medir,
      marcar() { st.sucio = true; },
      soltar() { if (gl) { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); } },
      // cuatro tonos, del más oscuro al más claro; "ya" los pone sin transición
      colores(pal, ya) {
        const c = pal.map(hex);
        if (ya || !st.col) { st.col = c; st.obj = c; } else st.obj = c;
        st.sucio = true;
        despertar();
      },
      habla(si) { st.habla = !!si; if (!si) st.vol = 0; despertar(); },
      volumen(v) { st.vol = Math.min(1, Math.max(0, +v || 0)); },
      escucha(si) { st.escucha = !!si; despertar(); },
      piensa(ms = 800) { st.piensaHasta = performance.now() + ms; despertar(); },
      ritmo(m) { st.ritmo = m; },
      pausa(si) { st.pausa = !!si; st.sucio = true; despertar(); },
      get vivo() { return modo === 'gl' && !perdido; },
    };
    todos.add(orbe);
    return orbe;
  }

  window.VxOrbes = { crear };
})();
