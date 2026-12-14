// La onda de voz del pie: cinco líneas con los colores de Voxly que suben y bajan como una voz que habla.
// Se dibuja en un canvas encima del dibujo quieto (el svg), que queda para el movimiento reducido y para la
// página sin scripts. Corre desde que carga la página y solo se dibuja mientras se ve, así que nunca
// "arranca" al llegar. El botón de pausa es el de ui.js (o uno propio si la página se abrió como archivo).
// Script clásico: funciona también con la página abierta como archivo.
(() => {
  const box = document.querySelector('.vx-wave');
  const cv = box && box.querySelector('canvas');
  const ctx = cv && cv.getContext && cv.getContext('2d');
  if (!ctx) return;

  // k: ondas a lo ancho; w: velocidad (rad/s, el signo dice hacia dónde corre); a: alto (fracción de la mitad); f: fase
  const L = [
    { k: 2.1, w: 0.9, a: 0.8, f: 0.0 },
    { k: 1.6, w: -0.7, a: 0.96, f: 1.3 },
    { k: 2.6, w: 1.2, a: 0.66, f: 2.1 },
    { k: 1.9, w: -1.0, a: 0.9, f: 3.4 },
    { k: 3.0, w: 0.8, a: 0.52, f: 4.6 },
  ];
  const STOPS = [[0, 'rgba(45,123,255,0)'], [0.14, '#2d7bff'], [0.38, '#2ee6d6'], [0.62, '#3df0a0'], [0.86, '#2d7bff'], [1, 'rgba(45,123,255,0)']];
  const reduce = matchMedia('(prefers-reduced-motion: reduce)');

  let W = 0, H = 0, dpr = 1, grad = null;
  const size = () => {
    const r = cv.getBoundingClientRect();
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = r.width; H = r.height;
    cv.width = Math.max(1, Math.round(W * dpr)); cv.height = Math.max(1, Math.round(H * dpr));
    grad = ctx.createLinearGradient(0, 0, W, 0);
    for (const [o, c] of STOPS) grad.addColorStop(o, c);
  };

  const linea = (l, t, voz) => {
    const mid = H / 2, half = H / 2 - 9, N = Math.max(48, Math.round(W / 10));
    ctx.beginPath();
    for (let j = 0; j <= N; j++) {
      const u = j / N;
      const env = Math.pow(Math.sin(Math.PI * u), 1.6);   // las puntas se juntan en el centro, como en el dibujo quieto
      const y = mid + half * l.a * voz * env * (0.78 * Math.sin(2 * Math.PI * l.k * u + l.w * t + l.f) + 0.22 * Math.sin(2 * Math.PI * l.k * 1.9 * u - l.w * 0.6 * t + 2 * l.f));
      if (j) ctx.lineTo(u * W, y); else ctx.moveTo(u * W, y);
    }
  };
  const draw = (t) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, W, H);
    if (!W || !H) return;
    // la voz: el alto de todas las líneas sube y baja, como al hablar
    // (nunca baja de la mitad: la onda siempre se ve viva, aun en su momento más calmo)
    const voz = 0.74 + 0.14 * Math.sin(t * 0.9) + 0.12 * Math.sin(t * 2.3 + 1.1);
    ctx.strokeStyle = grad;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // el brillo
    ctx.save();
    ctx.filter = 'blur(4px)';
    ctx.globalAlpha = 0.45;
    ctx.lineWidth = 5;
    for (const l of L) { linea(l, t, voz); ctx.stroke(); }
    ctx.restore();
    // las líneas
    ctx.globalAlpha = 1;
    ctx.lineWidth = 1.4;
    for (const l of L) { linea(l, t, voz); ctx.stroke(); }
  };

  // el reloj: segundos desde la carga; en pausa se congela
  let t = 0, last = 0, raf = 0, seen = false, live = false, paused = false;
  const tick = (now) => {
    t += Math.min(0.1, (now - last) / 1000);
    last = now;
    draw(t);
    raf = paused || !seen ? 0 : requestAnimationFrame(tick);
  };
  const start = () => { if (raf || paused || !seen || !live) return; last = performance.now(); raf = requestAnimationFrame(tick); };
  const stop = () => { cancelAnimationFrame(raf); raf = 0; };
  const ctl = { pause() { paused = true; stop(); }, resume() { paused = false; start(); } };

  // sin ui.js (abierta como archivo): un botón propio, con las clases y el lugar del de ui.js
  let off = () => {};
  const ownPause = () => {
    if (box.querySelector(':scope > .loop-pause')) return () => {};
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-pause loop-pause';
    btn.setAttribute('aria-label', 'Pausar la animación');
    const show = () => {
      btn.innerHTML = paused
        ? '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" fill="currentColor"/></svg>'
        : '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5h2v9H5zM9 3.5h2v9H9z" fill="currentColor"/></svg>';
      btn.setAttribute('aria-pressed', String(paused));
      btn.title = paused ? 'Reanudar la animación' : 'Pausar la animación';
      btn.classList.toggle('is-paused', paused);
    };
    btn.addEventListener('click', () => { (paused ? ctl.resume : ctl.pause)(); show(); });
    show();
    box.append(btn);
    return () => btn.remove();
  };
  let gen = 0;
  const addPause = () => {
    const my = ++gen;
    import(new URL('assets/ui/ui.js', document.baseURI).href)
      .then((m) => { if (my === gen && live) off = m.pausable(box, ctl); })
      .catch(() => { if (my === gen && live) off = ownPause(); });
  };

  const apply = () => {
    if (reduce.matches) {
      stop();
      if (live) { gen++; off(); off = () => {}; live = false; paused = false; box.classList.remove('is-live'); }
      return;
    }
    if (!live) { live = true; box.classList.add('is-live'); addPause(); }
    size();
    draw(t);
    start();
  };

  new IntersectionObserver((es) => {
    seen = es[es.length - 1].isIntersecting;
    if (seen) start(); else stop();
  }).observe(box);
  let rt = 0;
  const later = () => { clearTimeout(rt); rt = setTimeout(() => { if (live) { size(); draw(t); } }, 100); };
  if (typeof ResizeObserver === 'function') new ResizeObserver(later).observe(box);
  reduce.addEventListener('change', apply);
  apply();
})();
