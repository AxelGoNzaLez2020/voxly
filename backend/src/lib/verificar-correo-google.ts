import { resolveMx } from "node:dns/promises";
import { esServidorCorreoGoogle, revisarCorreoGoogle } from "@voxly/logica";

export type VerificacionCorreoGoogle =
  | { readonly ok: true; readonly email: string }
  | { readonly ok: false; readonly motivo: string };

/** Errores de DNS que dicen "este dominio no existe o no recibe correo". */
const SIN_CORREO = new Set(["ENOTFOUND", "ENODATA", "ENONAME", "NXDOMAIN"]);

/**
 * Comprueba que el correo sea una cuenta de Google que pueda usar
 * "Continuar con Google": un Gmail con formato válido, o un dominio propio
 * cuyo correo lo maneje Google Workspace (registros MX de Google).
 * Si el DNS no responde (sin internet), deja pasar el dominio propio:
 * igual nadie entra sin que Google confirme la cuenta.
 */
export async function verificarCorreoGoogle(
  entrada: string,
  consultarMx: typeof resolveMx = resolveMx
): Promise<VerificacionCorreoGoogle> {
  const revision = revisarCorreoGoogle(entrada);
  if (revision.estado === "VACIO") return { ok: false, motivo: "Falta el correo." };
  if (revision.estado === "INVALIDO") return { ok: false, motivo: revision.motivo };
  if (revision.estado === "GMAIL") return { ok: true, email: revision.email };

  try {
    const registros = await Promise.race([
      consultarMx(revision.dominio),
      new Promise<never>((_, rechazar) =>
        setTimeout(() => rechazar(Object.assign(new Error("timeout"), { code: "ETIMEOUT" })), 4000)
      )
    ]);
    if (registros.some((r) => esServidorCorreoGoogle(r.exchange))) {
      return { ok: true, email: revision.email };
    }
    return {
      ok: false,
      motivo: `${revision.dominio} no usa Google: con ese correo no va a poder entrar con «Continuar con Google». Pedile su Gmail.`
    };
  } catch (error) {
    const code = (error as { code?: string }).code ?? "";
    if (SIN_CORREO.has(code)) {
      return { ok: false, motivo: `El dominio ${revision.dominio} no existe o no recibe correos. Revisá que esté bien escrito.` };
    }
    return { ok: true, email: revision.email };
  }
}
