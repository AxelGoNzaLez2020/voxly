/**
 * @voxly/apis — Adaptador Privado de Google Calendar por Sucursal (100% SERVER-SIDE ONLY).
 *
 * REGLA INQUEBRANTABLE:
 * Este cliente vive exclusivamente en `/apis`. `/frontend` jamás puede importarlo ni recibir
 * `access_token`, `refresh_token`, client secrets ni trazas crudas de Google APIs.
 */

export interface GoogleCalendarAdapterConfig {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly redirectUri: string;
}

export interface GoogleCalendarStoredTokens {
  readonly accessToken: string;
  readonly refreshToken: string;
  readonly expiresAtMs: number;
  readonly scope: string;
  readonly mode: "google_cloud" | "local_simulated";
}

export interface GoogleCalendarReservationPayload {
  readonly reservaId: string;
  readonly sucursalNombre: string;
  readonly restauranteNombre: string;
  readonly nombreCliente: string;
  readonly telefonoCliente: string;
  readonly cantidadPersonas: number;
  readonly fechaHoraInicio: Date | string;
  readonly fechaHoraFin: Date | string;
  readonly zonaOMesa: string | null;
  readonly canal: "VOZ" | "WHATSAPP" | "MANUAL" | "MOSTRADOR";
  readonly estado: string;
  readonly notas: string | null;
  readonly timeZone?: string;
}

export interface GoogleCalendarSyncResult {
  readonly ok: boolean;
  readonly googleEventId: string | null;
  readonly mode: "google_cloud" | "local_simulated";
  readonly warningMessage: string | null;
}

export interface ExternalBusySlot {
  readonly id: string;
  readonly titulo: string;
  readonly fecha_hora_inicio: string;
  readonly fecha_hora_fin: string;
  readonly bloquea_local_completo: boolean;
}

export class GoogleCalendarClient {
  private readonly config: GoogleCalendarAdapterConfig;

  constructor(config: GoogleCalendarAdapterConfig) {
    this.config = config;
  }

  public isGoogleCloudConfigured(): boolean {
    const id = this.config.clientId.trim();
    const secret = this.config.clientSecret.trim();
    return (
      id.length > 10 &&
      secret.length > 10 &&
      !id.includes("placeholder") &&
      !id.includes("CHANGE_ME") &&
      !secret.includes("placeholder") &&
      !secret.includes("CHANGE_ME")
    );
  }

  /**
   * Genera la URL de autorización OAuth 2.0 para vincular el Google Calendar de una sucursal específica.
   * Si no hay credenciales de Google Cloud en `.env`, activa el modo asistido local para desarrollo sin errores.
   */
  public buildBranchAuthUrl(params: {
    readonly sucursalId: string;
    readonly stateToken: string;
  }): {
    readonly mode: "google_cloud" | "local_simulated";
    readonly authUrl: string;
  } {
    if (!this.isGoogleCloudConfigured()) {
      return {
        mode: "local_simulated",
        authUrl: `/api/reservas/google-calendar/callback?code=sim_gcal_${encodeURIComponent(
          params.sucursalId
        )}&state=${encodeURIComponent(params.stateToken)}`
      };
    }

    const scopes = [
      "https://www.googleapis.com/auth/calendar.events",
      "https://www.googleapis.com/auth/calendar.readonly"
    ].join(" ");

    const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
    url.searchParams.set("client_id", this.config.clientId);
    url.searchParams.set("redirect_uri", this.config.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", scopes);
    url.searchParams.set("access_type", "offline");
    url.searchParams.set("prompt", "consent");
    url.searchParams.set("state", params.stateToken);

    return {
      mode: "google_cloud",
      authUrl: url.toString()
    };
  }

  /**
   * Intercambia el código OAuth por tokens de acceso y refresco.
   */
  public async exchangeCodeForTokens(
    code: string
  ): Promise<GoogleCalendarStoredTokens> {
    // Con Google configurado, un código simulado no vale: evitaría pisar tokens reales.
    if (this.isGoogleCloudConfigured() && code.startsWith("sim_gcal_")) {
      throw new Error("Código OAuth simulado no permitido con Google Calendar configurado.");
    }
    if (!this.isGoogleCloudConfigured()) {
      return {
        accessToken: `gcal_sim_access_${Date.now()}`,
        refreshToken: `gcal_sim_refresh_${Date.now()}`,
        expiresAtMs: Date.now() + 365 * 24 * 3600 * 1000,
        scope:
          "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly",
        mode: "local_simulated"
      };
    }

    const response = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: this.config.clientId,
        client_secret: this.config.clientSecret,
        redirect_uri: this.config.redirectUri,
        grant_type: "authorization_code"
      }).toString()
    });

    if (!response.ok) {
      throw new Error("No se pudo completar el intercambio OAuth con Google Calendar.");
    }

    const data = (await response.json()) as {
      access_token: string;
      refresh_token?: string;
      expires_in?: number;
      scope?: string;
    };

    return {
      accessToken: data.access_token,
      refreshToken: data.refresh_token ?? data.access_token,
      expiresAtMs: Date.now() + (data.expires_in ?? 3600) * 1000,
      scope:
        data.scope ??
        "https://www.googleapis.com/auth/calendar.events https://www.googleapis.com/auth/calendar.readonly",
      mode: "google_cloud"
    };
  }

  private async ensureFreshAccessToken(
    tokens: GoogleCalendarStoredTokens
  ): Promise<string> {
    if (
      tokens.mode === "local_simulated" ||
      !this.isGoogleCloudConfigured() ||
      tokens.expiresAtMs > Date.now() + 60000
    ) {
      return tokens.accessToken;
    }

    try {
      const res = await fetch("https://oauth2.googleapis.com/token", {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams({
          client_id: this.config.clientId,
          client_secret: this.config.clientSecret,
          refresh_token: tokens.refreshToken,
          grant_type: "refresh_token"
        }).toString()
      });
      if (!res.ok) return tokens.accessToken;
      const refreshed = (await res.json()) as { access_token?: string };
      return refreshed.access_token ?? tokens.accessToken;
    } catch {
      return tokens.accessToken;
    }
  }

  /**
   * Crea un evento de reserva en Google Calendar y devuelve `google_event_id`.
   */
  public async createCalendarEvent(
    tokens: GoogleCalendarStoredTokens,
    calendarId: string,
    reserva: GoogleCalendarReservationPayload
  ): Promise<GoogleCalendarSyncResult> {
    const cleanCalendarId = calendarId.trim() || "primary";

    if (tokens.mode === "local_simulated" || !this.isGoogleCloudConfigured()) {
      return {
        ok: true,
        googleEventId: `gcal_evt_${reserva.reservaId.replace(/-/g, "").slice(0, 16)}`,
        mode: "local_simulated",
        warningMessage: null
      };
    }

    try {
      const accessToken = await this.ensureFreshAccessToken(tokens);
      const startIso =
        typeof reserva.fechaHoraInicio === "string"
          ? reserva.fechaHoraInicio
          : reserva.fechaHoraInicio.toISOString();
      const endIso =
        typeof reserva.fechaHoraFin === "string"
          ? reserva.fechaHoraFin
          : reserva.fechaHoraFin.toISOString();
      const tz = reserva.timeZone ?? "America/Asuncion";

      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          cleanCalendarId
        )}/events`,
        {
          method: "POST",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            summary: `Reserva Voxly: ${reserva.nombreCliente} · ${reserva.cantidadPersonas} pers.`,
            description: [
              `Restaurante: ${reserva.restauranteNombre} - ${reserva.sucursalNombre}`,
              `Cliente: ${reserva.nombreCliente}`,
              `Teléfono: ${reserva.telefonoCliente}`,
              `Personas: ${reserva.cantidadPersonas}`,
              `Zona / Mesa: ${reserva.zonaOMesa ?? "Salón Principal"}`,
              `Canal: ${reserva.canal}`,
              `Estado: ${reserva.estado}`,
              reserva.notas ? `Notas: ${reserva.notas}` : ""
            ]
              .filter(Boolean)
              .join("\n"),
            start: { dateTime: startIso, timeZone: tz },
            end: { dateTime: endIso, timeZone: tz },
            extendedProperties: {
              private: {
                voxlyReservaId: reserva.reservaId
              }
            }
          })
        }
      );

      if (!res.ok) {
        return {
          ok: false,
          googleEventId: null,
          mode: "google_cloud",
          warningMessage:
            "La reserva se guardó en Voxly, pero Google Calendar rechazó la sincronización remota."
        };
      }

      const data = (await res.json()) as { id?: string };
      return {
        ok: true,
        googleEventId: data.id ?? null,
        mode: "google_cloud",
        warningMessage: null
      };
    } catch {
      return {
        ok: false,
        googleEventId: null,
        mode: "google_cloud",
        warningMessage:
          "No se pudo conectar con Google Calendar; la reserva quedó protegida en Voxly."
      };
    }
  }

  /**
   * Actualiza un evento existente en Google Calendar al reprogramar o cambiar estado.
   */
  public async updateCalendarEvent(
    tokens: GoogleCalendarStoredTokens,
    calendarId: string,
    googleEventId: string,
    reserva: GoogleCalendarReservationPayload
  ): Promise<GoogleCalendarSyncResult> {
    if (tokens.mode === "local_simulated" || !this.isGoogleCloudConfigured()) {
      return {
        ok: true,
        googleEventId,
        mode: "local_simulated",
        warningMessage: null
      };
    }

    try {
      const accessToken = await this.ensureFreshAccessToken(tokens);
      const cleanCalendarId = calendarId.trim() || "primary";
      const startIso =
        typeof reserva.fechaHoraInicio === "string"
          ? reserva.fechaHoraInicio
          : reserva.fechaHoraInicio.toISOString();
      const endIso =
        typeof reserva.fechaHoraFin === "string"
          ? reserva.fechaHoraFin
          : reserva.fechaHoraFin.toISOString();
      const tz = reserva.timeZone ?? "America/Asuncion";

      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          cleanCalendarId
        )}/events/${encodeURIComponent(googleEventId)}`,
        {
          method: "PATCH",
          headers: {
            Authorization: `Bearer ${accessToken}`,
            "Content-Type": "application/json"
          },
          body: JSON.stringify({
            summary: `Reserva Voxly: ${reserva.nombreCliente} · ${reserva.cantidadPersonas} pers. [${reserva.estado}]`,
            start: { dateTime: startIso, timeZone: tz },
            end: { dateTime: endIso, timeZone: tz }
          })
        }
      );

      return {
        ok: res.ok,
        googleEventId,
        mode: "google_cloud",
        warningMessage: res.ok
          ? null
          : "No se pudo actualizar el evento remoto en Google Calendar."
      };
    } catch {
      return {
        ok: false,
        googleEventId,
        mode: "google_cloud",
        warningMessage: "Error de red al actualizar evento en Google Calendar."
      };
    }
  }

  /**
   * Cancela o elimina un evento de Google Calendar cuando se cancela la reserva en Voxly.
   */
  public async cancelCalendarEvent(
    tokens: GoogleCalendarStoredTokens,
    calendarId: string,
    googleEventId: string
  ): Promise<boolean> {
    if (tokens.mode === "local_simulated" || !this.isGoogleCloudConfigured()) {
      return true;
    }

    try {
      const accessToken = await this.ensureFreshAccessToken(tokens);
      const cleanCalendarId = calendarId.trim() || "primary";
      const res = await fetch(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          cleanCalendarId
        )}/events/${encodeURIComponent(googleEventId)}`,
        {
          method: "DELETE",
          headers: {
            Authorization: `Bearer ${accessToken}`
          }
        }
      );
      return res.ok || res.status === 404;
    } catch {
      return false;
    }
  }

  /**
   * Consulta bloques ocupados externos en Google Calendar para evitar sobreventas en horarios
   * cerrados manualmente por el dueño del restaurante.
   */
  public async getExternalBusySlots(
    tokens: GoogleCalendarStoredTokens,
    calendarId: string,
    fechaInicio: Date | string,
    fechaFin: Date | string
  ): Promise<readonly ExternalBusySlot[]> {
    if (tokens.mode === "local_simulated" || !this.isGoogleCloudConfigured()) {
      return [];
    }

    try {
      const accessToken = await this.ensureFreshAccessToken(tokens);
      const cleanCalendarId = calendarId.trim() || "primary";
      const timeMin =
        typeof fechaInicio === "string"
          ? fechaInicio
          : fechaInicio.toISOString();
      const timeMax =
        typeof fechaFin === "string" ? fechaFin : fechaFin.toISOString();

      const url = new URL(
        `https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(
          cleanCalendarId
        )}/events`
      );
      url.searchParams.set("timeMin", timeMin);
      url.searchParams.set("timeMax", timeMax);
      url.searchParams.set("singleEvents", "true");

      const res = await fetch(url.toString(), {
        headers: {
          Authorization: `Bearer ${accessToken}`
        }
      });

      if (!res.ok) return [];
      const data = (await res.json()) as {
        items?: Array<{
          id?: string;
          summary?: string;
          status?: string;
          start?: { dateTime?: string };
          end?: { dateTime?: string };
          extendedProperties?: {
            private?: { voxlyReservaId?: string };
          };
        }>;
      };

      return (data.items ?? [])
        .filter(
          (item) =>
            item.status !== "cancelled" &&
            !item.extendedProperties?.private?.voxlyReservaId &&
            Boolean(item.start?.dateTime) &&
            Boolean(item.end?.dateTime)
        )
        .map((item) => ({
          id: item.id ?? "ext_busy",
          titulo: item.summary ?? "Bloqueo externo Google Calendar",
          fecha_hora_inicio: item.start?.dateTime ?? timeMin,
          fecha_hora_fin: item.end?.dateTime ?? timeMax,
          bloquea_local_completo: true
        }));
    } catch {
      return [];
    }
  }
}
