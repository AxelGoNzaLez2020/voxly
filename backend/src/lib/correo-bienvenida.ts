import nodemailer from "nodemailer";
import type { AppEnv } from "../config/env.js";

/**
 * Logo de Voxly dibujado con HTML y estilos (sin imágenes): Gmail y otros
 * clientes bloquean las imágenes de remitentes nuevos, y así el logo se ve
 * siempre, en compu y en celular. Reproduce el isotipo: la "o" es una burbuja
 * con degradado azul-turquesa-menta y tres barras de sonido.
 */
export const LOGO_VOXLY_HTML = `<span style="font:800 46px/1 'Segoe UI',Helvetica,Arial,sans-serif;color:#FFFFFF;letter-spacing:-1px;white-space:nowrap;">v<span style="display:inline-block;width:25px;height:25px;margin:0 2px 0 1px;border-radius:13px 13px 13px 4px;background-color:#2EE6D6;background-image:linear-gradient(135deg,#2D7BFF 0%,#2EE6D6 52%,#3DF0A0 100%);vertical-align:baseline;overflow:hidden;text-align:center;line-height:25px;font-size:0;"><span style="display:inline-block;width:3px;height:8px;margin:0 1px;border-radius:2px;background:#FFFFFF;vertical-align:middle;"></span><span style="display:inline-block;width:3px;height:14px;margin:0 1px;border-radius:2px;background:#FFFFFF;vertical-align:middle;"></span><span style="display:inline-block;width:3px;height:10px;margin:0 1px;border-radius:2px;background:#FFFFFF;vertical-align:middle;"></span></span>xly</span>`;

export type ResultadoCorreo = "ENVIADO" | "NO_CONFIGURADO" | "ERROR";

export interface DatosBienvenida {
  nombre: string;
  email: string;
  rol: "DUENO" | "ENCARGADO";
  organizacionNombre: string;
  sucursalNombre?: string | null;
  loginUrl: string;
}

export function escaparHtml(texto: string): string {
  return texto
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

function primerNombre(nombre: string, email: string): string {
  const limpio = nombre.trim();
  if (!limpio || limpio.includes("@")) return email.split("@")[0] ?? "";
  return limpio.split(/\s+/)[0] ?? limpio;
}

export function correoSmtpConfigurado(env: AppEnv): boolean {
  return Boolean(env.SMTP_USER?.trim() && env.SMTP_PASS?.trim());
}

/** Arma el asunto, el HTML (con tablas y estilos en línea, para que se vea bien en Gmail y Outlook) y el texto plano. */
export function construirCorreoBienvenida(datos: DatosBienvenida): {
  asunto: string;
  html: string;
  texto: string;
} {
  const nombre = escaparHtml(primerNombre(datos.nombre, datos.email));
  const org = escaparHtml(datos.organizacionNombre);
  const email = escaparHtml(datos.email);
  const loginUrl = escaparHtml(datos.loginUrl);
  const sucursal = datos.sucursalNombre ? escaparHtml(datos.sucursalNombre) : null;

  const acceso =
    datos.rol === "DUENO"
      ? `Ya tenés acceso como <strong>dueño</strong> al panel de <strong>${org}</strong>: ventas, carta, bots de WhatsApp y voz, reportes y todas tus sucursales.`
      : `Ya tenés acceso como <strong>encargado</strong> de <strong>${sucursal ?? org}</strong> en el panel de <strong>${org}</strong>.`;

  const pasos =
    datos.rol === "DUENO"
      ? [
          ["Cargá tu carta", "Subí el PDF o fotos de tu menú y Voxly lo convierte en tu catálogo con precios."],
          ["Revisá tus horarios", "Así el asistente sabe cuándo puede tomar pedidos y reservas."],
          ["Conectá tu WhatsApp", "Escaneá el código QR y el asistente empieza a atender a tus clientes."]
        ]
      : [
          ["Mirá los pedidos en vivo", "Seguí cocina, caja y delivery de tu sucursal en tiempo real."],
          ["Atendé los chats", "Cuando un cliente pide hablar con una persona, te avisamos al instante."],
          ["Revisá las reservas", "Confirmá o reprogramá las reservas del día desde el panel."]
        ];

  const filasPasos = pasos
    .map(
      ([titulo, detalle], i) => `
              <tr>
                <td valign="top" style="padding:0 14px 16px 0;width:32px;">
                  <div style="width:28px;height:28px;border-radius:14px;background:#E8F2FF;color:#007BFF;font:700 14px/28px Arial,Helvetica,sans-serif;text-align:center;">${i + 1}</div>
                </td>
                <td valign="top" style="padding:0 0 16px 0;font:14px/21px Arial,Helvetica,sans-serif;color:#334155;">
                  <strong style="color:#0F172A;">${titulo}</strong><br />${detalle}
                </td>
              </tr>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>Bienvenido a Voxly</title>
</head>
<body style="margin:0;padding:0;background:#F1F5F9;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">Tu acceso a ${org} en Voxly ya está listo.</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td align="center" style="background:#0B0F19;padding:28px 24px 24px;">
              ${LOGO_VOXLY_HTML}
            </td>
          </tr>
          <tr>
            <td style="height:4px;line-height:4px;font-size:0;background:#2EE6D6;background-image:linear-gradient(90deg,#2D7BFF 0%,#2EE6D6 55%,#2CEAA3 100%);">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:32px 32px 8px;">
              <h1 style="margin:0 0 12px;font:700 22px/30px Arial,Helvetica,sans-serif;color:#0F172A;">¡Bienvenido a Voxly, ${nombre}!</h1>
              <p style="margin:0 0 20px;font:15px/23px Arial,Helvetica,sans-serif;color:#334155;">${acceso}</p>
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                <tr>
                  <td style="border-radius:10px;background:#007BFF;">
                    <a href="${loginUrl}" style="display:inline-block;padding:13px 28px;font:700 15px Arial,Helvetica,sans-serif;color:#FFFFFF;text-decoration:none;border-radius:10px;">Entrar a mi panel</a>
                  </td>
                </tr>
              </table>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 24px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;">
                <tr>
                  <td style="padding:14px 16px;font:13px/20px Arial,Helvetica,sans-serif;color:#334155;">
                    <strong style="color:#0F172A;">Cómo entrar:</strong> tocá <em>Continuar con Google</em> y elegí esta cuenta:<br />
                    <span style="font:700 14px/22px Arial,Helvetica,sans-serif;color:#007BFF;">${email}</span>
                  </td>
                </tr>
              </table>
              <p style="margin:0 0 14px;font:700 13px/18px Arial,Helvetica,sans-serif;color:#64748B;text-transform:uppercase;letter-spacing:0.6px;">Primeros pasos</p>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${filasPasos}
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:8px 32px 28px;">
              <p style="margin:0;padding-top:16px;border-top:1px solid #E2E8F0;font:12px/18px Arial,Helvetica,sans-serif;color:#64748B;">
                Por seguridad, Voxly nunca te va a pedir tu contraseña por correo ni por WhatsApp. Si tenés dudas, respondé a este correo o escribinos desde <strong>Soporte</strong> en tu panel.
              </p>
            </td>
          </tr>
        </table>
        <p style="margin:16px 0 0;font:11px/16px Arial,Helvetica,sans-serif;color:#94A3B8;">Voxly · Asistentes de IA para restaurantes</p>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const textoPlano = [
    `¡Bienvenido a Voxly, ${primerNombre(datos.nombre, datos.email)}!`,
    "",
    datos.rol === "DUENO"
      ? `Ya tenés acceso como dueño al panel de ${datos.organizacionNombre}.`
      : `Ya tenés acceso como encargado de ${datos.sucursalNombre ?? datos.organizacionNombre} en ${datos.organizacionNombre}.`,
    "",
    `Entrá en: ${datos.loginUrl}`,
    `Tocá "Continuar con Google" y elegí la cuenta ${datos.email}.`,
    "",
    "Primeros pasos:",
    ...pasos.map(([t, d], i) => `${i + 1}. ${t}: ${d}`),
    "",
    "Voxly nunca te va a pedir tu contraseña por correo ni por WhatsApp."
  ].join("\n");

  return {
    asunto: `Bienvenido a Voxly: tu acceso a ${datos.organizacionNombre} ya está listo`,
    html,
    texto: textoPlano
  };
}

/** Envía un correo por SMTP. Nunca lanza: devuelve el resultado. */
export async function enviarCorreo(
  env: AppEnv,
  mensaje: { para: string | string[]; asunto: string; html: string; texto: string },
  log?: { warn: (obj: object, msg: string) => void }
): Promise<ResultadoCorreo> {
  if (!correoSmtpConfigurado(env)) return "NO_CONFIGURADO";
  try {
    const transporte = nodemailer.createTransport({
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_PORT === 465,
      auth: { user: env.SMTP_USER, pass: env.SMTP_PASS },
      connectionTimeout: 10_000,
      greetingTimeout: 10_000,
      socketTimeout: 15_000
    });
    await transporte.sendMail({
      from: { name: env.MAIL_FROM_NAME, address: env.SMTP_USER as string },
      to: mensaje.para,
      subject: mensaje.asunto,
      html: mensaje.html,
      text: mensaje.texto
    });
    return "ENVIADO";
  } catch (error) {
    // Sin datos sensibles en el log: ni contraseña ni contenido.
    log?.warn(
      {
        destino: Array.isArray(mensaje.para) ? mensaje.para.length + " destinatarios" : mensaje.para,
        motivo: error instanceof Error ? error.message.slice(0, 200) : "desconocido"
      },
      "No se pudo enviar el correo"
    );
    return "ERROR";
  }
}

/** Envía el correo de bienvenida al cliente. Nunca lanza. */
export async function enviarCorreoBienvenida(
  env: AppEnv,
  datos: DatosBienvenida,
  log?: { warn: (obj: object, msg: string) => void }
): Promise<ResultadoCorreo> {
  const correo = construirCorreoBienvenida(datos);
  return enviarCorreo(
    env,
    { para: datos.email, asunto: correo.asunto, html: correo.html, texto: correo.texto },
    log
  );
}
