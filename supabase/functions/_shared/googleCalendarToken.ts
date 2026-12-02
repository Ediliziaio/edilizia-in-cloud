// Server-only OAuth helper shared by sync and booking free/busy.
import {getEncryptionKey,encrypt,decrypt} from "./encryption.ts";
import {getPlatformSetting} from "./getPlatformSetting.ts";
export async function getValidAccessToken(
  admin: any,
  conn: any
): Promise<string | null> {
  const encKey = getEncryptionKey();

  if (!conn.access_token_encrypted) return null;

  // Check if token still valid (with 2 min buffer)
  const expiresAt = conn.token_expires_at ? new Date(conn.token_expires_at) : null;
  if (expiresAt && expiresAt > new Date(Date.now() + 120_000)) {
    // 2026-05-27 (BUG CRITICO): mancava `await` → ritornava Promise<string>
    // anziché stringa. La Promise srotolata dal caller diventava il valore,
    // MA poi finiva in `Authorization: Bearer [object Promise]` → 401 da
    // Google API. Niente sync funzionava da settimane.
    return await decrypt(conn.access_token_encrypted, encKey);
  }

  // Need refresh
  if (!conn.refresh_token_encrypted) return null;

  const clientId = await getPlatformSetting("google_calendar_client_id", "GOOGLE_CALENDAR_CLIENT_ID");
  const clientSecret = await getPlatformSetting("google_calendar_client_secret", "GOOGLE_CALENDAR_CLIENT_SECRET");
  // 2026-05-27 (BUG CRITICO #2): stesso problema sul refresh — mancava await.
  // URLSearchParams.refresh_token=[object Promise] → Google API 400
  // "invalid_grant" → connessione marcata "token_expired" anche se il vero
  // refresh_token era valido. Re-connect inutile, si rimarcava expired.
  const refreshToken = await decrypt(conn.refresh_token_encrypted, encKey);

  const tokenRes = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: clientId,
      client_secret: clientSecret,
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(15000),
  });

  if (!tokenRes.ok) {
    const errorBody = await tokenRes.text().catch(() => "unknown");
    // 2026-09-08: non tutti i rifiuti di Google sono definitivi. `invalid_grant`
    // (consenso revocato, refresh token morto) chiude davvero la connessione;
    // un 5xx o un "internal_failure" e' un intoppo loro di qualche minuto.
    // Prima si marcava `token_expired` in ogni caso, e siccome OGNI query di
    // questa funzione filtra `status = connected`, nessun cron riprovava mai
    // piu': due connessioni in produzione erano ferme da giugno e da agosto per
    // un singolo errore temporaneo.
    const permanente = /invalid_grant|invalid_client|unauthorized_client|invalid_request/i.test(errorBody);
    await admin
      .from("google_calendar_connections")
      .update({
        status: permanente ? "token_expired" : conn.status,
        last_error: `Refresh token failed: ${errorBody.substring(0, 200)}`,
      })
      .eq("id", conn.id);
    if (permanente) await avvisaConnessioneScaduta(admin, conn);
    return null;
  }

  const tokens = await tokenRes.json();
  const newAccessToken = tokens.access_token;
  // 2026-05-27 (BUG CRITICO #3): encrypt è async, anche qui mancava await.
  // Risultato: nel DB veniva scritto "[object Promise]" come access_token_encrypted,
  // distruggendo la persistenza del nuovo token e forzando refresh ad ogni call.
  const newAccessTokenEncrypted = await encrypt(newAccessToken, encKey);
  await admin
    .from("google_calendar_connections")
    .update({
      access_token_encrypted: newAccessTokenEncrypted,
      token_expires_at: tokens.expires_in
        ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
        : conn.token_expires_at,
      status: "connected",
      last_error: null,
    })
    .eq("id", conn.id);

  return newAccessToken;
}

// Il calendario che smette di sincronizzare non si vede: gli appuntamenti
// semplicemente non arrivano piu'. L'unico segnale era una riga rossa dentro le
// impostazioni, che nessuno apre. Ora il titolare della connessione riceve un
// avviso in campanella, una volta a settimana finche' non ricollega.
async function avvisaConnessioneScaduta(
  admin: any,
  conn: { id: string; user_id: string; company_id: string; google_account_email?: string | null },
) {
  try {
    const { data: recenti } = await admin
      .from("notifications")
      .select("id")
      .eq("entity_type", "google_calendar_connection")
      .eq("entity_id", conn.id)
      .gte("created_at", new Date(Date.now() - 7 * 864e5).toISOString())
      .limit(1);
    if (recenti && recenti.length > 0) return;
    await admin.from("notifications").insert({
      company_id: conn.company_id,
      user_id: conn.user_id,
      type: "calendar_alert",
      title: "Google Calendar si e' scollegato",
      body: `${conn.google_account_email || "Il tuo account Google"} non autorizza piu' Edilizia in Cloud: gli appuntamenti non finiscono piu' sul tuo calendario. Ricollegalo da Impostazioni → Mio profilo → Calendari.`,
      entity_type: "google_calendar_connection",
      entity_id: conn.id,
      action_url: "/azienda/impostazioni/mio-profilo",
    });
  } catch (e) {
    console.error("[google-calendar-sync] avviso connessione scaduta:", e instanceof Error ? e.message : String(e));
  }
}

