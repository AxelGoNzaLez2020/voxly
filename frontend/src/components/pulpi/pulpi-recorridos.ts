import type { PulpiPose } from "./pulpi-poses";

/**
 * Recorridos guiados de Pulpi. Cada paso señala una parte de la pantalla:
 * - `selector`: un elemento marcado con `data-tour="..."` (puede marcar varios y se ilumina el conjunto);
 * - `titulo`: un título (h1/h2) visible cuyo texto contiene esa frase; se ilumina su bloque.
 * Si un paso no encuentra su parte en la pantalla (por plan, rol o pestaña), se salta solo.
 */
export type ObjetivoPaso =
  | { readonly selector: string }
  | { readonly titulo: string };

export interface PasoRecorrido {
  readonly id: string;
  readonly objetivo: ObjetivoPaso;
  readonly titulo: string;
  readonly texto: string;
  readonly pose: PulpiPose;
}

export interface Recorrido {
  readonly id: string;
  readonly nombre: string;
  readonly pasos: readonly PasoRecorrido[];
}

const tour = (valor: string): ObjetivoPaso => ({ selector: `[data-tour="${valor}"]` });

export const RECORRIDO_COMPLETO: Recorrido = {
  id: "completo",
  nombre: "Recorrido completo",
  pasos: [
    {
      id: "en-vivo",
      objetivo: tour("en-vivo"),
      titulo: "Lo que pasa ahora",
      texto: "Chats, llamadas, cocina y reservas, en tiempo real.",
      pose: "senala"
    },
    {
      id: "resumen",
      objetivo: tour("nav-dashboard"),
      titulo: "Resumen",
      texto: "Tus ventas y clientes del día, de un vistazo.",
      pose: "apunta"
    },
    {
      id: "chats",
      objetivo: tour("nav-chats"),
      titulo: "Chats",
      texto: "Mirá lo que responde Voxly y tomá el control cuando quieras.",
      pose: "chats"
    },
    {
      id: "llamadas",
      objetivo: tour("nav-calls"),
      titulo: "Llamadas",
      texto: "Escuchá cada llamada y leé lo que se habló.",
      pose: "llamadas"
    },
    {
      id: "bots",
      objetivo: tour("nav-bots"),
      titulo: "Bots IA",
      texto: "Elegí la voz, el tono y cómo atiende tu asistente.",
      pose: "hola"
    },
    {
      id: "carta",
      objetivo: tour("nav-menu"),
      titulo: "Tu carta",
      texto: "Subí una foto o PDF de tu carta y Voxly la aprende.",
      pose: "apunta"
    },
    {
      id: "reservas",
      objetivo: tour("nav-reservas"),
      titulo: "Reservas",
      texto: "Todas tus mesas en un calendario.",
      pose: "apunta"
    },
    {
      id: "reportes",
      objetivo: tour("nav-reports"),
      titulo: "Reportes",
      texto: "Ventas, platos más pedidos y el cierre del día.",
      pose: "apunta"
    },
    {
      id: "configuracion",
      objetivo: tour("nav-config"),
      titulo: "Configuración",
      texto: "Horarios, delivery y los PIN de tu equipo.",
      pose: "ajustes"
    },
    {
      id: "terminales",
      objetivo: tour("terminal"),
      titulo: "Caja y Cocina",
      texto: "Abrilas en la tablet del local: los pedidos llegan solos.",
      pose: "apunta"
    },
    {
      id: "pulpi",
      objetivo: tour("pulpi"),
      titulo: "Acá me encontrás",
      texto: "Tocame cuando quieras volver a ver esto.",
      pose: "hola"
    }
  ]
};

interface RecorridoPantalla extends Recorrido {
  readonly ruta: string;
  readonly exacta: boolean;
}

const PANTALLAS: readonly RecorridoPantalla[] = [
  {
    id: "pantalla-resumen",
    ruta: "/dashboard",
    exacta: true,
    nombre: "Resumen",
    pasos: [
      { id: "r1", objetivo: tour("en-vivo"), titulo: "En vivo", texto: "Lo que está pasando en este momento.", pose: "senala" },
      { id: "r2", objetivo: { titulo: "Detector de Calor" }, titulo: "Tus horas pico", texto: "Las franjas con más pedidos, llamadas y mensajes.", pose: "apunta" },
      { id: "r3", objetivo: { titulo: "Rendimiento de Llamadas" }, titulo: "Llamadas con IA", texto: "Cuántas atendió Voxly y cuántas terminaron en pedido.", pose: "llamadas" },
      { id: "r4", objetivo: { titulo: "Próximas Reservas" }, titulo: "Reservas de hoy", texto: "Confirmá o sentá cada mesa con un toque.", pose: "apunta" },
      { id: "r5", objetivo: { titulo: "Conciliación Rápida" }, titulo: "Cierre del día", texto: "Cuánto entró por cada forma de pago.", pose: "apunta" }
    ]
  },
  {
    id: "pantalla-chats",
    ruta: "/dashboard/chats",
    exacta: false,
    nombre: "Chats",
    pasos: [
      { id: "c1", objetivo: tour("chats-lista"), titulo: "Conversaciones", texto: "Cada cliente que escribe aparece acá, en vivo.", pose: "chats" },
      { id: "c2", objetivo: tour("chats-conversacion"), titulo: "El chat", texto: "Leé lo que responde Voxly. Si hace falta, tomá el control.", pose: "chats" },
      { id: "c3", objetivo: tour("chats-memoria"), titulo: "Memoria del cliente", texto: "Lo que Voxly recuerda: pedidos, gustos y datos.", pose: "apunta" }
    ]
  },
  {
    id: "pantalla-llamadas",
    ruta: "/dashboard/llamadas",
    exacta: false,
    nombre: "Llamadas",
    pasos: [
      { id: "l1", objetivo: tour("llamadas-kpis"), titulo: "Tus números", texto: "Cuántas llamadas, cuánto duran y cuántas fueron pedidos.", pose: "llamadas" },
      { id: "l2", objetivo: tour("llamadas-filtros"), titulo: "Filtros", texto: "Buscá por día, resultado o número.", pose: "apunta" },
      { id: "l3", objetivo: tour("llamadas-lista"), titulo: "Cada llamada", texto: "Tocá una para ver el detalle.", pose: "llamadas" },
      { id: "l4", objetivo: tour("llamadas-detalle"), titulo: "Escuchala", texto: "Audio, resumen de la IA y la conversación escrita.", pose: "apunta" }
    ]
  },
  {
    id: "pantalla-bots",
    ruta: "/dashboard/bots",
    exacta: false,
    nombre: "Bots IA",
    pasos: [
      { id: "b1", objetivo: { titulo: "Asistente Automático de WhatsApp" }, titulo: "WhatsApp", texto: "Prendé o pausá el asistente cuando quieras.", pose: "chats" },
      { id: "b2", objetivo: { titulo: "Personalidad y Tono" }, titulo: "Su forma de hablar", texto: "Más formal o más cercano: vos elegís.", pose: "hola" },
      { id: "b3", objetivo: { titulo: "Audios en WhatsApp" }, titulo: "Audios", texto: "Voxly entiende los audios y puede responder con voz.", pose: "llamadas" },
      { id: "b4", objetivo: { titulo: "Notificaciones Automáticas" }, titulo: "Avisos al cliente", texto: "Le avisa solo cuando su pedido está listo.", pose: "apunta" },
      { id: "b5", objetivo: { titulo: "Bot de Llamadas" }, titulo: "Llamadas con voz", texto: "La voz que atiende el teléfono de tu local.", pose: "llamadas" }
    ]
  },
  {
    id: "pantalla-carta",
    ruta: "/dashboard/menu",
    exacta: false,
    nombre: "Carta",
    pasos: [
      { id: "m1", objetivo: { titulo: "Importar carta con IA" }, titulo: "Subí tu carta", texto: "Una foto o un PDF alcanza: Voxly arma los platos.", pose: "hola" },
      { id: "m2", objetivo: { titulo: "Nuevo Plato" }, titulo: "Un plato a mano", texto: "Nombre, precio y foto, en un minuto.", pose: "apunta" },
      { id: "m3", objetivo: { titulo: "Editar Plato" }, titulo: "Editar un plato", texto: "Cambiá precio o disponibilidad al instante.", pose: "apunta" },
      { id: "m4", objetivo: { titulo: "Clonar Menú" }, titulo: "Otra sucursal", texto: "Copiá la carta a otro local con un toque.", pose: "apunta" }
    ]
  },
  {
    id: "pantalla-reservas",
    ruta: "/dashboard/reservas",
    exacta: false,
    nombre: "Reservas",
    pasos: [
      { id: "v1", objetivo: tour("reservas-vistas"), titulo: "Elegí la vista", texto: "Día, semana o mes. Y Google Calendar.", pose: "apunta" },
      { id: "v2", objetivo: tour("reservas-agenda"), titulo: "Tu agenda", texto: "Todas las mesas reservadas, con su hora y estado.", pose: "apunta" },
      { id: "v3", objetivo: { titulo: "Google Calendar" }, titulo: "Google Calendar", texto: "Sincronizá y mirá las reservas desde tu celular.", pose: "hola" },
      { id: "v4", objetivo: { titulo: "Reglas de Cupos" }, titulo: "Cupos", texto: "Cuántas mesas aceptar en cada horario.", pose: "ajustes" }
    ]
  },
  {
    id: "pantalla-reportes",
    ruta: "/dashboard/reportes",
    exacta: false,
    nombre: "Reportes",
    pasos: [
      { id: "p1", objetivo: { titulo: "Conciliación de Pedidos" }, titulo: "Conciliación", texto: "Lo cobrado, separado por forma de pago.", pose: "apunta" },
      { id: "p2", objetivo: { titulo: "Rendimiento Operativo" }, titulo: "Rendimiento", texto: "Tiempos de cocina, entrega y atención.", pose: "apunta" },
      { id: "p3", objetivo: { titulo: "Ranking de Platos" }, titulo: "Lo más vendido", texto: "Tus platos estrella y su margen.", pose: "hola" },
      { id: "p4", objetivo: { titulo: "Listado Detallado de Ventas" }, titulo: "Cada venta", texto: "El detalle completo, listo para exportar.", pose: "apunta" }
    ]
  },
  {
    id: "pantalla-configuracion",
    ruta: "/dashboard/configuracion",
    exacta: false,
    nombre: "Configuración",
    pasos: [
      { id: "g1", objetivo: { titulo: "Datos del Local" }, titulo: "Tu local", texto: "Dirección, horarios y datos que usa tu asistente.", pose: "ajustes" },
      { id: "g2", objetivo: { titulo: "Personal Operativo" }, titulo: "Tu equipo", texto: "Un PIN para cada persona de caja y cocina.", pose: "apunta" },
      { id: "g3", objetivo: { titulo: "Zonas y Tarifas de Delivery" }, titulo: "Delivery", texto: "Hasta dónde llegás y cuánto cobrás.", pose: "apunta" },
      { id: "g4", objetivo: { titulo: "Cupos de Reservas" }, titulo: "Reservas", texto: "Cupos por horario y Google Calendar.", pose: "ajustes" }
    ]
  },
  {
    id: "pantalla-soporte",
    ruta: "/dashboard/soporte",
    exacta: false,
    nombre: "Soporte",
    pasos: [
      { id: "s1", objetivo: { titulo: "Contacto Directo" }, titulo: "Hablá con nosotros", texto: "WhatsApp o mail, te respondemos rápido.", pose: "llamadas" },
      { id: "s2", objetivo: { titulo: "Detalles del Sistema" }, titulo: "Datos del sistema", texto: "Pasanos esto si algo no anda.", pose: "apunta" }
    ]
  }
];

/** El recorrido corto de la pantalla abierta, o null si esa pantalla no tiene. */
export function recorridoDePantalla(ruta: string): Recorrido | null {
  const limpia = ruta.replace(/\/+$/, "") || "/";
  const encontrado = PANTALLAS.find((p) =>
    p.exacta ? limpia === p.ruta : limpia === p.ruta || limpia.startsWith(`${p.ruta}/`)
  );
  return encontrado ?? null;
}

/* --------------------------------------------------------------------------
   Buscar en la pantalla la parte que señala cada paso
   -------------------------------------------------------------------------- */

function esVisible(el: Element): boolean {
  const r = el.getBoundingClientRect();
  if (r.width < 2 || r.height < 2) return false;
  const estilo = window.getComputedStyle(el);
  return estilo.visibility !== "hidden" && estilo.display !== "none";
}

/** Los elementos visibles que señala el paso (uno o varios). */
export function buscarObjetivo(objetivo: ObjetivoPaso): HTMLElement[] {
  if (typeof document === "undefined") return [];
  if ("selector" in objetivo) {
    return Array.from(document.querySelectorAll<HTMLElement>(objetivo.selector)).filter(esVisible);
  }
  const buscado = objetivo.titulo.toLocaleLowerCase("es");
  const titulos = Array.from(document.querySelectorAll<HTMLElement>("main h1, main h2"));
  for (const t of titulos) {
    if (!esVisible(t)) continue;
    if (!(t.textContent ?? "").toLocaleLowerCase("es").includes(buscado)) continue;
    const bloque = t.closest<HTMLElement>("section, article, aside") ?? t.parentElement;
    if (bloque && esVisible(bloque)) return [bloque];
  }
  return [];
}

/** Rectángulo que abarca todos los elementos (en coordenadas de la ventana). */
export function rectanguloDe(elementos: readonly HTMLElement[]): DOMRect | null {
  if (elementos.length === 0) return null;
  let izq = Infinity;
  let arr = Infinity;
  let der = -Infinity;
  let aba = -Infinity;
  for (const el of elementos) {
    const r = el.getBoundingClientRect();
    izq = Math.min(izq, r.left);
    arr = Math.min(arr, r.top);
    der = Math.max(der, r.right);
    aba = Math.max(aba, r.bottom);
  }
  return new DOMRect(izq, arr, der - izq, aba - arr);
}
