/**
 * Il banco di lavoro della distinta: si caricano i documenti e la differenza
 * prende un nome (01/12/2026).
 *
 * Sopra c'è l'addebito della banca e le rate che risultano a noi. Qui sotto si
 * caricano i documenti — più file insieme: l'Excel che l'ufficio compila
 * effetto per effetto, la contabile della banca, l'avviso di insoluto — e
 * l'elenco diventa tre colonne: NOSTRO · LORO · SCARTO. Ogni riga finisce in
 * uno di tre posti: abbinata, differenza spiegata (col nome della famiglia e la
 * prova), da decidere.
 *
 * Chi legge cosa, nell'ordine della regola «prima il testo, poi la vista»:
 *   · Excel e CSV li legge il browser (`lib/finance/distintaRibaTabella.ts`),
 *     senza AI e senza spedire niente;
 *   · i PDF passano da `distinta-leggi-documento`, che usa il testo dentro il
 *     PDF se c'è, e la visione solo sulle scansioni.
 * L'aritmetica non la fa mai l'AI: gli abbinamenti e le otto famiglie sono
 * `distinta_confronto`, in SQL.
 *
 * Il comando «chiudi la distinta» si accende quando non resta niente da
 * decidere, e passa da `distinta_chiudi` → `distinta_abbina`, che continua a
 * pretendere la somma al centesimo. Le correzioni cambiano le rate perché
 * quella somma torni per davvero.
 */
import { useMemo, useRef, useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  AlertTriangle, CalendarClock, CheckCircle2, FileSpreadsheet, FileText, Loader2,
  Scissors, Trash2, Upload, Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Badge } from "@/components/ui/badge";
import { supabase } from "@/integrations/supabase/client";
import { edgeErrorMessage } from "@/lib/edgeFunctionError";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  CollegaNotaCreditoDialog, type NotaDaCollegare,
} from "@/components/fatturazione/CollegaNotaCreditoDialog";
import {
  grigliaDaCsv, leggiEffettiDaGriglia, type EffettoLetto, type GrigliaDocumento,
} from "@/lib/finance/distintaRibaTabella";
import {
  impedimentoChiusura, meseDopo, perFamiglia, propostaSpezzatura, righePerStato, sommaProposta,
  type AzioneCorrezione, type Confronto, type FamigliaScarto, type RigaConfronto,
} from "@/lib/finance/distintaRibaConfronto";

// Le funzioni sono dell'01/12/2026 e in `types.ts` non ci sono: su questo
// progetto i tipi generati non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

const MAX_FILE = 18 * 1024 * 1024;

const oggi = () => new Date().toISOString().slice(0, 10);

interface AccordoProposto {
  fornitore_id: string;
  fornitore: string | null;
  rate: number;
  giorni: number | null;
  metodo: string;
  da_scrivere: boolean;
}

async function impronta(bytes: ArrayBuffer): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/**
 * Base64 a blocchi. Un byte per volta con `reduce` e la concatenazione di
 * stringhe, su un PDF da qualche megabyte, blocca la pagina per minuti: è
 * quadratico. 32 KB per volta è lineare e non supera il limite di argomenti di
 * `String.fromCharCode`.
 */
function base64Da(buf: ArrayBuffer): string {
  const bytes = new Uint8Array(buf);
  const pezzi: string[] = [];
  const PASSO = 32 * 1024;
  for (let i = 0; i < bytes.length; i += PASSO) {
    pezzi.push(String.fromCharCode(...bytes.subarray(i, i + PASSO)));
  }
  return btoa(pezzi.join(""));
}

/** Che documento è, dal nome del file: un insoluto si legge al contrario. */
function genereDalNome(nome: string): "distinta" | "contabile" | "insoluto" {
  const n = nome.toLowerCase();
  if (n.includes("insolut")) return "insoluto";
  if (n.includes("contabil")) return "contabile";
  return "distinta";
}

async function grigliaDaExcel(file: File): Promise<GrigliaDocumento> {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.worksheets[0];
  if (!ws) return [];
  const griglia: GrigliaDocumento = [];
  ws.eachRow({ includeEmpty: true }, (row, rn) => {
    const r: GrigliaDocumento[number] = [];
    row.eachCell({ includeEmpty: true }, (c, ci) => {
      const v = c.value;
      if (v && typeof v === "object") {
        const o = v as { result?: unknown; richText?: Array<{ text: string }> };
        if (o.result !== undefined) r[ci - 1] = o.result as string | number;
        else if (o.richText) r[ci - 1] = o.richText.map((t) => t.text).join("");
        else if (v instanceof Date) r[ci - 1] = v;
        else r[ci - 1] = null;
      } else r[ci - 1] = v as string | number | boolean | null;
    });
    griglia[rn - 1] = r;
  });
  for (let i = 0; i < griglia.length; i++) if (!griglia[i]) griglia[i] = [];
  return griglia;
}

const NOMI_FAMIGLIA: Record<FamigliaScarto, string> = {
  nota_credito: "Nota di credito",
  rata_non_spezzata: "Rata non spezzata",
  metodo_sbagliato: "Metodo sbagliato",
  data_spostata: "Data spostata",
  ritenuta_o_bollo: "Ritenuta o bollo",
  sconto_o_arrotondamento: "Sconto o arrotondamento",
  insoluto: "Insoluto",
  nostra_rata_in_piu: "Nostra rata in più",
  fattura_mancante: "Fattura mancante",
};

export function DistintaDocumentiArea({
  companyId,
  movimentoId,
  dataDistinta,
  onChiusa,
}: {
  companyId: string;
  movimentoId: string;
  dataDistinta: string | null;
  onChiusa: () => void;
}) {
  const t = useT();
  const queryClient = useQueryClient();
  const fileRef = useRef<HTMLInputElement>(null);
  const [occupato, setOccupato] = useState<string | null>(null);
  const [spezza, setSpezza] = useState<{ riga: RigaConfronto; importi: number[]; scadenze: string[] } | null>(null);
  const [nota, setNota] = useState<{ chiave: string; testo: string } | null>(null);
  // «Non è partita»: la rata non si cancella e non si pareggia, si sposta al
  // ritiro dopo — ed è l'unico modo in cui la somma di questa distinta può
  // tornare davvero. Scrivere solo il perché la lascia dentro, e il comando di
  // chiusura resta spento con la differenza intatta.
  const [rinvio, setRinvio] = useState<{ chiave: string; rata: string; scadenza: string } | null>(null);
  // L'accordo che una spezzatura ha rivelato: si PROPONE, e lo conferma una
  // persona. Gli accordi di Impresa Vulcano sono zero su 504 fornitori, ed è
  // la ragione per cui il sistema non può indovinare «CAME la paga in tre».
  const [accordo, setAccordo] = useState<AccordoProposto | null>(null);
  // La nona famiglia non si corregge da qui: si apre il flusso che le note di
  // credito hanno già, con i suoi controlli e la sua via di ritorno.
  const [notaDaCollegare, setNotaDaCollegare] = useState<NotaDaCollegare | null>(null);

  const confronto = useQuery<Confronto>({
    queryKey: ["distinta-confronto", movimentoId],
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_confronto", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as Confronto;
    },
    staleTime: 0,
  });
  const c = confronto.data;

  function aggiorna() {
    refreshFinancialQueries(queryClient);
    void queryClient.invalidateQueries({ queryKey: ["distinta-confronto", movimentoId] });
    void queryClient.invalidateQueries({ queryKey: ["distinta-proposta", movimentoId] });
    void queryClient.invalidateQueries({ queryKey: ["distinte-da-abbinare", companyId] });
    void queryClient.invalidateQueries({ queryKey: ["scadenzario", "quadratura-distinte", companyId] });
  }

  /** Un file alla volta, in ordine: così un errore dice QUALE file. */
  async function caricaFile(files: File[]) {
    for (const file of files) {
      setOccupato(t("Leggo {nome}…", { nome: file.name }));
      try {
        if (file.size > MAX_FILE) {
          throw new Error(t("Il file supera i 18 MB."));
        }
        const nome = file.name;
        const basso = nome.toLowerCase();
        let effetti: EffettoLetto[] = [];
        let via: "excel" | "csv" | "pdf_testo" | "pdf_visione" = "excel";
        let avviso: string | null = null;

        if (basso.endsWith(".xlsx") || basso.endsWith(".xlsm") || basso.endsWith(".xls")) {
          const lettura = leggiEffettiDaGriglia(await grigliaDaExcel(file));
          if (lettura.motivo) throw new Error(lettura.motivo);
          effetti = lettura.effetti;
          via = "excel";
          if (lettura.scartate > 0) {
            avviso = t("{n} righe senza importo non sono state lette.", { n: String(lettura.scartate) });
          }
        } else if (basso.endsWith(".csv") || basso.endsWith(".txt") || basso.endsWith(".tsv")) {
          const lettura = leggiEffettiDaGriglia(grigliaDaCsv(await file.text()));
          if (lettura.motivo) throw new Error(lettura.motivo);
          effetti = lettura.effetti;
          via = "csv";
        } else {
          // PDF e immagini: prima il testo dentro il PDF, la visione solo se è
          // una scansione. Decide la funzione edge, e lo dice.
          const b64 = base64Da(await file.arrayBuffer());
          const { data, error } = await supabase.functions.invoke("distinta-leggi-documento", {
            body: {
              company_id: companyId,
              movimento_id: movimentoId,
              file_name: nome,
              mime_type: file.type || "application/pdf",
              document_base64: b64,
            },
          });
          if (error) throw new Error(await edgeErrorMessage(error, t("Lettura del documento non riuscita")));
          if (data?.error) throw new Error(String(data.error));
          effetti = (data?.effetti ?? []) as EffettoLetto[];
          via = data?.via === "visione" ? "pdf_visione" : "pdf_testo";
          if (!effetti.length) {
            throw new Error(t("Nel documento non ho trovato nessun effetto con un importo."));
          }
        }

        const digest = await impronta(await file.arrayBuffer());
        const { data, error } = await db.rpc("distinta_documento_registra", {
          p_movimento: movimentoId,
          p_nome_file: file.name,
          p_via_lettura: via,
          p_effetti: effetti,
          p_genere: genereDalNome(file.name),
          p_impronta: digest,
        });
        if (error) throw new Error(error.message);
        if (data?.gia_caricato) {
          toast.info(t("{nome} era già caricato su questo addebito.", { nome: file.name }));
        } else {
          toast.success(
            t("{nome}: {n} effetti per {importo}", {
              nome: file.name, n: String(data?.effetti ?? effetti.length),
              importo: formatCurrency(Number(data?.importo_totale ?? 0)),
            }),
            avviso ? { description: avviso } : undefined,
          );
        }
      } catch (e) {
        toast.error(t("{nome}: non si è potuto leggere", { nome: file.name }), {
          description: (e as Error).message,
        });
      }
    }
    setOccupato(null);
    aggiorna();
  }

  const rimuovi = useMutation({
    mutationFn: async (documento: string) => {
      const { error } = await db.rpc("distinta_documento_rimuovi", { p_documento: documento });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => { toast.success(t("Documento togliato dal confronto")); aggiorna(); },
    onError: (e: Error) => toast.error(e.message),
  });

  const correggi = useMutation({
    mutationFn: async (v: { famiglia: FamigliaScarto; azione: AzioneCorrezione; dati: Record<string, unknown> }) => {
      const { data, error } = await db.rpc("distinta_correggi", {
        p_movimento: movimentoId, p_famiglia: v.famiglia, p_azione: v.azione, p_dati: v.dati,
      });
      if (error) throw new Error(error.message);
      return data as { correzione_id: string; accordo: AccordoProposto | null };
    },
    onSuccess: (r) => {
      toast.success(t("Fatto: la correzione resta scritta e si può disfare"));
      setSpezza(null); setNota(null);
      setRinvio(null);
      if (r?.accordo?.da_scrivere && r.accordo.giorni != null) setAccordo(r.accordo);
      aggiorna();
    },
    onError: (e: Error) => toast.error(e.message || t("Correzione non riuscita")),
  });

  const chiudi = useMutation({
    mutationFn: async () => {
      const { data, error } = await db.rpc("distinta_chiudi", { p_movimento: movimentoId });
      if (error) throw new Error(error.message);
      return data as { rate: number; importo: number; correzioni_automatiche: number };
    },
    onSuccess: (r) => {
      toast.success(
        t("{n} rate chiuse per {importo}, movimento abbinato", {
          n: String(r.rate ?? ""), importo: formatCurrency(r.importo),
        }),
        r.correzioni_automatiche
          ? { description: t("{n} differenze con prova esatta scritte in automatico", { n: String(r.correzioni_automatiche) }) }
          : undefined,
      );
      aggiorna();
      onChiusa();
    },
    onError: (e: Error) => toast.error(e.message || t("La distinta non si è chiusa")),
  });

  const scriviAccordo = useMutation({
    mutationFn: async (a: AccordoProposto) => {
      const { error } = await db.rpc("accordi_fornitori_conferma", {
        p_company_id: companyId,
        p_accordi: [{ fornitore_id: a.fornitore_id, giorni: a.giorni, fine_mese: false, metodo: a.metodo }],
      });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => {
      toast.success(t("Accordo scritto: le prossime fatture di questo fornitore partono da qui"));
      setAccordo(null);
    },
    onError: (e: Error) => toast.error(e.message || t("Accordo non scritto")),
  });

  const famiglie = useMemo(() => perFamiglia(c), [c]);
  const blocco = impedimentoChiusura(c);
  const daDecidere = righePerStato(c, "da_decidere");
  const spiegate = righePerStato(c, "spiegata");
  const abbinate = righePerStato(c, "abbinata");
  const lavorando = occupato !== null || correggi.isPending || chiudi.isPending || rimuovi.isPending;

  function apriSpezza(riga: RigaConfronto) {
    const rata = riga.proposta?.importo_rata ?? riga.nostro?.importo ?? 0;
    const p = propostaSpezzatura(
      Number(rata),
      Number(riga.proposta?.pezzi ?? 2),
      riga.proposta?.nuova_scadenza ?? dataDistinta ?? new Date().toISOString().slice(0, 10),
      riga.proposta?.importo_pezzo,
    );
    setSpezza({ riga, importi: p.importi, scadenze: p.scadenze });
  }

  function esegui(riga: RigaConfronto) {
    const famiglia = riga.famiglia;
    if (!famiglia || !riga.azione) return;
    const effetti = riga.loro?.effetto_id
      ? [{ id: riga.loro.effetto_id }]
      : (riga.loro?.effetti ?? []).map((e) => ({ id: e.id }));
    const rata = riga.proposta?.rata_id ?? riga.nostro?.rata_id ?? null;

    if (riga.azione === "collega_nota_credito") {
      const nota = riga.proposta?.nota;
      if (nota) setNotaDaCollegare(nota as NotaDaCollegare);
      return;
    }
    if (riga.azione === "spezza_rata") { apriSpezza(riga); return; }
    if (riga.azione === "accetta_senza_modifica") { setNota({ chiave: riga.chiave, testo: "" }); return; }
    if (riga.azione === "correggi_metodo") {
      correggi.mutate({ famiglia, azione: "correggi_metodo", dati: { rata_id: rata, metodo: "riba", effetti } });
      return;
    }
    if (riga.azione === "sposta_scadenza") {
      correggi.mutate({
        famiglia, azione: "sposta_scadenza",
        dati: { rata_id: rata, scadenza: riga.proposta?.nuova_scadenza ?? dataDistinta, effetti },
      });
      return;
    }
    if (riga.azione === "scrivi_netto") {
      correggi.mutate({
        famiglia, azione: "scrivi_netto",
        dati: { rata_id: rata, importo: riga.loro?.importo, effetti, nota: riga.prova },
      });
      return;
    }
    if (riga.azione === "riapri_insoluto") {
      correggi.mutate({ famiglia, azione: "riapri_insoluto", dati: { rata_id: rata, effetti, nota: riga.prova } });
    }
  }

  const ETICHETTA_AZIONE: Record<AzioneCorrezione, string> = {
    spezza_rata: t("Spezza la rata"),
    correggi_metodo: t("Correggi il metodo"),
    sposta_scadenza: t("Sposta la scadenza"),
    scrivi_netto: t("Scrivi il netto"),
    riapri_insoluto: t("Riapri la rata"),
    accetta_senza_modifica: t("Scrivi il perché"),
    collega_nota_credito: t("Collega la nota di credito"),
  };

  function Riga({ r }: { r: RigaConfronto }) {
    return (
      <div className="grid grid-cols-[1fr_1fr_auto] items-start gap-2 px-4 py-1.5 text-sm">
        <div className="min-w-0">
          {r.nostro ? (
            <>
              <span className="block truncate font-medium">
                {r.nostro.fornitore ?? t("Fornitore")}
                {r.nostro.fuori_distinta && (
                  <span className="ml-1 text-[11px] font-normal text-muted-foreground">
                    {t("(fuori da questa distinta)")}
                  </span>
                )}
              </span>
              <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
                {r.nostro.numero_fattura ? t("Fattura {numero}", { numero: r.nostro.numero_fattura }) : t("Senza fattura")}
                {r.nostro.scadenza ? ` · ${formatDateIt(r.nostro.scadenza)}` : ""}
                {r.nostro.metodo ? ` · ${r.nostro.metodo}` : ""}
                {r.nostro.importo != null ? ` · ${formatCurrency(Number(r.nostro.importo))}` : ""}
              </span>
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">{t("niente da noi")}</span>
          )}
        </div>
        <div className="min-w-0">
          {r.loro?.importo != null || r.loro?.effetti?.length ? (
            <>
              <span className="block truncate font-medium">{r.loro.fornitore ?? t("Documento")}</span>
              <span className="block truncate text-[11px] text-muted-foreground tabular-nums">
                {r.loro.numero ? t("Fattura {numero}", { numero: r.loro.numero }) : ""}
                {r.loro.importo != null ? ` · ${formatCurrency(Number(r.loro.importo))}` : ""}
                {r.loro.effetti?.length
                  ? r.loro.effetti.map((e) => formatCurrency(e.importo)).join(" + ")
                  : ""}
                {r.loro.riga ? ` · ${t("riga {n}", { n: String(r.loro.riga) })}` : ""}
              </span>
            </>
          ) : (
            <span className="text-[11px] text-muted-foreground">{t("in nessun documento")}</span>
          )}
        </div>
        <div className="shrink-0 text-right">
          <span className={cn("block font-medium tabular-nums",
            r.scarto === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
            {r.scarto === 0 ? "—" : formatCurrency(r.scarto)}
          </span>
        </div>
        {r.stato !== "abbinata" && (
          <div className="col-span-3 flex flex-wrap items-center gap-2 pt-0.5">
            {r.famiglia && (
              <Badge variant={r.stato === "spiegata" ? "secondary" : "outline"} className="text-[10px]">
                {NOMI_FAMIGLIA[r.famiglia]}
              </Badge>
            )}
            <span className="min-w-0 flex-1 text-[11px] text-muted-foreground">{r.prova}</span>
            {r.stato === "da_decidere" && r.azione && (
              <Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-[11px]"
                disabled={lavorando} onClick={() => esegui(r)}>
                {r.azione === "spezza_rata" && <Scissors aria-hidden="true" className="h-3 w-3" />}
                {ETICHETTA_AZIONE[r.azione]}
              </Button>
            )}
            {r.stato === "da_decidere" && r.famiglia === "nostra_rata_in_piu" && r.nostro?.rata_id && (
              <Button size="sm" variant="outline" className="h-6 gap-1 px-2 text-[11px]"
                disabled={lavorando}
                onClick={() => setRinvio({
                  chiave: r.chiave, rata: r.nostro!.rata_id!,
                  scadenza: meseDopo(r.nostro?.scadenza ?? dataDistinta ?? oggi(), 1),
                })}>
                <CalendarClock aria-hidden="true" className="h-3 w-3" />
                {t("Non è partita: spostala")}
              </Button>
            )}
            {r.stato === "spiegata" && r.automatica && (
              <span className="text-[11px] text-muted-foreground">{t("si scrive alla chiusura")}</span>
            )}
          </div>
        )}
        {rinvio?.chiave === r.chiave && (
          <div className="col-span-3 flex flex-wrap items-center gap-2 pt-1">
            <span className="text-[11px] text-muted-foreground">
              {t("La banca non l'ha ritirata: quando la presentiamo?")}
            </span>
            <Input type="date" value={rinvio.scadenza} className="h-7 w-36 text-xs"
              onChange={(e) => setRinvio({ ...rinvio, scadenza: e.target.value })} />
            <Button size="sm" className="h-7 text-[11px]" disabled={lavorando || !rinvio.scadenza}
              onClick={() => correggi.mutate({
                famiglia: "nostra_rata_in_piu", azione: "sposta_scadenza",
                dati: {
                  rata_id: rinvio.rata, scadenza: rinvio.scadenza,
                  nota: t("Non ritirata dalla distinta del {data}", {
                    data: dataDistinta ? formatDateIt(dataDistinta) : "—",
                  }),
                },
              })}>
              {t("Sposta la scadenza")}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setRinvio(null)}>
              {t("Annulla")}
            </Button>
          </div>
        )}
        {nota?.chiave === r.chiave && (
          <div className="col-span-3 flex flex-wrap items-center gap-2 pt-1">
            <Input
              autoFocus
              value={nota.testo}
              placeholder={t("Perché questa differenza va bene così")}
              className="h-7 min-w-[240px] flex-1 text-xs"
              onChange={(e) => setNota({ chiave: r.chiave, testo: e.target.value })}
            />
            <Button size="sm" className="h-7 text-[11px]" disabled={!nota.testo.trim() || lavorando}
              onClick={() => correggi.mutate({
                famiglia: r.famiglia!, azione: "accetta_senza_modifica",
                dati: {
                  rata_id: r.proposta?.rata_id ?? r.nostro?.rata_id ?? null,
                  effetti: r.loro?.effetto_id ? [{ id: r.loro.effetto_id }] : [],
                  importo: r.loro?.importo ?? r.nostro?.importo ?? null,
                  nota: nota.testo.trim(),
                },
              })}>
              {t("Scrivi e vai avanti")}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setNota(null)}>
              {t("Annulla")}
            </Button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {/* I documenti caricati, e l'area per caricarne altri */}
      <div className="shrink-0 border-b bg-muted/30 px-4 py-2">
        <div className="flex flex-wrap items-center gap-2">
          <Button size="sm" variant="outline" className="h-7 gap-1.5 text-xs"
            disabled={lavorando} onClick={() => fileRef.current?.click()}>
            {occupato ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                      : <Upload aria-hidden="true" className="h-3.5 w-3.5" />}
            {t("Carica i documenti")}
          </Button>
          <span className="text-[11px] text-muted-foreground">
            {occupato ?? t("La distinta dell'ufficio (Excel o CSV), la contabile della banca, l'avviso di insoluto. Più file insieme.")}
          </span>
          <input
            ref={fileRef}
            type="file"
            multiple
            accept=".xlsx,.xlsm,.xls,.csv,.tsv,.txt,.pdf,image/*"
            className="hidden"
            onChange={(e) => {
              const files = [...(e.target.files ?? [])];
              e.target.value = "";
              if (files.length) void caricaFile(files);
            }}
          />
        </div>
        {!!c?.documenti?.length && (
          <ul className="mt-1.5 space-y-0.5">
            {c.documenti.map((d) => (
              <li key={d.id} className="flex items-center gap-1.5 text-[11px]">
                {d.via_lettura === "excel" || d.via_lettura === "csv"
                  ? <FileSpreadsheet aria-hidden="true" className="h-3 w-3 shrink-0 text-muted-foreground" />
                  : <FileText aria-hidden="true" className="h-3 w-3 shrink-0 text-muted-foreground" />}
                <span className="truncate font-medium">{d.nome_file}</span>
                <span className="shrink-0 tabular-nums text-muted-foreground">
                  {t("{n} effetti · {importo}", { n: String(d.effetti), importo: formatCurrency(Number(d.importo_totale)) })}
                </span>
                <span className="shrink-0 text-muted-foreground">
                  {d.genere === "insoluto" ? t("· avviso di insoluto")
                    : d.genere === "contabile" ? t("· contabile della banca") : ""}
                  {d.via_lettura === "pdf_visione" ? t(" · letto con la visione") : ""}
                  {d.via_lettura === "pdf_testo" ? t(" · letto dal testo del PDF") : ""}
                </span>
                <Button size="sm" variant="ghost" className="ml-auto h-5 w-5 shrink-0 p-0"
                  aria-label={t("Togli {nome} dal confronto", { nome: d.nome_file })}
                  disabled={lavorando} onClick={() => rimuovi.mutate(d.id)}>
                  <Trash2 aria-hidden="true" className="h-3 w-3" />
                </Button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {/* I numeri dei due lati */}
      {!!c?.documenti?.length && (
        <div className="grid shrink-0 grid-cols-3 gap-px border-b bg-border text-center">
          <div className="bg-card px-2 py-1.5">
            <p className="text-[11px] text-muted-foreground">{t("Nei documenti")}</p>
            <p className="text-sm font-semibold tabular-nums">{formatCurrency(Number(c.loro))}</p>
          </div>
          <div className="bg-card px-2 py-1.5">
            <p className="text-[11px] text-muted-foreground">{t("Banca meno documenti")}</p>
            <p className={cn("text-sm font-semibold tabular-nums",
              Number(c.scarto_documenti) === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
              {formatCurrency(Number(c.scarto_documenti))}
            </p>
          </div>
          <div className="bg-card px-2 py-1.5">
            <p className="text-[11px] text-muted-foreground">{t("Da decidere")}</p>
            <p className={cn("text-sm font-semibold tabular-nums",
              c.da_decidere === 0 ? "text-emerald-700 dark:text-emerald-400" : "text-destructive")}>
              {c.da_decidere}
            </p>
          </div>
        </div>
      )}

      {/* Le famiglie, per leggere la differenza in una riga */}
      {famiglie.length > 0 && (
        <div className="flex shrink-0 flex-wrap gap-1.5 border-b px-4 py-1.5">
          {famiglie.map((f) => (
            <Badge key={f.famiglia} variant={f.daDecidere ? "outline" : "secondary"} className="text-[10px]">
              {NOMI_FAMIGLIA[f.famiglia]} · {f.quante} · {formatCurrency(f.importo)}
            </Badge>
          ))}
        </div>
      )}

      {confronto.isLoading ? (
        <p className="p-4 text-sm">{t("Caricamento…")}</p>
      ) : confronto.isError ? (
        <p role="alert" className="p-4 text-sm text-destructive">
          {t("Confronto non disponibile.")}{" "}
          <Button variant="link" size="sm" onClick={() => void confronto.refetch()}>{t("Riprova")}</Button>
        </p>
      ) : (
        <div className="min-h-0 flex-1 overflow-y-auto">
          <div className="grid grid-cols-[1fr_1fr_auto] gap-2 border-b bg-muted/40 px-4 py-1 text-[10px] font-medium uppercase tracking-wide text-muted-foreground">
            <span>{t("Nostro")}</span><span>{t("Loro")}</span><span className="text-right">{t("Scarto")}</span>
          </div>
          {daDecidere.length > 0 && (
            <>
              <p className="flex items-center gap-1.5 bg-amber-50/60 px-4 py-1 text-[11px] font-medium text-amber-900 dark:bg-amber-500/10 dark:text-amber-200">
                <AlertTriangle aria-hidden="true" className="h-3.5 w-3.5" />
                {t("Da decidere ({n})", { n: String(daDecidere.length) })}
              </p>
              <div className="divide-y">{daDecidere.map((r) => <Riga key={r.chiave} r={r} />)}</div>
            </>
          )}
          {spiegate.length > 0 && (
            <>
              <p className="bg-muted/40 px-4 py-1 text-[11px] font-medium">
                {t("Differenze spiegate ({n})", { n: String(spiegate.length) })}
              </p>
              <div className="divide-y">{spiegate.map((r) => <Riga key={r.chiave} r={r} />)}</div>
            </>
          )}
          {abbinate.length > 0 && (
            <>
              <p className="flex items-center gap-1.5 bg-muted/40 px-4 py-1 text-[11px] font-medium">
                <CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5 text-emerald-600" />
                {t("Abbinate ({n})", { n: String(abbinate.length) })}
              </p>
              <div className="divide-y">{abbinate.map((r) => <Riga key={r.chiave} r={r} />)}</div>
            </>
          )}
          {!c?.righe?.length && (
            <p className="px-4 py-6 text-center text-sm text-muted-foreground">
              {t("Niente da confrontare: carica la distinta o la contabile della banca.")}
            </p>
          )}
        </div>
      )}

      {/* La spezzatura: una proposta che si cambia prima di scriverla */}
      {spezza && (
        <div className="shrink-0 space-y-2 border-t bg-background px-4 py-2">
          <p className="text-xs font-medium">
            {t("Spezza la rata di {fornitore} da {importo} in {n}", {
              fornitore: spezza.riga.nostro?.fornitore ?? t("fornitore"),
              importo: formatCurrency(Number(spezza.riga.proposta?.importo_rata ?? spezza.riga.nostro?.importo ?? 0)),
              n: String(spezza.importi.length),
            })}
          </p>
          <div className="space-y-1">
            {spezza.importi.map((imp, i) => (
              <div key={i} className="flex items-center gap-2">
                <span className="w-6 shrink-0 text-[11px] text-muted-foreground">{i + 1}.</span>
                <Input type="number" step="0.01" value={imp} className="h-7 w-28 text-xs tabular-nums"
                  onChange={(e) => setSpezza((s) => s && {
                    ...s, importi: s.importi.map((x, j) => (j === i ? Number(e.target.value) : x)),
                  })} />
                <Input type="date" value={spezza.scadenze[i]} className="h-7 w-36 text-xs"
                  onChange={(e) => setSpezza((s) => s && {
                    ...s, scadenze: s.scadenze.map((x, j) => (j === i ? e.target.value : x)),
                  })} />
              </div>
            ))}
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-muted-foreground tabular-nums">
              {t("Somma: {somma} — deve fare {rata}", {
                somma: formatCurrency(sommaProposta(spezza)),
                rata: formatCurrency(Number(spezza.riga.proposta?.importo_rata ?? spezza.riga.nostro?.importo ?? 0)),
              })}
            </span>
            <span className="ml-auto" />
            <Button size="sm" className="h-7 text-[11px]" disabled={lavorando}
              onClick={() => correggi.mutate({
                famiglia: "rata_non_spezzata", azione: "spezza_rata",
                dati: {
                  rata_id: spezza.riga.proposta?.rata_id ?? spezza.riga.nostro?.rata_id,
                  importi: spezza.importi, scadenze: spezza.scadenze,
                  metodo: spezza.riga.nostro?.metodo && spezza.riga.nostro.metodo !== "riba" ? "riba" : null,
                  effetti: spezza.riga.loro?.effetto_id
                    ? [{ id: spezza.riga.loro.effetto_id }]
                    : (spezza.riga.loro?.effetti ?? []).map((e) => ({ id: e.id })),
                },
              })}>
              {t("Scrivi le {n} rate", { n: String(spezza.importi.length) })}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setSpezza(null)}>
              <Undo2 aria-hidden="true" className="mr-1 h-3 w-3" />{t("Lascia stare")}
            </Button>
          </div>
        </div>
      )}

      {notaDaCollegare && (
        <CollegaNotaCreditoDialog
          nota={notaDaCollegare}
          onChiudi={() => { setNotaDaCollegare(null); aggiorna(); }}
        />
      )}

      {/* L'accordo che la spezzatura ha rivelato */}
      {accordo && (
        <div className="shrink-0 space-y-1 border-t bg-sky-50/70 px-4 py-2 dark:bg-sky-500/10">
          <p className="text-xs font-medium">
            {t("{fornitore} incassa in {n} Ri.Ba.: lo scrivo come suo accordo?", {
              fornitore: accordo.fornitore ?? t("Il fornitore"), n: String(accordo.rate),
            })}
          </p>
          <p className="text-[11px] text-muted-foreground">
            {t("Nella scheda del fornitore vanno {giorni} giorni e il metodo Ri.Ba., e da lì le prossime fatture prendono la scadenza. Il numero di rate NON si applica ancora da solo: quella parte resta da fare.", { giorni: String(accordo.giorni ?? 0) })}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" className="h-7 text-[11px]" disabled={scriviAccordo.isPending}
              onClick={() => scriviAccordo.mutate(accordo)}>
              {t("Scrivi l'accordo")}
            </Button>
            <Button size="sm" variant="ghost" className="h-7 text-[11px]" onClick={() => setAccordo(null)}>
              {t("Non adesso")}
            </Button>
          </div>
        </div>
      )}

      {/* Il comando, e perché è spento */}
      <div className="shrink-0 space-y-1.5 border-t bg-background px-4 py-2">
        {blocco === "restano_da_decidere" && (
          <p className="text-[11px] text-muted-foreground">
            {t("Restano {n} differenze da decidere: una differenza si spiega, non si pareggia.", { n: String(c?.da_decidere ?? 0) })}
          </p>
        )}
        {blocco === "nessun_documento" && (
          <p className="text-[11px] text-muted-foreground">
            {t("Carica la distinta o la contabile: senza un numero che viene da fuori non si chiude niente.")}
          </p>
        )}
        <Button size="sm" disabled={!!blocco || lavorando} onClick={() => chiudi.mutate()}>
          {t("Chiudi la distinta")}
        </Button>
      </div>
    </div>
  );
}
