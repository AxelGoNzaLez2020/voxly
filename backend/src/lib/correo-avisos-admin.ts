import type { AppEnv } from "../config/env.js";
import {
  enviarCorreo,
  escaparHtml,
  LOGO_VOXLY_HTML,
  type ResultadoCorreo
} from "./correo-bienvenida.js";

/**
 * Avisos internos para el equipo de Voxly (SUPER_ADMIN): cada vez que en HQ se
 * da de alta un restaurante, se habilita un usuario o se agrega una sucursal.
 * Son distintos del correo de bienvenida, que es para el cliente.
 */

export type AvisoAdmin =
  | {
      tipo: "RESTAURANTE_CREADO";
      organizacionNombre: string;
      plan: string;
      duenoNombre: string;
      duenoEmail: string;
      casaMatriz: string;
      bienvenida: ResultadoCorreo;
    }
  | {
      tipo: "USUARIO_HABILITADO";
      organizacionNombre: string;
      usuarioNombre: string;
      usuarioEmail: string;
      rol: "DUENO" | "ENCARGADO";
      sucursalNombre: string | null;
      bienvenida: ResultadoCorreo;
    }
  | {
      tipo: "SUCURSAL_AGREGADA";
      organizacionNombre: string;
      sucursalNombre: string;
      ciudad: string;
      totalSucursales: number;
      duenos: Array<{ nombre: string; email: string }>;
    };

export interface DestinatarioAdmin {
  email: string;
  nombre: string;
}

const ETIQUETA_PLAN: Record<string, string> = {
  ESENCIAL: "Start",
  PRO: "Plus",
  ENTERPRISE: "Signature"
};

function textoBienvenida(r: ResultadoCorreo): string {
  if (r === "ENVIADO") return "Enviado";
  if (r === "NO_CONFIGURADO") return "No enviado (falta configurar el correo)";
  return "No se pudo enviar (reintentá desde HQ)";
}

function nombreCorto(nombre: string, email: string): string {
  const limpio = nombre.trim();
  if (!limpio || limpio.includes("@")) return email.split("@")[0] ?? email;
  return limpio.split(/\s+/)[0] ?? limpio;
}

/** Arma el aviso para un administrador. Si fue quien hizo la acción, le habla en segunda persona. */
export function construirAvisoAdmin(
  aviso: AvisoAdmin,
  opciones: { esQuienLoHizo: boolean; actorNombre: string; hqUrl: string }
): { asunto: string; html: string; texto: string } {
  const quien = opciones.esQuienLoHizo ? null : nombreCorto(opciones.actorNombre, opciones.actorNombre);
  let titulo: string;
  let asunto: string;
  let filas: Array<[string, string]>;

  if (aviso.tipo === "RESTAURANTE_CREADO") {
    titulo = quien
      ? `${quien} dio de alta un restaurante nuevo`
      : "Acabás de dar de alta un restaurante nuevo";
    asunto = `Nuevo restaurante: ${aviso.organizacionNombre} (${aviso.duenoEmail})`;
    filas = [
      ["Empresa", aviso.organizacionNombre],
      ["Plan", ETIQUETA_PLAN[aviso.plan] ?? aviso.plan],
      ["Dueño", aviso.duenoNombre],
      ["Gmail habilitado", aviso.duenoEmail],
      ["Casa matriz", aviso.casaMatriz],
      ["Correo de bienvenida", textoBienvenida(aviso.bienvenida)]
    ];
  } else if (aviso.tipo === "USUARIO_HABILITADO") {
    titulo = quien
      ? `${quien} habilitó la cuenta de ${aviso.usuarioEmail}`
      : `Acabás de habilitar la cuenta de ${aviso.usuarioEmail}`;
    asunto = `Cuenta habilitada: ${aviso.usuarioEmail} · ${aviso.organizacionNombre}`;
    filas = [
      ["Empresa", aviso.organizacionNombre],
      ["Nombre", aviso.usuarioNombre],
      ["Gmail habilitado", aviso.usuarioEmail],
      ["Rol", aviso.rol === "DUENO" ? "Dueño" : "Encargado"],
      ...(aviso.sucursalNombre ? ([["Sucursal", aviso.sucursalNombre]] as Array<[string, string]>) : []),
      ["Correo de bienvenida", textoBienvenida(aviso.bienvenida)]
    ];
  } else {
    titulo = quien
      ? `${quien} agregó la sucursal ${aviso.sucursalNombre}`
      : `Acabás de agregar la sucursal ${aviso.sucursalNombre}`;
    asunto = `Nueva sucursal: ${aviso.sucursalNombre} · ${aviso.organizacionNombre}`;
    const duenos = aviso.duenos.length
      ? aviso.duenos.map((d) => `${d.nombre} (${d.email})`).join(", ")
      : "Sin dueño registrado";
    filas = [
      ["Empresa", aviso.organizacionNombre],
      ["Sucursal nueva", aviso.sucursalNombre],
      ["Ciudad", aviso.ciudad],
      [aviso.duenos.length > 1 ? "Dueños" : "Dueño", duenos],
      ["Sucursales en total", String(aviso.totalSucursales)]
    ];
  }

  const filasHtml = filas
    .map(
      ([k, v], i) => `
                <tr>
                  <td style="padding:10px 14px;${i ? "border-top:1px solid #E2E8F0;" : ""}font:12px/18px Arial,Helvetica,sans-serif;color:#64748B;width:42%;">${escaparHtml(k)}</td>
                  <td style="padding:10px 14px;${i ? "border-top:1px solid #E2E8F0;" : ""}font:700 13px/18px Arial,Helvetica,sans-serif;color:#0F172A;word-break:break-word;">${escaparHtml(v)}</td>
                </tr>`
    )
    .join("");

  const html = `<!DOCTYPE html>
<html lang="es">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta name="color-scheme" content="light" />
<title>${escaparHtml(asunto)}</title>
</head>
<body style="margin:0;padding:0;background:#F1F5F9;">
  <div style="display:none;max-height:0;overflow:hidden;opacity:0;">${escaparHtml(titulo)} · ${escaparHtml(aviso.organizacionNombre)}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="background:#F1F5F9;">
    <tr>
      <td align="center" style="padding:32px 12px;">
        <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:560px;background:#FFFFFF;border-radius:16px;overflow:hidden;border:1px solid #E2E8F0;">
          <tr>
            <td align="center" style="background:#0B0F19;padding:24px 24px 18px;">
              ${LOGO_VOXLY_HTML}
              <div style="margin-top:8px;font:700 10px/14px Arial,Helvetica,sans-serif;letter-spacing:1.6px;color:#2EE6D6;">AVISO DE HQ</div>
            </td>
          </tr>
          <tr>
            <td style="height:4px;line-height:4px;font-size:0;background:#2EE6D6;background-image:linear-gradient(90deg,#2D7BFF 0%,#2EE6D6 55%,#2CEAA3 100%);">&nbsp;</td>
          </tr>
          <tr>
            <td style="padding:28px 32px 8px;">
              <h1 style="margin:0 0 18px;font:700 20px/28px Arial,Helvetica,sans-serif;color:#0F172A;word-break:break-word;">${escaparHtml(titulo)}</h1>
              <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:0 0 22px;background:#F8FAFC;border:1px solid #E2E8F0;border-radius:12px;">${filasHtml}
              </table>
              <table role="presentation" cellpadding="0" cellspacing="0" style="margin:0 0 24px;">
                <tr>
                  <td style="border-radius:10px;background:#007BFF;">
                    <a href="${escaparHtml(opciones.hqUrl)}" style="display:inline-block;padding:12px 24px;font:700 14px Arial,Helvetica,sans-serif;color:#FFFFFF;text-decoration:none;border-radius:10px;">Abrir en HQ</a>
                  </td>
                </tr>
              </table>
            </td>
          </tr>
          <tr>
            <td style="padding:0 32px 24px;">
              <p style="margin:0;padding-top:14px;border-top:1px solid #E2E8F0;font:11px/17px Arial,Helvetica,sans-serif;color:#94A3B8;">
                Aviso automático para el equipo de Voxly. Lo reciben los súper administradores de HQ.
              </p>
            </td>
          </tr>
        </table>
      </td>
    </tr>
  </table>
</body>
</html>`;

  const texto = [titulo, "", ...filas.map(([k, v]) => `${k}: ${v}`), "", `Abrir en HQ: ${opciones.hqUrl}`].join("\n");
  return { asunto, html, texto };
}

/** Manda el aviso a cada administrador por separado (personalizado). Nunca lanza. */
export async function enviarAvisoAdmins(
  env: AppEnv,
  aviso: AvisoAdmin,
  destinatarios: DestinatarioAdmin[],
  actor: { email: string; nombre: string },
  log?: { warn: (obj: object, msg: string) => void }
): Promise<void> {
  const hqUrl = `${env.FRONTEND_URL.replace(/\/$/, "")}/admin`;
  const vistos = new Set<string>();
  for (const d of destinatarios) {
    const email = d.email.trim().toLowerCase();
    if (!email || vistos.has(email)) continue;
    vistos.add(email);
    const correo = construirAvisoAdmin(aviso, {
      esQuienLoHizo: email === actor.email.trim().toLowerCase(),
      actorNombre: actor.nombre || actor.email,
      hqUrl
    });
    await enviarCorreo(env, { para: email, ...correo }, log);
  }
}
