// Las secciones que pidió el cliente en diciembre de 2026: la calculadora y la comparación de los precios, la llamada que
// arma el pedido y las cinco llamadas a la vez, la vista previa del chat de la demo, el celular con los avisos de Voxly y
// las preguntas que se abren de a una. Todo corre desde que carga la página (no espera a que se vea); con movimiento
// reducido queda quieto en su cuadro completo. Cada animación tiene su botón de pausa, que aparece solo al llegar con el
// teclado, como las demás de la página. Script clásico: funciona también con la página abierta como archivo.
(() => {
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (!reduce) document.documentElement.classList.add('vx-anima');
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const fmt = (n) => n.toLocaleString('es-PY');
  const dos = (n) => String(n).padStart(2, '0');
  const mmss = (s) => `${dos(Math.floor(s / 60))}:${dos(s % 60)}`;

  // un reloj para todas las escenas: avanza solo lo que no está en pausa
  const escenas = [];
  let antes = performance.now();
  if (!reduce) setInterval(() => {
    const ahora = performance.now();
    const dt = Math.min(ahora - antes, 250);
    antes = ahora;
    for (const e of escenas) if (!e.quieta && e.visible) e.tick(dt);
  }, 100);
  // cada escena corre solo mientras se ve (empieza a la vista, con todo lo suyo mostrado, y sigue desde ahí)
  const vista = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((es) => es.forEach((x) => { const e = escenas.find((s) => s.el === x.target); if (e) e.visible = x.isIntersecting; }))
    : null;
  const escena = (tick, el) => {
    const e = { el, quieta: false, visible: !vista, tick, pause() { e.quieta = true; el && el.classList.add('is-quieto'); }, resume() { e.quieta = false; el && el.classList.remove('is-quieto'); } };
    escenas.push(e);
    if (vista && el) vista.observe(el);
    return e;
  };

  // el botón de pausa, con las clases y el lugar de los del kit
  const PAUSA = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5h2v9H5zM9 3.5h2v9H9z" fill="currentColor"/></svg>';
  const SEGUIR = '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" fill="currentColor"/></svg>';
  const pausa = (host, ...ctls) => {
    if (reduce || !host || host.querySelector(':scope > .loop-pause')) return;
    let quieta = false;
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'ui-pause loop-pause';
    btn.setAttribute('aria-label', 'Pausar la animación');
    const show = () => {
      btn.innerHTML = quieta ? SEGUIR : PAUSA;
      btn.setAttribute('aria-pressed', String(quieta));
      btn.title = quieta ? 'Reanudar la animación' : 'Pausar la animación';
      btn.classList.toggle('is-paused', quieta);
    };
    btn.addEventListener('click', () => { quieta = !quieta; ctls.forEach((c) => (quieta ? c.pause() : c.resume())); show(); });
    show();
    if (getComputedStyle(host).position === 'static') host.style.position = 'relative';
    host.append(btn);
  };

  // las barras de las ondas (llamada en vivo y llamadas en curso)
  $$('[data-barras]').forEach((el) => {
    let html = '';
    for (let i = 0, n = +el.dataset.barras; i < n; i++) {
      const h = 22 + Math.round(70 * Math.abs(Math.sin(i * 1.7) * Math.cos(i * 0.45)));
      html += `<b style="height:${h}%;animation-delay:${(-(i * 0.09) % 1.1).toFixed(2)}s"></b>`;
    }
    el.innerHTML = html;
  });

  /* ------------------------------------------------------------ precios */
  /* Pulpi recomienda el plan: en computadora y tablet se sienta en la esquina de arriba del plan que marca la
     calculadora; en celular se asoma por el borde. Al cambiar de plan, espera a que la calculadora se quede quieta y
     da un solo salto (en arco, con un aplastón al caer); en celular, si el otro plan está lejos, se esconde y aparece
     allá. Nunca corre nada de lugar: el espacio arriba de las tarjetas es fijo. */
  function pulpiPlan() {
    const sec = $('#precios');
    const caja = sec && $('[data-ppl]', sec);
    const nube = sec && $('[data-ppl-nube]', sec);
    const grid = caja && caja.parentElement;
    if (!caja || !nube || !grid || !caja.animate) return null;
    const salto = $('.vx-ppl__salto', caja);
    const num = $('[data-ppl-n]', nube);
    const celu = () => innerWidth < 640;
    let plan = null, quiere = null, pos = null, listo = false, saltando = false, espera = 0;

    const lugar = (p) => {
      const c = $(`[data-plan="${p}"]`, grid);
      const w = caja.offsetWidth, gw = grid.clientWidth;
      if (celu()) return { x: c.offsetLeft + 14, y: c.offsetTop - Math.round(w * 0.8) };
      // el cuerpo sobre la esquina derecha; el dibujo (del tentáculo izquierdo a la mano que saluda) dentro de la grilla
      const x = Math.max(-Math.round(0.07 * w), Math.min(c.offsetLeft + c.offsetWidth - Math.round(0.87 * w), gw - Math.round(0.98 * w)));
      return { x, y: c.offsetTop - Math.round(w * 0.554) };
    };
    const ponerNube = (q) => {
      const w = caja.offsetWidth, bw = nube.offsetWidth, bh = nube.offsetHeight, gw = grid.clientWidth;
      let x, y, der;
      if (celu()) {
        x = q.x + w + 16; der = true;
        y = q.y + Math.round(w * 0.42) - Math.round(bh / 2);
      } else {
        // a la izquierda de Pulpi; si no entra (el primer plan), a su derecha
        x = q.x + Math.round(0.12 * w) - bw; der = false;
        if (x < 0) { x = q.x + Math.round(1.02 * w); der = true; }
        if (x + bw > gw) x = gw - bw;
        // a la altura de la cabeza, sin pasar el borde de arriba de las tarjetas
        y = Math.min(q.y + Math.round(0.04 * w), q.y + Math.round(0.554 * w) - bh - 6);
      }
      nube.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      nube.classList.toggle('is-der', der);
      nube.classList.toggle('is-izq', !der);
    };
    const ubicar = () => {
      if (!plan) return;
      pos = lugar(plan);
      caja.style.transform = `translate(${pos.x}px, ${pos.y}px)`;
      ponerNube(pos);
    };

    const saltar = async () => {
      if (saltando || quiere === plan) return;
      saltando = true;
      nube.classList.remove('is-visible');
      const de = pos;
      plan = quiere;
      const a = lugar(plan);
      pos = a;
      caja.style.transform = `translate(${a.x}px, ${a.y}px)`;
      if (!reduce && de) {
        const T = (p) => `translate(${p.x}px, ${p.y}px)`;
        const lejos = Math.hypot(a.x - de.x, a.y - de.y) > 420;
        try {
          if (lejos) {
            await caja.animate([
              { transform: T(de), opacity: 1 },
              { transform: `translate(${de.x}px, ${de.y + 34}px)`, opacity: 0, offset: 0.42 },
              { transform: `translate(${a.x}px, ${a.y + 34}px)`, opacity: 0, offset: 0.58 },
              { transform: T(a), opacity: 1 },
            ], { duration: 760, easing: 'cubic-bezier(.3, .7, .4, 1)' }).finished;
          } else {
            // un salto bajo: la cabeza nunca sube hasta el título ni la calculadora
            const head = $('.vx-precios__head', sec);
            const libre = head ? Math.min(de.y, a.y) - (head.getBoundingClientRect().bottom - grid.getBoundingClientRect().top) - 4 : 30;
            const ms = 640, alto = Math.round(Math.max(14, Math.min(34, libre + 12)));
            caja.animate([{ transform: T(de) }, { transform: T(a) }], { duration: ms, easing: 'cubic-bezier(.45, .05, .35, 1)' });
            await salto.animate([
              { transform: 'translateY(0) scale(1, 1)', easing: 'cubic-bezier(.2, .7, .35, 1)' },
              { transform: `translateY(-${alto}px) scale(.97, 1.03)`, offset: 0.46, easing: 'cubic-bezier(.6, 0, .85, .45)' },
              { transform: 'translateY(0) scale(1.07, .9)', offset: 0.84, easing: 'ease-out' },
              { transform: 'translateY(0) scale(1, 1)' },
            ], { duration: ms + 120 }).finished;
          }
        } catch (e) { /* una animación cortada no frena nada */ }
      }
      saltando = false;
      if (quiere !== plan) { saltar(); return; }
      ponerNube(pos);
      if (listo) nube.classList.add('is-visible');
    };

    const mostrar = () => {
      if (listo) return;
      listo = true;
      if (io) io.disconnect();
      ubicar();
      caja.classList.add('is-listo');
      if (!reduce) caja.classList.add('is-entra');
      setTimeout(() => { if (!saltando) { ponerNube(pos); nube.classList.add('is-visible'); } }, reduce ? 0 : 520);
    };

    sec.classList.add('has-ppl');
    // aparece cuando la tarjeta que recomienda ya está a la vista (y terminó de entrar)
    const enVista = new Set();
    let tMostrar = 0, io = null;
    const intentar = () => { if (!listo && enVista.has(quiere || plan)) { clearTimeout(tMostrar); tMostrar = setTimeout(mostrar, 700); } };
    if (!reduce && 'IntersectionObserver' in window) {
      io = new IntersectionObserver((es) => {
        es.forEach((e) => (e.isIntersecting ? enVista.add(e.target.dataset.plan) : enVista.delete(e.target.dataset.plan)));
        intentar();
      }, { threshold: 0.35 });
      $$('[data-plan]', grid).forEach((c) => io.observe(c));
    } else {
      requestAnimationFrame(mostrar);
    }
    if (typeof ResizeObserver === 'function') new ResizeObserver(() => { if (!saltando) ubicar(); }).observe(grid);

    return {
      ir(p, n) {
        num.textContent = fmt(n);
        if (!plan) { plan = quiere = p; ubicar(); return; }
        if (listo && nube.classList.contains('is-visible')) ponerNube(pos);
        quiere = p;
        intentar();
        clearTimeout(espera);
        if (p !== plan) espera = setTimeout(saltar, reduce ? 0 : 280);
      },
    };
  }

  const rango = $('#vx-conv');
  if (rango) {
    const out = $('#vx-conv-out');
    const res = $('#vx-calc-res');
    const planes = $$('#precios [data-plan]');
    const calc = () => {
      const n = +rango.value;
      rango.style.setProperty('--pct', `${((n - rango.min) / (rango.max - rango.min)) * 100}%`);
      out.textContent = fmt(n);
      let plan = 'signature';
      let txt;
      if (n <= 1000) { plan = 'start'; txt = 'Con esa cantidad te conviene <b>Start</b>: incluye 1.000 por mes, sin costo extra.'; }
      else if (n <= 3000) { plan = 'plus'; txt = 'Con esa cantidad te conviene <b>Plus</b>: incluye 3.000 por mes, sin costo extra.'; }
      else if (n <= 8000) txt = 'Con esa cantidad te conviene <b>Signature</b>: incluye 8.000 por mes, sin costo extra.';
      else txt = `Con esa cantidad te conviene <b>Signature</b>, más unos US$ ${fmt(Math.round((n - 8000) * 0.05))} por mes de extra.`;
      res.innerHTML = txt;
      planes.forEach((c) => {
        const on = c.dataset.plan === plan;
        c.classList.toggle('is-tuyo', on);
        const t = $('.vx-tuyo', c);
        if (t) t.hidden = !on;
      });
      if (pulpi) pulpi.ir(plan, n);
    };
    const pulpi = pulpiPlan();
    rango.addEventListener('input', calc);
    calc();
  }
  const comp = $('#vx-comp');
  const abrirComp = $('.vx-comparar');
  if (comp && abrirComp && typeof comp.showModal === 'function') {
    abrirComp.hidden = false;
    abrirComp.addEventListener('click', () => comp.showModal());
    $('.vx-comp__x', comp).addEventListener('click', () => comp.close());
    comp.addEventListener('click', (e) => { if (e.target === comp) comp.close(); });
  }
  const top = $('#precios .vx-plan--top');
  // la misma pausa (solo con el teclado) frena el borde que gira y a Pulpi
  const pp = $('#precios [data-ppl]');
  if (top) pausa(top, { pause: () => top.classList.add('is-quieto'), resume: () => top.classList.remove('is-quieto') },
    { pause: () => pp && pp.classList.add('is-quieto'), resume: () => pp && pp.classList.remove('is-quieto') });

  /* ------------------------------------------------------------ llamadas */
  const llamada = $('.ui-vx-llamada');
  if (llamada) {
    const pasos = $$('[data-paso]', llamada).map((el) => ({ el, t: +el.dataset.paso }));
    const reloj = $('.vx-ll__reloj', llamada);
    const CICLO = 12000;
    const FIN = 11200;
    if (reduce) pasos.forEach((p) => p.el.classList.add('is-on'));
    else {
      let t = 7200; // empieza con la llamada entera a la vista
      const pintar = () => {
        pasos.forEach((p) => p.el.classList.toggle('is-on', t >= p.t && t < FIN));
        reloj.textContent = mmss(38 + Math.floor(Math.min(t, FIN) / 1000));
      };
      const e = escena((dt) => { t = (t + dt) % CICLO; pintar(); }, llamada);
      pintar();
      pausa(llamada.parentElement, e);
    }
  }
  const lineas = $('.ui-vx-lineas');
  if (lineas && !reduce) {
    const tiempos = $$('time[data-s]', lineas).map((el) => ({ el, s: +el.dataset.s }));
    let acc = 0;
    const e = escena((dt) => {
      acc += dt;
      while (acc >= 1000) {
        acc -= 1000;
        tiempos.forEach((x) => { x.s = x.s >= 299 ? 4 : x.s + 1; x.el.textContent = mmss(x.s); });
      }
    }, lineas);
    pausa(lineas, e);
  }

  /* ------------------------------------------------------------ demo: la vista previa del chat */
  const chat = $('.ui-vx-chat');
  const form = $('.vx-form');
  if (chat && form) {
    // cada rubro: el nombre de ejemplo, su carta, la hora del primer mensaje y dos charlas que se turnan sin fin.
    // c: el cliente; v: Voxly. {n} es el nombre del negocio (el que se escribe en el formulario), {p} el número de
    // pedido; 'doc' suma la carta en PDF y 'ubi', la ubicación que manda el cliente
    const RUBROS = {
      'Restaurante': { nombre: 'Restaurante del Lago', carta: 'Carta del día', hora: 20 * 60 + 31, charlas: [
        [['c', 'Hola, ¿hacen delivery hoy?'],
          ['v', '¡Hola! Gracias por escribir a {n}. Sí, hacemos delivery hasta las 23:30. ¿Te paso la carta?', 'doc'],
          ['c', 'Dale, ¿qué platos tienen hoy?'],
          ['v', 'Hoy hay milanesa con puré, pollo al horno y ñoquis. ¿Cuál te anoto?'],
          ['c', 'Una milanesa con puré, por favor'],
          ['v', 'Anotada. ¿Me pasás tu ubicación para el envío?'],
          ['c', '', 'ubi'],
          ['v', 'Gracias. Tu pedido #{p} ya está en cocina.']],
        [['c', '¿Tienen mesa para 4 el sábado a la noche?'],
          ['v', 'Sí, hay lugar a las 21:00. ¿A nombre de quién la reservo?'],
          ['c', 'A nombre de Ana Benítez'],
          ['v', 'Listo, Ana: mesa para 4 el sábado a las 21:00. Ese día te mandamos un recordatorio.']],
      ] },
      'Pizzería': { nombre: 'Pizzería del Lago', carta: 'Carta de pizzas', hora: 20 * 60 + 36, charlas: [
        [['c', 'Hola, ¿hacen delivery hoy?'],
          ['v', '¡Hola! Gracias por escribir a {n}. Sí, hacemos delivery hasta las 23:30. ¿Te paso la carta?', 'doc'],
          ['c', 'Dale, una grande de muzzarella'],
          ['v', 'Anotada: una grande de muzzarella. ¿Te la mandamos o pasás a retirar?'],
          ['c', 'Mandámela, por favor'],
          ['c', '', 'ubi'],
          ['v', 'Gracias. Tu pedido #{p} ya está en el horno.']],
        [['c', '¿Hasta qué hora toman pedidos hoy?'],
          ['v', 'Hoy tomamos pedidos hasta las 23:30. ¿Querés que te anote algo?'],
          ['c', 'Más tarde te escribo, gracias'],
          ['v', 'De nada. Acá te esperamos.']],
      ] },
      'Hamburguesería': { nombre: 'Hamburguesería del Lago', carta: 'Carta de hamburguesas', hora: 20 * 60 + 42, charlas: [
        [['c', 'Hola, ¿están abiertos?'],
          ['v', '¡Hola! Gracias por escribir a {n}. Sí, atendemos hasta las 23:30. ¿Te paso la carta?', 'doc'],
          ['c', 'Dale, una doble con papas'],
          ['v', 'Anotada: una doble con papas. ¿Te la mandamos o pasás a retirar?'],
          ['c', 'Paso a retirar a las 21:30'],
          ['v', 'Perfecto. Tu pedido #{p} va a estar listo a las 21:30.']],
        [['c', '¿Tienen opción vegetariana?'],
          ['v', 'Sí, la de lentejas con queso, también con papas. ¿Te la anoto?'],
          ['c', 'Sí, para retirar'],
          ['v', 'Anotada. Tu pedido #{p} va a estar listo en 20 minutos.']],
      ] },
      'Cafetería': { nombre: 'Café del Lago', carta: 'Carta de cafetería', hora: 8 * 60 + 14, charlas: [
        [['c', 'Hola, ¿tienen algo para desayunar?'],
          ['v', '¡Hola! Gracias por escribir a {n}. Sí, servimos desayunos hasta las 11:00. ¿Te paso la carta?', 'doc'],
          ['c', 'Dale, un cocido con chipa'],
          ['v', 'Anotado: un cocido con chipa. ¿Para tomar acá o para llevar?'],
          ['c', 'Para llevar, paso en 15 minutos'],
          ['v', 'Listo. Tu pedido #{p} te espera en el mostrador.']],
        [['c', '¿Hacen tortas por encargo?'],
          ['v', 'Sí, con dos días de aviso. ¿Para qué día la necesitás?'],
          ['c', 'Para el viernes a la tarde'],
          ['v', 'Anotado para el viernes. Te escribimos para elegir el sabor.']],
      ] },
      'Otro': { nombre: 'Tu negocio', carta: 'Catálogo', act: 'Actualizado hoy', hora: 10 * 60 + 12, charlas: [
        [['c', 'Hola, ¿están atendiendo?'],
          ['v', '¡Hola! Gracias por escribir a {n}. Sí, ¿en qué te ayudo? Te paso nuestro catálogo.', 'doc'],
          ['c', 'Gracias. ¿Tienen turno para mañana?'],
          ['v', 'Sí, mañana hay lugar a las 10:00 y a las 16:30. ¿Cuál te queda mejor?'],
          ['c', 'A las 16:30'],
          ['v', 'Listo, tu turno quedó para mañana a las 16:30. Te mandamos un recordatorio.']],
        [['c', '¿Cuál es el horario de hoy?'],
          ['v', 'Hoy atendemos de 8:00 a 18:00. ¿Te ayudo con algo más?'],
          ['c', 'No, gracias'],
          ['v', 'De nada. ¡Que tengas un lindo día!']],
      ] },
    };
    const negocio = $('#f-negocio', form);
    const rubro = () => (form.querySelector('input[name="rubro"]:checked') || {}).value || 'Restaurante';
    const nombre = () => (negocio.value.trim() || RUBROS[rubro()].nombre).slice(0, 60);
    const ponerNombre = () => {
      const n = nombre();
      $$('[data-chat-nombre]', chat).forEach((el) => { el.textContent = n; });
      $('[data-chat-inicial]', chat).textContent = n.charAt(0).toUpperCase();
    };

    // la conversación: una lista anclada abajo que crece y empuja a los mensajes anteriores hacia arriba, donde se
    // pierden; lo que ya no se ve se borra. Arranca con una charla ya hecha, así nunca está vacía
    const body = $('[data-chat-body]', chat);
    const estado = $('[data-chat-estado]', chat);
    const dia = document.createElement('p');
    dia.className = 'vx-ch__dia';
    dia.textContent = 'Hoy';
    const ventana = document.createElement('div');
    ventana.className = 'vx-ch__ventana';
    const lista = document.createElement('div');
    lista.className = 'vx-ch__lista';
    ventana.append(lista);
    body.textContent = '';
    body.append(ventana, dia);
    body.classList.add('is-vivo');

    const OK = '<svg class="vx-ch__ok" viewBox="0 0 16 11" aria-hidden="true" focusable="false"><path d="M1 6.2l2.8 2.8L10 2.2M6.4 9l.8.8 7-7.6" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round"/></svg>';
    const hhmm = (m) => `${dos(Math.floor(m / 60) % 24)}:${dos(m % 60)}`;
    let G = null, reloj = 0, pedido = 131, escribiendo = null, anim = null, animNuevo = null;
    const nombreEn = () => { const b = document.createElement('b'); b.dataset.chatNombre = ''; b.textContent = nombre(); return b; };
    const burbuja = ([quien, texto, extra]) => {
      const p = document.createElement('p');
      p.className = `vx-ch__m vx-ch__m--${quien}${extra === 'ubi' ? ' vx-ch__m--ubi' : ''}`;
      if (extra === 'ubi') {
        p.innerHTML = '<span class="vx-ch__mapa" aria-hidden="true"><i></i></span><span class="vx-ch__ubi"><b>Ubicación</b><small>Km 7, Ciudad del Este</small></span>';
      } else {
        const s = document.createElement('span');
        texto.split('{n}').forEach((parte, i) => {
          if (i) s.append(nombreEn());
          if (parte.includes('{p}')) { s.append(parte.replace('{p}', String(pedido))); pedido++; } else s.append(parte);
        });
        p.append(s);
        if (extra === 'doc') {
          const d = document.createElement('span');
          d.className = 'vx-ch__doc';
          d.innerHTML = '<i>PDF</i><span><b></b><small></small></span>';
          d.querySelector('b').textContent = G.carta;
          d.querySelector('small').textContent = G.act || 'Actualizada hoy';
          p.append(d);
        }
      }
      const t = document.createElement('time');
      t.textContent = hhmm(reloj);
      if (quien === 'c') t.insertAdjacentHTML('beforeend', OK);
      p.append(t);
      if (quien === 'v') reloj += 1;
      return p;
    };
    // el cliente ve el doble visto en azul cuando Voxly leyó y se pone a escribir
    const leer = () => $$('.vx-ch__m--c:not(.is-leido)', lista).forEach((el) => el.classList.add('is-leido'));
    // lo que ya salió por arriba se borra (siempre quedan los últimos ocho)
    const podar = () => {
      const tope = ventana.getBoundingClientRect().top - 160;
      while (lista.children.length > 8 && lista.firstElementChild.getBoundingClientRect().bottom < tope) lista.firstElementChild.remove();
    };
    // un cambio en la lista sin saltos: lo que ya estaba sube de a poco lo que creció la lista; lo nuevo no viaja con
    // ella (la contra-mueve lo mismo): aparece en su lugar, así nunca queda cortado por el borde de abajo
    const empujar = (hacer, nuevo) => {
      let y0 = 0;
      if (anim) { y0 = new DOMMatrixReadOnly(getComputedStyle(lista).transform).m42 || 0; anim.cancel(); anim = null; }
      if (animNuevo) { animNuevo.finish(); animNuevo = null; }
      const h0 = lista.offsetHeight;
      hacer();
      const d = lista.offsetHeight - h0 + y0;
      const op = { duration: 460, easing: 'cubic-bezier(.22,.8,.24,1)' };
      if (Math.abs(d) > 0.5 && lista.animate) anim = lista.animate([{ transform: `translateY(${d}px)` }, { transform: 'translateY(0)' }], op);
      if (nuevo && nuevo.animate) {
        const desde = Math.abs(d) > 0.5 && anim ? -d : 0;
        animNuevo = nuevo.animate([{ opacity: 0, transform: `translateY(${desde}px) scale(.96)` }, { opacity: 0, offset: 0.5 }, { opacity: 1, transform: 'translateY(0) scale(1)' }], op);
      }
      podar();
    };
    const tipear = () => {
      leer();
      if (estado) estado.textContent = 'escribiendo…';
      const e = document.createElement('p');
      e.className = 'vx-ch__escribe';
      e.setAttribute('aria-hidden', 'true');
      e.innerHTML = '<i></i><i></i><i></i>';
      escribiendo = e;
      empujar(() => lista.append(e), e);
    };
    const decir = (m) => {
      const b = burbuja(m);
      empujar(() => { if (escribiendo) { escribiendo.remove(); escribiendo = null; } lista.append(b); }, b);
      if (m[0] === 'v' && estado) estado.textContent = 'en línea';
    };
    // el guion sin fin: las charlas se turnan; antes de cada respuesta, Voxly "escribe" un rato según lo largo del texto
    function* guion(desde) {
      for (let k = desde; ; k++) {
        const charla = G.charlas[k % G.charlas.length];
        for (let i = 0; i < charla.length; i++) {
          const m = charla[i];
          if (m[0] === 'v') { yield [700, tipear]; yield [Math.min(2100, 1000 + m[1].length * 11), () => decir(m)]; }
          else yield [i ? 1700 : 2600, () => decir(m)];
        }
        yield [0, () => { reloj += 26; }];
      }
    }
    let gen = null, paso = null, espera = 0;
    // la charla ya hecha con la que arranca (la nota del negocio arriba); con movimiento reducido, la del pedido entera
    const empezar = () => {
      G = RUBROS[rubro()];
      reloj = G.hora; pedido = 131; escribiendo = null;
      if (anim) { anim.cancel(); anim = null; }
      if (animNuevo) { animNuevo.cancel(); animNuevo = null; }
      lista.textContent = '';
      const nota = document.createElement('p');
      nota.className = 'vx-ch__nota';
      nota.append(nombreEn(), ' atiende este chat con Voxly.');
      lista.append(nota);
      const primera = reduce ? 0 : 1;
      G.charlas[primera].forEach((m) => lista.append(burbuja(m)));
      leer();
      if (estado) estado.textContent = 'en línea';
      reloj += 26;
      gen = guion(primera ? 0 : 1); paso = null; espera = 0;
      ponerNombre();
    };
    const tick = (dt) => {
      espera -= dt;
      for (let n = 0; espera <= 0 && n < 4; n++) {
        if (paso) paso[1]();
        paso = gen.next().value;
        espera += paso[0];
      }
    };
    empezar();
    negocio.addEventListener('input', ponerNombre);
    form.addEventListener('change', (ev) => { if (ev.target.name === 'rubro') empezar(); });
    if (!reduce) {
      const demo = $('#demo');
      const e = escena(tick, chat);
      pausa(chat.parentElement, e, { pause: () => demo.classList.add('is-quieto'), resume: () => demo.classList.remove('is-quieto') });
    }
  }

  /* ------------------------------------------------------------ demo: el pedido va por WhatsApp */
  // el número de Voxly que dio el cliente: el pedido de demo se abre en WhatsApp, ya escrito, listo para enviar. Si
  // falta un dato, system.js lo marca y frena el envío; con la página abierta como archivo (sin system.js) se marca acá
  const WA = '595994450320';
  if (form) {
    const aviso = $('[data-form-status]', form);
    const campos = $$('input:not([type="radio"]):not([type="hidden"]), select, textarea', form);
    const errorDe = (el) => document.getElementById((el.getAttribute('aria-describedby') || '').split(/\s+/)[0] || '_');
    const revisar = (el) => {
      const ok = el.checkValidity();
      const err = errorDe(el);
      if (ok) el.removeAttribute('aria-invalid'); else el.setAttribute('aria-invalid', 'true');
      if (err) err.hidden = ok;
      return ok;
    };
    let atento = false;
    form.addEventListener('submit', (ev) => {
      if (ev.defaultPrevented) return;
      ev.preventDefault();
      const malos = campos.filter((el) => !revisar(el));
      if (malos.length) {
        if (!atento) {
          atento = true;
          campos.forEach((el) => el.addEventListener('input', () => { if (el.getAttribute('aria-invalid') === 'true') revisar(el); }));
        }
        if (aviso) aviso.textContent = (form.dataset.fix || '').replace('{n}', malos.length);
        malos[0].focus();
        return;
      }
      const v = (n) => String((form.elements[n] && form.elements[n].value) || '').trim();
      const h = new Date().getHours();
      const saludo = h < 12 ? 'Buenos días' : h < 19 ? 'Buenas tardes' : 'Buenas noches';
      const texto = [
        `${saludo}, equipo de Voxly. Mi nombre es ${v('nombre')} y me gustaría agendar una demostración de Voxly para mi negocio.`,
        '',
        '*Datos de contacto*',
        `• Nombre: ${v('nombre')}`,
        `• Negocio: ${v('negocio')}`,
        `• Rubro: ${v('rubro') || 'Restaurante'}`,
        `• Email: ${v('email')}`,
        '',
        '¿Podrían indicarme qué días y horarios tienen disponibles para una reunión de demostración, y cuáles serían los próximos pasos?',
        '',
        'Quedo a la espera de su respuesta. Muchas gracias.',
      ].join('\n');
      const url = `https://wa.me/${WA}?text=${encodeURIComponent(texto)}`;
      const w = window.open(url, '_blank');
      if (!w) { location.href = url; return; }
      try { w.opener = null; } catch (e) { /* otra ventana: nada que hacer */ }
      if (aviso) aviso.textContent = 'Abrimos WhatsApp con tu mensaje listo: envialo desde ahí y te respondemos.';
    });
  }

  /* ------------------------------------------------------------ preguntas: el celular y la lista */
  const fecha = $('[data-cel-fecha]');
  const hora = $('[data-cel-hora]');
  if (fecha && hora) {
    const ponerHora = () => {
      const d = new Date();
      fecha.textContent = d.toLocaleDateString('es-PY', { weekday: 'long', day: 'numeric', month: 'long' }).replace(',', '');
      hora.textContent = `${dos(d.getHours())}:${dos(d.getMinutes())}`;
    };
    ponerHora();
    setInterval(ponerHora, 15000);
  }

  const AVISOS = {
    pedido: ['Nuevo pedido por WhatsApp', '2 hamburguesas para retirar a las 21:30'],
    persona: ['Voxly te pasó un chat', 'Carla Medina pide hablar con una persona'],
    resumen: ['18 chats atendidos', 'En la última hora, ninguno sin respuesta'],
    llamada: ['Llamada atendida', 'Reserva para 4 personas el sábado a las 21:00'],
    limite: ['Pasaste lo incluido del mes', 'Voxly sigue atendiendo. El extra se suma a la próxima mensualidad.'],
    sucursal: ['Pedido para la sucursal Km 7', '1 pizza grande, con delivery'],
    listo: ['Tu WhatsApp ya está conectado', 'Voxly empezó a atender a tus clientes'],
  };
  const ORDEN = ['llamada', 'listo', 'pedido', 'sucursal', 'persona', 'limite', 'resumen'];
  const notis = $('[data-notis]');
  let celular = null;
  if (notis && !reduce) {
    const CADA = 3000;
    const vivos = []; // { el, key, nace }
    let t = 0;
    let prox = CADA;
    let i = 0;
    const gap = () => parseFloat(getComputedStyle(notis).fontSize) * 0.5;
    const edad = (x) => {
      const n = Math.floor((t - x.nace) / CADA);
      return n <= 0 ? 'ahora' : `${n * 3} min`;
    };
    const ubicar = () => {
      const alto = notis.clientHeight;
      let y = 0;
      for (const x of vivos) {
        if (x.sale) continue;
        const h = x.el.offsetHeight;
        if (y + h > alto + 1) {
          x.sale = true;
          x.el.classList.add('is-sale');
          setTimeout(() => x.el.remove(), 500);
          continue;
        }
        x.el.style.setProperty('--y', `${y}px`);
        $('time', x.el).textContent = edad(x);
        y += h + gap();
      }
      for (let k = vivos.length - 1; k >= 0; k--) if (vivos[k].sale) vivos.splice(k, 1);
    };
    const crear = (key) => {
      const [tit, cuerpo] = AVISOS[key];
      const li = document.createElement('li');
      li.className = 'vx-noti';
      li.innerHTML = '<span class="vx-noti__app"><img src="img/isotipo.svg" alt="" width="28" height="28" loading="lazy"></span><span class="vx-noti__txt"><span class="vx-noti__top"><b></b><time></time></span><span class="vx-noti__cuerpo"></span></span>';
      $('b', li).textContent = tit;
      $('.vx-noti__cuerpo', li).textContent = cuerpo;
      return li;
    };
    const llega = (key, entrando = true) => {
      const el = crear(key);
      if (entrando) el.classList.add('is-entra');
      notis.prepend(el);
      vivos.unshift({ el, key, nace: t });
      ubicar();
      if (entrando) {
        el.style.setProperty('--y', '0px');
        void el.offsetWidth;
        // (y por si el cuadro no llega, con la pestaña de fondo: a los 80 ms igual)
        const entra = () => el.classList.remove('is-entra');
        requestAnimationFrame(entra);
        setTimeout(entra, 80);
      }
      return el;
    };
    notis.textContent = '';
    notis.classList.add('is-vivo');
    // tres avisos ya en pantalla al cargar
    [['resumen', -2 * CADA], ['persona', -CADA], ['pedido', 0]].forEach(([key, nace]) => {
      notis.prepend(crear(key));
      vivos.unshift({ el: notis.firstElementChild, key, nace });
    });
    ubicar();
    const e = escena((dt) => {
      t += dt;
      if (t >= prox) {
        prox = t + CADA;
        let key = ORDEN[i++ % ORDEN.length];
        if (vivos[0] && vivos[0].key === key) key = ORDEN[i++ % ORDEN.length];
        llega(key);
      }
    }, notis);
    pausa(notis.closest('.vx-preg__escena'), e);
    new ResizeObserver(() => ubicar()).observe(notis);
    celular = {
      marcar(key) {
        if (!AVISOS[key]) return;
        $$('.vx-noti.is-marca', notis).forEach((n) => n.classList.remove('is-marca'));
        const el = vivos[0] && vivos[0].key === key ? vivos[0].el : llega(key);
        el.classList.add('is-marca');
        prox = t + CADA * 1.6;
      },
      desmarcar() { $$('.vx-noti.is-marca', notis).forEach((n) => n.classList.remove('is-marca')); },
    };
  }

  const faq = $('[data-faq]');
  if (faq) {
    const items = $$('.vx-faq__item', faq);
    const btn = (it) => $('.vx-faq__q', it);
    const resp = (it) => $('.vx-faq__a > div', it);
    // una respuesta cerrada queda oculta con hidden="until-found": no se lee ni se enfoca, pero la búsqueda del
    // navegador (Ctrl+F) la encuentra y la abre. Se oculta cuando termina de cerrarse (0,35 s)
    const espera = new Map();
    const ocultar = (it) => { if (!it.classList.contains('is-open')) resp(it).setAttribute('hidden', 'until-found'); };
    const pintar = (ya) => items.forEach((it) => {
      const abierta = it.classList.contains('is-open');
      btn(it).setAttribute('aria-expanded', String(abierta));
      clearTimeout(espera.get(it));
      if (abierta) resp(it).toggleAttribute('hidden', false);
      else if (!resp(it).hasAttribute('hidden')) {
        if (ya) ocultar(it); else espera.set(it, setTimeout(() => ocultar(it), 360));
      }
    });
    // la lista guarda el alto de la respuesta más larga abierta: abrir y cerrar nunca cambia el alto de la sección
    const medir = () => {
      faq.style.minHeight = '';
      faq.classList.add('is-midiendo');
      const abiertas = items.filter((it) => it.classList.contains('is-open'));
      const ocultas = items.filter((it) => resp(it).hasAttribute('hidden'));
      ocultas.forEach((it) => resp(it).toggleAttribute('hidden', false));
      abiertas.forEach((it) => it.classList.remove('is-open'));
      const cerrada = faq.getBoundingClientRect().height;
      const mayor = Math.max(0, ...items.map((it) => resp(it).scrollHeight));
      abiertas.forEach((it) => it.classList.add('is-open'));
      ocultas.forEach(ocultar);
      void faq.offsetHeight;
      faq.classList.remove('is-midiendo');
      faq.style.minHeight = `${Math.ceil(cerrada + mayor)}px`;
    };
    const abrir = (it, si) => {
      items.forEach((x) => x.classList.toggle('is-open', x === it && si));
      pintar();
      if (celular) (si ? celular.marcar(it.dataset.noti) : celular.desmarcar());
    };
    faq.classList.add('is-acc');
    items[1].classList.add('is-open');
    pintar(true);
    medir();
    // otra vez cuando cambia el ancho (no el alto, que es el que pone medir) y cuando llegan las letras
    let ancho = faq.getBoundingClientRect().width;
    new ResizeObserver(() => {
      const w = faq.getBoundingClientRect().width;
      if (Math.abs(w - ancho) < 1) return;
      ancho = w;
      medir();
    }).observe(faq);
    if (document.fonts) document.fonts.ready.then(medir);
    items.forEach((it) => {
      btn(it).addEventListener('click', () => abrir(it, !it.classList.contains('is-open')));
      // la búsqueda del navegador encontró algo en una respuesta cerrada: se abre esa
      resp(it).addEventListener('beforematch', () => abrir(it, true));
    });
  }
})();
