/**
 * FirmaSal — pagina pubblica di firma del verbale SAL (/firma-sal/:token).
 *
 * La pagina parla con due RPC SECURITY DEFINER (sal_view_by_token / sal_sign_with_token) — niente
 * edge function nuova, il progetto è al tetto delle 500. Alla firma il verbale passa a stato
 * 'firmato': è il segnale che matura la rata collegata (installment_id) nella pagina commessa.
 *
 * Estetica (09/12/2026): la pagina la vede il committente, spesso da telefono, ed è il biglietto da
 * visita dell'impresa. In alto logo e colore dell'impresa; lo stato del verbale (da approvare,
 * firmato, in scadenza) è la prima cosa che si legge; l'importo da liquidare sta in evidenza con le
 * trattenute sotto; le voci sono una tabella sul computer e schede sul telefono.
 */
import { useCallback, useEffect, useState, type CSSProperties } from "react";
import { useParams } from "react-router-dom";
import { CalendarClock, CheckCircle2, ChevronRight, Clock3, FileBarChart2, Loader2, ShieldCheck, XCircle } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { formatCurrency } from "@/lib/formatters";

interface VoceSal {
  descrizione: string;
  importo_contrattuale: number;
  percentuale_avanzamento: number;
  importo_sal: number;
}

interface QuadroSal {
  lordo?: number | null;
  precedente?: number | null;
  ritenuta?: number | null;
  ritenuta_pct?: number | null;
  recupero?: number | null;
  altre_detrazioni?: number | null;
  /** Solo nei SAL di commessa: lì lavori e detrazioni vanno dall'inizio a oggi, e questo è già stato certificato. */
  acconti_precedenti?: number | null;
  netto?: number | null;
  periodo_dal?: string | null;
  periodo_al?: string | null;
  cig?: string | null;
  cup?: string | null;
  riferimento_contratto?: string | null;
  split_payment?: boolean | null;
}

interface VistaSal {
  valid: boolean;
  reason?: string;
  gia_firmato?: boolean;
  firmato_da?: string | null;
  firmato_il?: string | null;
  numero_sal?: number;
  data_emissione?: string;
  importo_totale?: number;
  note?: string | null;
  azienda?: string | null;
  commessa?: string | null;
  rata?: string | null;
  voci?: VoceSal[];
  // Aggiunti il 29/08: una pagina servita da una funzione più vecchia non li ha, e si disegna lo stesso.
  stato?: string | null;
  scade_il?: string | null;
  azienda_logo?: string | null;
  azienda_colore?: string | null;
  commessa_nome?: string | null;
  committente?: string | null;
  quadro?: QuadroSal | null;
}

const dataIt = (d?: string | null) => (d ? new Date(d).toLocaleDateString("it-IT") : "—");
const num = (v: unknown) => (v == null || v === "" || !Number.isFinite(Number(v)) ? null : Number(v));
const pct = (v: number) => `${String(Math.round(v * 100) / 100).replace(".", ",")}%`;

/** Un colore del marchio vale solo se è un esadecimale pieno: finisce in uno stile in linea. */
const coloreValido = (c?: string | null) => (c && /^#[0-9a-f]{6}$/i.test(c.trim()) ? c.trim() : null);
/** Bianco o quasi nero sopra il colore del marchio, a seconda di quanto è chiaro. */
function inchiostroSu(hex: string): string {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 160 ? "#0f172a" : "#ffffff";
}

function giorniA(iso?: string | null): number | null {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  return Number.isFinite(ms) ? Math.ceil(ms / 86_400_000) : null;
}

function Riga({ etichetta, valore, forte, meno }: { etichetta: string; valore: number; forte?: boolean; meno?: boolean }) {
  return (
    <div className={`flex items-baseline justify-between gap-3 py-1.5 ${forte ? "border-t border-slate-200 pt-2.5" : ""}`}>
      <span className={forte ? "text-sm font-semibold text-slate-900" : "text-sm text-slate-600"}>{etichetta}</span>
      <span className={`tabular-nums ${forte ? "text-lg font-bold text-slate-900" : "text-sm text-slate-700"}`}>
        {meno ? "− " : ""}
        {formatCurrency(Math.abs(valore))}
      </span>
    </div>
  );
}

export default function FirmaSal() {
  const { token } = useParams<{ token: string }>();
  const [dati, setDati] = useState<VistaSal | null>(null);
  const [caricamento, setCaricamento] = useState(true);
  const [nome, setNome] = useState("");
  const [invio, setInvio] = useState(false);
  const [firmato, setFirmato] = useState(false);
  const [errore, setErrore] = useState<string | null>(null);

  const carica = useCallback(async () => {
    if (!token) return;
    setCaricamento(true);
    const { data, error } = await supabase.rpc("sal_view_by_token" as never, {
      p_token: token,
    } as never);
    setDati(error ? { valid: false, reason: "error" } : (data as unknown as VistaSal));
    setCaricamento(false);
  }, [token]);

  useEffect(() => { void carica(); }, [carica]);

  const firma = async () => {
    if (!token || nome.trim().length < 2) return;
    setInvio(true);
    setErrore(null);
    const { data, error } = await supabase.rpc("sal_sign_with_token" as never, {
      p_token: token,
      p_nome: nome.trim(),
    } as never);
    setInvio(false);
    const esito = data as unknown as { success?: boolean; reason?: string } | null;
    if (error || !esito?.success) {
      setErrore(
        esito?.reason === "token_non_firmabile"
          ? "Questo verbale non è più firmabile: il link è scaduto o è già stato firmato."
          : "Non siamo riusciti a registrare la firma. Riprova tra qualche istante.",
      );
      return;
    }
    setFirmato(true);
  };

  if (caricamento) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50">
        <Loader2 className="h-6 w-6 animate-spin text-slate-400" />
      </div>
    );
  }

  if (!dati?.valid) {
    const scaduto = dati?.reason === "expired";
    return (
      <div className="flex min-h-screen items-center justify-center bg-slate-50 p-6">
        <div className="max-w-md rounded-2xl border bg-white p-8 text-center shadow-sm">
          <div className={`mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full ${scaduto ? "bg-orange-50" : "bg-rose-50"}`}>
            {scaduto ? <Clock3 className="h-7 w-7 text-orange-600" /> : <XCircle className="h-7 w-7 text-rose-500" />}
          </div>
          <h1 className="mb-1 text-lg font-semibold text-slate-900">{scaduto ? "Link scaduto" : "Link non valido"}</h1>
          <p className="text-sm text-slate-500">
            {scaduto
              ? "Questo link di firma è scaduto. Chiedi all'impresa di inviartene uno nuovo: basta un clic da parte sua."
              : "Controlla di aver aperto il link completo ricevuto dall'impresa."}
          </p>
        </div>
      </div>
    );
  }

  const giaFirmato = firmato || dati.gia_firmato;
  const colore = coloreValido(dati.azienda_colore) ?? "#1d4ed8";
  // L'accento come testo su fondo chiaro si scurisce: un azzurro pieno su grigio si legge male.
  const stile = { "--accento": colore, "--su-accento": inchiostroSu(colore), "--accento-testo": `color-mix(in srgb, ${colore} 70%, #0f172a)` } as CSSProperties;
  const q = dati.quadro ?? null;
  const voci = dati.voci ?? [];
  const netto = num(q?.netto);
  const lordo = num(q?.lordo);
  const ritenuta = num(q?.ritenuta);
  const recupero = num(q?.recupero);
  const altre = num(q?.altre_detrazioni);
  // Il certificato di una commessa è cumulativo: senza gli acconti dei SAL prima il conto non arriva al netto (23/12/2026).
  const acconti = num(q?.acconti_precedenti);
  const cumulativo = acconti != null;
  const resto = cumulativo && lordo != null && netto != null ? Math.round((lordo - (ritenuta ?? 0) - (recupero ?? 0) - (altre ?? 0) - acconti - netto) * 100) / 100 : 0;
  const giorni = giorniA(dati.scade_il);
  const inScadenza = !giaFirmato && giorni != null && giorni <= 2;
  const periodo = q?.periodo_dal && q?.periodo_al ? `dal ${dataIt(q.periodo_dal)} al ${dataIt(q.periodo_al)}` : q?.periodo_al ? `al ${dataIt(q.periodo_al)}` : null;
  const iniziale = (dati.azienda ?? "I").trim().charAt(0).toUpperCase();

  return (
    <div className="min-h-screen bg-slate-100 pb-12" style={stile}>
      {/* Testata dell'impresa: logo e nome, sul colore del marchio. */}
      <header style={{ backgroundColor: "var(--accento)", color: "var(--su-accento)" }}>
        <div className="mx-auto flex max-w-3xl items-center gap-3 px-4 py-4">
          {dati.azienda_logo ? (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center overflow-hidden rounded-xl bg-white p-1 shadow-sm">
              <img src={dati.azienda_logo} alt="" className="max-h-full max-w-full object-contain" referrerPolicy="no-referrer" />
            </span>
          ) : (
            <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/20 text-lg font-bold">{iniziale}</span>
          )}
          <div className="min-w-0">
            <p className="truncate text-base font-semibold leading-tight">{dati.azienda ?? "Impresa"}</p>
            <p className="text-xs opacity-80">Verbale di stato avanzamento lavori</p>
          </div>
        </div>
      </header>

      <main className="mx-auto -mt-0 max-w-3xl space-y-4 px-4 pt-5">
        {/* Stato: la prima cosa che si legge. */}
        {giaFirmato ? (
          <div className="flex items-start gap-3 rounded-2xl border border-emerald-200 bg-emerald-50 p-4" role="status">
            <CheckCircle2 className="mt-0.5 h-6 w-6 shrink-0 text-emerald-600" />
            <div>
              <p className="font-semibold text-emerald-900">Verbale firmato</p>
              <p className="text-sm text-emerald-800">
                {firmato
                  ? "La firma è stata registrata. L'impresa riceverà conferma: non devi fare altro."
                  : `Firmato da ${dati.firmato_da ?? "—"} il ${dataIt(dati.firmato_il)}.`}
              </p>
            </div>
          </div>
        ) : (
          <div
            className={`flex items-start gap-3 rounded-2xl border p-4 ${inScadenza ? "border-orange-200 bg-orange-50" : "border-blue-200 bg-blue-50"}`}
            role="status"
          >
            <CalendarClock className={`mt-0.5 h-6 w-6 shrink-0 ${inScadenza ? "text-orange-600" : "text-blue-600"}`} />
            <div>
              <p className={`font-semibold ${inScadenza ? "text-orange-900" : "text-blue-900"}`}>Da approvare</p>
              <p className={`text-sm ${inScadenza ? "text-orange-800" : "text-blue-800"}`}>
                Leggi il verbale e, se è tutto in ordine, firma qui sotto.
                {dati.scade_il && giorni != null && giorni >= 0 && (
                  <> Il link è valido fino al {dataIt(dati.scade_il)}{giorni <= 1 ? (giorni === 0 ? " (scade oggi)" : " (scade domani)") : ` (ancora ${giorni} giorni)`}.</>
                )}
              </p>
            </div>
          </div>
        )}

        {/* Il verbale: intestazione, importo da liquidare, trattenute. */}
        <section className="overflow-hidden rounded-2xl border bg-white shadow-sm">
          <div className="space-y-3 p-5">
            <div className="flex items-start gap-3">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl" style={{ backgroundColor: "color-mix(in srgb, var(--accento) 12%, white)", color: "var(--accento)" }}>
                <FileBarChart2 className="h-5 w-5" />
              </span>
              <div className="min-w-0">
                <h1 className="text-xl font-semibold text-slate-900">SAL n. {dati.numero_sal}</h1>
                <p className="text-sm text-slate-500">
                  Emesso il {dataIt(dati.data_emissione)}
                  {periodo ? ` · lavori ${periodo}` : ""}
                </p>
              </div>
            </div>

            <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
              <div>
                <dt className="text-xs uppercase tracking-wide text-slate-400">Commessa</dt>
                <dd className="text-slate-800">
                  {dati.commessa ?? "—"}
                  {dati.commessa_nome ? <span className="text-slate-500"> — {dati.commessa_nome}</span> : null}
                </dd>
              </div>
              {dati.committente && (
                <div>
                  <dt className="text-xs uppercase tracking-wide text-slate-400">Committente</dt>
                  <dd className="text-slate-800">{dati.committente}</dd>
                </div>
              )}
              {(q?.riferimento_contratto || q?.cig || q?.cup) && (
                <div className="sm:col-span-2">
                  <dt className="text-xs uppercase tracking-wide text-slate-400">Contratto</dt>
                  <dd className="flex flex-wrap gap-1.5 pt-0.5">
                    {q?.riferimento_contratto && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">Contratto {q.riferimento_contratto}</span>}
                    {q?.cig && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">CIG {q.cig}</span>}
                    {q?.cup && <span className="rounded-md bg-slate-100 px-2 py-0.5 text-xs text-slate-700">CUP {q.cup}</span>}
                  </dd>
                </div>
              )}
            </dl>
          </div>

          {netto != null ? (
            <div className="border-t bg-slate-50 p-5">
              <p className="text-xs uppercase tracking-wide text-slate-500">Importo netto da liquidare</p>
              <p className="mb-2 text-3xl font-bold tabular-nums" style={{ color: "var(--accento-testo)" }}>{formatCurrency(netto)}</p>
              <p className="mb-2 text-xs text-slate-500">IVA esclusa{q?.split_payment ? " · scissione dei pagamenti (split payment)" : ""}</p>
              <div className="divide-y divide-slate-200/70">
                {lordo != null && <Riga etichetta={cumulativo ? "Lavori a tutto il presente SAL" : "Lavori di questo SAL"} valore={lordo} />}
                {ritenuta != null && ritenuta !== 0 && (
                  <Riga etichetta={`Ritenuta di garanzia${num(q?.ritenuta_pct) ? ` ${pct(Number(q?.ritenuta_pct))}` : ""}`} valore={ritenuta} meno />
                )}
                {recupero != null && recupero !== 0 && <Riga etichetta="Recupero dell'anticipazione" valore={recupero} meno />}
                {altre != null && altre !== 0 && <Riga etichetta="Altre detrazioni" valore={altre} meno />}
                {acconti != null && acconti !== 0 && <Riga etichetta="Certificati dei SAL precedenti" valore={acconti} meno />}
                {resto !== 0 && <Riga etichetta="Arrotondamento, al prossimo SAL" valore={resto} meno={resto > 0} />}
              </div>
            </div>
          ) : (
            <div className="flex items-baseline justify-between border-t bg-slate-50 p-5">
              <span className="text-sm text-slate-500">Avanzamento a tutto il SAL</span>
              <span className="text-2xl font-bold tabular-nums" style={{ color: "var(--accento-testo)" }}>{formatCurrency(Number(dati.importo_totale ?? 0))}</span>
            </div>
          )}
          {netto != null && !(cumulativo && lordo === num(dati.importo_totale)) && (
            <div className="flex items-baseline justify-between border-t px-5 py-3 text-sm">
              <span className="text-slate-500">Avanzamento a tutto il SAL</span>
              <span className="font-medium tabular-nums text-slate-800">{formatCurrency(Number(dati.importo_totale ?? 0))}</span>
            </div>
          )}
          {dati.rata && <p className="border-t px-5 py-3 text-xs text-slate-500">Questo verbale certifica la maturazione della rata «{dati.rata}».</p>}
        </section>

        {/* Le lavorazioni: tabella sul computer, schede sul telefono. */}
        {voci.length > 0 && (
          <section className="rounded-2xl border bg-white shadow-sm">
            <h2 className="px-5 pt-4 text-sm font-semibold text-slate-900">Lavorazioni</h2>
            <div className="hidden overflow-x-auto px-2 pb-2 pt-2 sm:block">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase tracking-wide text-slate-400">
                  <tr>
                    <th className="px-3 py-2 font-medium">Lavorazione</th>
                    <th className="px-3 py-2 text-right font-medium">Contratto</th>
                    <th className="px-3 py-2 text-right font-medium">Avanz.</th>
                    <th className="px-3 py-2 text-right font-medium">Importo SAL</th>
                  </tr>
                </thead>
                <tbody>
                  {voci.map((v, i) => (
                    <tr key={i} className="border-t">
                      <td className="px-3 py-2.5 text-slate-700">{v.descrizione}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{formatCurrency(Number(v.importo_contrattuale))}</td>
                      <td className="px-3 py-2.5 text-right tabular-nums text-slate-500">{Number(v.percentuale_avanzamento)}%</td>
                      <td className="px-3 py-2.5 text-right font-medium tabular-nums text-slate-900">{formatCurrency(Number(v.importo_sal))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <ul className="divide-y px-5 pb-2 pt-1 sm:hidden">
              {voci.map((v, i) => {
                const p = Math.max(0, Math.min(100, Number(v.percentuale_avanzamento) || 0));
                return (
                  <li key={i} className="space-y-1.5 py-3">
                    <p className="text-sm text-slate-800">{v.descrizione}</p>
                    <div className="h-1.5 overflow-hidden rounded-full bg-slate-100" aria-hidden="true">
                      <div className="h-full rounded-full" style={{ width: `${p}%`, backgroundColor: "var(--accento)" }} />
                    </div>
                    <div className="flex items-baseline justify-between text-xs text-slate-500">
                      <span>{p}% di {formatCurrency(Number(v.importo_contrattuale))}</span>
                      <span className="text-sm font-semibold tabular-nums text-slate-900">{formatCurrency(Number(v.importo_sal))}</span>
                    </div>
                  </li>
                );
              })}
            </ul>
            <div className="flex items-baseline justify-between border-t px-5 py-3">
              <span className="text-sm text-slate-500">Totale avanzamento certificato</span>
              <span className="text-base font-bold tabular-nums text-slate-900">{formatCurrency(Number(dati.importo_totale ?? 0))}</span>
            </div>
          </section>
        )}

        {dati.note && (
          <section className="rounded-2xl border bg-white p-5 text-sm text-slate-600 shadow-sm">
            <h2 className="mb-1 text-sm font-semibold text-slate-900">Note dell'impresa</h2>
            <p className="whitespace-pre-wrap">{dati.note}</p>
          </section>
        )}

        {/* La firma. */}
        {!giaFirmato && (
          <section className="space-y-3 rounded-2xl border bg-white p-5 shadow-sm">
            <h2 className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <ChevronRight className="h-4 w-4" style={{ color: "var(--accento)" }} /> Approva il verbale
            </h2>
            <label htmlFor="firma-nome" className="block text-sm font-medium text-slate-700">
              Il tuo nome e cognome (per la firma)
            </label>
            <Input id="firma-nome" value={nome} onChange={(e) => setNome(e.target.value)} placeholder="Mario Rossi" className="max-w-sm" autoComplete="name" />
            <p className="flex items-start gap-1.5 text-xs text-slate-500">
              <ShieldCheck className="mt-px h-3.5 w-3.5 shrink-0" />
              Firmando confermi l'avanzamento lavori sopra descritto. Nome, data e ora vengono registrati come prova della firma.
            </p>
            {errore && <p className="text-sm text-rose-600" role="alert">{errore}</p>}
            <Button
              onClick={firma}
              disabled={invio || nome.trim().length < 2}
              className="w-full sm:w-auto"
              style={{ backgroundColor: "var(--accento)", color: "var(--su-accento)" }}
            >
              {invio ? <Loader2 className="mr-2 h-4 w-4 animate-spin" /> : <CheckCircle2 className="mr-2 h-4 w-4" />}
              Firma il verbale
            </Button>
          </section>
        )}

        <p className="pt-2 text-center text-xs text-slate-400">Documento condiviso da {dati.azienda ?? "l'impresa"} · Edilizia in Cloud</p>
      </main>
    </div>
  );
}
