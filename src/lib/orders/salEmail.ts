/**
 * Testo dell'email con cui si manda al committente il link di firma del SAL.
 *
 * Stessa logica degli ordini d'acquisto (`odaEmail.ts`): non spedisce niente, prepara oggetto e
 * corpo da mettere nel compositore email dell'app, così chi manda può cambiare le parole, scegliere
 * i modelli, la casella mittente e allegare altro prima di inviare. Il corpo è un frammento HTML
 * (niente <html>/<body>) perché finisce dentro l'editor rich; usa solo stili in linea, gli unici che
 * i programmi di posta rispettano.
 */
import { formatCurrency } from "@/lib/formatters";
import { nettoCertificato, type SalCertificato } from "@/lib/orders/salCertificato";
import { nettoSal } from "@/lib/orders/salNetto";
import { detrazioniDelPeriodo } from "../../../supabase/functions/_shared/salDetrazioni";

export interface SalEmailDati {
  numeroSal: number;
  /** Il link di firma: è l'unica cosa che l'email non può non avere. */
  link: string;
  committenteNome?: string | null;
  aziendaNome?: string | null;
  /** «DEMO2-0017 — accordo quadro…» */
  commessa?: string | null;
  /** «dal 01/12/2026 al 07/12/2026» oppure null. */
  periodo?: string | null;
  /** Lavori dall'inizio (cumulativo). */
  aTuttoIlSal?: number | null;
  /** Lavori di questo SAL. */
  lavoriDelSal?: number | null;
  ritenuta?: number | null;
  ritenutaPct?: number | null;
  anticipazione?: number | null;
  /** Quello che resta tra i lavori e il netto: altre detrazioni, rinvii, conguagli. Positivo se si toglie. */
  altreDetrazioni?: number | null;
  /** Netto da liquidare, IVA esclusa. */
  netto?: number | null;
  /** Giorni di validità del link (14). */
  giorniValidita?: number;
}

/** I numeri del SAL che finestra ed email riassumono: tutti facoltativi, senza il riquadro sparisce. */
export type RiepilogoSalLink = Pick<
  SalEmailDati,
  "periodo" | "aTuttoIlSal" | "lavoriDelSal" | "ritenuta" | "ritenutaPct" | "anticipazione" | "altreDetrazioni" | "netto"
>;

/**
 * I numeri di un SAL di commessa per chi lo firma: lavori, detrazioni e netto dello STESSO periodo (23/12/2026).
 * Verbale e certificato sono cumulativi, il netto no: l'email scriveva «Lavori del SAL n. 2: 44.600» con un netto
 * di 10.722,86, e il committente non poteva far tornare il conto.
 */
export function riepilogoSalPerFirma(d: {
  /** Lavori dall'inizio con questo SAL, e quelli già riconosciuti coi SAL prima. */
  totale: number;
  precedente: number;
  certificato: SalCertificato | null;
  certificatoPrima: SalCertificato | null;
  haPrima: boolean;
}): RiepilogoSalLink {
  const lavoriDelSal = nettoSal(d.totale, d.precedente).daFatturare;
  const riepilogo: RiepilogoSalLink = { aTuttoIlSal: Number(d.totale), lavoriDelSal };
  if (!d.certificato) return riepilogo;
  const righe = detrazioniDelPeriodo(lavoriDelSal, d.certificato, d.certificatoPrima, d.haPrima);
  const tolto = (chiave: string) => -(righe.find((r) => r.chiave === chiave)?.amount ?? 0) || 0;
  const ritenuta = tolto("Ritenuta {pct}% del periodo"), anticipazione = tolto("Recupero anticipo del periodo");
  const netto = nettoCertificato(d.certificato);
  return {
    ...riepilogo, ritenuta, ritenutaPct: Number(d.certificato.ritenuta_pct) || null, anticipazione, netto,
    altreDetrazioni: Math.round((lavoriDelSal - ritenuta - anticipazione - netto) * 100) / 100,
  };
}

/** Descrizioni e nomi sono testo libero: qui diventano HTML. */
function esc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

const eur = (n: number) => formatCurrency(n);
/** Una detrazione si toglie; se è negativa (una ritenuta che scende, un rinvio che torna) si aggiunge. */
const meno = (n: number) => `${n < 0 ? "+" : "−"} ${eur(Math.abs(n))}`;
const ha = (n: number | null | undefined): n is number => n != null && Number.isFinite(Number(n));

export function buildSalEmailSubject(d: Pick<SalEmailDati, "numeroSal" | "commessa" | "aziendaNome">): string {
  const commessa = d.commessa?.trim() ? ` — ${d.commessa.trim()}` : "";
  const azienda = d.aziendaNome?.trim() ? ` | ${d.aziendaNome.trim()}` : "";
  return `SAL n. ${d.numeroSal} da firmare${commessa}${azienda}`;
}

export function buildSalEmailBody(d: SalEmailDati): string {
  const giorni = d.giorniValidita ?? 14;
  const riga = (etichetta: string, valore: string, forte = false) =>
    `<tr><td style="padding:6px 10px;border-bottom:1px solid #eee;color:#555;">${etichetta}</td><td style="padding:6px 10px;border-bottom:1px solid #eee;text-align:right;${forte ? "font-weight:700;color:#0f172a;" : ""}">${valore}</td></tr>`;

  const righe = [
    d.commessa?.trim() ? riga("Commessa", esc(d.commessa.trim())) : "",
    d.periodo ? riga("Lavori", esc(d.periodo)) : "",
    ha(d.aTuttoIlSal) ? riga("Avanzamento a tutto il presente SAL", eur(d.aTuttoIlSal)) : "",
    ha(d.lavoriDelSal) ? riga(`Lavori del SAL n. ${d.numeroSal}`, eur(d.lavoriDelSal)) : "",
    ha(d.ritenuta) && d.ritenuta !== 0
      ? riga(`Ritenuta di garanzia${ha(d.ritenutaPct) && d.ritenutaPct > 0 ? ` ${String(d.ritenutaPct).replace(".", ",")}%` : ""}`, meno(d.ritenuta))
      : "",
    ha(d.anticipazione) && d.anticipazione !== 0 ? riga("Recupero dell'anticipazione", meno(d.anticipazione)) : "",
    ha(d.altreDetrazioni) && d.altreDetrazioni !== 0 ? riga("Altre detrazioni e conguagli", meno(d.altreDetrazioni)) : "",
    ha(d.netto) ? riga("Netto da liquidare (IVA esclusa)", eur(d.netto), true) : "",
  ].filter(Boolean);

  const riepilogo = righe.length
    ? `<table style="width:100%;max-width:520px;border-collapse:collapse;font-size:13px;margin:12px 0;border:1px solid #e2e8f0;border-radius:8px;"><tbody>${righe.join("")}</tbody></table>`
    : "";

  const link = esc(d.link);
  return `<p>${d.committenteNome?.trim() ? `Gentile <strong>${esc(d.committenteNome.trim())}</strong>,` : "Buongiorno,"}</p>
<p>Le inviamo lo stato di avanzamento lavori <strong>n. ${d.numeroSal}</strong>${d.commessa?.trim() ? ` relativo a ${esc(d.commessa.trim())}` : ""}.</p>
${riepilogo}<p>Può leggere il verbale e firmarlo online con un codice di verifica che riceverà via email, senza registrarsi:</p>
<p style="margin:16px 0;"><a href="${link}" style="display:inline-block;background:#1d4ed8;color:#ffffff;text-decoration:none;font-weight:600;padding:11px 22px;border-radius:8px;">Leggi e firma il SAL n. ${d.numeroSal}</a></p>
<p style="font-size:12px;color:#64748b;">Se il pulsante non si apre, copi questo indirizzo nel browser:<br><a href="${link}" style="color:#1d4ed8;word-break:break-all;">${link}</a><br>Il link vale ${giorni} giorni.</p>
<p>Per qualsiasi chiarimento siamo a disposizione.</p>
<p>Cordiali saluti,<br>${esc(d.aziendaNome?.trim() || "")}</p>`;
}
