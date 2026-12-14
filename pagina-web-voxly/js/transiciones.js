/* Transiciones al bajar (pedido del cliente: "como cuando pasamos de una imagen a otra en
   PowerPoint, un desvanecimiento que aparezca").
   Cada bloque de una sección (el título, el texto, el panel, las tarjetas) aparece una sola vez,
   cuando entra en pantalla: se funde desde transparente, sube un poco y, los textos, se enfocan
   (de un leve desenfoque a nítido). Los bloques que entran juntos salen escalonados.
   Seguridad: nada queda oculto si este archivo no corre, si el navegador no lo admite, con
   movimiento reducido o al imprimir; lo que ya está a la vista al cargar no se oculta nunca.
   Solo se mueve con transform, opacity y filter: no cambia medidas ni empuja nada. */
(() => {
  'use strict';
  const reducido = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (reducido || !('IntersectionObserver' in window) || !Element.prototype.animate) return;

  const secciones = [...document.querySelectorAll('main > section:not(.hero), body > footer')];
  if (!secciones.length) return;

  // Qué bloques se abren en sus partes para que entren escalonados.
  const ABRIR = '.grid, .section-head, .vx-int__head, .stack-4, .closing__cta, .closing__links';
  const tieneTitulo = (el) => [...el.children].some((c) => c.tagName === 'H2');
  const visible = (el) => {
    if (el.hidden || el.tagName === 'SCRIPT' || el.tagName === 'DIALOG' || el.tagName === 'TEMPLATE') return false;
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden' && cs.position !== 'absolute' && cs.position !== 'fixed';
  };
  const partes = (el, nivel) => {
    const hijos = [...el.children].filter(visible);
    const abrir = nivel < 3 && hijos.length > 1 &&
      (el.matches(ABRIR) || tieneTitulo(el)) && !el.matches('.ui, .ui *, .app, form, .vx-faq');
    return abrir ? hijos.flatMap((h) => partes(h, nivel + 1)) : [el];
  };

  const items = [];
  for (const s of secciones) {
    const wrap = s.querySelector(':scope > .wrap');
    if (!wrap) continue;
    items.push(...[...wrap.children].filter(visible).flatMap((h) => partes(h, 1)));
  }

  const esTexto = (el) => /^(H2|H3|P|A|LABEL)$/.test(el.tagName) || el.matches('.pill, .btn');
  const movil = () => innerWidth < 768;

  const mostrar = (el, retraso) => {
    if (!el.hasAttribute('data-tr')) return;
    // Se lee el estado propio del bloque (sin el oculto) para terminar exactamente en él.
    el.removeAttribute('data-tr');
    const cs = getComputedStyle(el);
    const fin = cs.transform && cs.transform !== 'none' ? cs.transform : 'none';
    const dy = movil() ? 26 : 42;
    const desde = { opacity: 0, transform: `translateY(${dy}px)${fin === 'none' ? '' : ' ' + fin}` };
    const hasta = { opacity: cs.opacity, transform: fin };
    // El desenfoque solo en los textos: en paneles con video o WebGL saldría caro en un celular.
    if (esTexto(el) && (!cs.filter || cs.filter === 'none')) { desde.filter = `blur(${movil() ? 4 : 8}px)`; hasta.filter = 'blur(0px)'; }
    el.animate([desde, hasta], {
      duration: movil() ? 760 : 980,
      delay: retraso,
      easing: 'cubic-bezier(.16, 1, .3, 1)',
      fill: 'backwards',
    });
  };

  const io = new IntersectionObserver((entradas) => {
    const llegan = entradas.filter((e) => e.isIntersecting).map((e) => e.target);
    llegan.sort((a, b) => (a.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING ? -1 : 1));
    llegan.forEach((el, i) => { io.unobserve(el); mostrar(el, Math.min(i, 5) * 110); });
  }, { rootMargin: '0px 0px -10% 0px', threshold: 0 });

  // Solo se ocultan los bloques que todavía están más abajo de la pantalla.
  const alto = innerHeight;
  for (const el of items) {
    if (el.getBoundingClientRect().top < alto * 0.9) continue;
    el.setAttribute('data-tr', '');
    io.observe(el);
  }

  const todo = () => document.querySelectorAll('[data-tr]').forEach((el) => { io.unobserve(el); el.removeAttribute('data-tr'); });
  // Buscar con Ctrl+F dentro de una respuesta cerrada, imprimir o volver a la pestaña: todo a la vista.
  document.addEventListener('beforematch', (e) => { const el = e.target.closest('[data-tr]'); if (el) mostrar(el, 0); }, true);
  window.addEventListener('beforeprint', todo);
  // Si alguien cambia a movimiento reducido con la página abierta, se muestra todo.
  if (window.matchMedia) {
    const m = matchMedia('(prefers-reduced-motion: reduce)');
    const alCambiar = () => { if (m.matches) todo(); };
    if (m.addEventListener) m.addEventListener('change', alCambiar);
  }
})();
