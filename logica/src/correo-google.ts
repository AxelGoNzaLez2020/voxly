/**
 * Revisión del correo con el que un cliente entra a Voxly ("Continuar con Google").
 *
 * Solo sirve una cuenta de Google: un Gmail (@gmail.com) o un correo de empresa
 * en Google Workspace. Acá se revisa el formato y se detectan errores de tipeo
 * comunes; el servidor además comprueba por DNS que un dominio propio use Google.
 * Que la casilla exista recién se confirma cuando la persona entra con Google.
 */

export const DOMINIOS_GMAIL: readonly string[] = Object.freeze(["gmail.com", "googlemail.com"]);

/** Errores de tipeo frecuentes de "gmail.com". */
const TYPOS_GMAIL: readonly string[] = Object.freeze([
  "gmail.co",
  "gmail.cm",
  "gmail.con",
  "gmail.cmo",
  "gmail.om",
  "gmail.comm",
  "gmail.com.py",
  "gmai.com",
  "gmal.com",
  "gmial.com",
  "gamil.com",
  "gmaill.com",
  "gnail.com",
  "gmeil.com",
  "gmsil.com",
  "gimail.com",
  "g-mail.com",
  "gmail.es",
  "gmail.net"
]);

/** Proveedores que seguro no son de Google (no pueden usar "Continuar con Google"). */
const DOMINIOS_NO_GOOGLE: readonly string[] = Object.freeze([
  "hotmail.com",
  "hotmail.es",
  "outlook.com",
  "outlook.es",
  "live.com",
  "msn.com",
  "yahoo.com",
  "yahoo.es",
  "icloud.com",
  "me.com",
  "aol.com",
  "proton.me",
  "protonmail.com",
  "tigo.com.py",
  "personal.com.py"
]);

export type RevisionCorreoGoogle =
  | { readonly estado: "VACIO" }
  | { readonly estado: "INVALIDO"; readonly motivo: string; readonly sugerencia?: string }
  | { readonly estado: "GMAIL"; readonly email: string }
  /** Dominio propio: puede ser Google Workspace; el servidor lo confirma por DNS. */
  | { readonly estado: "DOMINIO_PROPIO"; readonly email: string; readonly dominio: string };

const FORMATO_CORREO = /^[a-z0-9](?:[a-z0-9._%+-]{0,62}[a-z0-9])?@[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,}$/;

export function revisarCorreoGoogle(entrada: string): RevisionCorreoGoogle {
  const email = entrada.trim().toLowerCase();
  if (!email) return { estado: "VACIO" };

  const arroba = email.lastIndexOf("@");
  const usuario = arroba > 0 ? email.slice(0, arroba) : "";
  const dominio = arroba > 0 ? email.slice(arroba + 1) : "";

  if (dominio && TYPOS_GMAIL.includes(dominio)) {
    return {
      estado: "INVALIDO",
      motivo: `¿Quisiste decir ${usuario}@gmail.com?`,
      sugerencia: `${usuario}@gmail.com`
    };
  }

  if (!FORMATO_CORREO.test(email) || email.includes("..")) {
    return { estado: "INVALIDO", motivo: "El correo no tiene un formato válido." };
  }

  if (DOMINIOS_NO_GOOGLE.includes(dominio)) {
    return {
      estado: "INVALIDO",
      motivo: "Tiene que ser una cuenta de Google (Gmail). Con este correo no va a poder entrar con «Continuar con Google»."
    };
  }

  if (DOMINIOS_GMAIL.includes(dominio)) {
    // En Gmail el usuario tiene entre 6 y 30 caracteres: letras, números y puntos.
    // Sin "+alias": Google devuelve la cuenta real al entrar y no coincidiría.
    const sinPuntos = usuario.replace(/\./g, "");
    if (!/^[a-z0-9.]+$/.test(usuario) || sinPuntos.length < 6 || sinPuntos.length > 30) {
      return {
        estado: "INVALIDO",
        motivo: "Ese Gmail no puede existir: el nombre de usuario de Gmail tiene entre 6 y 30 letras, números o puntos."
      };
    }
    return { estado: "GMAIL", email };
  }

  return { estado: "DOMINIO_PROPIO", email, dominio };
}

/** Un servidor de correo (registro MX) pertenece a Google. */
export function esServidorCorreoGoogle(exchange: string): boolean {
  const host = exchange.trim().toLowerCase().replace(/\.$/, "");
  return (
    host === "smtp.google.com" ||
    host.endsWith(".google.com") ||
    host.endsWith(".googlemail.com")
  );
}
