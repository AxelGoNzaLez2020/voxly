// La cinta de voz de la portada (idea I), dibujada en un canvas que es la capa de fondo del hero.
// Pasa por detrás del titular y corre 1440px cada 34 s; en celular y con movimiento reducido queda
// quieta. Es un script clásico (no un módulo) para que la cinta se dibuje también al abrir el
// index.html con doble clic. El botón de pausa lo pone ui.js en la esquina de .hero-text; si ui.js
// no carga (la página abierta como archivo), la cinta pone su propio botón con las mismas clases.
(() => {
const cv = document.querySelector('canvas.hero__ribbon');
const hero = cv && cv.closest('.hero');
if (cv && hero) {
  const ctx = cv.getContext('2d');
  const P = 1440, STEP = 24, N = 24, W = 70, BOX = 540, SPEED = P / 34000;
  const w = (x) => (2 * Math.PI * x) / P;
  const C = (x) => 270 + 92 * Math.sin(w(x) + 0.6) + 22 * Math.sin(w(x) * 2 - 0.4);
  const giro = (x) => Math.cos(w(x) + 1.1);
  const tw = (x) => 9 * Math.sin(w(x) * 2);
  const STOPS = [[0, '#2d7bff'], [0.3, '#5fa8ff'], [0.55, '#2ee6d6'], [0.78, '#3df0a0'], [1, '#2d7bff']];
  const still = () => matchMedia('(prefers-reduced-motion: reduce)').matches || matchMedia('(max-width: 639px)').matches;

  // cy: el centro de la cinta, en px del canvas. Por defecto, a la altura del final del titular, así
  // la cinta cruza por detrás del texto; con --cinta-top (celular) va a esa fracción del hero.
  const lead = hero.querySelector('.hero__lead') || hero.querySelector('h1');
  let vw = 0, vh = 0, dpr = 1, cy = 0;
  const size = () => {
    const r = cv.getBoundingClientRect(), hr = hero.getBoundingClientRect();
    const cs = getComputedStyle(cv);
    const frac = parseFloat(cs.getPropertyValue('--cinta-top'));
    const dy = parseFloat(cs.getPropertyValue('--cinta-dy')) || 0;
    if (Number.isFinite(frac)) cy = hr.height * frac - (r.top - hr.top) + BOX / 2;
    else cy = (lead ? lead.getBoundingClientRect().top : hr.top + hr.height / 3) - r.top + dy;
    dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    vw = r.width; vh = r.height;
    cv.width = Math.round(vw * dpr); cv.height = Math.round(vh * dpr);
  };

  // la misma caja que el dibujo original (540px de alto), escalada desde su centro en pantallas anchas
  const draw = (o) => {
    const s = Math.max(vw / P, 1);
    const top = cy - (BOX * s) / 2;
    const ox = (vw - P * s) / 2;
    const X0 = Math.floor((o + (-ox) / s) / STEP) * STEP - STEP;
    const X1 = o + (vw - ox) / s + STEP;
    const sx = (X) => ox + s * (X - o), sy = (y) => top + s * y;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, vw, vh);
    const g0 = Math.floor(o / P) * P - P;
    const grad = ctx.createLinearGradient(sx(g0), 0, sx(g0 + 4 * P), 0);
    for (let k = 0; k < 4; k++) for (const [t, c] of STOPS) grad.addColorStop(Math.min(1, (k + t) / 4), c);
    ctx.strokeStyle = grad; ctx.fillStyle = grad;
    // la superficie de la cinta
    ctx.globalAlpha = 0.14;
    ctx.beginPath();
    for (let X = X0; X <= X1; X += STEP) { const y = C(X) - W * giro(X) - tw(X); X === X0 ? ctx.moveTo(sx(X), sy(y)) : ctx.lineTo(sx(X), sy(y)); }
    for (let X = Math.ceil(X1 / STEP) * STEP; X >= X0; X -= STEP) ctx.lineTo(sx(X), sy(C(X) + W * giro(X) + tw(X)));
    ctx.closePath(); ctx.fill();
    // las 24 líneas que giran
    for (let k = 0; k < N; k++) {
      const f = -1 + (2 * k) / (N - 1), edge = Math.abs(f) > 0.9;
      ctx.globalAlpha = edge ? 0.9 : 0.28 + 0.3 * (1 - Math.abs(f));
      ctx.lineWidth = (edge ? 1.6 : 0.9) * s;
      ctx.beginPath();
      for (let X = X0; X <= X1; X += STEP) { const y = C(X) + f * (W * giro(X) + tw(X)); X === X0 ? ctx.moveTo(sx(X), sy(y)) : ctx.lineTo(sx(X), sy(y)); }
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
  };

  // el reloj corre desde la carga; pausado, se congela donde está
  let shift = 0, paused = false, last = performance.now(), raf = 0, seen = true, off = () => {};
  const tick = (now) => {
    if (!paused) shift = (shift + (now - last) * SPEED) % P;
    last = now;
    if (seen) draw(shift);
    raf = requestAnimationFrame(tick);
  };
  const ctl = { pause() { paused = true; }, resume() { paused = false; } };
  const box = hero.querySelector('.hero-text');

  // sin ui.js (abierta como archivo): un botón propio, con las clases y el lugar del de ui.js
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

  let live = false, gen = 0;
  const addPause = () => {
    const my = ++gen;
    import(new URL('assets/ui/ui.js', document.baseURI).href)
      .then((m) => { if (my === gen && live) off = m.pausable(box, ctl); })
      .catch(() => { if (my === gen && live) off = ownPause(); });
  };
  const apply = () => {
    size();
    if (still()) {
      cancelAnimationFrame(raf); raf = 0;
      if (live) { gen++; off(); off = () => {}; live = false; paused = false; }
      draw(0);
      return;
    }
    if (!live) {
      live = true; last = performance.now();
      raf = requestAnimationFrame(tick);
      addPause();
    }
    draw(shift);
  };
  new IntersectionObserver((es) => { seen = es[0].isIntersecting; }).observe(hero);
  apply();
  // la letra o el tamaño cambian el lugar del titular: se vuelve a medir
  let rt = 0;
  const later = () => { clearTimeout(rt); rt = setTimeout(apply, 120); };
  addEventListener('resize', later);
  if (typeof ResizeObserver === 'function') new ResizeObserver(later).observe(hero.querySelector('.hero__c') || hero);
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(later);
  matchMedia('(prefers-reduced-motion: reduce)').addEventListener('change', apply);
}
})();
