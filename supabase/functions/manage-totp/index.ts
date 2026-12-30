import { servizioAuthIndisponibile } from "../_shared/erroreServizioAuth.ts";
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { getCorsHeaders, errorResponse, jsonResponse } from "../_shared/headers.ts";

import { serveConMetriche } from "../_shared/withMetrics.ts";
import { isSuperAdminEmailAllowed } from "../_shared/auth.ts";
import { azzeraDueFattori } from "../_shared/azzeraDueFattori.ts";
import { sendEmailUnified } from "../_shared/sendEmailUnified.ts";
// Simple TOTP implementation without external deps
function generateSecret(length = 20): string {
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const array = new Uint8Array(length);
  crypto.getRandomValues(array);
  return Array.from(array, (b) => chars[b % chars.length]).join("");
}

function base32Decode(encoded: string) {
  const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
  const clean = encoded.replace(/[=\s]/g, "").toUpperCase();
  let bits = "";
  for (const c of clean) {
    const val = alphabet.indexOf(c);
    if (val === -1) continue;
    bits += val.toString(2).padStart(5, "0");
  }
  const bytes = new Uint8Array(Math.floor(bits.length / 8));
  for (let i = 0; i < bytes.length; i++) {
    bytes[i] = parseInt(bits.slice(i * 8, i * 8 + 8), 2);
  }
  return bytes;
}

async function hmacSha1(key: Uint8Array<ArrayBuffer>, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array> {
  const cryptoKey = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const sig = await crypto.subtle.sign("HMAC", cryptoKey, data);
  return new Uint8Array(sig);
}

async function generateTOTP(secret: string, timeStep = 30, digits = 6): Promise<string> {
  const key = base32Decode(secret);
  const time = Math.floor(Date.now() / 1000 / timeStep);
  const timeBytes = new Uint8Array(8);
  let t = time;
  for (let i = 7; i >= 0; i--) {
    timeBytes[i] = t & 0xff;
    t = Math.floor(t / 256);
  }
  const hmac = await hmacSha1(key, timeBytes);
  const offset = hmac[hmac.length - 1] & 0x0f;
  const code = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
  return String(code % 10 ** digits).padStart(digits, "0");
}

async function verifyTOTP(secret: string, token: string, window = 1): Promise<boolean> {
  const key = base32Decode(secret);
  const time = Math.floor(Date.now() / 1000 / 30);
  for (let i = -window; i <= window; i++) {
    const t = time + i;
    const timeBytes = new Uint8Array(8);
    let tt = t;
    for (let j = 7; j >= 0; j--) {
      timeBytes[j] = tt & 0xff;
      tt = Math.floor(tt / 256);
    }
    const hmac = await hmacSha1(key, timeBytes);
    const offset = hmac[hmac.length - 1] & 0x0f;
    const code = ((hmac[offset] & 0x7f) << 24) | (hmac[offset + 1] << 16) | (hmac[offset + 2] << 8) | hmac[offset + 3];
    const otp = String(code % 1000000).padStart(6, "0");
    if (otp === token) return true;
  }
  return false;
}

function generateBackupCodes(count = 8): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i++) {
    const bytes = new Uint8Array(4);
    crypto.getRandomValues(bytes);
    const code = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
    codes.push(code.slice(0, 4) + "-" + code.slice(4));
  }
  return codes;
}

async function hashCode(code: string): Promise<string> {
  const data = new TextEncoder().encode(code.replace("-", "").toLowerCase());
  const hash = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hash), (b) => b.toString(16).padStart(2, "0")).join("");
}

serveConMetriche("manage-totp", async (req) => {
  const corsHeaders = getCorsHeaders(req);

  if (req.method === "OPTIONS") {
    return new Response(null, { headers: corsHeaders });
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

    // Auth check
    const authHeader = req.headers.get("Authorization");
    if (!authHeader?.startsWith("Bearer ")) return errorResponse("Unauthorized", 401, corsHeaders);

    const supabaseAnon = createClient(supabaseUrl, anonKey, {
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: userError } = await supabaseAnon.auth.getUser();
    if (servizioAuthIndisponibile(userError)) {
      return errorResponse("Verifica della sessione temporaneamente non disponibile", 503, corsHeaders);
    }
    if (userError || !user) return errorResponse("Unauthorized", 401, corsHeaders);

    const supabase = createClient(supabaseUrl, serviceKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });

    const { action, token, code, userId, company_id } = await req.json();

    switch (action) {
      // ── SETUP: Generate secret + QR URI ──
      case "setup": {
        // Check if already has verified TOTP
        const { data: existing } = await supabase
          .from("totp_secrets")
          .select("is_verified")
          .eq("user_id", user.id)
          .maybeSingle();

        if (existing?.is_verified) {
          return errorResponse("2FA già configurata. Disattivala prima di riconfigurare.", 400, corsHeaders);
        }

        const secret = generateSecret();
        const issuer = "EdiliziaInCloud";
        const accountName = user.email || user.id;
        const otpauthUri = `otpauth://totp/${encodeURIComponent(issuer)}:${encodeURIComponent(accountName)}?secret=${secret}&issuer=${encodeURIComponent(issuer)}&algorithm=SHA1&digits=6&period=30`;

        // Upsert unverified secret
        await supabase.from("totp_secrets").upsert(
          { user_id: user.id, encrypted_secret: secret, is_verified: false },
          { onConflict: "user_id" }
        );

        return jsonResponse({ secret, otpauth_uri: otpauthUri }, 200, corsHeaders);
      }

      // ── VERIFY: Confirm setup with a valid code ──
      case "verify": {
        if (!token || token.length !== 6) return errorResponse("Codice a 6 cifre richiesto", 400, corsHeaders);

        const { data: totpRow } = await supabase
          .from("totp_secrets")
          .select("encrypted_secret")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!totpRow) return errorResponse("Nessun setup 2FA trovato. Esegui prima il setup.", 400, corsHeaders);

        const valid = await verifyTOTP(totpRow.encrypted_secret, token);
        if (!valid) return errorResponse("Codice non valido. Riprova.", 400, corsHeaders);

        // Mark as verified
        await supabase.from("totp_secrets")
          .update({ is_verified: true, verified_at: new Date().toISOString() })
          .eq("user_id", user.id);

        // Generate backup codes
        const backupCodes = generateBackupCodes();
        
        // Delete old codes
        await supabase.from("totp_backup_codes").delete().eq("user_id", user.id);
        
        // Insert hashed codes
        const hashedCodes = await Promise.all(
          backupCodes.map(async (c) => ({
            user_id: user.id,
            code_hash: await hashCode(c),
          }))
        );
        await supabase.from("totp_backup_codes").insert(hashedCodes);

        // Update profile
        await supabase.from("profiles").update({ require_2fa: true } as any).eq("id", user.id);

        return jsonResponse({ verified: true, backup_codes: backupCodes }, 200, corsHeaders);
      }

      // ── VALIDATE: Check TOTP code (for login) ──
      case "validate": {
        if (!token || token.length !== 6) return errorResponse("Codice a 6 cifre richiesto", 400, corsHeaders);

        const { data: totpRow } = await supabase
          .from("totp_secrets")
          .select("encrypted_secret, is_verified")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!totpRow?.is_verified) return errorResponse("2FA non configurata", 400, corsHeaders);

        const valid = await verifyTOTP(totpRow.encrypted_secret, token);
        if (!valid) return errorResponse("Codice non valido", 400, corsHeaders);

        return jsonResponse({ valid: true }, 200, corsHeaders);
      }

      // ── VALIDATE BACKUP: Use a backup code ──
      case "validate_backup": {
        if (!code) return errorResponse("Codice di backup richiesto", 400, corsHeaders);

        const codeHash = await hashCode(code);
        const { data: backupRow } = await supabase
          .from("totp_backup_codes")
          .select("id")
          .eq("user_id", user.id)
          .eq("code_hash", codeHash)
          .eq("is_used", false)
          .maybeSingle();

        if (!backupRow) return errorResponse("Codice di backup non valido o già usato", 400, corsHeaders);

        await supabase.from("totp_backup_codes")
          .update({ is_used: true, used_at: new Date().toISOString() })
          .eq("id", backupRow.id);

        return jsonResponse({ valid: true }, 200, corsHeaders);
      }

      // ── STATUS: Check if 2FA is enabled ──
      case "status": {
        const [totpResult, backupResult, profileResult] = await Promise.all([
          supabase
            .from("totp_secrets")
            .select("is_verified, verified_at")
            .eq("user_id", user.id)
            .maybeSingle(),
          supabase
            .from("totp_backup_codes")
            .select("id, is_used")
            .eq("user_id", user.id),
          supabase
            .from("profiles")
            .select("require_2fa")
            .eq("id", user.id)
            .maybeSingle(),
        ]);

        // Nessuna configurazione è un risultato valido solo dopo una lettura riuscita.
        if (totpResult.error || backupResult.error || profileResult.error) {
          return errorResponse("Stato della verifica in due passaggi non disponibile", 503, corsHeaders);
        }
        const totpRow = totpResult.data;
        const backupCodes = backupResult.data;
        const profile = profileResult.data;

        return jsonResponse({
          enabled: totpRow?.is_verified || false,
          verified_at: totpRow?.verified_at || null,
          backup_codes_total: backupCodes?.length || 0,
          backup_codes_remaining: backupCodes?.filter((c: { is_used: boolean }) => !c.is_used).length || 0,
          require_2fa: profile?.require_2fa || false,
        }, 200, corsHeaders);
      }

      // ── DISABLE: Remove 2FA ──
      case "disable": {
        if (!token || token.length !== 6) return errorResponse("Codice corrente richiesto per disattivare", 400, corsHeaders);

        const { data: totpRow } = await supabase
          .from("totp_secrets")
          .select("encrypted_secret, is_verified")
          .eq("user_id", user.id)
          .maybeSingle();

        if (!totpRow?.is_verified) return errorResponse("2FA non configurata", 400, corsHeaders);

        const valid = await verifyTOTP(totpRow.encrypted_secret, token);
        if (!valid) return errorResponse("Codice non valido", 400, corsHeaders);

        await supabase.from("totp_secrets").delete().eq("user_id", user.id);
        await supabase.from("totp_backup_codes").delete().eq("user_id", user.id);
        await supabase.from("profiles").update({ require_2fa: false } as any).eq("id", user.id);

        return jsonResponse({ disabled: true }, 200, corsHeaders);
      }

      // ── ADMIN RESET: l'amministratore azzera l'app dei codici di un collaboratore ──
      case "admin_reset": {
        const esito = await azzeraDueFattori(supabase, {
          callerId: user.id,
          callerEmail: user.email,
          targetId: String(userId ?? ""),
          companyId: String(company_id ?? ""),
          emailSuperAdmin: isSuperAdminEmailAllowed,
        });
        if (esito.status !== 200) return errorResponse(esito.error!, esito.status, corsHeaders);

        // Avviso all'interessato: nell'app e per email (la legge anche chi non riesce a entrare).
        const titolo = "La tua app dei codici è stata azzerata";
        const testo = "Un amministratore della tua azienda ha azzerato la verifica in due passaggi del tuo account. "
          + "Al prossimo accesso, se richiesta, colleghi di nuovo l'app. Se non l'hai chiesto tu, cambia subito la password e avvisa l'amministratore.";
        const { error: avvisoErr } = await supabase.rpc("create_notification", {
          p_company_id: company_id, p_user_id: userId, p_type: "security", p_title: titolo, p_body: testo,
        });
        if (avvisoErr) console.warn("avviso_2fa_non_creato", avvisoErr.code);
        let emailInviata = false;
        if (esito.email) {
          try {
            const invio = await sendEmailUnified({
              companyId: company_id, stream: "transactional", to: [esito.email], subject: titolo,
              html: `<p>${testo}</p>`, text: testo, templateName: "two_factor_reset", skipCredits: true,
              adminClient: supabase, metadata: { target_user_id: userId, actor_id: user.id },
            });
            emailInviata = invio.ok;
          } catch (e) {
            console.error("email_2fa_non_inviata", e);
          }
        }
        return jsonResponse({ reset: true, email_inviata: emailInviata }, 200, corsHeaders);
      }

      default:
        return errorResponse("Azione non supportata", 400, corsHeaders);
    }
  } catch (err) {
    if (err instanceof Response) return err;
    console.error("TOTP error:", err);
    return errorResponse((err as Error).message, 500, corsHeaders);
  }
});
