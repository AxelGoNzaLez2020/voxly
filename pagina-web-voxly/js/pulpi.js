// Pulpi, la mascota de Voxly, se asoma desde abajo en la portada. Con dos tentáculos sostiene el celular
// con el WhatsApp del negocio y el teléfono; con los otros dos, los avisos de lo que dejó resuelto. Cuando
// entra un mensaje o suena el teléfono, Pulpi mira, escucha, contesta, y el aviso de ese lado se da vuelta y
// muestra lo nuevo. Todos los tentáculos nacen debajo de la cabeza y la siguen cuando flota, se inclina o salta.
// Va en .hero-text después del texto, delante de la cinta y de su velo, sin puntero; se ubica de borde a borde
// del hero, desde debajo del texto hasta el pie. En pantallas angostas los avisos pasan a uno solo, arriba de Pulpi. Con movimiento reducido queda quieto en una pose. Script clásico
// (no un módulo): se ve también con la página abierta como archivo. Comparte el botón de pausa del hero.
(() => {
'use strict';
const host = document.querySelector('.hero .hero-text > .vx-pulpi');
const hero = host && host.closest('.hero');
if (!host || !hero) return;
const texto = hero.querySelector('.hero__c') || hero.querySelector('h1');
const caja = host.parentElement;
const NS = 'http://www.w3.org/2000/svg';
const quieto = matchMedia('(prefers-reduced-motion: reduce)');

const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const seg = (t, a, b) => clamp((t - a) / (b - a));
const inC = (x) => x * x * x;
const outC = (x) => 1 - (1 - x) ** 3;
const io = (x) => (x < 0.5 ? 4 * x * x * x : 1 - (-2 * x + 2) ** 3 / 2);
const outBack = (x) => { const c = 1.7; return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2; };
const bump = (t, a, b) => (t <= a || t >= b ? 0 : Math.sin(Math.PI * (t - a) / (b - a)));
const hash = (n) => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
const r1 = (n) => Math.round(n * 10) / 10;
const r3 = (n) => Math.round(n * 1000) / 1000;
const svgEl = (tag, attrs, parent) => { const e = document.createElementNS(NS, tag); for (const k in attrs) e.setAttribute(k, attrs[k]); if (parent) parent.appendChild(e); return e; };

// ---------------------------------------------------------------- lo que muestran los avisos
// el ícono de WhatsApp va dibujado acá (el mismo de assets/icons/whatsapp.svg): así aparece en el mismo cuadro que la
// tarjeta, sin esperar a que cargue una imagen; cada copia lleva sus propios nombres de degradado
const WA_SVG = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 256 258" width="20" height="20" class="vx-pp-wa" aria-hidden="true" focusable="false"><defs><linearGradient x1="49.9999726%" y1="100.000225%" x2="49.9999726%" y2="4.85578831e-05%" id="pp-wa1-__N__"><stop stop-color="#1FAF38" offset="0%"></stop><stop stop-color="#60D669" offset="100%"></stop></linearGradient><linearGradient x1="50.0000414%" y1="100.000108%" x2="50.0000414%" y2="-0.000129944756%" id="pp-wa2-__N__"><stop stop-color="#F9F9F9" offset="0%"></stop><stop stop-color="#FFFFFF" offset="100%"></stop></linearGradient></defs><g><path d="M5.46329987,127.456258 C5.45681909,149.133181 11.1210232,170.299417 21.890788,188.954998 L21.890788,188.954998 L4.43285541,252.697385 L69.6645263,235.593304 C87.6357369,245.388359 107.871333,250.558727 128.464668,250.563912 L128.464668,250.563912 L128.519107,250.563912 C196.334018,250.563912 251.537325,195.380046 251.565851,127.55347 L251.565851,127.55347 C251.578802,94.6855323 238.790922,63.7799755 215.557316,40.5282231 L215.557316,40.5282231 C192.327598,17.2777669 161.43241,4.46655548 128.513922,4.45229776 L128.513922,4.45229776 C60.6912344,4.45229776 5.49181531,59.6322745 5.46329987,127.456258" fill="url(#pp-wa1-__N__)"></path><path d="M1.07062531,127.416078 C1.06284837,149.873286 6.93054909,171.796478 18.0839762,191.11958 L18.0839762,191.11958 L0,257.147091 L67.5712334,239.429927 C86.1892261,249.581425 107.15067,254.933255 128.481518,254.941032 L128.481518,254.941032 L128.535957,254.941032 C198.783754,254.941032 255.970181,197.772751 256,127.518474 L256,127.518474 C256.011658,93.4697375 242.763642,61.4533745 218.700495,37.3681934 L218.700495,37.3681934 C194.63346,13.2856047 162.632651,0.0142577221 128.535957,0 L128.535957,0 C58.2751986,0 1.09914076,57.1592078 1.07062531,127.416078 L1.07062531,127.416078 Z M41.3098055,187.792346 L38.7874848,183.787222 C28.1810358,166.922929 22.5829356,147.435216 22.5907045,127.423855 L22.5907045,127.423855 C22.6140434,69.0294095 70.1376234,21.5213834 128.576138,21.5213834 L128.576138,21.5213834 C156.875124,21.5330488 183.472256,32.5646372 203.47584,52.5811829 L203.47584,52.5811829 C223.479424,72.5990247 234.486386,99.2091187 234.478613,127.510697 L234.478613,127.510697 C234.452686,185.906438 186.92781,233.420945 128.535957,233.420945 L128.535957,233.420945 L128.49448,233.420945 C109.481159,233.410576 90.8346512,228.305015 74.571775,218.656426 L74.571775,218.656426 L70.7014515,216.360933 L30.6035524,226.874058 L41.3098055,187.792346 Z" fill="url(#pp-wa2-__N__)"></path><path d="M96.6782434,74.1484502 C94.2920192,68.8445776 91.781364,68.7382928 89.5117939,68.6449695 C87.6544015,68.565904 85.5300009,68.5710189 83.4081926,68.5710189 C81.2837921,68.5710189 77.8334233,69.369521 74.9157749,72.5554738 C71.9955342,75.7427228 63.7675324,83.4470773 63.7675324,99.1163139 C63.7675324,114.786847 75.181487,129.928547 76.7718711,132.05554 C78.3648475,134.178645 98.8052363,167.362845 131.176746,180.128691 C158.081068,190.737732 163.556033,188.627589 169.395218,188.096165 C175.234404,187.566037 188.238742,180.394403 190.891975,172.957057 C193.546503,165.521006 193.546503,159.146509 192.750663,157.815356 C191.954823,156.488091 189.830423,155.690955 186.645766,154.099275 C183.459813,152.506298 167.802242,144.800648 164.883297,143.737799 C161.963057,142.676247 159.839952,142.146119 157.715552,145.334664 C155.592447,148.519321 149.492734,155.690955 147.634046,157.815356 C145.776654,159.943645 143.917965,160.209357 140.733309,158.61638 C137.547356,157.018219 127.289573,153.658582 115.121255,142.809751 C105.652831,134.367884 99.2614834,123.942897 97.4027949,120.754351 C95.5454026,117.569695 97.204483,115.84451 98.8013479,114.256719 C100.232305,112.82965 101.987301,110.538045 103.580277,108.679357 C105.169365,106.819372 105.699493,105.492108 106.761045,103.367707 C107.823894,101.242011 107.292469,99.382026 106.496629,97.7890496 C105.699493,96.1960732 99.5103455,80.4464749 96.6782434,74.1484502" fill="#FFFFFF"></path></g></svg>';
let waN = 0;
const WA_IC = () => WA_SVG.replaceAll('__N__', String(++waN));
const TEL_D = 'M13.832 16.568a1 1 0 0 0 1.213-.303l.355-.465A2 2 0 0 1 17 15h3a2 2 0 0 1 2 2v3a2 2 0 0 1-2 2A18 18 0 0 1 2 4a2 2 0 0 1 2-2h3a2 2 0 0 1 2 2v3a2 2 0 0 1-.8 1.6l-.468.351a1 1 0 0 0-.292 1.233 14 14 0 0 0 6.392 6.384';
const TEL_IC = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${TEL_D}"/></svg>`;
const WA = [
  { t: 'Pedido nuevo #128', h: 'ahora', d: '2 pizzas grandes', c: 'En caja' },
  { t: 'Reserva confirmada', h: 'ahora', d: 'Mesa para 2, 20:30', c: 'En agenda', k: 'az' },
  { t: 'Consulta respondida', h: 'ahora', d: 'Delivery a Km 7: sí', c: 'Listo' },
  { t: 'Carla pide hablar con vos', h: 'ahora', d: 'Te pasamos el chat', c: 'Te necesita', k: 'am' },
  { t: 'Pedido nuevo #130', h: 'ahora', d: '1 lomito, delivery', c: 'En caja' },
];
const LLAMADAS = [
  { t: 'Llamada atendida', s: 102, d: 'Reserva para 4, sáb.', c: 'Anotada', k: 'az' },
  { t: 'Pedido por teléfono #129', s: 58, d: 'Milanesa con puré', c: 'En cocina' },
  { t: 'Llamada atendida', s: 125, d: 'Consulta del menú', c: 'Respondida' },
  { t: 'Llamada atendida', s: 70, d: 'Reserva para 6, vie.', c: 'Anotada', k: 'az' },
];
const reloj = (s) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;

// ---------------------------------------------------------------- el dibujo
const DOMO = 'M78 160 C70 56 230 56 222 160 Q150 182 78 160 Z';
const ojo = (x) => `<g class="pp-ojo"><ellipse cx="${x}" cy="128" rx="10" ry="13.5" fill="url(#pp-ojo)"/><circle cx="${x + 3.5}" cy="123" r="4" fill="#fff"/><circle cx="${x - 3.6}" cy="134" r="1.6" fill="#fff" opacity=".7"/></g>`;
const copa = (x, tira) => `<rect x="${x}" y="90" width="28" height="52" rx="14" fill="url(#pp-copa)"/><rect class="pp-tira" x="${tira}" y="95" width="9" height="42" rx="4.5" fill="url(#pp-g)"/><rect x="${x + 6}" y="97" width="6" height="16" rx="3" fill="#fff" opacity=".25"/>`;
const DIBUJO = `
<defs>
  <radialGradient id="pp-esf" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#b8fff6"/><stop offset=".3" stop-color="#3EEBDD"/><stop offset=".65" stop-color="#2CA9F0"/><stop offset="1" stop-color="#1d4fc9"/></radialGradient>
  <radialGradient id="pp-rim" cx=".5" cy="1.05" r=".55"><stop offset="0" stop-color="#3DF0A0" stop-opacity=".9"/><stop offset="1" stop-color="#3DF0A0" stop-opacity="0"/></radialGradient>
  <radialGradient id="pp-ojo" cx=".4" cy=".35" r=".7"><stop offset="0" stop-color="#2b3a55"/><stop offset="1" stop-color="#080c14"/></radialGradient>
  <linearGradient id="pp-vincha" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#4a5568"/><stop offset="1" stop-color="#0D1117"/></linearGradient>
  <radialGradient id="pp-copa" cx=".35" cy=".3" r=".8"><stop offset="0" stop-color="#525d70"/><stop offset=".6" stop-color="#1a2130"/><stop offset="1" stop-color="#05070b"/></radialGradient>
  <linearGradient id="pp-g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#2D7BFF"/><stop offset=".55" stop-color="#2EE6D6"/><stop offset="1" stop-color="#3DF0A0"/></linearGradient>
  <radialGradient id="pp-micG" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#eafffb"/><stop offset=".45" stop-color="#3DF0A0"/><stop offset="1" stop-color="#3DF0A0" stop-opacity="0"/></radialGradient>
  <radialGradient id="pp-oido" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#3DF0A0" stop-opacity=".8"/><stop offset=".55" stop-color="#2EE6D6" stop-opacity=".28"/><stop offset="1" stop-color="#2EE6D6" stop-opacity="0"/></radialGradient>
  <linearGradient id="pp-tent" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="0" y2="400"><stop offset="0" stop-color="#2CA9F0"/><stop offset="1" stop-color="#3DF0A0"/></linearGradient>
  <filter id="pp-sombra" x="-40%" y="-30%" width="180%" height="175%"><feDropShadow dx="0" dy="10" stdDeviation="9" flood-color="#0d1117" flood-opacity=".2"/></filter>
  <radialGradient id="pp-somb" cx=".5" cy=".5" r=".5"><stop offset="0" stop-color="#0D1117" stop-opacity=".26"/><stop offset=".6" stop-color="#0D1117" stop-opacity=".1"/><stop offset="1" stop-color="#0D1117" stop-opacity="0"/></radialGradient>
  <clipPath id="pp-pantalla"><rect x="-38" y="-50" width="76" height="104"/></clipPath>
  <clipPath id="pp-boca-c"><path class="pp-boca-c" d="M136 151 Z"/></clipPath>
</defs>
<g class="pp-burbujas"></g>
<g class="pp-tents"></g>
<g class="pp-head"><g class="pp-cuerpo">
  <ellipse cx="150" cy="175" rx="68" ry="13" fill="url(#pp-somb)"/>
  <circle class="pp-oido" cx="76" cy="116" r="42" fill="url(#pp-oido)" opacity="0"/>
  <circle class="pp-oido" cx="224" cy="116" r="42" fill="url(#pp-oido)" opacity="0"/>
  <path d="${DOMO}" fill="url(#pp-esf)"/>
  <path d="${DOMO}" fill="url(#pp-rim)" opacity=".6"/>
  <ellipse cx="118" cy="82" rx="22" ry="12" fill="#fff" opacity=".5" transform="rotate(-25 118 82)"/>
  <ellipse cx="197" cy="100" rx="6" ry="3.4" fill="#fff" opacity=".3" transform="rotate(35 197 100)"/>
  <g class="pp-cara">
    <ellipse class="pp-cachete" cx="108" cy="148" rx="10" ry="6" fill="#ff7a9a" opacity=".45"/>
    <ellipse class="pp-cachete" cx="192" cy="148" rx="10" ry="6" fill="#ff7a9a" opacity=".45"/>
    ${ojo(126)}${ojo(174)}
    <path class="pp-feliz" d="M115 132 Q126 118 137 132 M163 132 Q174 118 185 132" fill="none" stroke="#0b1220" stroke-width="4.5" stroke-linecap="round" opacity="0"/>
    <path class="pp-boca" d="M136 151 Z" fill="#0b1220" stroke="#0b1220" stroke-width="3" stroke-linejoin="round"/>
    <ellipse class="pp-lengua" cx="150" cy="163" rx="0" ry="0" fill="#ff7a9a" clip-path="url(#pp-boca-c)"/>
  </g>
  <path d="M76 116 C76 18.32 224 18.32 224 116" fill="none" stroke="url(#pp-vincha)" stroke-width="12" stroke-linecap="round"/>
  ${copa(62, 81)}${copa(210, 210)}
  <path d="M224 136 C230 179.64 211.08 185.64 191.08 179.64" fill="none" stroke="#151b26" stroke-width="6" stroke-linecap="round"/>
  <circle class="pp-luz" cx="181.08" cy="179.64" r="18" fill="url(#pp-micG)" opacity=".45"/>
  <rect x="171.08" y="171.64" width="20" height="16" rx="8" fill="#151b26"/>
</g></g>
<g class="pp-it pp-celu" filter="url(#pp-sombra)"><g class="pp-celu-in">
  <rect x="-44" y="-82" width="88" height="164" rx="18" fill="#0D1117"/>
  <rect x="43" y="-46" width="3.5" height="22" rx="1.75" fill="#0D1117"/>
  <rect x="-38" y="-73" width="76" height="146" rx="11" fill="#efeae2"/>
  <g clip-path="url(#pp-pantalla)"><g class="pp-chat"></g></g>
  <path d="M-38 -62a11 11 0 0 1 11-11h54a11 11 0 0 1 11 11v12h-76z" fill="#008069"/>
  <circle cx="-26" cy="-61.5" r="6.5" fill="#cfe9dd"/>
  <rect x="-16" y="-66.2" width="30" height="4.6" rx="2.3" fill="#fff"/>
  <rect class="pp-estado" x="-16" y="-58.6" width="20" height="3.6" rx="1.8" fill="#fff" opacity=".6"/>
  <rect x="-33" y="55" width="54" height="13" rx="6.5" fill="#fff"/>
  <circle cx="28" cy="61.5" r="7" fill="#008069"/><path d="M25.4 58.3l6 3.2-6 3.2z" fill="#fff"/>
  <g class="pp-insignia"><circle cx="40" cy="-79" r="10.5" fill="#25D366" stroke="#fff" stroke-width="2.5"/><text x="40" y="-74.6" text-anchor="middle" font-size="12.5" font-weight="700" fill="#fff">1</text></g>
</g></g>
<g class="pp-it pp-tel" filter="url(#pp-sombra)">
  <g class="pp-tel-ondas" fill="none" stroke-width="5" stroke-linecap="round">
    <path d="M67 -20q11 20 0 40" stroke="#2EE6D6"/><path d="M81 -33q19 33 0 66" stroke="#2EE6D6"/>
    <path d="M-67 -20q-11 20 0 40" stroke="#2D7BFF"/><path d="M-81 -33q-19 33 0 66" stroke="#2D7BFF"/>
  </g>
  <g class="pp-tel-in">
    <circle r="54" fill="#fff" stroke="#0D1117" stroke-width="3"/>
    <circle class="pp-tel-fondo" r="42" fill="#eaf2ff"/>
    <path class="pp-tel-auri" transform="translate(-21 -21) scale(1.75)" d="${TEL_D}" fill="none" stroke="#1d55c0" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/>
  </g>
  <g class="pp-tel-reloj" opacity="0">
    <rect x="-40" y="-15" width="80" height="30" rx="15" fill="#0D1117"/>
    <circle cx="-26" cy="0" r="4.2" fill="#3DF0A0"/>
    <text class="pp-tel-t" x="-17" y="4.8" font-size="13.5" font-weight="600" fill="#fff">0:00</text>
    <g class="pp-eq" fill="#3DF0A0"></g>
  </g>
</g>
<g class="pp-chispas"></g>`;

// ---------------------------------------------------------------- las composiciones
// Medidas de diseño: x desde el centro del contenedor, y desde el borde de abajo del hero (negativo es arriba); k las escala.
// Cada tentáculo nace debajo de la cabeza: r es su raíz y a su primer punto de control, en unidades del dibujo de la
// cabeza (de 0 a 300; la raíz queda adentro del domo, tapada por él), así se mueven con la cabeza cuando flota, se
// inclina o salta, y nunca se despegan. c2 y p son el segundo punto de control y la punta, en medidas de diseño; w, el
// ancho en la raíz y en la punta; f, la fase de su vaivén.
const PATAS = [
  { id: 'm1', r: [132, 158], a: [124, 200], c2: [-70, 40], p: [-84, 110], w: [46, 30], f: 0.6 },
  { id: 'm2', r: [168, 158], a: [176, 200], c2: [70, 40], p: [84, 110], w: [46, 30], f: 2.4 },
];
const COMP = {
  ancho: {
    w: 1300, h: 530, kMax: 1.22, apex: -350,
    t: [
      { id: 'avI', r: [92, 150], a: [36, 192], c2: [-470, -40], p: [-525, -118], w: [48, 24], f: 1.7, ventosas: 1 },
      { id: 'avD', r: [208, 150], a: [264, 192], c2: [470, -40], p: [525, -118], w: [48, 24], f: 4.4, ventosas: 1 },
      { id: 'celu', r: [110, 152], a: [70, 196], c2: [-340, -40], p: [-372, -214], w: [50, 24], f: 0, ventosas: 1 },
      { id: 'tel', r: [190, 152], a: [230, 196], c2: [340, -40], p: [372, -214], w: [50, 24], f: 3.1, ventosas: 1 },
      ...PATAS,
    ],
    celu: { off: [-6, -96], s: 1.32 }, tel: { off: [8, -62], s: 1.16 },
  },
  compacto: {
    w: 620, h: 660, kMax: 1, apex: -330,
    t: [
      { id: 'celu', r: [110, 152], a: [66, 192], c2: [-276, -262], p: [-204, -440], w: [50, 24], f: 0, ventosas: 1 },
      { id: 'tel', r: [190, 152], a: [234, 192], c2: [276, -262], p: [204, -440], w: [50, 24], f: 3.1, ventosas: 1 },
      ...PATAS,
    ],
    celu: { off: [-4, -90], s: 1.22 }, tel: { off: [6, -60], s: 1.1 },
  },
  minimo: {
    w: 660, h: 460, kMax: 1, apex: -330,
    t: [
      { id: 'saluda', r: [110, 152], a: [60, 194], c2: [-318, -190], p: [-262, -300], w: [52, 24], f: 0, ventosas: 1 },
      { id: 'otro', r: [190, 152], a: [240, 194], c2: [318, -190], p: [262, -300], w: [52, 24], f: 3.1, ventosas: 1 },
      ...PATAS,
    ],
  },
};
const S_HEAD = 2.8;      // la cabeza: el dibujo de 300 unidades, agrandado
const AV_W = 300;        // el ancho de un aviso, en px de la página

// ---------------------------------------------------------------- armar la escena
const svg = svgEl('svg', { 'aria-hidden': 'true', focusable: 'false' });
svg.innerHTML = DIBUJO;
host.appendChild(svg);
const q = (s) => svg.querySelector(s);
const G = {
  tents: q('.pp-tents'), burbujas: q('.pp-burbujas'), chispas: q('.pp-chispas'),
  head: q('.pp-head'), cuerpo: q('.pp-cuerpo'), cara: q('.pp-cara'), ojos: [...svg.querySelectorAll('.pp-ojo')],
  feliz: q('.pp-feliz'), boca: q('.pp-boca'), bocaC: q('.pp-boca-c'), lengua: q('.pp-lengua'),
  cachetes: [...svg.querySelectorAll('.pp-cachete')], oidos: [...svg.querySelectorAll('.pp-oido')], tiras: [...svg.querySelectorAll('.pp-tira')], luz: q('.pp-luz'),
  celu: q('.pp-celu'), celuIn: q('.pp-celu-in'), chat: q('.pp-chat'), insignia: q('.pp-insignia'), estado: q('.pp-estado'),
  tel: q('.pp-tel'), telIn: q('.pp-tel-in'), telFondo: q('.pp-tel-fondo'), telAuri: q('.pp-tel-auri'), ondas: [...svg.querySelectorAll('.pp-tel-ondas path')],
  telReloj: q('.pp-tel-reloj'), telT: q('.pp-tel-t'), eq: q('.pp-eq'), tentGrad: q('#pp-tent'),
};
// los tentáculos y las burbujas van en un dibujo de atrás, el único que se pierde en el pie del hero (ver el CSS); la
// cabeza, lo que sostiene y las chispas quedan nítidas delante. Los dos dibujos usan los mismos degradados
const svgAtras = svgEl('svg', { 'aria-hidden': 'true', focusable: 'false', class: 'vx-pp-atras' });
host.insertBefore(svgAtras, svg);
svgAtras.append(G.burbujas, G.tents);

// el chat del celular: cinco mensajes y el "escribiendo…"
const msgs = [0, 1, 2, 3, 4].map(() => {
  const g = svgEl('g', {}, G.chat);
  return {
    g,
    b: svgEl('rect', { y: -7.5, height: 15, rx: 7.5 }, g),
    l: svgEl('rect', { y: -2.6, height: 3.2, rx: 1.6, fill: '#8696a0', opacity: '.5' }, g),
    t: svgEl('path', { d: 'M-6.2 .4l2 2 3.6-4M-2.4 .4l2 2 3.6-4', fill: 'none', 'stroke-width': 1.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round' }, g),
  };
});
const escribe = svgEl('g', {}, G.chat);
svgEl('rect', { x: -34, y: -7.5, width: 28, height: 15, rx: 7.5, fill: '#fff' }, escribe);
const puntos = [-26, -20, -14].map((x) => svgEl('circle', { cx: x, cy: 0, r: 1.9, fill: '#8696a0' }, escribe));
const eq = [0, 1, 2, 3].map((i) => svgEl('rect', { x: 14 + i * 5.5, y: -3, width: 3.2, height: 6, rx: 1.6 }, G.eq));

// los tentáculos: el cuerpo, un brillo a lo largo y las ventosas
const tentEls = new Map();
const tentacleEls = (t) => {
  let e = tentEls.get(t.id);
  if (!e) {
    const g = svgEl('g', {}, G.tents);
    e = { g, cuerpo: svgEl('path', { fill: 'url(#pp-tent)' }, g), brillo: svgEl('path', { fill: 'none', stroke: '#fff', 'stroke-opacity': '.22', 'stroke-linecap': 'round' }, g), ventosas: [] };
    for (let i = 0; i < 6; i++) e.ventosas.push(svgEl('circle', { fill: '#ecfff8', opacity: '.42' }, g));
    tentEls.set(t.id, e);
  }
  return e;
};

// burbujas que suben por detrás de Pulpi
const BURB = [0, 1, 2, 3, 4].map((i) => {
  const g = svgEl('g', { opacity: 0 }, G.burbujas);
  const c = svgEl('circle', { r: 1, fill: '#ffffff', 'fill-opacity': '.45', stroke: '#2EE6D6', 'stroke-opacity': '.7', 'stroke-width': 1.4 }, g);
  const h = svgEl('circle', { r: 1, fill: '#fff', opacity: '.9' }, g);
  return { g, c, h, x: (hash(i + 1) * 2 - 1) * 190, r: 3.2 + hash(i + 7) * 4.4, per: 5600 + hash(i + 3) * 3400, fase: hash(i + 11) };
});
// chispas cuando un aviso queda listo
const CHISPA = 'M0-7L1.8-1.8 7 0 1.8 1.8 0 7-1.8 1.8-7 0-1.8-1.8z';
const chispas = ['#2EE6D6', '#3DF0A0', '#2D7BFF'].map((c) => svgEl('path', { d: CHISPA, fill: c, opacity: 0 }, G.chispas));

// los avisos (HTML, delante del dibujo): se arman una vez; al cambiar, cambian sus textos y su ícono
const aviso = () => {
  const d = document.createElement('div');
  d.className = 'vx-pp-av';
  d.style.opacity = '0';
  d.innerHTML = `<span class="vx-pp-av__ic"><span class="vx-pp-av__wa">${WA_IC()}</span><span class="vx-pp-av__tel">${TEL_IC}</span></span>`
    + '<span class="vx-pp-av__b"><span class="vx-pp-av__t"><span></span><time></time></span><span class="vx-pp-av__d"><span></span><span class="vx-pp-chip"></span></span></span>';
  d._ic = d.querySelector('.vx-pp-av__ic'); d._wa = d.querySelector('.vx-pp-av__wa'); d._tel = d.querySelector('.vx-pp-av__tel');
  d._t = d.querySelector('.vx-pp-av__t > span'); d._h = d.querySelector('time'); d._d = d.querySelector('.vx-pp-av__d > span'); d._chip = d.querySelector('.vx-pp-chip');
  host.appendChild(d);
  return d;
};
const pintar = (d, a, tel) => {
  if (d._a === a) return;
  d._a = a;
  d._ic.classList.toggle('vx-pp-av__ic--tel', tel);
  d._wa.style.display = tel ? 'none' : '';
  d._tel.style.display = tel ? '' : 'none';
  d._t.textContent = a.t;
  d._h.textContent = tel ? reloj(a.s) : a.h;
  d._d.textContent = a.d;
  d._chip.textContent = a.c;
  d._chip.className = `vx-pp-chip${a.k ? ' vx-pp-chip--' + a.k : ''}`;
};
const avI = aviso(), avD = aviso();

// ---------------------------------------------------------------- medir y elegir la composición
let L = null, avHprev = 74;
const medir = () => {
  const hr = hero.getBoundingClientRect();
  // la caja va en .hero-text: ocupa el ancho del contenedor (.wrap), de su línea izquierda a la derecha, como todo
  // el contenido de la página, y baja desde debajo del texto hasta el pie del hero
  const cr = caja.getBoundingClientRect();
  const wr = (caja.closest('.wrap') || caja).getBoundingClientRect();
  const W = Math.floor(wr.width);
  const tb = texto ? texto.getBoundingClientRect().bottom - hr.top : hr.height * 0.4;
  const top = Math.round(tb + (hr.width < 640 ? 20 : 26));
  const H = Math.max(0, Math.round(hr.height - top));
  host.style.setProperty('--pp-x', `${Math.round(wr.left - cr.left)}px`);
  host.style.setProperty('--pp-w', `${W}px`);
  host.style.setProperty('--pp-top', `${Math.round(top - (cr.top - hr.top))}px`);
  host.style.setProperty('--pp-h', `${H}px`);
  // el aviso: su ancho y, con ese ancho, su alto. En un celular va de línea a línea del contenedor, como una notificación
  const avW = W < 480 ? W : Math.max(200, Math.min(AV_W, Math.round(W - 32)));
  avI.style.width = avD.style.width = `${avW}px`;
  avI.style.display = '';
  const avH = avI.offsetHeight || avHprev;
  avHprev = avH;
  let modo = 'nada', k = 0;
  const kA = Math.min(W / COMP.ancho.w, H / COMP.ancho.h, COMP.ancho.kMax);
  const kC = Math.min(W / COMP.compacto.w, (H - avH - 18) / COMP.compacto.h, COMP.compacto.kMax);
  const kM = Math.min(W / COMP.minimo.w, H / COMP.minimo.h, COMP.minimo.kMax);
  if (W >= 860 && W / Math.max(H, 1) >= 1.4 && kA >= 0.56) { modo = 'ancho'; k = kA; }
  else if (kC >= 0.46) { modo = 'compacto'; k = kC; }
  else if (kM >= 0.4) { modo = 'minimo'; k = kM; }
  L = { W, H, modo, k, cx: W / 2, avH, avW, ck: modo === 'ancho' ? clamp(k, 0.84, 1.08) : 1, correI: 0, correD: 0 };
  host.dataset.modo = modo;
  const vb = `0 0 ${Math.max(1, Math.round(W))} ${Math.max(1, H)}`;
  svg.setAttribute('viewBox', vb); svgAtras.setAttribute('viewBox', vb);
  avI.style.display = modo === 'ancho' || modo === 'compacto' ? '' : 'none';
  avD.style.display = modo === 'ancho' ? '' : 'none';
  avI.classList.toggle('is-burbuja', modo === 'compacto');
  svg.style.display = svgAtras.style.display = modo === 'nada' ? 'none' : '';
  if (modo === 'nada') return;
  const C = COMP[modo];
  L.C = C;
  L.apexY = H + C.apex * k;
  L.s = S_HEAD * k;
  L.top = H - C.h * k;                       // el borde de arriba de la composición
  G.tentGrad.setAttribute('y1', r1(L.apexY - 60 * k)); G.tentGrad.setAttribute('y2', r1(H));
  // qué tentáculos se dibujan
  const ids = new Set(C.t.map((t) => t.id));
  C.t.forEach(tentacleEls);
  for (const [id, e] of tentEls) e.g.style.display = ids.has(id) ? '' : 'none';
  G.celu.style.display = C.celu ? '' : 'none';
  G.tel.style.display = C.tel ? '' : 'none';
  // en lo ancho, un aviso que pasaría la línea del contenedor se corre hacia adentro sobre su punta (con aire para su vaivén)
  if (modo === 'ancho') {
    const pI = C.t.find((t) => t.id === 'avI').p[0], pD = C.t.find((t) => t.id === 'avD').p[0];
    L.correI = Math.max(0, 14 - (L.cx + pI * k - 0.56 * avW * L.ck));
    L.correD = Math.min(0, W - 14 - (L.cx + pD * k + 0.56 * avW * L.ck));
  }
};
const P = (d) => [L.cx + d[0] * L.k, L.H + d[1] * L.k];
// un punto del dibujo de la cabeza (u, v) donde está ahora: con la cabeza en su lugar, flotando, inclinada y apretada.
// Es la misma cuenta que los transform de .pp-head y .pp-cuerpo, así las raíces de los tentáculos van pegadas a ella
let HT = { hx: 0, hy: 0, s: 1, dy: 0, cs: 1, sn: 0, sx: 1, sy: 1 };
const HP = (u, v) => {
  const x = (u - 150) * HT.sx, y = (v - 172) * HT.sy;
  return [HT.hx + (150 + x * HT.cs - y * HT.sn) * HT.s, HT.hy + (172 + x * HT.sn + y * HT.cs + HT.dy) * HT.s];
};
// el aviso cambia en su lugar, derecho (nunca gira): se achica un poco y se apaga, cambia el texto y vuelve con un
// rebote chico. cambio() va de 0 a 1 (apagado) hasta VUELTA, el momento del cambio, y vuelve a 0
const VUELTA = 260, VUELVE = 580;
const cambio = (kk) => {
  if (kk < 0 || kk >= VUELTA + VUELVE) return 0;
  if (kk < VUELTA) return inC(kk / VUELTA);
  return 1 - outBack((kk - VUELTA) / VUELVE);
};
const encoge = (c) => (Math.abs(c) < 0.002 ? ''
  : ` translate(${r1(L.avW / 2)}px, ${r1(L.avH / 2)}px) scale(${r3(1 - 0.08 * c)}) translate(${r1(-L.avW / 2)}px, ${r1(-L.avH / 2)}px)`);
const apaga = (c) => 1 - 0.85 * Math.max(0, Math.min(1, c));

// ---------------------------------------------------------------- el tentáculo: una forma que se afina hasta la punta
const bez = (a, b, c, d, t) => { const u = 1 - t, A = u * u * u, B = 3 * u * u * t, Cc = 3 * u * t * t, D = t * t * t; return [A * a[0] + B * b[0] + Cc * c[0] + D * d[0], A * a[1] + B * b[1] + Cc * c[1] + D * d[1]]; };
const bezD = (a, b, c, d, t) => { const u = 1 - t; return [3 * u * u * (b[0] - a[0]) + 6 * u * t * (c[0] - b[0]) + 3 * t * t * (d[0] - c[0]), 3 * u * u * (b[1] - a[1]) + 6 * u * t * (c[1] - b[1]) + 3 * t * t * (d[1] - c[1])]; };
const N = 26;
const dibujaTent = (e, pts, w0, w1, ventosas, centro) => {
  const [a, b, c, d] = pts;
  const izq = [], der = [], luz = [];
  let nx = 0, ny = 0, tx = 0, ty = 0;
  // el lado cóncavo (donde van las ventosas) y el lado de la luz (arriba a la izquierda)
  const m = bez(a, b, c, d, 0.5), dm = bezD(a, b, c, d, 0.5), lm = Math.hypot(dm[0], dm[1]) || 1;
  const n5 = [-dm[1] / lm, dm[0] / lm];
  const cuerda = [(a[0] + d[0]) / 2 - m[0], (a[1] + d[1]) / 2 - m[1]];
  const lado = n5[0] * cuerda[0] + n5[1] * cuerda[1] >= 0 ? 1 : -1;
  const ladoLuz = n5[0] * -0.6 + n5[1] * -0.8 >= 0 ? 1 : -1;
  for (let i = 0; i <= N; i++) {
    const t = i / N, [x, y] = bez(a, b, c, d, t);
    let [dx, dy] = bezD(a, b, c, d, t);
    const len = Math.hypot(dx, dy) || 1; dx /= len; dy /= len;
    const w = lerp(w0, w1, t) / 2;
    nx = -dy; ny = dx; tx = dx; ty = dy;
    izq.push(`${r1(x + nx * w)} ${r1(y + ny * w)}`);
    der.push(`${r1(x - nx * w)} ${r1(y - ny * w)}`);
    if (t > 0.12 && t < 0.86) luz.push(`${r1(x + nx * w * 0.5 * ladoLuz)} ${r1(y + ny * w * 0.5 * ladoLuz)}`);
  }
  const r = w1 / 2, [px, py] = d, punta = [];
  for (let j = 1; j < 8; j++) { const ang = (Math.PI * j) / 8; punta.push(`${r1(px + nx * Math.cos(ang) * r + tx * Math.sin(ang) * r)} ${r1(py + ny * Math.cos(ang) * r + ty * Math.sin(ang) * r)}`); }
  e.cuerpo.setAttribute('d', `M${izq.join('L')}L${punta.join('L')}L${der.reverse().join('L')}Z`);
  e.brillo.setAttribute('d', luz.length ? `M${luz.join('L')}` : '');
  e.brillo.setAttribute('stroke-width', r1(Math.max(2, w0 * 0.13)));
  e.ventosas.forEach((v, j) => {
    if (!ventosas) { v.style.display = 'none'; return; }
    v.style.display = '';
    const t = 0.38 + j * 0.1;
    const [x, y] = bez(a, b, c, d, t);
    const [dx, dy] = bezD(a, b, c, d, t), len = Math.hypot(dx, dy) || 1;
    const w = lerp(w0, w1, t) / 2, nx2 = -dy / len, ny2 = dx / len;
    // del lado que mira a Pulpi: la cara de adentro del brazo
    const haciaCentro = centro ? (nx2 * (centro[0] - x) + ny2 * (centro[1] - y) >= 0 ? 1 : -1) : lado;
    v.setAttribute('cx', r1(x + nx2 * w * 0.5 * haciaCentro));
    v.setAttribute('cy', r1(y + ny2 * w * 0.5 * haciaCentro));
    v.setAttribute('r', r1(w * 0.26));
  });
};

// ---------------------------------------------------------------- la boca, los ojos y la cara
let bocaAbre = 0, bocaRie = 0, mirar = [0, 0], felizV = 0, oidoV = [0, 0], parpadeo = 0, proxParp = 2200, nParp = 0;
const boca = (o, w) => {
  const y0 = 151 - 2 * o - w, x0 = 136 - 4 * w, x1 = 164 + 4 * w, yb = 158 + 12 * o + 6 * w, ya = 154 - o + w;
  const d = `M${r1(x0)} ${r1(y0)}Q150 ${r1(yb)} ${r1(x1)} ${r1(y0)}Q150 ${r1(ya)} ${r1(x0)} ${r1(y0)}Z`;
  G.boca.setAttribute('d', d); G.bocaC.setAttribute('d', d);
  // la lengua, en el fondo de la boca abierta (el recorte la deja adentro)
  const lg = clamp(o * 1.3 + w * 0.9 - 0.25), fondo = (y0 + yb) / 2;
  G.lengua.setAttribute('rx', r1(7.5 * lg)); G.lengua.setAttribute('ry', r1(4.5 * lg)); G.lengua.setAttribute('cy', r1(fondo - 1.5 * lg));
};

// ---------------------------------------------------------------- el tiempo: una entrada y después un ciclo de dos escenas
const ENTRA = 1700;          // la entrada: Pulpi sube y los tentáculos traen lo que sostienen
const ESCENA = 4500;         // un WhatsApp, después una llamada
const CICLO = ESCENA * 2;
// lo que pasa en cada escena (ms desde que empieza)
const WAZ = { llega: 900, mira: [150, 2700], escucha: [0, 1250], habla: [1350, 2650], responde: 1700, leido: 2500, baja: 2600, feliz: [3450, 4250], sube: 3900 };
const TEL = { atiende: 1250, mira: [0, 2850], escucha: [0, 1350], habla: [1450, 2750], cuelga: 2750, baja: 2800, feliz: [3650, 4400] };

let T = 0, ultimo = 0, pausado = false, raf = 0, visible = true, puntero = null, cosquillas = -1e9;
const ancho = (g) => (g % 2 ? 30 + Math.round(hash(g) * 24) : 26 + Math.round(hash(g + 99) * 22));
const SLOT = (s) => -40 + 19 * s;
const pintaMsg = (m, g, y, sc, leido) => {
  const entra = g % 2 === 1, w = ancho(g), x = entra ? -34 : 34 - w;
  if (sc <= 0.001) { m.g.setAttribute('opacity', 0); return; }
  m.g.setAttribute('opacity', 1);
  const ox = entra ? x : x + w;
  m.g.setAttribute('transform', sc >= 0.999 ? `translate(0 ${r1(y)})` : `translate(${ox} ${r1(y + 7.5)}) scale(${r3(sc)}) translate(${-ox} -7.5)`);
  m.b.setAttribute('x', x); m.b.setAttribute('width', w); m.b.setAttribute('fill', entra ? '#fff' : '#d9fdd3');
  m.l.setAttribute('x', x + 6); m.l.setAttribute('width', Math.max(6, w - (entra ? 12 : 22)));
  m.t.style.display = entra ? 'none' : '';
  if (!entra) { m.t.setAttribute('transform', `translate(${x + w - 5} 2.6)`); m.t.setAttribute('stroke', leido ? '#53bdeb' : '#8696a0'); }
};

const frame = () => {
  const ahora = performance.now();
  const dt = Math.min(64, Math.max(0, ahora - ultimo));
  ultimo = ahora;
  if (!pausado) T += dt;
  // en pausa queda quieto; solo los ojos siguen al puntero mientras se mueve
  if (!pausado || (puntero && ahora - puntero.real < 1500)) dibujar(dt);
  raf = visible && !quieto.matches ? requestAnimationFrame(frame) : 0;
};

// la pose de un momento: todo sale de T, así la pausa y el movimiento reducido son la misma cuenta
const dibujar = (dt) => {
  if (!L || L.modo === 'nada') return;
  const { k, modo, C } = L;
  const quietoAhora = quieto.matches;
  const t = quietoAhora ? ENTRA + 100 : T;            // quieto: la pose de después de la entrada
  const s = t / 1000;
  const vivo = quietoAhora ? 0 : 1;                   // los vaivenes
  // la escena del ciclo
  const tc = t - ENTRA, ciclo = tc < 0 ? -1 : Math.floor(tc / CICLO), enCiclo = tc < 0 ? -1 : tc % CICLO;
  const kw = quietoAhora || enCiclo < 0 || enCiclo >= ESCENA ? -1 : enCiclo;            // WhatsApp
  const kt = quietoAhora || enCiclo < ESCENA ? -1 : enCiclo - ESCENA;                     // llamada
  const ent = (a, b) => (quietoAhora ? 1 : outBack(seg(t, a, b)));
  const entL = (a, b) => (quietoAhora ? 1 : outC(seg(t, a, b)));

  // a quién mira, si habla, si está contento
  let objetivo = null, habla = 0, feliz = 0, escucha = [0, 0], lado = 0;
  if (kw >= 0) {
    if (kw >= WAZ.mira[0] && kw < WAZ.mira[1]) objetivo = 'celu';
    else if (kw >= WAZ.baja && kw < WAZ.feliz[1]) objetivo = modo === 'ancho' ? 'avI' : 'aviso';
    habla = kw >= WAZ.habla[0] && kw < WAZ.habla[1] ? 1 : 0;
    feliz = bump(kw, WAZ.feliz[0], WAZ.feliz[1]) > 0 ? 1 : 0;
    escucha[0] = kw >= WAZ.escucha[0] && kw < WAZ.escucha[1] ? 1 : 0;
    lado = -1;
  } else if (kt >= 0) {
    if (kt >= TEL.mira[0] && kt < TEL.mira[1]) objetivo = 'tel';
    else if (kt >= TEL.baja && kt < TEL.feliz[1]) objetivo = modo === 'ancho' ? 'avD' : 'aviso';
    habla = kt >= TEL.habla[0] && kt < TEL.habla[1] ? 1 : 0;
    feliz = kt >= TEL.feliz[0] && kt < TEL.feliz[1] ? 1 : 0;
    escucha[1] = kt >= TEL.escucha[0] && kt < TEL.escucha[1] ? 1 : 0;
    lado = 1;
  }
  if (modo === 'minimo') { objetivo = null; habla = 0; feliz = 0; escucha = [0, 0]; lado = 0; }
  if (t - cosquillas < 900) feliz = 1;

  // ---- la cabeza
  const subeCabeza = 1 - ent(120, 1050);
  const bob = vivo * Math.sin(s * 1.9) * 2.4, sq = vivo * Math.sin(s * 3.8) * 0.012;
  const salto = t - cosquillas < 900 ? Math.sin(Math.PI * seg(t - cosquillas, 0, 450)) * -9 : 0;
  const inclina = vivo * (lado * 2.6 * (habla || escucha[0] || escucha[1] ? 1 : 0.4) + Math.sin(s * 0.9) * 0.8);
  const hx = L.cx - 150 * L.s, hy = L.apexY - 78 * L.s + subeCabeza * 360 * k;
  G.head.setAttribute('transform', `translate(${r1(hx)} ${r1(hy)}) scale(${r3(L.s)})`);
  G.cuerpo.setAttribute('transform', `translate(0 ${r1(bob + salto)}) rotate(${r1(inclina)} 150 172) translate(150 172) scale(${r3(1 + sq)} ${r3(1 - sq)}) translate(-150 -172)`);
  const rad = (inclina * Math.PI) / 180;
  HT = { hx, hy, s: L.s, dy: bob + salto, cs: Math.cos(rad), sn: Math.sin(rad), sx: 1 + sq, sy: 1 - sq };

  // ---- los tentáculos y lo que sostienen
  const tips = {};
  const entradaT = { celu: [260, 1150], tel: [360, 1250], avI: [460, 1350], avD: [560, 1450], m1: [200, 900], m2: [240, 940], saluda: [300, 1200], otro: [380, 1280] };
  for (const tt of C.t) {
    const e = tentacleEls(tt);
    const [ea, eb] = entradaT[tt.id] || [300, 1200];
    const cae = (1 - ent(ea, eb)) * 430 * k;                // la entrada: la punta llega desde abajo (la raíz sube con la cabeza)
    const w1 = Math.sin(s * 1.5 + tt.f), w2 = Math.sin(s * 1.5 + tt.f - 0.7), w3 = Math.sin(s * 1.5 + tt.f - 1.4);
    const v1 = Math.cos(s * 1.2 + tt.f), v3 = Math.sin(s * 1.9 + tt.f - 1.4);
    let lift = 0, saludo = 0;
    if (tt.id === 'celu' && kw >= 0) lift = bump(kw, 0, WAZ.baja + 200) * 24;
    if (tt.id === 'tel' && kt >= 0) lift = bump(kt, 0, TEL.baja + 200) * 24;
    // el brazo del aviso lo levanta un poco mientras se da vuelta
    if (modo === 'ancho' && tt.id === 'avI' && kw >= 0) lift = bump(kw - WAZ.baja, 0, VUELTA + VUELVE + 240) * 20;
    if (modo === 'ancho' && tt.id === 'avD' && kt >= 0) lift = bump(kt - TEL.baja, 0, VUELTA + VUELVE + 240) * 20;
    if (tt.id === 'saluda') saludo = vivo * Math.sin(s * 5.2) * 26 * (0.5 + 0.5 * Math.sin(s * 0.7));
    const amp = vivo;
    const b = HP(tt.r[0], tt.r[1]);
    const a0 = HP(tt.a[0], tt.a[1]);
    const c1 = [a0[0] + amp * 6 * w1 * k, a0[1] + amp * 4 * v1 * k];
    const c2 = P([tt.c2[0] + amp * 11 * w2 + saludo * 0.4, tt.c2[1] + amp * 8 * Math.sin(s * 1.3 + tt.f - 0.7) - lift * 0.6]);
    const p = P([tt.p[0] + amp * 13 * w3 + saludo, tt.p[1] + amp * 9 * v3 - lift]);
    c2[1] += cae; p[1] += cae;
    dibujaTent(e, [b, c1, c2, p], tt.w[0] * k, tt.w[1] * k, tt.ventosas, [L.cx, L.apexY + 60 * k]);
    tips[tt.id] = { p, c2, ang: Math.atan2(p[1] - c2[1], p[0] - c2[0]) * 180 / Math.PI + 90, cae };
  }

  // el celular
  if (C.celu) {
    const tp = tips.celu, o = C.celu, sc = o.s * k * (0.55 + 0.45 * ent(560, 1250));
    const rot = clamp(tp.ang, -40, 40) * 0.3 + 6 + (kw >= 0 ? -4 * bump(kw, 0, WAZ.baja) : 0);
    G.celu.setAttribute('transform', `translate(${r1(tp.p[0] + o.off[0] * k)} ${r1(tp.p[1] + o.off[1] * k)}) rotate(${r1(rot)}) scale(${r3(sc)})`);
    G.celu.setAttribute('opacity', r3(entL(520, 900)));
    // vibra cuando entra el mensaje
    G.celuIn.setAttribute('transform', kw >= 0 && kw < 460 ? `rotate(${r1(Math.sin(kw * 0.075) * 3 * (1 - kw / 460))})` : '');
    // la insignia de mensaje nuevo
    const ins = kw >= 0 ? outBack(seg(kw, 0, 260)) * (1 - seg(kw, WAZ.responde - 120, WAZ.responde)) : 0;
    G.insignia.setAttribute('transform', `translate(40 -79) scale(${r3(Math.max(0, ins))}) translate(-40 79)`);
    G.insignia.setAttribute('opacity', ins > 0.01 ? 1 : 0);
    // el chat: tres mensajes de antes, el que llega y la respuesta de Pulpi; después sube dos renglones
    const n = Math.max(0, ciclo) + (enCiclo >= ESCENA || quietoAhora ? 1 : 0);
    const base = 2 * (kw >= 0 ? Math.max(0, ciclo) : n);
    const sube = kw >= 0 ? -38 * io(seg(kw, WAZ.sube, WAZ.sube + 500)) : 0;
    for (let i = 0; i < 3; i++) pintaMsg(msgs[i], base + i, SLOT(i) + sube, 1, true);
    const llego = kw >= 0 ? outBack(seg(kw, WAZ.llega, WAZ.llega + 300)) : 0;
    const resp = kw >= 0 ? outBack(seg(kw, WAZ.responde, WAZ.responde + 300)) : 0;
    pintaMsg(msgs[3], base + 3, SLOT(3) + sube, llego, true);
    pintaMsg(msgs[4], base + 4, SLOT(4) + sube, resp, kw >= WAZ.leido);
    const esc = kw >= 0 && kw < WAZ.llega ? outBack(seg(kw, 60, 300)) : 0;
    escribe.setAttribute('opacity', esc > 0.01 ? 1 : 0);
    escribe.setAttribute('transform', `translate(0 ${SLOT(3)}) translate(-34 7.5) scale(${r3(Math.max(0.01, esc))}) translate(34 -7.5)`);
    puntos.forEach((d, i) => d.setAttribute('cy', r1(-Math.max(0, Math.sin(s * 9 - i * 0.9)) * 2.6)));
    G.estado.setAttribute('width', kw >= 0 && kw < WAZ.llega ? 13 : 20);
    G.estado.setAttribute('fill', kw >= 0 && kw < WAZ.llega ? '#b8f5d0' : '#fff');
  }

  // el teléfono
  if (C.tel) {
    const tp = tips.tel, o = C.tel, sc = o.s * k * (0.55 + 0.45 * ent(660, 1350));
    const rot = clamp(tp.ang, -40, 40) * 0.3 - 6 + (kt >= 0 ? 4 * bump(kt, 0, TEL.baja) : 0);
    G.tel.setAttribute('transform', `translate(${r1(tp.p[0] + o.off[0] * k)} ${r1(tp.p[1] + o.off[1] * k)}) rotate(${r1(rot)}) scale(${r3(sc)})`);
    G.tel.setAttribute('opacity', r3(entL(620, 1000)));
    const suena = kt >= 0 && kt < TEL.atiende;
    const toque = suena ? ((kt % 500) < 340 ? 1 : 0) : 0;
    G.telIn.setAttribute('transform', toque ? `rotate(${r1(Math.sin(kt * 0.16) * 10)})` : '');
    G.ondas.forEach((w, i) => w.setAttribute('opacity', suena ? r3(clamp(Math.sin(kt * 0.012 - (i % 2) * 1.3) * 0.5 + 0.5)) : 0.18));
    const enLinea = kt >= TEL.atiende && kt < TEL.cuelga;
    G.telFondo.setAttribute('fill', enLinea ? '#3DF0A0' : '#eaf2ff');
    G.telAuri.setAttribute('stroke', enLinea ? '#0b4d33' : '#1d55c0');
    const rl = kt >= 0 ? outBack(seg(kt, TEL.atiende, TEL.atiende + 300)) * (1 - seg(kt, TEL.cuelga + 500, TEL.cuelga + 800)) : 0;
    G.telReloj.setAttribute('opacity', rl > 0.01 ? 1 : 0);
    G.telReloj.setAttribute('transform', `translate(0 -84) scale(${r3(Math.max(0.01, rl))})`);
    if (kt >= TEL.atiende) {
      const dur = LLAMADAS[(Math.max(0, ciclo) + 1) % LLAMADAS.length].s;
      const seg2 = Math.round(dur * seg(kt, TEL.atiende, TEL.cuelga));
      const txt = reloj(seg2);
      if (G.telT.textContent !== txt) G.telT.textContent = txt;
    }
    eq.forEach((b, i) => { const h = enLinea && habla ? 4 + Math.abs(Math.sin(s * (9 + i * 2.3) + i)) * 9 : 4; b.setAttribute('height', r1(h)); b.setAttribute('y', r1(-h / 2)); });
  }

  // ---- los avisos: cambian en su lugar, derechos (nunca salen del hero ni se cortan)
  const nW = Math.max(0, ciclo) + (enCiclo >= WAZ.baja + VUELTA ? 1 : 0);
  const nT = Math.max(0, ciclo) + (enCiclo >= ESCENA + TEL.baja + VUELTA ? 1 : 0);
  if (modo === 'ancho') {
    pintar(avI, WA[(quietoAhora ? 0 : nW) % WA.length], false);
    pintar(avD, LLAMADAS[(quietoAhora ? 0 : nT) % LLAMADAS.length], true);
    for (const [d, id, ax, kk, corre] of [[avI, 'avI', 0.56, kw >= 0 ? kw - WAZ.baja : -1, L.correI], [avD, 'avD', 0.44, kt >= 0 ? kt - TEL.baja : -1, L.correD]]) {
      const tp = tips[id], sw = L.avW * L.ck;
      // derecho, colgado de la punta del tentáculo, y nunca más allá de las líneas del contenedor
      const x = clamp(tp.p[0] + corre - ax * sw, 0, Math.max(0, L.W - sw));
      const c = quietoAhora ? 0 : cambio(kk);
      d.style.transform = `translate(${r1(x)}px, ${r1(tp.p[1] - (L.avH - 10) * L.ck)}px) scale(${r3(L.ck)})${encoge(c)}`;
      d.style.opacity = r3(entL(900, 1400) * apaga(c));
      const chip = kk >= 0 ? outBack(seg(kk, VUELTA + 320, VUELTA + 620)) : 1;
      if (d._chip) d._chip.style.transform = chip < 0.999 ? `scale(${r3(Math.max(0, chip))})` : '';
    }
  } else if (modo === 'compacto') {
    // un aviso, arriba de Pulpi: después de cada escena cambia y cuenta lo que resolvió
    const SW = WAZ.baja + VUELTA, ST = ESCENA + TEL.baja + VUELTA;
    let a = WA[0];
    if (!quietoAhora && tc >= 0) {
      if (enCiclo < SW) a = ciclo >= 1 ? LLAMADAS[ciclo % LLAMADAS.length] : WA[0];
      else if (enCiclo < ST) a = WA[(ciclo + 1) % WA.length];
      else a = LLAMADAS[(ciclo + 1) % LLAMADAS.length];
    }
    const kk = kw >= 0 ? kw - WAZ.baja : kt >= 0 ? kt - TEL.baja : -1;
    const c = quietoAhora ? 0 : cambio(kk);
    pintar(avI, a, a.s != null);
    const x = L.cx - L.avW / 2, y = Math.max(0, L.top - L.avH - 16);
    const e = entL(900, 1400);
    avI.style.transform = `translate(${r1(x)}px, ${r1(y + (1 - e) * 14)}px)${encoge(c)}`;
    avI.style.opacity = r3(e * apaga(c));
    const chip = kk >= 0 ? outBack(seg(kk, VUELTA + 320, VUELTA + 620)) : 1;
    if (avI._chip) avI._chip.style.transform = chip < 0.999 ? `scale(${r3(Math.max(0, chip))})` : '';
  }

  // ---- chispas cuando el aviso queda listo
  let ch = -1, cx = 0, cy = 0;
  const CH0 = VUELTA + 420, CH1 = VUELTA + 1120;
  const avRect = (d) => { const r = d.getBoundingClientRect(), h = host.getBoundingClientRect(); return [r.right - h.left, r.top - h.top]; };
  if (modo === 'ancho' && kw >= 0 && kw - WAZ.baja >= CH0 && kw - WAZ.baja < CH1) { ch = (kw - WAZ.baja - CH0) / (CH1 - CH0); [cx, cy] = avRect(avI); }
  else if (modo === 'ancho' && kt >= 0 && kt - TEL.baja >= CH0 && kt - TEL.baja < CH1) { ch = (kt - TEL.baja - CH0) / (CH1 - CH0); [cx, cy] = avRect(avD); }
  else if (modo === 'compacto') { const kk = kw >= 0 ? kw - WAZ.baja : kt >= 0 ? kt - TEL.baja : -1; if (kk >= CH0 && kk < CH1) { ch = (kk - CH0) / (CH1 - CH0); [cx, cy] = avRect(avI); } }
  chispas.forEach((c, i) => {
    if (ch < 0) { c.setAttribute('opacity', 0); return; }
    const pos = [[4, -6], [-26, -12], [14, 16]][i], d = seg(ch, i * 0.12, 0.7 + i * 0.1);
    const scl = Math.sin(Math.PI * d) * (1.1 - i * 0.15) * clamp(k, 0.7, 1.1);
    c.setAttribute('opacity', d > 0 && d < 1 ? 1 : 0);
    c.setAttribute('transform', `translate(${r1(cx + pos[0])} ${r1(cy + pos[1] - d * 8)}) rotate(${r1(d * 90)}) scale(${r3(Math.max(0.01, scl))})`);
  });

  // ---- burbujas
  BURB.forEach((b, i) => {
    if (!vivo || modo === 'nada') { b.g.setAttribute('opacity', 0); return; }
    const f = ((t + b.fase * b.per) % b.per) / b.per;
    const y0 = L.apexY + 40 * k, y1 = Math.max(10, L.top - 10);
    const y = lerp(y0, y1, f), x = L.cx + (b.x + Math.sin(t / 700 + i * 1.7) * 9) * k;
    const op = clamp((L.apexY - 70 * k - y) / (60 * k)) * (1 - seg(f, 0.82, 1)) * entL(1200, 2000);
    b.g.setAttribute('opacity', r3(op * 0.9));
    b.g.setAttribute('transform', `translate(${r1(x)} ${r1(y)})`);
    const r = b.r * k * (0.8 + 0.3 * f);
    b.c.setAttribute('r', r1(r)); b.h.setAttribute('r', r1(Math.max(0.6, r * 0.28)));
    b.h.setAttribute('cx', r1(-r * 0.35)); b.h.setAttribute('cy', r1(-r * 0.35));
  });

  // ---- la cara: a dónde mira, parpadeo, boca, cachetes y el auricular
  let meta = [0, 0];
  const ojoPx = [L.cx, hy + 128 * L.s];
  let blanco = null;
  if (objetivo === 'celu' && C.celu) blanco = [tips.celu.p[0], tips.celu.p[1] - 60 * k];
  else if (objetivo === 'tel' && C.tel) blanco = [tips.tel.p[0], tips.tel.p[1] - 50 * k];
  else if ((objetivo === 'avI' || objetivo === 'avD') && tips[objetivo]) blanco = [tips[objetivo].p[0], tips[objetivo].p[1] - 40 * k];
  else if (objetivo === 'aviso') blanco = [L.cx, L.top - 40];
  if (puntero && t - puntero.t < 1400) { const h = host.getBoundingClientRect(); blanco = [puntero.x - h.left, puntero.y - h.top]; }
  if (blanco) {
    const dx = blanco[0] - ojoPx[0], dy = blanco[1] - ojoPx[1], dd = Math.hypot(dx, dy) || 1, f = clamp(dd / (160 * k), 0, 1);
    meta = [(dx / dd) * 5 * f, (dy / dd) * 4 * f];
  } else if (vivo) meta = [Math.sin(s * 0.45) * 1.6, Math.sin(s * 0.31) * 0.8];
  const kq = 1 - Math.exp(-dt / 110);
  mirar = quietoAhora ? meta : [lerp(mirar[0], meta[0], kq), lerp(mirar[1], meta[1], kq)];
  G.cara.setAttribute('transform', `translate(${r1(mirar[0] * 0.45)} ${r1(mirar[1] * 0.45)})`);
  felizV = quietoAhora ? 0 : lerp(felizV, feliz, 1 - Math.exp(-dt / 90));
  // parpadeo: cada 2,6 a 5,2 s, a veces doble
  if (vivo && t > proxParp) { parpadeo = t; nParp++; proxParp = t + 2600 + hash(nParp) * 2600; if (hash(nParp + 50) < 0.25) proxParp = t + 260; }
  const pb = vivo && t - parpadeo < 150 ? Math.abs((t - parpadeo) / 75 - 1) : 1;
  const cierra = Math.max(0.08, pb) * (1 - felizV) + 0.01;
  G.ojos.forEach((o, i) => { const x = i ? 174 : 126; o.setAttribute('transform', `translate(${r1(mirar[0])} ${r1(mirar[1])}) translate(${x} 128) scale(1 ${r3(Math.max(0.01, cierra))}) translate(${-x} -128)`); });
  G.feliz.setAttribute('opacity', r3(felizV));
  // la boca: habla en sílabas, se ríe cuando termina
  const silaba = habla ? 0.3 + 0.7 * Math.abs(Math.sin(s * 11.5 + Math.sin(s * 3.7) * 2)) : 0;
  bocaAbre = quietoAhora ? 0 : lerp(bocaAbre, silaba, 1 - Math.exp(-dt / 45));
  bocaRie = quietoAhora ? 0 : lerp(bocaRie, feliz ? 1 : 0, 1 - Math.exp(-dt / 120));
  boca(bocaAbre * (1 - bocaRie), bocaRie);
  G.cachetes.forEach((c) => c.setAttribute('opacity', r3(0.45 + 0.3 * felizV)));
  G.luz.setAttribute('opacity', r3(habla ? 0.55 + 0.45 * Math.abs(Math.sin(s * 11.5)) : 0.32 + vivo * 0.14 * Math.sin(s * 3)));
  oidoV = escucha.map((v, i) => (quietoAhora ? 0 : lerp(oidoV[i], v, 1 - Math.exp(-dt / 140))));
  G.oidos.forEach((o, i) => o.setAttribute('opacity', r3(oidoV[i] * (0.65 + 0.35 * Math.sin(s * 8)))));
  G.tiras.forEach((r, i) => r.setAttribute('opacity', r3(1 - oidoV[i] * 0.3 * (0.5 + 0.5 * Math.sin(s * 8)))));
};

// ---------------------------------------------------------------- arrancar, pausar, medir otra vez
let listo = false;       // medido con las letras del título ya cargadas: recién entonces se ve y se mueve
const arrancar = () => {
  if (!listo || raf || quieto.matches || !visible) return;
  ultimo = performance.now();
  raf = requestAnimationFrame(frame);
};
const rehacer = () => { medir(); dibujar(0); };
const ctl = { pause() { pausado = true; }, resume() { pausado = false; } };

// el botón de pausa del hero (lo pone ui.js; abierta como archivo, el de la cinta o uno propio)
let soltar = () => {};
const botonPropio = () => {
  const b = caja && caja.querySelector(':scope > .loop-pause');
  if (b) {
    caja.addEventListener('click', (e) => {
      const x = e.target.closest && e.target.closest('.loop-pause');
      if (x) (x.classList.contains('is-paused') || x.getAttribute('aria-pressed') === 'true' ? ctl.pause : ctl.resume)();
    });
    return;
  }
  if (!caja) return;
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'ui-pause loop-pause';
  btn.setAttribute('aria-label', 'Pausar la animación');
  const mostrar = () => {
    btn.innerHTML = pausado
      ? '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5v9l7-4.5z" fill="currentColor"/></svg>'
      : '<svg viewBox="0 0 16 16" width="16" height="16" aria-hidden="true"><path d="M5 3.5h2v9H5zM9 3.5h2v9H9z" fill="currentColor"/></svg>';
    btn.setAttribute('aria-pressed', String(pausado));
    btn.title = pausado ? 'Reanudar la animación' : 'Pausar la animación';
    btn.classList.toggle('is-paused', pausado);
  };
  btn.addEventListener('click', () => { (pausado ? ctl.resume : ctl.pause)(); mostrar(); });
  mostrar();
  caja.append(btn);
};
const conPausa = () => {
  if (quieto.matches || !caja) return;
  import(new URL('assets/ui/ui.js', document.baseURI).href)
    .then((m) => { soltar = m.pausable(caja, ctl); })
    .catch(() => setTimeout(botonPropio, 60));
};

// el puntero: Pulpi lo sigue con la vista; si pasa por su cabeza (o un toque), se ríe y salta
const sobreCabeza = (x, y) => {
  if (!L || L.modo === 'nada') return false;
  const h = host.getBoundingClientRect(), cx = h.left + L.cx, cy = h.top + L.apexY + 60 * L.s;
  return Math.hypot((x - cx) / (80 * L.s), (y - cy) / (60 * L.s)) < 1;
};
hero.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' || quieto.matches) return;
  puntero = { x: e.clientX, y: e.clientY, t: T, real: performance.now() };
  if (sobreCabeza(e.clientX, e.clientY) && T - cosquillas > 2200) cosquillas = T;
}, { passive: true });
hero.addEventListener('pointerdown', (e) => {
  if (quieto.matches || !sobreCabeza(e.clientX, e.clientY)) return;
  if (T - cosquillas > 1000) cosquillas = T;
}, { passive: true });

new IntersectionObserver((es) => {
  visible = es[0].isIntersecting;
  if (visible) arrancar(); else { cancelAnimationFrame(raf); raf = 0; }
}).observe(hero);

let rt = 0;
const luego = () => { clearTimeout(rt); rt = setTimeout(rehacer, 100); };
addEventListener('resize', luego);
if (typeof ResizeObserver === 'function') { const ro = new ResizeObserver(luego); ro.observe(hero); if (texto) ro.observe(texto); }
if (document.fonts && document.fonts.ready) document.fonts.ready.then(luego);
quieto.addEventListener('change', () => {
  if (quieto.matches) { cancelAnimationFrame(raf); raf = 0; soltar(); soltar = () => {}; } else { conPausa(); arrancar(); }
  rehacer();
});

pintar(avI, WA[0], false);
pintar(avD, LLAMADAS[0], true);
rehacer();
conPausa();
// Pulpi se muestra cuando cargaron las letras del título y de la bajada: así se ubica una sola vez, en su lugar,
// y no salta cuando el texto cambia de letra (a los 2 s se muestra igual)
const letras = () => {
  if (!document.fonts || !document.fonts.load) return Promise.resolve();
  const pide = [hero.querySelector('h1'), texto && texto.querySelector('p')].filter(Boolean).map((e) => {
    const c = getComputedStyle(e);
    return document.fonts.load(`${c.fontStyle} ${c.fontWeight} ${c.fontSize} ${c.fontFamily}`).catch(() => {});
  });
  return Promise.all(pide).then(() => document.fonts.ready);
};
Promise.race([letras(), new Promise((r) => setTimeout(r, 2000))]).then(() => {
  rehacer();
  listo = true;
  host.classList.add('is-listo');
  arrancar();
});
})();
