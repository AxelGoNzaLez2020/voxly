// Las voces de la sección #voces. La voz elegida (con los botones de arriba o tocando un orbe del costado) pasa al
// orbe grande; el estilo cambia el ritmo del orbe y el de la frase. Los orbes los dibuja js/orbes.js (WebGL, con su
// respaldo); este script les dice qué hacer: en reposo se mueven lento, al cambiar de voz o de estilo "piensan" un
// momento (giran algo más rápido) mientras sus colores pasan suave a los de la voz nueva, con el puntero o el foco
// sobre el botón de reproducir "escuchan" (laten suave), y mientras suena el ejemplo "hablan": se mueven más rápido,
// se deforman según el volumen y el orbe grande respira con la voz (--amp, hasta 1,04).
// El botón del orbe muestra la frase palabra por palabra. Sin grabación, cada palabra es un golpe de voz; con
// grabación (y la página servida, no abierta como archivo), el volumen es el del audio, leído con un AnalyserNode.
// Este script pone el botón de pausa (el de ui.js, o uno propio si la página se abrió como archivo). Con movimiento
// reducido, o en pausa, la frase igual se enciende pero los orbes quedan quietos.
// Audio: cuando estén las grabaciones, va la ruta de cada una en VOCES[i].audio, por estilo, por ejemplo
// audio: { alegre: 'audio/femenina-alegre.mp3', normal: 'audio/femenina-normal.mp3', serio: 'audio/femenina-serio.mp3' }.
// Sin ruta no se pide ningún archivo. Script clásico: funciona también con la página abierta como archivo.
(() => {
  const root = document.getElementById('voces');
  if (!root) return;

  const VOCES = [
    { nombre: 'Voz femenina', de: 'de la voz femenina', elegir: 'Elegir la voz femenina', meta: 'Oficial, con acento paraguayo · Desde el plan Plus', audio: null },
    { nombre: 'Voz masculina', de: 'de la voz masculina', elegir: 'Elegir la voz masculina', meta: 'Oficial, con acento paraguayo · Desde el plan Plus', audio: null },
    { nombre: 'Tu propia voz', de: 'de tu propia voz', elegir: 'Elegir tu propia voz', meta: 'La de alguien de tu equipo, con 2 minutos de audio · Plan Signature', audio: null },
  ];
  // los cuatro tonos de cada voz, del más oscuro al más claro (los mismos de --cd, --c1, --c2 y --c3 en la página)
  const PALETAS = [
    ['#1d3fa8', '#2563eb', '#7dd3fc', '#e6f6ff'],
    ['#0e6b34', '#16a34a', '#5eead4', '#e3fbf6'],
    ['#1739a6', '#1d4ed8', '#86efac', '#f0fdf4'],
  ];
  // ritmo: ms por palabra; giro: la velocidad del orbe grande (1 = la de reposo)
  const ESTILOS = { alegre: { ritmo: 240, giro: 1.4 }, normal: { ritmo: 300, giro: 1 }, serio: { ritmo: 370, giro: 0.7 } };
  const COSTADO = 0.6;   // los orbes de los costados, más despacio

  const q = (s) => root.querySelector(s);
  const panel = q('.ui-try');
  const host = q('.vx-try__b');
  const tabs = [...root.querySelectorAll('[data-voz]')];
  const chips = [...root.querySelectorAll('[data-estilo]')];
  const main = q('.vx-main');
  const orb = q('.vx-orb--main');
  const sides = [...root.querySelectorAll('.vx-orb--side')];
  const play = q('.vx-call');
  const who = q('.vx-try__who');
  const meta = q('.vx-try__meta');
  const frase = q('.vx-frase');
  if (!panel || !host || !main || !orb || !play || !who || !meta || !frase || tabs.length !== VOCES.length || !chips.length) return;

  const reduce = matchMedia('(prefers-reduced-motion: reduce)');
  let v = 0, estilo = 'normal', paused = false, run = null, calma = 0, primera = true;
  const quieto = () => paused || reduce.matches;

  // los orbes: el grande y los dos de los costados, cada uno con su semilla (sin js/orbes.js queda el degradé del CSS)
  const crear = (el, semilla) => (window.VxOrbes && window.VxOrbes.crear(el, { semilla })) || null;
  const oMain = crear(orb, 11);
  const oSides = sides.map((s, i) => crear(s, i ? 77 : 42));
  const orbes = [oMain, ...oSides].filter(Boolean);

  // la frase, palabra por palabra
  const palabras = frase.textContent.trim().split(/\s+/);
  frase.replaceChildren(...palabras.flatMap((p, i) => {
    const s = document.createElement('span');
    s.className = 'vx-w';
    s.textContent = p;
    return i ? [document.createTextNode(' '), s] : [s];
  }));
  const ws = [...frase.querySelectorAll('.vx-w')];

  // el ritmo de los orbes: el grande según el estilo, los costados más lentos
  const ritmos = () => {
    if (oMain) oMain.ritmo(ESTILOS[estilo].giro);
    oSides.forEach((o) => o && o.ritmo(COSTADO));
  };

  const ICON_PLAY = '<svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path d="M8.5 5.6v12.8a.6.6 0 0 0 .9.5l10.2-6.4a.6.6 0 0 0 0-1L9.4 5.1a.6.6 0 0 0-.9.5z" fill="currentColor"/></svg>';
  const ICON_STOP = '<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true"><rect x="6.5" y="6.5" width="11" height="11" rx="2" fill="currentColor"/></svg>';
  const boton = () => {
    play.innerHTML = run ? ICON_STOP : ICON_PLAY;
    play.setAttribute('aria-label', run ? 'Detener el ejemplo' : `Reproducir el ejemplo ${VOCES[v].de}`);
  };

  // el orbe vuelve a su tamaño de a poco
  const bajar = () => {
    cancelAnimationFrame(calma);
    let amp = parseFloat(main.style.getPropertyValue('--amp')) || 0;
    const paso = () => {
      amp *= 0.82;
      if (amp < 0.01) { main.style.removeProperty('--amp'); calma = 0; return; }
      main.style.setProperty('--amp', amp.toFixed(3));
      calma = requestAnimationFrame(paso);
    };
    calma = requestAnimationFrame(paso);
  };

  // el volumen de una grabación, de 0 a 1 (solo con la página servida: abierta como archivo, el audio pasado por
  // Web Audio sonaría mudo)
  let oido = null;
  const medidor = (a) => {
    if (location.protocol === 'file:') return null;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return null;
      oido = oido || new AC();
      if (oido.state === 'suspended') oido.resume();
      const an = oido.createAnalyser();
      an.fftSize = 1024;
      oido.createMediaElementSource(a).connect(an);
      an.connect(oido.destination);
      const buf = new Float32Array(an.fftSize);
      return () => {
        an.getFloatTimeDomainData(buf);
        let s = 0;
        for (let i = 0; i < buf.length; i++) s += buf[i] * buf[i];
        return Math.min(1, Math.sqrt(s / buf.length) * 4);
      };
    } catch (e) { return null; }
  };

  const fin = () => {
    if (!run) return;
    const r = run;
    run = null;
    r.timers.forEach(clearTimeout);
    cancelAnimationFrame(r.raf);
    if (r.audio) { r.audio.pause(); r.audio.removeAttribute('src'); }
    main.classList.remove('is-talking');
    frase.classList.remove('is-on');
    ws.forEach((w) => w.classList.remove('is-dicha'));
    if (oMain) oMain.habla(false);
    bajar();
    boton();
  };

  const decir = () => {
    fin();
    cancelAnimationFrame(calma);
    const r = { timers: [], raf: 0, audio: null, nivel: null, obj: 0, amp: 0 };
    run = r;
    frase.classList.add('is-on');
    main.classList.add('is-talking');
    if (oMain) oMain.habla(true);
    boton();

    // sin grabación, cada palabra es un golpe de voz: el orbe se agranda y vuelve
    const golpe = (w) => { w.classList.add('is-dicha'); if (!r.nivel) r.obj = 0.55 + Math.random() * 0.45; };
    const tick = () => {
      if (run !== r) return;
      r.obj = quieto() ? 0 : (r.nivel ? r.nivel() : r.obj * 0.93);
      r.amp += (r.obj - r.amp) * 0.22;
      main.style.setProperty('--amp', r.amp.toFixed(3));
      if (oMain) oMain.volumen(r.amp);
      r.raf = requestAnimationFrame(tick);
    };
    r.raf = requestAnimationFrame(tick);

    // las palabras, al ritmo del estilo; con grabación, repartidas a lo largo del audio
    const repartir = (total) => {
      const pausa = (w) => /[.,?!]$/.test(w.textContent);
      const pesos = ws.map((w) => 1 + (pausa(w) ? 0.9 : 0));
      const paso = total ? total / pesos.reduce((a, b) => a + b, 0) : ESTILOS[estilo].ritmo;
      let at = total ? 0 : 250;
      ws.forEach((w, i) => { r.timers.push(setTimeout(() => golpe(w), at)); at += paso * pesos[i]; });
      if (!total) r.timers.push(setTimeout(fin, at + 600));
    };

    const src = VOCES[v].audio && VOCES[v].audio[estilo];
    if (src) {
      const a = new Audio(src);
      r.audio = a;
      r.nivel = medidor(a);
      a.addEventListener('loadedmetadata', () => { if (run === r) repartir(a.duration * 1000); }, { once: true });
      a.addEventListener('ended', () => { if (run === r) setTimeout(fin, 400); }, { once: true });
      a.addEventListener('error', () => { if (run === r) fin(); }, { once: true });
      a.play().catch(() => { if (run === r) fin(); });
    } else {
      repartir(0);
    }
  };

  const render = () => {
    fin();
    const n = VOCES.length;
    tabs.forEach((t, i) => t.setAttribute('aria-pressed', String(i === v)));
    chips.forEach((c) => c.setAttribute('aria-pressed', String(c.dataset.estilo === estilo)));
    orb.dataset.paleta = String(v);
    const vecinos = [(v - 1 + n) % n, (v + 1) % n];
    sides.forEach((s, i) => {
      s.dataset.paleta = String(vecinos[i]);
      s.setAttribute('aria-label', VOCES[vecinos[i]].elegir);
    });
    // los colores pasan suave a los de la voz nueva (la primera vez, de una) y el orbe grande "piensa" un momento
    if (oMain) { oMain.colores(PALETAS[v], primera); if (!primera) oMain.piensa(); }
    oSides.forEach((o, i) => o && o.colores(PALETAS[vecinos[i]], primera));
    primera = false;
    who.textContent = VOCES[v].nombre;
    meta.textContent = VOCES[v].meta;
    boton();
    ritmos();
  };

  // la pausa de los orbes
  const ctl = {
    pause() { paused = true; panel.classList.add('is-paused'); orbes.forEach((o) => o.pausa(true)); },
    resume() { paused = false; panel.classList.remove('is-paused'); orbes.forEach((o) => o.pausa(false)); },
  };
  // sin ui.js (abierta como archivo): un botón propio, con las clases y el lugar del de ui.js
  const ownPause = () => {
    if (host.querySelector(':scope > .loop-pause')) return;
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
    host.append(btn);
  };
  if (!reduce.matches) {
    import(new URL('assets/ui/ui.js', document.baseURI).href)
      .then((m) => m.pausable(host, ctl))
      .catch(ownPause);
  }

  // con el puntero o el foco del teclado sobre el botón, el orbe grande "escucha"
  const oye = (si) => { if (oMain) oMain.escucha(si); };
  play.addEventListener('pointerenter', () => oye(true));
  play.addEventListener('pointerleave', () => oye(false));
  play.addEventListener('focus', () => oye(play.matches(':focus-visible')));
  play.addEventListener('blur', () => oye(false));

  play.addEventListener('click', () => (run ? fin() : decir()));
  tabs.forEach((t, i) => t.addEventListener('click', () => { v = i; render(); }));
  chips.forEach((c) => c.addEventListener('click', () => { estilo = c.dataset.estilo; render(); }));
  sides.forEach((s) => s.addEventListener('click', () => { v = Number(s.dataset.paleta); render(); }));
  render();
})();
