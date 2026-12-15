# Plan: clonar la voz de la locutora en ElevenLabs

Esta es la lista de pasos para mañana, de la compra del plan hasta que la voz atienda llamadas en Voxly.
El guion para grabar está en [guion-grabacion-voz.md](guion-grabacion-voz.md).

---

## Resumen

| Paso | Quién | Tiempo aproximado |
|---|---|---|
| 1. Comprar el plan Creator | Vos | 10 min |
| 2. Firmar la autorización | Vos y la locutora | 15 min |
| 3. Grabar | La locutora | 1 a 3 sesiones de 1 hora |
| 4. Revisar y preparar los audios | Vos | 30 a 60 min |
| 5. Crear la voz y verificarla | Vos, **con la locutora presente** | 30 min |
| 6. Esperar el entrenamiento | ElevenLabs | 3 a 6 horas, a veces más |
| 7. Probarla y registrarla en Voxly | Vos | 30 min |
| 8. Probar una llamada real | Vos | 30 min |

La voz puede quedar lista en un solo día si la grabación sale bien a la primera. Lo más realista son 2 o 3 días.

---

## Paso 1: Comprar el plan

- **Plan:** **Creator**, unos **US$ 22 por mes**. Es el plan más barato que trae la **copia profesional** de voz (Professional Voice Clone). El plan Starter, de US$ 6, solo trae la copia rápida, y no alcanza para las voces oficiales.
- **Qué incluye:** una copia profesional de voz y unos 100.000 créditos por mes, que equivalen a unos 100 minutos de voz generada.
- **Ojo con los minutos:** cada llamada que atiende la voz gasta créditos. Cuando haya clientes reales, los 100 minutos se acaban rápido. Ahí conviene pasar al plan Pro (unos US$ 99 por mes) o activar el pago por excedente.
- **Primer mes:** a veces ElevenLabs da el primer mes a mitad de precio. Fijate en la página de precios antes de pagar.
- **Pago:** elegí **mensual**, no anual, hasta que la voz esté probada.

Estos precios salen de guías de terceros de 2026. Confirmalos en elevenlabs.io/pricing antes de pagar.

**La clave de la API:**
- Voxly ya tiene una clave de ElevenLabs cargada en el `.env`.
- Si al comprar el plan cambiás de cuenta, creá una clave nueva en la cuenta nueva y reemplazá `ELEVENLABS_API_KEY` en el `.env`.
- Necesita estos permisos: **Text to Speech**, **Voices** (leer y escribir) y **Models** (leer).
- La clave **no se pega en ningún chat** ni se sube a GitHub.

---

## Paso 2: La autorización

**Antes de grabar**, la locutora firma la autorización. El modelo está en la sección 5 del guion.

- Completá el plazo, el pago y los días de aviso para revocarla.
- Guardá una copia firmada en PDF. Te puede servir si ElevenLabs pide una revisión manual (paso 5).
- Conviene que lo revise un abogado antes de usar la voz con clientes.

---

## Paso 3: Grabar

Todo lo de cómo grabar está en el guion (sección 2). Lo más importante:

- **Duración:**
  - Lo mínimo son **30 minutos** de voz limpia.
  - ElevenLabs recomienda **1 a 3 horas**: con más audio, la voz sale más fiel.
  - Para una voz oficial, apuntá a **al menos 1 hora**.
- **Cómo:** primero el guion completo, después lectura libre (la carta de un restaurante, noticias, un libro). Cada 10 minutos, repetir las Partes 3 y 4 del guion.
- **Siempre igual:** el mismo lugar, el mismo micrófono, la misma distancia y el mismo tono.
- **Formato:** **WAV**, o MP3 de **192 kbps o más**. Nunca audios de WhatsApp.
- **Solo voz hablada:** sin música, sin canto, sin otras personas y sin ruido de fondo.
- **Archivos:** en tandas de 5 a 10 minutos, nombrados `voz-locutora-01.wav`, `voz-locutora-02.wav`, etc.

**Prueba antes de la sesión larga:**
1. Que la locutora grabe **2 minutos**.
2. Escuchalos con auriculares. Si hay eco, zumbido o el aire acondicionado de fondo, cambien de lugar antes de seguir.

---

## Paso 4: Revisar los audios

Escuchá cada archivo con auriculares y **sacá**:
- los tramos con ruido, golpes, tos o risas largas;
- los silencios de más de 3 segundos;
- las partes donde habla otra persona.

**No hace falta:**
- editar cada error de lectura;
- subir el volumen o "mejorar" el audio con filtros. ElevenLabs aprende del audio tal cual, y los filtros pueden empeorar la voz.

Si querés cortar, sirve **Audacity**, que es gratis.

---

## Paso 5: Crear la voz en ElevenLabs

**La locutora tiene que estar presente.** ElevenLabs solo deja clonar con la copia profesional la voz de quien la verifica. Para verificar, **ella misma** lee en voz alta una frase que aparece en pantalla. Tu permiso o la autorización firmada no reemplazan ese paso.

1. Entrá a ElevenLabs → **Voices** → **Add a new voice** → **Professional Voice Clone**.
2. Ponele un nombre interno, por ejemplo `Voxly - Locutora PY`. El idioma es **Spanish**.
3. Subí todos los archivos del paso 4.
4. Si ElevenLabs ofrece separar las voces o limpiar el ruido (**Speaker separation** / **Remove background noise**), usalo solo si la grabación tiene problemas. Si está limpia, no hace falta.
5. **Verificación:**
   - La locutora lee la frase con el **mismo micrófono y en el mismo lugar** de la grabación.
   - Si falla, pueden volver a intentarlo.
   - Si sigue fallando, pedí la **revisión manual** (manual verification). Tarda más; ahí puede servir la autorización firmada.
6. Empezá el entrenamiento (**Train**).

---

## Paso 6: Esperar

- El entrenamiento suele tardar **entre 3 y 6 horas**, a veces más. ElevenLabs avisa por email cuando termina.
- No hace falta dejar la computadora prendida.
- Mientras tanto se puede seguir con la página web o con otras cosas.

---

## Paso 7: Probarla y registrarla en Voxly

**Primero, en ElevenLabs:**
1. Abrí la voz y escribí frases del guion que **no estén** en lo que grabó, por ejemplo: "Buenas noches, Pizzería Don Luis, ¿para retirar o delivery?".
2. Probá con el modelo **Eleven Flash v2.5**: es el que usa Voxly en las llamadas, porque es el más rápido. Si la voz no aparece para ese modelo o suena mucho peor, avisame antes de seguir.
3. Escuchá si suena como ella, si el acento se mantiene y si los números ("ciento ochenta y cinco mil guaraníes") salen bien.

**Después, en Voxly:**
1. Copiá el **Voice ID** de la voz. Está en la página de la voz, en el botón para copiar el ID.
2. En el panel de administración de Voxly: **Bots, Voces y Planes** → **Voces del sistema y voces de clientes** → **Registrar voz oficial**.
3. Completá:
   - **Nombre visible**, por ejemplo "Sofía";
   - **Género:** Femenina;
   - **Voice ID de ElevenLabs**.
4. Escuchala en los tres estilos: **Alegre**, **Normal** y **Serio**.
   - Si "Alegre" y "Serio" suenan casi igual, se pueden ajustar los valores de cada estilo en el código. Pasame cómo suenan y lo ajusto.
   - El ajuste de expresividad (`style`) sube un poco la demora de la respuesta. Para llamadas conviene dejarlo bajo.
5. Si querés que sea la voz por defecto de Voxly, poné su Voice ID en `VOXLY_DEFAULT_VOICE_ID` del `.env`.

---

## Paso 8: Probar una llamada real

Para que la voz atienda el teléfono hacen falta tres cosas que hoy **no están listas**:

1. **`BACKEND_PUBLIC_URL`:** falta en el `.env`. Es la dirección pública del servidor de Voxly, a la que Vapi avisa de cada llamada. Mientras se prueba se puede usar un túnel de Cloudflare, como el de la página web.
2. **Un número de teléfono para Vapi:**
   - Vapi regala números solo de Estados Unidos. Para Paraguay hay que **importar** uno.
   - **Twilio** lista números de Paraguay desde unos **US$ 1,15 por mes**. Las llamadas cuestan unos **US$ 0,09 por minuto a fijos** y **US$ 0,15 a celulares**.
   - Twilio pide documentos (identidad y dirección) para números de Paraguay. Revisá su página de requisitos para Paraguay antes de comprar.
   - En un foro de soporte de Vapi dicen que para algunos países conviene usar un número local por **SIP**, con una empresa de telefonía de Paraguay. Si Twilio no tiene números de Paraguay disponibles, ese es el plan B.
   - **Mientras tanto**, podés probar todo con un número gratis de Estados Unidos de Vapi, llamando desde Paraguay.
3. **La clave de Vapi:** ya está cargada.

**Prueba final:**
- Llamá, pedí algo de la carta, hacé una reserva y pedí hablar con una persona.
- Fijate que el pedido llegue a la caja y la reserva al calendario.
- Revisá en el panel que la llamada aparezca en el historial.

---

## Costos aproximados del primer mes

| Qué | Costo |
|---|---|
| ElevenLabs Creator | US$ 22 (a veces US$ 11 el primer mes) |
| Número de Twilio Paraguay | desde US$ 1,15 por mes |
| Minutos de llamada (Twilio) | US$ 0,09 a 0,15 por minuto |
| Vapi | según su tarifa por minuto, aparte |
| Pago a la locutora | lo que acuerden en la autorización |

---

## Lista para mañana

- [ ] Confirmar el precio en elevenlabs.io/pricing y comprar **Creator** (mensual).
- [ ] Si cambiás de cuenta, crear una clave nueva y reemplazarla en el `.env` (sin pegarla en ningún chat).
- [ ] Imprimir y firmar la autorización con la locutora.
- [ ] Grabar 2 minutos de prueba y escucharlos con auriculares.
- [ ] Grabar al menos 1 hora, en tandas de 5 a 10 minutos.
- [ ] Revisar y limpiar los audios.
- [ ] Crear la copia profesional, **con la locutora presente** para la verificación.
- [ ] Esperar el email de "voz lista".
- [ ] Probarla con Flash v2.5 y copiar el Voice ID.
- [ ] Registrarla en el panel de Voxly y escuchar los tres estilos.
- [ ] Más adelante: `BACKEND_PUBLIC_URL`, número de Vapi y llamada de prueba.
