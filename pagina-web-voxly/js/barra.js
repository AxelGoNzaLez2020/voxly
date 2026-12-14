// La barra de arriba: al bajar la página se vuelve una píldora flotante (pedido del cliente).
// Solo cambia una clase; el aspecto está en el CSS de la página (.nav.is-pill). Script clásico,
// así funciona también con la página abierta como archivo.
(() => {
  const nav = document.querySelector('header.nav');
  if (!nav) return;
  let on = null;
  const set = () => {
    const v = window.scrollY > 24;
    if (v === on) return;
    on = v;
    nav.classList.toggle('is-pill', v);
  };
  addEventListener('scroll', set, { passive: true });
  set();
})();
