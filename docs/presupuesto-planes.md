# Planes, precios y presupuesto de Voxly

Valores en **dólares (US$) + IVA**. Definidos el 7 de diciembre de 2026. Son los valores que el sistema trae por defecto. Se pueden cambiar sin tocar código en el panel de administración (HQ), módulo **Bots, Voces y Planes**.

**Regla comercial:** el cobro es **siempre mensual**. No hay plan anual. Para que la instalación no frene la venta, se paga en cuotas junto con las primeras mensualidades.

---

## 1. Los tres planes

En el sistema los planes se llaman ESENCIAL, PRO y ENTERPRISE. En pantalla aparecen como **Start**, **Plus** y **Signature**.

Todos los planes incluyen el **panel completo**: resumen en vivo, chats, caja, cocina, reservas, carta y reportes.

| | **Start** | **Plus** | **Signature** |
|---|---|---|---|
| Bot de WhatsApp con IA | Sí | Sí | Sí |
| Respuestas con audio en WhatsApp | No | Sí | Sí |
| Llamadas atendidas por IA | No | Sí | Sí |
| Voz de las llamadas | — | Voz oficial de Voxly | **Voz personalizada** del restaurante |
| Estilos de voz (Alegre, Normal, Serio) | — | Sí | Sí |
| Conversaciones de chat por mes | 1.000 | 3.000 | 8.000 |
| Minutos de llamada por mes | — | 300 | 1.000 |
| Llamadas al mismo tiempo | — | 1 | 5 |

Una **conversación** es un cliente que recibió respuesta del bot en un día. Si el mismo cliente escribe 10 veces el mismo día, cuenta como una.

---

## 2. Precios

| | **Start** | **Plus** | **Signature** |
|---|---|---|---|
| **Mensualidad** | **US$ 59** | **US$ 229** | **US$ 549** |
| **Instalación** (una sola vez) | **US$ 200** | **US$ 300** | **US$ 450** (incluye crear la voz personalizada) |
| Instalación en cuotas | 2 cuotas de US$ 100 | 2 cuotas de US$ 150 | 3 cuotas de US$ 150 |

**Lo que paga un cliente nuevo:**

| | Primeros meses | Después |
|---|---|---|
| Start | US$ 159 por mes, los 2 primeros meses | US$ 59 por mes |
| Plus | US$ 379 por mes, los 2 primeros meses | US$ 229 por mes |
| Signature | US$ 699 por mes, los 3 primeros meses | US$ 549 por mes |

### Extras

Cuando un restaurante pasa lo incluido, **el bot sigue atendiendo** y el extra se cobra con la mensualidad siguiente.

| Extra | Start | Plus | Signature |
|---|---|---|---|
| Conversación adicional | US$ 0,05 | US$ 0,05 | US$ 0,05 |
| Minuto de llamada adicional | — | US$ 0,45 | US$ 0,40 |
| Línea de llamada simultánea adicional | — | US$ 25 por mes | US$ 25 por mes |
| Sucursal adicional | US$ 29 por mes | US$ 29 por mes | US$ 29 por mes |

Las conversaciones y los minutos incluidos se comparten entre todas las sucursales del restaurante.

### Ideas comerciales

- **Precio de lanzamiento:** 20% de descuento durante 6 meses para los primeros 10 restaurantes. El precio de lista no cambia y queda claro que el descuento es temporal.
- **Argumento de venta del plan Plus:** cuesta menos que un sueldo, atiende WhatsApp y teléfono las 24 horas y no falta nunca.
- **Cómo pasar de plan:** un restaurante Start que ve resultados pasa a Plus cuando quiere atender llamadas.

---

## 3. Para la página web

Textos base para la sección de precios de la web.

**Start · US$ 59 por mes + IVA**
_Tu WhatsApp atendido por IA._
- Bot de WhatsApp que toma pedidos y reservas, y responde dudas
- Hasta 1.000 conversaciones por mes
- Panel completo: caja, cocina, reservas, carta y reportes
- Instalación US$ 200, en 2 cuotas de US$ 100

**Plus · US$ 229 por mes + IVA** _(el más elegido)_
_WhatsApp y teléfono atendidos por IA._
- Todo lo de Start
- Llamadas atendidas por IA con la voz oficial de Voxly
- Respuestas con audio en WhatsApp
- 3.000 conversaciones y 300 minutos de llamada por mes
- Instalación US$ 300, en 2 cuotas de US$ 150

**Signature · US$ 549 por mes + IVA**
_La voz de tu marca, atendiendo a tus clientes._
- Todo lo de Plus
- Voz personalizada: la IA habla con la voz de tu restaurante
- 8.000 conversaciones y 1.000 minutos por mes
- Hasta 5 llamadas al mismo tiempo
- Instalación US$ 450, en 3 cuotas de US$ 150

**Preguntas frecuentes:**
- **¿Qué pasa si me paso del límite?** El bot sigue atendiendo, no se corta nunca. El extra se suma a la mensualidad siguiente: US$ 0,05 por conversación y US$ 0,40 o 0,45 por minuto de llamada, según el plan.
- **¿Hay contrato anual?** No. Se paga mes a mes.
- **¿Puedo tener varias sucursales?** Sí. Cada sucursal adicional cuesta US$ 29 por mes.
- **¿Puedo cambiar de plan?** Sí, en cualquier momento.

---

## 4. Lo que nos cuesta cada cliente

Son estimaciones con precios de proveedores de fines de 2026. Para cuidar el margen, el número que importa es el **costo real**, que el sistema mide desde el 7 de diciembre de 2026: lo que cuesta cada respuesta del bot y cada llamada. Se ve en HQ, módulo **Consumo y Ganancias**.

| Concepto | Costo aproximado |
|---|---|
| Una conversación de chat solo con texto (gpt-4o-mini) | US$ 0,01 |
| Una conversación con audios de ida y vuelta | US$ 0,02 a 0,03 |
| Un minuto de llamada (Vapi + voz + IA + línea) | US$ 0,15; hasta 0,30 con voces premium |

**Costo mensual por cliente:**

| | Start | Plus | Signature |
|---|---|---|---|
| Usando la mitad de lo incluido | unos US$ 10 | unos US$ 69 | unos US$ 174 |
| Usando el 100% de lo incluido | unos US$ 15 | unos US$ 122 | unos US$ 329 |

Estos costos incluyen unos US$ 12 por mes por el número de teléfono en los planes con llamadas. Falta confirmar ese valor: ver la sección 6.

**Costos fijos del negocio** (no dependen de la cantidad de clientes): **unos US$ 100 por mes**.

| Concepto | Por mes |
|---|---|
| Servidor | US$ 40 |
| Copias de seguridad | US$ 10 |
| Dominio, correo y monitoreo | US$ 15 |
| ElevenLabs, plan base (voces oficiales) | US$ 22 |
| Imprevistos | US$ 13 |

---

## 5. Ejemplo con 10 clientes

Supongamos 4 clientes Start, 4 Plus y 2 Signature, usando la mitad de lo incluido.

| | Monto |
|---|---|
| **Instalaciones** (se cobran en los primeros 2 o 3 meses): 4 × 200 + 4 × 300 + 2 × 450 | **US$ 2.900** |
| **Ingreso mensual**: 4 × 59 + 4 × 229 + 2 × 549 | **US$ 2.250** |
| Costo de los clientes (4 × 10 + 4 × 69 + 2 × 174) | −US$ 664 |
| Costos fijos | −US$ 100 |
| Comisiones de cobro (unos 4%) | −US$ 90 |
| **Ganancia mensual** | **unos US$ 1.396 (62%)** |
| Peor caso: todos usan el 100% de lo incluido | unos US$ 854 por mes (sin contar los extras que se cobran) |
| **Primer año**: unos US$ 16.750 en mensualidades más US$ 2.900 de instalaciones | **unos US$ 19.650** |

---

## 6. Riesgos

1. **El número de WhatsApp.** Hoy la conexión es por Evolution, que no es la vía oficial de WhatsApp. Meta puede bloquear un número que manda muchos mensajes. Con muchos clientes conviene pasar a la API oficial de WhatsApp. Ese cambio suma un costo por mensaje que hay que agregar a la cuenta.
2. **Precios de los proveedores.** Vapi, ElevenLabs y OpenAI cambian sus precios. Conviene revisar cada tres meses el módulo Consumo y Ganancias y ajustar los extras si hace falta.
3. **El número de teléfono en Paraguay.** Falta confirmar cuánto cuesta un número de Paraguay que funcione con Vapi. Puede hacer falta un proveedor como Twilio o un acuerdo con Tigo, Personal o Claro. **Hay que averiguarlo antes de vender los planes con llamadas.**
4. **Signature usado al 100%.** Si lo usan entero, la ganancia baja a unos 25%. Ahí se gana con los extras y la instalación. Si muchos clientes Signature lo usan al máximo, bajar los minutos incluidos a 800 o subir el precio a US$ 599.

---

## Fuentes

- [Vapi: precios 2026 (11x.ai)](https://www.11x.ai/guides/vapi-pricing)
- [Vapi: costo real por minuto (rezora.io)](https://rezora.io/blog/vapi-pricing)
- [OpenAI: precios de la API](https://openai.com/api/pricing/)
- [ElevenLabs: precios de la API](https://elevenlabs.io/pricing/api)
- [Precios de chatbots de WhatsApp en la región (Aurora Inbox)](https://www.aurorainbox.com/en/2026/02/21/how-much-does-chatbot-whatsapp-cost/)
