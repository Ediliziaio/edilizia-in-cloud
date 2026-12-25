import { useMemo, useState } from "react";
import { keepPreviousData, useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCircle2, ChevronDown, FileSpreadsheet, Loader2, Printer } from "lucide-react";
import { toast } from "sonner";
import { supabase } from "@/integrations/supabase/client";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { useImpostazioniIVA } from "@/hooks/useImpostazioniIVA";
import { useIntestazioneAzienda } from "@/hooks/useIntestazioneAzienda";
import { usePermissions } from "@/hooks/usePermissions";
import { useContabilitaPuoScrivere } from "@/hooks/useContabilitaPuoScrivere";
import { formatCurrency, formatDate } from "@/lib/formatters";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { leggiImporto } from "@/lib/finance/reconciliationAnalysis";
import { stessiRighiLipe, type RighiLipe } from "@/lib/contabilita/lipeXml";
import { IMPORTI_A_MANO, TESTI_VERSAMENTO, prospettoLiquidazione, testoManuale, type ManualiLiquidazione, type ProspettoLiquidazione, type VoceProspetto } from "@/lib/contabilita/prospettoLiquidazione";
import { COLONNE_EXCEL_LIQUIDAZIONE_IVA, htmlLiquidazioniIva, righeExcelLiquidazioneIva, risultatoStima, type RigaLiquidazioneIva } from "@/lib/contabilita/stampaLiquidazioneIva";
import { exportXlsx } from "@/lib/controlloGestione/exportXlsx";
import { PrintPreviewModal } from "@/components/shared/PrintPreviewModal";
import { ComunicazioniLipe } from "./ComunicazioniLipe";
import { RiepilogoRegistriIva } from "./RiepilogoRegistriIva";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { documentiScartati, type DocumentiDelPeriodo } from "@/lib/contabilita/documentiScartati";
import { aggiornaIva } from "@/lib/contabilita/aggiornaIva";

// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

export interface CalcoloLiquidazioneIVA {
  calcolabile: boolean;
  motivo?: string;
  etichetta?: string;
  dal?: string;
  al?: string;
  mese?: number | null;
  trimestre?: number | null;
  trimestre_solare?: number;
  credito_anno_disponibile?: number;
  debito_riportabile?: number;
  credito_riportabile?: number;
  richiede_registro?: boolean;
  versamento?: {
    stato: "da_versare" | "riporto" | "annuale" | "nessuno" | "sconosciuto";
    scadenza?: string;
    codice?: string;
  };
  manuali?: ManualiLiquidazione;
  avvisi?: string[];
  righi?: RighiLipe;
  /** Stima dalle fatture quando il periodo non si può ancora confermare: solo da leggere. */
  anteprima?: Pick<RighiLipe, "vp2" | "vp3" | "vp4" | "vp5"> & { documenti?: DocumentiDelPeriodo };
  /** I contatori dei documenti del periodo, quando i righi ci sono. */
  documenti?: DocumentiDelPeriodo;
}
/** Un protocollo tolto con «Annulla invio»: resta scritto, con il motivo. */
export interface InvioAnnullato { protocollo: string | null; annullato_il: string; motivo: string }
/** Un periodo riaperto: quello che ci era stato scritto a mano prima. */
export interface LiquidazioneRiaperta { dal: string; al: string; manuali: ManualiLiquidazione; invii_annullati: InvioAnnullato[] }
export interface LiquidazioneIVAConfermata {
  id: string;
  dal: string;
  al: string;
  stato: "reviewed_commercialista" | "submitted" | "accepted_ade" | "rejected_ade";
  protocollo: string | null;
  dati: CalcoloLiquidazioneIVA & { invii_annullati?: InvioAnnullato[] };
}

const MESI = ["Gennaio", "Febbraio", "Marzo", "Aprile", "Maggio", "Giugno", "Luglio", "Agosto", "Settembre", "Ottobre", "Novembre", "Dicembre"];

const RIGHI: Array<{ k: keyof RighiLipe; rigo: string; nome: string }> = [
  { k: "vp2", rigo: "VP2", nome: "Operazioni attive (imponibile)" },
  { k: "vp3", rigo: "VP3", nome: "Operazioni passive (imponibile)" },
  { k: "vp4", rigo: "VP4", nome: "IVA esigibile" },
  { k: "vp5", rigo: "VP5", nome: "IVA detratta" },
  { k: "vp6_debito", rigo: "VP6", nome: "IVA dovuta" },
  { k: "vp6_credito", rigo: "VP6", nome: "IVA a credito" },
  { k: "vp7", rigo: "VP7", nome: "Debito periodo precedente (fino a 100 €)" },
  { k: "vp8", rigo: "VP8", nome: "Credito periodo precedente" },
  { k: "vp9", rigo: "VP9", nome: "Credito anno precedente" },
  { k: "vp10", rigo: "VP10", nome: "Versamenti auto F24 elementi identificativi" },
  { k: "vp11", rigo: "VP11", nome: "Crediti d'imposta" },
  { k: "vp12", rigo: "VP12", nome: "Interessi trimestrali" },
  { k: "vp13", rigo: "VP13", nome: "Acconto dovuto" },
];
const A_MANO = new Set<keyof RighiLipe>(["vp9", "vp10", "vp11", "vp13"]);
const RIGHI_REGISTRO = RIGHI.slice(0, 4);

const inviata = (c?: LiquidazioneIVAConfermata) => c?.stato === "submitted" || c?.stato === "accepted_ade";
const statoLiquidazione = (c: LiquidazioneIVAConfermata) => c.stato === "rejected_ade" ? "Scartata" : inviata(c) ? "Inviata" : "Confermata";

function periodiAnno(anno: number, mensile: boolean) {
  const n = mensile ? 12 : 4;
  return Array.from({ length: n }, (_, i) => {
    const p = i + 1;
    const meseInizio = mensile ? p : (p - 1) * 3 + 1;
    const pad = String(meseInizio).padStart(2, "0");
    return { periodo: p, dal: `${anno}-${pad}-01`, nome: mensile ? MESI[i] : `${p}° trimestre` };
  });
}

function esito(r: RighiLipe | undefined, t: (testo: string, valori?: Record<string, string | number>) => string) {
  if (!r) return null;
  if (r.vp14_debito > 0) return { testo: t("Da versare {importo}", { importo: formatCurrency(r.vp14_debito) }), cls: "text-red-700" };
  if (r.vp14_credito > 0) return { testo: t("A credito {importo}", { importo: formatCurrency(r.vp14_credito) }), cls: "text-emerald-700" };
  return { testo: t("Nessun importo"), cls: "text-muted-foreground" };
}

/** «1.234,50 a debito» / «1.234,50 a credito»: il segno si legge, non si indovina. */
function saldoLeggibile(v: number, t: (testo: string, valori?: Record<string, string | number>) => string) {
  if (Math.round(v * 100) === 0) return { testo: formatCurrency(0), cls: "text-muted-foreground" };
  return v > 0
    ? { testo: t("{importo} a debito", { importo: formatCurrency(v) }), cls: "text-red-700" }
    : { testo: t("{importo} a credito", { importo: formatCurrency(-v) }), cls: "text-emerald-700" };
}

/**
 * Riepilogo per attività e prospetto finale, nell'ordine del foglio dello studio.
 * Le voci che l'Agenzia non chiede si scrivono qui, dentro la riga del prospetto:
 * il prospetto è anche il modulo. Le righe non compilate restano vuote.
 */
function SezioniProspetto({ prospetto, editabile, manuali, setManuali, testi, setTesti, sbagliati, valoriSalvati }: {
  prospetto: ProspettoLiquidazione; editabile: boolean;
  manuali: Record<string, string>; setManuali: (f: (p: Record<string, string>) => Record<string, string>) => void;
  testi: Record<string, string>; setTesti: (f: (p: Record<string, string>) => Record<string, string>) => void;
  sbagliati: string[]; valoriSalvati?: ManualiLiquidazione;
}) {
  const t = useT();
  const nomi = new Map(IMPORTI_A_MANO.map((x) => [x.k as string, x.nome]));
  const estremi = TESTI_VERSAMENTO.map((x) => ({ ...x, valore: editabile ? testi[x.k] ?? "" : testoManuale(valoriSalvati, x.k) }));
  const conEstremi = editabile || estremi.some((x) => x.valore !== "");
  /** Il valore della voce: un campo da scrivere se è a mano, altrimenti il numero — o niente. */
  const importo = (v: VoceProspetto) => {
    const k = v.manuale;
    if (editabile && k) return (
      <Input
        aria-label={t(nomi.get(k) ?? v.nome)}
        inputMode="decimal"
        aria-invalid={sbagliati.includes(k)}
        className={cn("ml-auto h-7 w-28 text-right text-xs", sbagliati.includes(k) && "border-destructive")}
        value={manuali[k] ?? ""}
        onChange={(e) => setManuali((p) => ({ ...p, [k]: e.target.value }))}
      />
    );
    if (v.valore === null) return "";
    return v.saldo ? saldoLeggibile(v.valore, t).testo : formatCurrency(Math.abs(v.valore));
  };
  return (
    <div className="space-y-3 rounded-md border bg-white p-3">
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Riepilogo per attività")}</h4>
        <table className="mt-1 w-full text-sm"><tbody className="divide-y">
          <tr><td className="py-1">{t("Imposta su vendite")}</td><td className="py-1 text-right tabular-nums">{formatCurrency(prospetto.attivita.ivaVendite)}</td></tr>
          <tr><td className="py-1">{t("Imposta pagata su acquisti")}</td><td className="py-1 text-right tabular-nums">{formatCurrency(prospetto.attivita.ivaAcquisti)}</td></tr>
          <tr className="font-semibold"><td className="py-1">{t("Saldo IVA del periodo")}</td>
            <td className={cn("py-1 text-right tabular-nums", saldoLeggibile(prospetto.attivita.saldo, t).cls)}>{saldoLeggibile(prospetto.attivita.saldo, t).testo}</td></tr>
        </tbody></table>
      </div>
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Prospetto finale di liquidazione")}</h4>
        <table className="mt-1 w-full text-sm"><tbody className="divide-y">
          {prospetto.voci.map((v) => (
            <tr key={v.chiave} className={cn(v.totale && "font-semibold")}>
              <td className={cn("py-1", v.totale && "py-1.5")}>{t(v.nome)}</td>
              <td className={cn("py-1 text-right tabular-nums", v.saldo && saldoLeggibile(v.valore ?? 0, t).cls)}>{importo(v)}</td>
            </tr>
          ))}
        </tbody></table>
      </div>
      <div>
        <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Altri dati")}</h4>
        <div className="mt-1 grid gap-x-6 sm:grid-cols-2">
          {prospetto.altriDati.map((v) => (
            <div key={v.chiave} className="flex items-center justify-between gap-2 border-b py-1 text-sm">
              <span className="text-muted-foreground">{t(v.nome)}</span>
              <span className="shrink-0 tabular-nums">{importo(v)}</span>
            </div>
          ))}
        </div>
      </div>
      {conEstremi && (
        <div>
          <h4 className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{t("Estremi del versamento")}</h4>
          <div className="mt-1 grid gap-2 sm:grid-cols-4">
            {estremi.map((x) => (
              <label key={x.k} className="block text-xs text-muted-foreground">
                {t(x.nome)}
                {editabile ? (
                  <Input type={x.tipo} aria-label={t(x.nome)} className="mt-0.5 h-7 text-xs"
                    value={x.valore} onChange={(e) => setTesti((p) => ({ ...p, [x.k]: e.target.value }))} />
                ) : <span className="mt-0.5 block text-sm text-foreground">{x.valore || "—"}</span>}
              </label>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

function DettaglioPeriodo({ company, anno, periodo, mensile, confermata, riaperta, puoScrivere, finito, onCambiato, onApriRegistro, onApriF24 }: {
  company: string; anno: number; periodo: number; mensile: boolean; confermata?: LiquidazioneIVAConfermata; riaperta?: LiquidazioneRiaperta; puoScrivere: boolean; finito: boolean;
  onCambiato: () => void; onApriRegistro: () => void; onApriF24?: (mese: number) => void;
}) {
  const t = useT();
  const qc = useQueryClient();
  // Quello che era stato scritto a mano torna nei campi: così una riapertura si riconferma
  // con gli stessi numeri invece di perderli per strada.
  const salvati = confermata?.dati.manuali ?? riaperta?.manuali;
  const [manuali, setManuali] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(salvati ?? {})) {
      if (typeof v === "number") out[k] = String(v).replace(".", ",");
    }
    return out;
  });
  const [testi, setTesti] = useState<Record<string, string>>(() => {
    const out: Record<string, string> = {};
    for (const { k } of TESTI_VERSAMENTO) out[k] = testoManuale(salvati, k);
    return out;
  });
  const [usaRegistro, setUsaRegistro] = useState(salvati?.totali_registro === true);
  const bloccata = !!confermata;
  const inviati = inviata(confermata);

  const { valori, perIlCalcolo, sbagliati } = useMemo(() => {
    const out: ManualiLiquidazione = {};
    const errori: string[] = [];
    if (usaRegistro) out.totali_registro = true;
    for (const [k, v] of Object.entries(manuali)) {
      if (!usaRegistro && RIGHI_REGISTRO.some((r) => r.k === k)) continue;
      if (v.trim() === "") continue;
      const n = leggiImporto(v);
      if (n !== null) out[k] = n;
      else errori.push(k);
    }
    // Gli estremi del versamento sono testo: non entrano nei calcoli né nel file LIPE,
    // e restano fuori da quello che si manda a ricalcolare i righi.
    const calcolo = { ...out };
    for (const { k } of TESTI_VERSAMENTO) {
      const v = (testi[k] ?? "").trim();
      if (v !== "") out[k] = v.slice(0, 60);
    }
    return { valori: out, perIlCalcolo: calcolo, sbagliati: errori };
  }, [manuali, testi, usaRegistro]);

  // Confermato: si ricalcola lo stesso, per accorgersi se i documenti sono cambiati.
  const manualiUsati = confermata ? confermata.dati.manuali ?? {} : valori;
  const manualiCalcolo = confermata ? manualiUsati : perIlCalcolo;
  const calcolo = useQuery({
    queryKey: ["liquidazione-righi", company, anno, periodo, manualiCalcolo],
    staleTime: 0,
    placeholderData: keepPreviousData,
    queryFn: async () => {
      const { data, error } = await db.rpc("liquidazione_iva_righi", { p_company: company, p_anno: anno, p_periodo: periodo, p_manuali: manualiCalcolo });
      if (error) throw error;
      return data as CalcoloLiquidazioneIVA;
    },
  });
  const r = bloccata ? confermata.dati : calcolo.data;

  const conferma = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("liquidazione_iva_conferma", { p_company: company, p_anno: anno, p_periodo: periodo, p_manuali: valori });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Liquidazione confermata")); onCambiato(); },
    onError: (e: Error) => toast.error(t("Non confermata"), { description: e.message }),
  });
  const creaF24 = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("liquidazione_iva_crea_f24", { p_report: confermata!.id });
      if (error) throw error;
      return data as { gia_creato?: boolean; aggiornato?: boolean; codice?: string };
    },
    onSuccess: (d) => {
      void qc.invalidateQueries({ queryKey: ["f24"] });
      void qc.invalidateQueries({ queryKey: ["cashflow"] });
      void qc.invalidateQueries({ queryKey: ["contabilita-generale", company, "controllo-iva"] });
      toast.success(d.gia_creato ? t("F24 già presente nel Registro F24")
        : d.aggiornato ? t("F24 aggiornato con i dati della liquidazione")
        : t("F24 con codice {codice} aggiunto al Registro F24", { codice: String(d.codice ?? "") }));
    },
    onError: (e: Error) => toast.error(t("F24 non creato"), { description: e.message }),
  });
  const riapri = useMutation({
    mutationFn: async () => {
      const { error } = await db.rpc("liquidazione_iva_riapri", { p_report: confermata!.id });
      if (error) throw error;
    },
    onSuccess: () => { toast.success(t("Liquidazione riaperta")); onCambiato(); },
    onError: (e: Error) => toast.error(t("Non riaperta"), { description: e.message }),
  });

  // Il versamento già nel registro: senza, «Crea F24» restava lì anche dopo averlo creato.
  const codice = confermata?.dati.versamento?.stato === "da_versare" ? String(confermata.dati.versamento.codice ?? "") : "";
  const f24 = useQuery({
    queryKey: ["f24", "iva-periodo", company, anno, codice],
    enabled: !!codice,
    queryFn: async () => {
      const { data, error } = await db.from("f24_entries").select("id, mese, importo, stato, data_scadenza, data_pagamento")
        .eq("company_id", company).eq("anno", anno).eq("tributo_code", codice).neq("stato", "annullato").limit(1);
      if (error) throw error;
      return ((data ?? [])[0] ?? null) as { id: string; mese: number; importo: number; stato: string; data_scadenza: string | null; data_pagamento: string | null } | null;
    },
  }).data;

  if (!bloccata && calcolo.isPending) return <p className="p-3 text-sm text-muted-foreground">{t("Calcolo…")}</p>;
  if (!bloccata && calcolo.isError) return <p role="alert" className="p-3 text-sm text-destructive">{t("Calcolo non riuscito: {message}", { message: String((calcolo.error as Error).message ?? "") })}</p>;
  const righi = r?.righi;
  // I contatori stanno nell'anteprima quando il periodo è bloccato, e in
  // `documenti` quando i righi ci sono: la scheda li legge da dove sono.
  const scartati = documentiScartati(r?.documenti ?? r?.anteprima?.documenti);
  const acconto = mensile ? periodo === 12 : periodo === 4;
  const ora = bloccata ? calcolo.data : undefined;
  const cambiati = !!righi && !!ora && (!ora.calcolabile || !ora.righi || !stessiRighiLipe(righi, ora.righi));
  const versabile = r?.versamento
    ? r.versamento.stato === "da_versare"
    : !!righi && righi.vp14_debito > 100 && r?.trimestre !== 5;
  const editabile = (k: keyof RighiLipe) => !bloccata && puoScrivere && (A_MANO.has(k)
    || (k === "vp7" && ((r?.debito_riportabile ?? 0) > 0 || manuali[k] !== undefined))
    || (k === "vp8" && ((r?.credito_riportabile ?? 0) > 0 || manuali[k] !== undefined))
    || (usaRegistro && RIGHI_REGISTRO.some((x) => x.k === k)));
  const righiVisibili = RIGHI.filter(({ k }) => (k !== "vp13" || acconto)
    && (righi || (editabile(k) && (r?.debito_riportabile != null && (k === "vp7" || k === "vp8")
      || manuali[k] !== undefined || (usaRegistro && RIGHI_REGISTRO.some((x) => x.k === k))))));

  return (
    <div className="space-y-3 border-t bg-muted/20 p-3">
      {r && !r.calcolabile && <p role="alert" className="text-sm text-orange-800">{r.motivo}</p>}
      {!bloccata && Object.keys(riaperta?.manuali ?? {}).length > 0 && (
        <p className="text-xs text-muted-foreground">{t("Importi ripresi da prima della riapertura: controllali prima di confermare.")}</p>
      )}
      {/* Il foglio dello studio comincia da qui: i registri, poi i righi VP. */}
      <RiepilogoRegistriIva company={company} anno={anno} periodo={periodo} />
      {!bloccata && !righi && r?.anteprima && !usaRegistro && (
        <div className="rounded-md border border-dashed bg-white p-2">
          <p className="text-xs text-muted-foreground">{t("Stima dalle fatture del periodo: serve a leggere i numeri, non si conferma da qui.")}</p>
          <table className="mt-1 w-full text-sm"><tbody className="divide-y">
            {RIGHI_REGISTRO.map(({ k, rigo, nome }) => (
              <tr key={k}><td className="w-12 py-1 font-mono text-xs text-muted-foreground">{rigo}</td><td className="py-1">{nome}</td>
                <td className="py-1 text-right tabular-nums">{formatCurrency(Number(r.anteprima![k as keyof NonNullable<CalcoloLiquidazioneIVA["anteprima"]>] ?? 0))}</td></tr>
            ))}
            <tr className="font-medium"><td className="py-1 font-mono text-xs text-muted-foreground">VP6</td><td className="py-1">{r.anteprima.vp4 - r.anteprima.vp5 >= 0 ? t("IVA dovuta (stima)") : t("IVA a credito (stima)")}</td>
              <td className="py-1 text-right tabular-nums">{formatCurrency(Math.abs(r.anteprima.vp4 - r.anteprima.vp5))}</td></tr>
          </tbody></table>
        </div>
      )}
      {/* P0-3 dell'audit del 30/11/2026: la via manuale disapplica i controlli
          automatici. Chi la prende deve sapere PRIMA quanti documenti il
          calcolo non ha potuto usare, e perché: il motore li conta da sempre e
          nessuno li stampava. */}
      {scartati.motivi.length > 0 && (
        <div role="alert" className="rounded-md border border-orange-300 bg-orange-50 px-2 py-1.5 text-xs text-orange-900">
          <p className="font-medium">
            {scartati.quanti > 0
              ? scartati.quanti === 1 ? t("Un documento del periodo non entra in questi numeri:")
                : t("{quanti} documenti del periodo non entrano in questi numeri:", { quanti: String(scartati.quanti) })
              : t("Da sapere su questi numeri:")}
          </p>
          <ul className="mt-0.5 list-disc space-y-0.5 pl-4">
            {scartati.motivi.map((m) => <li key={m}>{m}</li>)}
          </ul>
          {usaRegistro && (
            <p className="mt-1">
              {t("Scrivendo i totali del registro a mano i controlli automatici non si applicano: verifica che il registro li comprenda.")}
            </p>
          )}
        </div>
      )}
      {!bloccata && puoScrivere && (usaRegistro || r?.richiede_registro || r?.calcolabile) && (
        <div className="space-y-1">
          <Button type="button" size="sm" variant="outline" onClick={() => setUsaRegistro((v) => !v)}>
            {usaRegistro ? t("Usa il calcolo dalle fatture") : t("Inserisci i totali del registro IVA")}
          </Button>
          {usaRegistro && <p className="text-xs text-muted-foreground">{t("Riporta tutti e quattro i righi VP2–VP5 verificati, compresi eventuali zeri. Il VP5 deve già includere il pro-rata.")}</p>}
          {r?.richiede_registro && <button type="button" className="ml-2 text-xs text-primary underline" onClick={onApriRegistro}>{t("Apri il registro")}</button>}
        </div>
      )}
      {righiVisibili.length > 0 && <table className="w-full text-sm">
        <tbody className="divide-y">
          {righiVisibili.map(({ k, rigo, nome }) => {
            return (
              <tr key={k}>
                <td className="w-12 py-1.5 font-mono text-xs text-muted-foreground">{rigo}</td>
                <td className="py-1.5">{t(nome)}</td>
                <td className="py-1 text-right tabular-nums">
                  {editabile(k) ? (
                    <Input
                      aria-label={t(nome)}
                      inputMode="decimal"
                      aria-invalid={sbagliati.includes(k)}
                      className={cn("ml-auto h-7 w-28 text-right text-xs", sbagliati.includes(k) && "border-destructive")}
                      placeholder={righi?.[k] != null ? String(righi[k]).replace(".", ",") : r?.anteprima && k in r.anteprima ? String(r.anteprima[k as keyof typeof r.anteprima]).replace(".", ",") : undefined}
                      value={manuali[k] ?? ""}
                      onChange={(e) => setManuali((p) => ({ ...p, [k]: e.target.value }))}
                    />
                  ) : formatCurrency(Number(righi?.[k] ?? 0))}
                </td>
              </tr>
            );
          })}
          {righi && r?.trimestre !== 5 && <tr className="font-semibold">
            <td className="py-2 font-mono text-xs">VP14</td>
            <td className="py-2">{righi.vp14_credito > 0 ? t("A credito") : t("Da versare")}</td>
            <td className="py-2 text-right tabular-nums">{formatCurrency(righi.vp14_credito > 0 ? righi.vp14_credito : righi.vp14_debito)}</td>
          </tr>}
        </tbody>
      </table>}
      {righi && (
        <SezioniProspetto prospetto={prospettoLiquidazione(righi, manualiUsati)} editabile={!bloccata && puoScrivere}
          manuali={manuali} setManuali={setManuali} testi={testi} setTesti={setTesti}
          sbagliati={sbagliati} valoriSalvati={manualiUsati} />
      )}
      {!!r?.credito_anno_disponibile && !bloccata && (
        <p className="text-xs text-muted-foreground">{t("Credito dell'anno precedente ancora disponibile: {valore}.", { valore: formatCurrency(r.credito_anno_disponibile!) })}</p>
      )}
      {r?.avvisi?.map((a) => (
        <p key={a} className="rounded-md bg-orange-50 px-3 py-2 text-xs text-orange-900">
          {a}{a.includes("Registro IVA") && (
            <button type="button" className="ml-1 font-medium underline" onClick={onApriRegistro}>{t("Apri il registro")}</button>
          )}
        </p>
      ))}
      {cambiati && (
        <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-xs text-red-800">
          {t("I dati o le regole di calcolo sono cambiati dopo la conferma.")}{" "}
          {inviati ? t("Verifica con il consulente se occorre una comunicazione sostitutiva.") : t("Riapri e riconferma il periodo.")}
        </p>
      )}
      {bloccata && !!righi?.vp14_debito && !versabile && r?.trimestre !== 5 && (
        <p className="text-xs text-muted-foreground">{t("Verifica la scadenza del versamento e l'eventuale rinvio dell'importo.")}</p>
      )}
      {versabile && r?.versamento?.scadenza && (
        <p className="text-xs text-muted-foreground">{t("Versamento entro il {scadenza} · Codice {codice}", { scadenza: formatDate(r.versamento.scadenza), codice: String(r.versamento.codice ?? "") })}</p>
      )}
      {f24 && (
        <p className="flex flex-wrap items-center gap-x-2 text-xs">
          <span className={f24.stato === "pagato" ? "text-emerald-700" : "text-orange-800"}>
            {f24.stato === "pagato"
              ? t("F24 di {importo} pagato il {data}", { importo: formatCurrency(Number(f24.importo)), data: formatDate(f24.data_pagamento) })
              : t("F24 di {importo} nel registro, da pagare", { importo: formatCurrency(Number(f24.importo)) })}
          </span>
          {onApriF24 && <button type="button" className="text-primary hover:underline" onClick={() => onApriF24(f24.mese)}>{t("Apri il Registro F24")}</button>}
        </p>
      )}
      {!bloccata && !finito && <p className="text-xs text-muted-foreground">{t("Periodo ancora in corso: si conferma quando è finito. Intanto vedi il calcolo a oggi.")}</p>}
      {sbagliati.length > 0 && <p role="alert" className="text-xs text-destructive">{t("Scrivi un importo valido, per esempio 1.234,50.")}</p>}
      {puoScrivere && (
        <div className="flex justify-end gap-2">
          {!bloccata && righi && (
            <Button size="sm" onClick={() => conferma.mutate()} disabled={!r?.calcolabile || conferma.isPending || calcolo.isFetching || !finito || sbagliati.length > 0}>
              {conferma.isPending && <Loader2 className="mr-2 h-4 w-4 animate-spin" />}{t("Conferma liquidazione")}
            </Button>
          )}
          {bloccata && versabile && !f24 && (
            <Button size="sm" onClick={() => creaF24.mutate()} disabled={creaF24.isPending || (cambiati && !inviati)}>{t("Crea F24 da questa liquidazione")}</Button>
          )}
          {bloccata && !inviati && (
            <Button size="sm" variant="outline" onClick={() => riapri.mutate()} disabled={riapri.isPending}>{t("Riapri")}</Button>
          )}
        </div>
      )}
    </div>
  );
}

export function LiquidazioniIVA({ anno, onApriImpostazioni, onApriRegistro, onApriF24, periodoRichiesto, onPeriodoAperto }: {
  anno: number; onApriImpostazioni: () => void; onApriRegistro?: () => void; onApriF24?: (mese: number) => void;
  /** Il periodo da aprire, chiesto dal percorso guidato («Crea l'F24 di febbraio»). */
  periodoRichiesto?: number | null;
  /** Il periodo richiesto non serve più: chi l'ha chiesto lo dimentica, così si può richiedere di nuovo. */
  onPeriodoAperto?: () => void;
}) {
  const tr = useT();
  const company = useEffectiveCompanyId();
  const qc = useQueryClient();
  const { solaLettura } = usePermissions();
  // Titolare, super admin e studio con accesso operativo: la stessa regola del database.
  const puoScrivere = useContabilitaPuoScrivere(company) && !solaLettura;
  const { impostazioni, isLoading, isError, refetch } = useImpostazioniIVA(anno);
  const intestazione = useIntestazioneAzienda();
  // undefined = segue il primo periodo da confermare; null = chiuso a mano. Il periodo richiesto vince finché non
  // se ne apre o chiude un altro: allora chi l'ha chiesto lo dimentica.
  const [scelto, segnaScelto] = useState<number | null | undefined>(undefined);
  const aperto = periodoRichiesto || scelto;
  const setAperto = (periodo: number | null | undefined) => {
    segnaScelto(periodo);
    if (periodoRichiesto) onPeriodoAperto?.();
  };
  const [stampa, setStampa] = useState<string | null>(null);

  const lista = useQuery({
    queryKey: ["liquidazioni-iva", company, anno],
    enabled: !!company && !!impostazioni,
    queryFn: async () => {
      const p = { p_company: company, p_anno: anno };
      const [anni, riaperti] = await Promise.all([db.rpc("liquidazioni_iva_anno", p), db.rpc("liquidazioni_iva_riaperte", p)]);
      if (anni.error ?? riaperti.error) throw anni.error ?? riaperti.error;
      return { confermate: (anni.data ?? []) as LiquidazioneIVAConfermata[], riaperte: (riaperti.data ?? []) as LiquidazioneRiaperta[] };
    },
  });
  const aggiorna = () => {
    setAperto(undefined);
    void aggiornaIva(qc, company);
    void qc.invalidateQueries({ queryKey: ["f24"] });
    void qc.invalidateQueries({ queryKey: ["cashflow"] });
    // Anche il giroconto in contabilità parte dalla liquidazione confermata.
    void qc.invalidateQueries({ queryKey: ["contabilita-generale", company] });
  };

  // Il calcolo di ogni periodo non confermato, per vedere i numeri in tabella senza aprire il mese
  // (stessa chiave del dettaglio, quindi una sola chiamata). Senza conferma è una stima: la riga lo dice.
  const confermatiDal = new Set((lista.data?.confermate ?? []).map((c) => c.dal));
  const periodiStima = impostazioni && lista.isSuccess
    ? periodiAnno(anno, impostazioni.periodicita === "mensile").filter((p) => !confermatiDal.has(p.dal) && p.dal <= new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" }))
    : [];
  const stime = useQueries({
    queries: periodiStima.map((p) => ({
      queryKey: ["liquidazione-righi", company, anno, p.periodo, {}],
      staleTime: 60_000,
      queryFn: async () => {
        const { data, error } = await db.rpc("liquidazione_iva_righi", { p_company: company, p_anno: anno, p_periodo: p.periodo, p_manuali: {} });
        if (error) throw error;
        return data as CalcoloLiquidazioneIVA;
      },
    })),
  });
  const stimaDi = new Map(periodiStima.map((p, i) => {
    const d = stime[i]?.data;
    return [p.dal, d?.righi
      ? { vp2: d.righi.vp2, vp3: d.righi.vp3, vp4: d.righi.vp4, vp5: d.righi.vp5, risultato: d.righi.vp14_debito - d.righi.vp14_credito }
      : d?.anteprima] as const;
  }));

  if (isLoading) return <p className="p-4 text-sm text-muted-foreground">{tr("Caricamento…")}</p>;
  if (isError) return <p role="alert" className="p-4 text-sm text-destructive">
    {tr("Impossibile leggere le impostazioni IVA.")} <button type="button" className="underline" onClick={() => void refetch()}>{tr("Riprova")}</button>
  </p>;
  if (!impostazioni) {
    return (
      <div className="rounded-xl border bg-white p-5">
        <h3 className="font-semibold">{tr("Liquidazione IVA {anno}", { anno })}</h3>
        <p className="mt-1 text-sm text-muted-foreground">{tr("Per iniziare serve sapere se liquidi ogni mese o ogni trimestre.")}</p>
        <Button size="sm" className="mt-3" onClick={onApriImpostazioni}>{tr("Compila le impostazioni IVA")}</Button>
      </div>
    );
  }

  // Senza l'elenco delle confermate la tabella direbbe «Da confermare» su tutti i mesi, anche su quelli confermati.
  if (company && lista.isPending) return <p className="p-4 text-sm text-muted-foreground">{tr("Caricamento…")}</p>;
  if (lista.isError) return (
    <p role="alert" className="rounded-xl border p-4 text-sm text-destructive">
      {tr("Impossibile leggere le liquidazioni confermate.")} <button type="button" className="underline" onClick={() => void lista.refetch()}>{tr("Riprova")}</button>
    </p>
  );

  const mensile = impostazioni.periodicita === "mensile";
  const periodi = periodiAnno(anno, mensile);
  const confermate = new Map((lista.data?.confermate ?? []).map((c) => [c.dal, c]));
  const riaperte = lista.data?.riaperte ?? [];
  const oggi = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Rome" });
  const fineDi = (dal: string) => {
    const [a, m] = dal.split("-").map(Number);
    return new Date(Date.UTC(a, m - 1 + (mensile ? 1 : 3), 0)).toISOString().slice(0, 10);
  };
  const finito = (dal: string) => fineDi(dal) < oggi;
  const prossimo = periodi.find((p) => !confermate.has(p.dal))?.periodo ?? null;
  const apertoOra = aperto === undefined ? (lista.isSuccess ? prossimo : null) : aperto;
  const fatti = periodi.filter((p) => confermate.has(p.dal)).length;

  const confermatiRighi = periodi.map((p) => confermate.get(p.dal)?.dati.righi).filter((x): x is RighiLipe => !!x);
  const somma = (k: keyof RighiLipe) => confermatiRighi.reduce((t, x) => t + Number(x[k] ?? 0), 0);
  const esportaCsv = () => {
    const n = (v: number | undefined) => (v === undefined ? "" : v.toFixed(2).replace(".", ","));
    const righeCsv = [
      ["Periodo", "Operazioni attive", "Operazioni passive", "IVA vendite", "IVA acquisti", "Da versare", "A credito", "Stato"],
      ...periodi.map((p) => {
        const c = confermate.get(p.dal), x = c?.dati.righi;
        const annuale = c?.dati.trimestre === 5;
        return [p.nome, n(x?.vp2), n(x?.vp3), n(x?.vp4), n(x?.vp5), n(annuale ? undefined : x?.vp14_debito),
          n(annuale ? undefined : x?.vp14_credito), c ? statoLiquidazione(c) : "Da confermare"];
      }),
    ];
    const url = URL.createObjectURL(new Blob(["\uFEFF" + righeCsv.map((r) => r.join(";")).join("\r\n")], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `liquidazioni-iva-${anno}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  /**
   * Il foglio da portare allo studio (30/11/2026): la stessa tabella che si vede qui, coi righi VP
   * di ogni periodo. I periodi non confermati escono come stima \u2014 il prospetto serve anche per
   * controllare prima di confermare, non solo a cose fatte.
   */
  const righeProspetto = (): RigaLiquidazioneIva[] => periodi.map((p) => {
    const c = confermate.get(p.dal);
    return {
      periodo: mensile ? p.nome : `${p.periodo}° trimestre`,
      righi: c?.dati.righi,
      stima: c ? undefined : stimaDi.get(p.dal),
      stato: c ? statoLiquidazione(c) : finito(p.dal) ? "Da confermare" : "In corso",
      saldoAnnuale: c?.dati.trimestre === 5,
    };
  });
  /** Excel col dettaglio di tutti i righi VP, come numeri: lo studio li somma e li ricontrolla. */
  const scaricaExcel = (): void => void exportXlsx({
    filename: `liquidazione-iva-${anno}.xlsx`,
    brand: {
      company_name: intestazione.ragione_sociale || undefined,
      title: `Liquidazione IVA periodica ${mensile ? "mensile" : "trimestrale"}`,
      subtitle: `Anno ${anno}`,
    },
    sheets: [{
      name: "Liquidazione IVA",
      rows: righeExcelLiquidazioneIva(righeProspetto()) as unknown[],
      columns: COLONNE_EXCEL_LIQUIDAZIONE_IVA,
    }] as never,
  });
  const apriStampa = () => setStampa(htmlLiquidazioniIva({
    azienda: intestazione, anno, trimestrale: !mensile, righe: righeProspetto(),
  }));

  return (
    <div className="space-y-4">
      {stampa && (
        <PrintPreviewModal open onOpenChange={(v) => { if (!v) setStampa(null); }} htmlContent={stampa}
          title={tr("Liquidazione IVA — anteprima di stampa")} fileName={`liquidazione-iva-${anno}`} soloPdf />
      )}
      <div className="overflow-hidden rounded-xl border bg-white">
        <div className="flex flex-wrap items-center justify-between gap-2 px-4 py-3">
          <div>
            <h3 className="font-semibold">{tr("Liquidazione IVA {anno}", { anno })}</h3>
            <p className="text-xs text-muted-foreground">{tr("{fatti} di {finiti} periodi già finiti confermati · si confermano in ordine, poi si scarica il file", { fatti, finiti: periodi.filter((p) => finito(p.dal)).length })}</p>
          </div>
          <div className="flex items-center gap-3">
          <Button size="sm" variant="outline" onClick={apriStampa}>
            <Printer className="mr-1 h-4 w-4" />{tr("Stampa prospetto")}
          </Button>
          <Button size="sm" variant="outline" onClick={scaricaExcel}>
            <FileSpreadsheet className="mr-1 h-4 w-4" />{tr("Excel")}
          </Button>
          {fatti > 0 && <button type="button" onClick={esportaCsv} className="text-xs text-primary hover:underline">{tr("Esporta CSV")}</button>}
          <button type="button" onClick={onApriImpostazioni} className="text-xs text-muted-foreground hover:underline">
            {mensile ? tr("Mensile") : impostazioni.periodicita === "trimestrale" ? tr("Trimestrale su opzione") : tr("Trimestrale speciale")} · {tr("cambia")}
          </button>
          </div>
        </div>
        <div className="hidden grid-cols-[1.25rem_8rem_repeat(4,minmax(0,1fr))_minmax(0,1.2fr)_7rem] items-center gap-2 border-t bg-muted/40 px-4 py-1.5 text-xs font-medium text-muted-foreground md:grid">
          <span /><span>{tr("Periodo")}</span>
          <span className="text-right">{tr("Op. attive")}</span><span className="text-right">{tr("Op. passive")}</span>
          <span className="text-right">{tr("IVA vendite")}</span><span className="text-right">{tr("IVA acquisti")}</span>
          <span className="text-right">{tr("Risultato")}</span><span className="text-right">{tr("Stato")}</span>
        </div>
        <div className="divide-y border-t">
          {periodi.map((p) => {
            const c = confermate.get(p.dal);
            const es = c?.dati.trimestre === 5
              ? { testo: tr("Saldo in dichiarazione annuale"), cls: "text-muted-foreground" }
              : esito(c?.dati.righi, tr);
            const isAperto = apertoOra === p.periodo;
            const st = c ? undefined : stimaDi.get(p.dal);
            return (
              <div key={p.periodo}>
                <button type="button" aria-expanded={isAperto} onClick={() => setAperto(isAperto ? null : p.periodo)}
                  className="grid w-full grid-cols-[1.25rem_1fr_auto] items-center gap-2 px-4 py-1.5 text-left text-sm hover:bg-accent/40 md:grid-cols-[1.25rem_8rem_repeat(4,minmax(0,1fr))_minmax(0,1.2fr)_7rem]">
                  <ChevronDown className={cn("h-4 w-4 shrink-0 text-muted-foreground transition-transform", isAperto && "rotate-180")} />
                  <span className="font-medium">{mensile ? tr(p.nome) : tr("{q}° trimestre", { q: p.periodo })}</span>
                  {([c?.dati.righi?.vp2 ?? st?.vp2, c?.dati.righi?.vp3 ?? st?.vp3, c?.dati.righi?.vp4 ?? st?.vp4, c?.dati.righi?.vp5 ?? st?.vp5] as Array<number | undefined>).map((v, i) => (
                    <span key={i} title={!c && st ? tr("Stima dalle fatture, non confermata") : undefined} className={cn("hidden text-right tabular-nums text-muted-foreground md:block", !c && st && "italic opacity-70")}>{v === undefined ? "—" : formatCurrency(Number(v))}</span>
                  ))}
                  <span className={cn("hidden text-right text-xs tabular-nums md:block", es?.cls ?? "italic text-muted-foreground")}>{es?.testo ?? (st ? tr(risultatoStima(st) >= 0 ? "Stima: da versare {importo}" : "Stima: a credito {importo}", { importo: formatCurrency(Math.abs(risultatoStima(st))) }) : "—")}</span>
                  <span className="text-right">{c ? (
                    <Badge variant="outline" className="gap-1 border-emerald-300 font-normal text-emerald-700">
                      <CheckCircle2 className="h-3 w-3" />{tr(statoLiquidazione(c))}
                    </Badge>
                  ) : <span className="text-xs text-muted-foreground">{finito(p.dal) ? tr("Da confermare") : tr("In corso")}</span>}</span>
                </button>
                {isAperto && company && (
                  <DettaglioPeriodo key={`${company}:${anno}:${p.periodo}`} company={company} anno={anno} periodo={p.periodo}
                    mensile={mensile} confermata={c} riaperta={riaperte.find((r) => r.dal === p.dal && r.al === fineDi(p.dal))} puoScrivere={puoScrivere} finito={finito(p.dal)} onCambiato={aggiorna}
                    onApriRegistro={onApriRegistro ?? (() => undefined)} onApriF24={onApriF24} />
                )}
              </div>
            );
          })}
        </div>
        {fatti > 0 && (
          <div className="hidden grid-cols-[1.25rem_8rem_repeat(4,minmax(0,1fr))_minmax(0,1.2fr)_7rem] items-center gap-2 border-t bg-muted/40 px-4 py-1.5 text-xs font-semibold md:grid">
            <span /><span>{tr("Totale confermati")}</span>
            {(["vp2", "vp3", "vp4", "vp5"] as const).map((k) => <span key={k} className="text-right tabular-nums">{formatCurrency(somma(k))}</span>)}
            <span /><span />
          </div>
        )}
      </div>

      {company && (
        <ComunicazioniLipe key={`${company}:${anno}`} company={company} anno={anno} oggi={oggi} impostazioni={impostazioni}
          partitaIva={String(intestazione.partita_iva ?? "").replace(/^IT/i, "").replace(/\s/g, "")}
          confermate={confermate} riaperte={riaperte} puoScrivere={puoScrivere} onApriImpostazioni={onApriImpostazioni} onCambiato={aggiorna} />
      )}
    </div>
  );
}
