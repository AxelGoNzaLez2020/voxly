// Los botones que agrega el kit (pausar una animación o el carrusel, abrir un grupo del menú en el celular)
// traen sus nombres en inglés y los vuelven a escribir cada vez que cambian. Este script los pasa al
// castellano apenas aparecen, sin tocar los archivos del kit. Los de pausa quedan como un interruptor:
// el nombre no cambia ("Pausar la animación") y aria-pressed dice si está en pausa, como el del diagrama;
// el texto que aparece al pasar el puntero sí dice lo que hace el próximo clic. Script clásico: funciona
// también con la página abierta como archivo.
(() => {
  const PAUSA = /^(Pause|Play)(?: animation)?$/;
  const traducir = (v) => {
    const m = /^Show (.+) links$/.exec(v);
    return m ? `Mostrar los enlaces de ${m[1]}` : null;
  };
  const arreglar = (el) => {
    if (el.matches?.('.loop-pause, .ui-pause')) {
      const m = PAUSA.exec(el.getAttribute('aria-label') || '') || PAUSA.exec(el.getAttribute('title') || '');
      if (m) {
        const pausado = m[1] === 'Play';
        const que = el.classList.contains('mo-mq__pause') ? 'el carrusel' : 'la animación';
        el.setAttribute('aria-label', `Pausar ${que}`);
        el.setAttribute('aria-pressed', String(pausado));
        el.setAttribute('title', pausado ? `Reanudar ${que}` : `Pausar ${que}`);
      }
      return;
    }
    for (const a of ['aria-label', 'title']) {
      const v = el.getAttribute(a);
      const t = v && traducir(v);
      if (t) el.setAttribute(a, t);
    }
  };
  const todo = (raiz) => raiz.querySelectorAll?.('[aria-label], [title]').forEach(arreglar);
  new MutationObserver((cambios) => {
    for (const c of cambios) {
      if (c.type === 'attributes') arreglar(c.target);
      else c.addedNodes.forEach((n) => { if (n.nodeType === 1) { arreglar(n); todo(n); } });
    }
  }).observe(document.documentElement, { subtree: true, childList: true, attributes: true, attributeFilter: ['aria-label', 'title'] });
  todo(document);
})();
