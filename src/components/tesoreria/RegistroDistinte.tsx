/**
 * Il registro delle distinte Ri.Ba. (07/12/2026).
 *
 * «Se un'azienda vuole vedere le Ri.Ba. che sono state pagate, con i riferimenti,
 * come fa?» — prima di oggi: non poteva. Lo scadenzario dà le righe, «RiBa ai
 * fornitori» esclude le pagate di proposito, «Distinte da abbinare» scompare
 * quando la coda è vuota, e il banco di lavoro si apre un movimento per volta.
 *
 * Qui la riga è l'ADDEBITO DELLA BANCA, abbinato o no. Aperta, mostra i suoi
 * effetti con fornitore, fattura e commessa, i documenti caricati e le correzioni
 * fatte — ed è esportabile, perché è il foglio da dare al commercialista o da
 * allegare quando un fornitore chiede conto di un pagamento.
 *
 * Le distinte a cui non corrisponde NIENTE stanno in cima e sono marcate: sono
 * quelle che nessuno sa spiegare, cioè le uniche che chiedono una decisione.
 */
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import {
  ArrowDown, ArrowUp, ChevronRight, Download, FileSpreadsheet, FileText, Landmark, Loader2, Printer,
  RotateCcw, ScrollText, SearchX, Undo2, Wrench,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Skeleton } from "@/components/ui/skeleton";
import { DistintaRibaDialog } from "./DistintaRibaDialog";
import { DistintaConfronto } from "./DistintaConfronto";
import { DistinteFornitori } from "./DistinteFornitori";
import { supabase } from "@/integrations/supabase/client";
import { useAuth } from "@/contexts/AuthContext";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import {
  altezzaBarra, capitaleInsoluto, chiHaFatto, importoBreve, csvDistinta, csvPeriodo, etichettaStato, insolutiDellaDistinta,
  periodoDaDettaglio,
  leggiFiltri, nomeFileDistinta, nomeFilePeriodo, nomeStrumento, ordinaRighe, percentualeScarto, periodi,
  perMese, prossimoOrdine, salvaFiltri, scartoGrave, senzaSpiegazione, sommaRighe, tonoRiga, vociRiepilogo,
  type ColonnaOrdine, type DettaglioDistinta, type ExportPeriodo, type Insoluti, type Ordine,
  type Registro, type StatoDistinta,
} from "@/lib/finance/registroDistinte";

// Le due funzioni sono del 07/12/2026 e nei tipi generati non ci sono: su questo
// progetto i tipi non si rigenerano a ogni migrazione.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const db = supabase as any;

/** Le etichette dei periodi scritte per esteso: una frase dentro una variabile non
 *  la vede il controllo delle traduzioni, e resterebbe in italiano per tutti. */
const ETICHETTA_PERIODO = (t: (s: string) => string, chiave: string, ripiego: string) =>
  chiave === "mese" ? t("Questo mese")
  : chiave === "scorso" ? t("Mese scorso")
  : chiave === "trimestre" ? t("Ultimi 3 mesi")
  : chiave === "anno" ? t("Tutto l'anno")
  : ripiego;

/** Le famiglie e le azioni arrivano dal classificatore come chiavi: qui si leggono.
 *  Scritte a una a una, e non in una mappa, perché il controllo delle traduzioni
 *  vede le frasi solo dove stanno in chiaro dentro una chiamata a t(). */
const NOME_CORREZIONE = (t: (s: string) => string, chiave: string | null | undefined): string => {
  switch (chiave) {
    case "rata_non_spezzata": return t("rata da spezzare");
    case "metodo_sbagliato": return t("metodo di pagamento sbagliato");
    case "data_spostata": return t("scadenza spostata");
    case "fattura_mancante": return t("fattura che non abbiamo");
    case "fuori_distinta": return t("rata fuori distinta");
    case "sconto_o_arrotondamento": return t("sconto o arrotondamento");
    case "importo_e_fornitore": return t("importo e fornitore");
    case "spezza": return t("spezzata in più rate");
    case "scrivi_netto": return t("importo riscritto al netto");
    case "correggi_metodo": return t("metodo corretto");
    case "sposta_scadenza": return t("scadenza spostata");
    case "accetta_senza_modifica": return t("accettata così com'è");
    default: return (chiave ?? "").replace(/_/g, " ");
  }
};

const TONO = {
  grave: "text-destructive dark:text-red-400",
  attesa: "text-amber-700 dark:text-amber-400",
  quieto: "text-muted-foreground",
} as const;

/** La pastiglia dello stato: un fondo tenue, perché la colonna si scorra con l'occhio. */
const PASTIGLIA = {
  grave: "bg-destructive/10 text-destructive dark:bg-red-500/10 dark:text-red-400",
  attesa: "bg-amber-500/10 text-amber-700 dark:text-amber-400",
  quieto: "bg-muted text-muted-foreground",
} as const;

/**
 * Un'intestazione che ordina. La freccia compare solo sulla colonna attiva: una
 * fila di frecce spente è rumore, e chi legge non sa più quale conta.
 */
function Th({ colonna, ordine, onOrdina, destra, children }: {
  colonna: ColonnaOrdine;
  ordine: Ordine | null;
  onOrdina: (c: ColonnaOrdine) => void;
  destra?: boolean;
  children: ReactNode;
}) {
  const attiva = ordine?.colonna === colonna;
  return (
    <th aria-sort={attiva ? (ordine!.verso === "su" ? "ascending" : "descending") : "none"}>
      <button
        type="button"
        onClick={() => onOrdina(colonna)}
        className={cn(
          "inline-flex items-center gap-1 rounded hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
          destra && "justify-end",
          attiva && "font-medium text-foreground",
        )}
      >
        {children}
        {attiva && (ordine!.verso === "su"
          ? <ArrowUp aria-hidden="true" className="h-3 w-3" />
          : <ArrowDown aria-hidden="true" className="h-3 w-3" />)}
      </button>
    </th>
  );
}

export function RegistroDistinte({ companyId }: { companyId: string | null | undefined }) {
  const t = useT();
  const { effectiveCompany } = useAuth();
  const periodiPronti = useMemo(() => periodi(), []);
  /* Chi guarda le Ri.Ba. guarda sempre lo stesso periodo, e lo rimetteva a mano
     a ogni visita: i filtri scelti si ricordano (nel browser, non nel database:
     è una comodità di chi legge). */
  const salvati = useMemo(() => leggiFiltri(), []);
  const [periodo, setPeriodo] = useState(() => salvati.periodo ?? "trimestre");
  const [stato, setStato] = useState<StatoDistinta | "tutti">(() => (salvati.stato as StatoDistinta) ?? "tutti");
  const [strumento, setStrumento] = useState<"tutti" | "riba" | "rid">(() => (salvati.strumento as "riba") ?? "tutti");
  const [soloSenzaRate, setSoloSenzaRate] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const [apertaId, setApertaId] = useState<string | null>(() => searchParams.get("distinta"));
  const [lavora, setLavora] = useState<string | null>(null);
  const [ordine, setOrdine] = useState<Ordine | null>(null);
  const [mostraInsoluti, setMostraInsoluti] = useState(false);
  const [generando, setGenerando] = useState(false);
  /* Due modi di leggere gli stessi soldi: per addebito (la banca) o per
     fornitore (il telefono). Non due pagine: gli stessi filtri, lo stesso
     periodo, un interruttore. */
  const [vista, setVista] = useState<"distinte" | "fornitori">(() => (salvati.vista as "fornitori") ?? "distinte");

  /* Un effetto solo, e non un salvataggio dentro ogni handler: così nessuna
     strada nuova per cambiare un filtro si dimentica di ricordarlo. */
  useEffect(() => { salvaFiltri({ periodo, stato, strumento, vista }); }, [periodo, stato, strumento, vista]);

  /**
   * Quale distinta si sta guardando sta nell'indirizzo. Non è un vezzo: il
   * canarino avvisa già «la distinta del 30/11 non quadra», e quell'avviso deve
   * poter portare qui con un clic; e «guarda questa» a un collega dev'essere un
   * link, non una spiegazione. `replace` perché il pannello non è un passo
   * della cronologia.
   */
  const apri = useCallback((id: string | null) => {
    setApertaId(id);
    setSearchParams((p) => {
      const n = new URLSearchParams(p);
      if (id) n.set("distinta", id);
      else n.delete("distinta");
      return n;
    }, { replace: true });
  }, [setSearchParams]);

  const scelto = periodiPronti.find((p) => p.chiave === periodo) ?? periodiPronti[2];

  const registro = useQuery<Registro>({
    queryKey: ["distinte-registro", companyId, scelto.dal, scelto.al, stato, strumento],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinte_registro", {
        p_company_id: companyId,
        p_dal: scelto.dal,
        p_al: scelto.al,
        p_stato: stato === "tutti" ? null : stato,
        p_strumento: strumento === "tutti" ? null : strumento,
      });
      if (error) throw new Error(error.message);
      return data as Registro;
    },
  });

  /* Gli insoluti non dipendono dai filtri di stato: sono i soldi tornati
     indietro nel periodo, e vanno detti anche a chi sta guardando «solo le
     abbinate». */
  const insoluti = useQuery<Insoluti>({
    queryKey: ["distinte-insoluti", companyId, scelto.dal, scelto.al],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinte_insoluti", {
        p_company_id: companyId, p_dal: scelto.dal, p_al: scelto.al,
      });
      if (error) throw new Error(error.message);
      return data as Insoluti;
    },
  });

  const dettaglio = useQuery<DettaglioDistinta>({
    queryKey: ["distinta-dettaglio", apertaId],
    enabled: !!apertaId,
    staleTime: 60_000,
    queryFn: async () => {
      const { data, error } = await db.rpc("distinta_dettaglio_registro", { p_movimento: apertaId });
      if (error) throw new Error(error.message);
      return data as DettaglioDistinta;
    },
  });

  /* Disfare è la metà che rende sicuro il correggere: senza, nessuno clicca.
     Il database rifiuta se intanto la rata è stata pagata, e lo dice. */
  const disfa = useMutation({
    mutationFn: async (correzioneId: string) => {
      const { data, error } = await db.rpc("distinta_correzione_disfa", { p_correzione: correzioneId });
      if (error) throw new Error(error.message);
      return data as { disfatta?: boolean };
    },
    onSuccess: (r) => {
      toast.success(r?.disfatta === false
        ? t("Questa correzione era già disfatta.")
        : t("Disfatta: le rate sono tornate come stavano."));
      void dettaglio.refetch();
      void registro.refetch();
    },
    onError: (e: Error) => toast.error(e.message || t("Non si è potuto disfare")),
  });

  const tutte = registro.data?.righe ?? [];
  const filtrate = soloSenzaRate ? tutte.filter(senzaSpiegazione) : tutte;
  /* Di serie l'ordine è quello del database — le righe che nessuno sa spiegare
     in cima — e con un terzo clic sull'intestazione si torna lì. */
  const righe = useMemo(() => ordinaRighe(filtrate, ordine), [filtrate, ordine]);
  const mesi = useMemo(() => perMese(tutte), [tutte]);
  const totali = registro.data?.totali;
  const voci = vociRiepilogo(totali);
  /* Con un indirizzo si può arrivare a una distinta che sta fuori dal periodo
     scelto: allora la riga non è in elenco, e la testa la dà il dettaglio, che
     la prende dallo stesso registro. */
  const testa = dettaglio.data?.testa ?? tutte.find((r) => r.movimento_id === apertaId) ?? null;
  /* Gli insoluti della distinta aperta: li chiede il pannello, e li usa anche
     il giro guidato per proporre l'insoluto come prima risposta. */
  const insolutiAperta = insolutiDellaDistinta(insoluti.data, apertaId);
  const somma = useMemo(() => (soloSenzaRate ? sommaRighe(righe) : null), [soloSenzaRate, righe]);

  /**
   * Le pastiglie del riepilogo filtrano: dire «9 senza nessuna Ri.Ba.» e lasciare
   * all'utente il compito di ritrovarle in elenco è il modo di non farle guardare
   * a nessuno. Un secondo clic le spegne.
   */
  function accendiFiltro(chiave: string) {
    if (chiave === "senza_rate") {
      setSoloSenzaRate((v) => !v);
      return;
    }
    setSoloSenzaRate(false);
    setStato((v) => (v === chiave ? "tutti" : (chiave as StatoDistinta)));
  }

  /** Un file che parte: lo stesso giro per il foglio e per il documento. */
  function scarica(blob: Blob, nome: string) {
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = nome;
    a.click();
    URL.revokeObjectURL(a.href);
  }

  /** Crescente, decrescente, e al terzo clic l'ordine di serie. */
  const cambiaOrdine = useCallback((colonna: ColonnaOrdine) => {
    setOrdine((o) => prossimoOrdine(o, colonna));
  }, []);

  function esporta() {
    const d = dettaglio.data;
    if (!d?.trovata) return;
    scarica(new Blob(["﻿" + csvDistinta(d)], { type: "text/csv;charset=utf-8" }), nomeFileDistinta(d));
  }

  /** Le righe del periodo, una chiamata sola: `distinte_export` ha il tetto a 5000. */
  async function leggiPeriodo(): Promise<ExportPeriodo | null> {
    const { data, error } = await db.rpc("distinte_export", {
      p_company_id: companyId, p_dal: scelto.dal, p_al: scelto.al,
      p_strumento: strumento === "tutti" ? null : strumento,
    });
    if (error) {
      toast.error(error.message || t("Non riesco a leggere le distinte del periodo."));
      return null;
    }
    const e = data as ExportPeriodo;
    if (!e?.righe?.length && !e?.distinte?.length) {
      toast.info(t("In questo periodo non c'è niente da esportare."));
      return null;
    }
    return e;
  }

  /* Il foglio dell'intero periodo: prima si scaricava una distinta per volta, e
     un trimestre erano dodici file da incollare a mano. */
  async function esportaPeriodo() {
    setGenerando(true);
    try {
      const e = await leggiPeriodo();
      if (!e) return;
      scarica(
        new Blob(["﻿" + csvPeriodo(e, scelto.dal, scelto.al)], { type: "text/csv;charset=utf-8" }),
        nomeFilePeriodo(scelto.dal, scelto.al),
      );
    } finally {
      setGenerando(false);
    }
  }

  /* Il PDF con la testata societaria, nello stile unico dei documenti: è il
     foglio da dare a un terzo, non un CSV che il commercialista impagina. Il
     generatore si carica solo quando serve, perché react-pdf pesa. */
  async function pdfPeriodo() {
    setGenerando(true);
    try {
      const e = await leggiPeriodo();
      if (!e) return;
      const [{ pdf }, { RegistroDistintePDF }] = await Promise.all([
        import("@react-pdf/renderer"),
        import("./RegistroDistintePDF"),
      ]);
      const blob = await pdf(
        <RegistroDistintePDF
          dati={{
            azienda: effectiveCompany?.business_name || effectiveCompany?.name || t("La tua azienda"),
            companyId: companyId ?? null,
            dal: scelto.dal,
            al: scelto.al,
            periodo: ETICHETTA_PERIODO(t, scelto.chiave, scelto.etichetta),
            esportato: e,
            insoluti: insoluti.data?.righe ?? [],
          }}
        />,
      ).toBlob();
      scarica(blob, nomeFilePeriodo(scelto.dal, scelto.al, "pdf"));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Non riesco a comporre il documento."));
    } finally {
      setGenerando(false);
    }
  }

  /* Il documento di UNA distinta, aperto per la stampa: stesso componente del
     periodo, così i due fogli non si impaginano in due modi diversi. */
  async function stampaDistinta() {
    const d = dettaglio.data;
    if (!d?.trovata || !d.testa) return;
    setGenerando(true);
    try {
      const [{ pdf }, { RegistroDistintePDF }] = await Promise.all([
        import("@react-pdf/renderer"),
        import("./RegistroDistintePDF"),
      ]);
      const blob = await pdf(
        <RegistroDistintePDF
          dati={{
            azienda: effectiveCompany?.business_name || effectiveCompany?.name || t("La tua azienda"),
            companyId: companyId ?? null,
            dal: d.testa.data,
            al: d.testa.data,
            periodo: t("Distinta del {data}", { data: formatDateIt(d.testa.data) }),
            esportato: periodoDaDettaglio(d),
            insoluti: insolutiDellaDistinta(insoluti.data, d.testa.movimento_id),
          }}
        />,
      ).toBlob();
      const url = URL.createObjectURL(blob);
      /* Una scheda, non un download: da lì si stampa con un tasto, e il file
         resta disponibile se invece lo si vuole salvare. Se il browser blocca
         le finestre, il documento si scarica — meglio un file che niente. */
      const scheda = window.open(url, "_blank");
      if (!scheda) scarica(blob, nomeFilePeriodo(d.testa.data, d.testa.data, "pdf"));
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t("Non riesco a comporre il documento."));
    } finally {
      setGenerando(false);
    }
  }

  if (registro.data && registro.data.permesso === false) {
    return <p className="p-6 text-sm text-muted-foreground">{t("Le distinte le vede chi ha il permesso sui costi.")}</p>;
  }

  return (
    <Card className="rounded-2xl">
      <CardHeader className="gap-3 pb-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <CardTitle className="flex items-center gap-2 text-base">
            <ScrollText aria-hidden="true" className="h-4 w-4" />
            {t("Distinte Ri.Ba. e RID")}
          </CardTitle>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex rounded-lg border p-0.5">
              {(["distinte", "fornitori"] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  aria-pressed={vista === v}
                  onClick={() => setVista(v)}
                  className={cn(
                    "rounded-md px-2.5 py-1 text-xs transition-colors",
                    vista === v ? "bg-muted font-medium" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {v === "distinte" ? t("Per distinta") : t("Per fornitore")}
                </button>
              ))}
            </div>
            <Select value={periodo} onValueChange={setPeriodo}>
              <SelectTrigger className="h-8 w-[150px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                {periodiPronti.map((p) => <SelectItem key={p.chiave} value={p.chiave}>{ETICHETTA_PERIODO(t, p.chiave, p.etichetta)}</SelectItem>)}
              </SelectContent>
            </Select>
            <Select value={strumento} onValueChange={(v) => setStrumento(v as typeof strumento)}>
              <SelectTrigger className="h-8 w-[110px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Ri.Ba. e RID")}</SelectItem>
                <SelectItem value="riba">{t("Solo Ri.Ba.")}</SelectItem>
                <SelectItem value="rid">{t("Solo RID")}</SelectItem>
              </SelectContent>
            </Select>
            <Select value={stato} onValueChange={(v) => setStato(v as typeof stato)}>
              <SelectTrigger className="h-8 w-[130px] text-xs"><SelectValue /></SelectTrigger>
              <SelectContent>
                <SelectItem value="tutti">{t("Tutti gli stati")}</SelectItem>
                <SelectItem value="con_scarto">{t("Non quadrano")}</SelectItem>
                <SelectItem value="da_abbinare">{t("Da abbinare")}</SelectItem>
                <SelectItem value="abbinata">{t("Abbinate")}</SelectItem>
              </SelectContent>
            </Select>
            {/* Il periodo intero in un file solo: il foglio per il
                commercialista e il documento con la testata societaria da dare
                a un terzo. Prima c'era solo il CSV di UNA distinta. */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-8 gap-1.5 text-xs" disabled={generando}>
                  {generando
                    ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                    : <Download aria-hidden="true" className="h-3.5 w-3.5" />}
                  {t("Esporta")}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onClick={() => void pdfPeriodo()}>
                  <FileText aria-hidden="true" className="mr-2 h-3.5 w-3.5" />
                  {t("Documento PDF del periodo")}
                </DropdownMenuItem>
                <DropdownMenuItem onClick={() => void esportaPeriodo()}>
                  <FileSpreadsheet aria-hidden="true" className="mr-2 h-3.5 w-3.5" />
                  {t("Foglio di calcolo del periodo")}
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {totali && (
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <div>
              <p className="text-2xl font-semibold leading-none tabular-nums">{formatCurrency(totali.addebitato)}</p>
              <p className="mt-1.5 text-xs text-muted-foreground">
                {t("addebitati dalla banca in {n} distinte", { n: totali.distinte })}
                {scartoGrave(totali.scarto) && (
                  <> · <span className="tabular-nums">{t("scarto")} {formatCurrency(totali.scarto)}</span></>
                )}
              </p>
            </div>
            {vista === "distinte" && (voci.length > 0 || (insoluti.data?.totali?.quanti ?? 0) > 0) && (
              <div className="flex flex-wrap gap-1.5">
                {/* I soldi tornati indietro: una Ri.Ba. insoluta costa due volte
                    (la spesa bancaria e il credito che resta aperto) e fino a
                    oggi nessuna riga la gridava. Sta accanto alle altre
                    pastiglie perché è dello stesso genere: una cosa da
                    guardare, non una categoria di filtro. */}
                {(insoluti.data?.totali?.quanti ?? 0) > 0 && (
                  <button
                    type="button"
                    aria-pressed={mostraInsoluti}
                    onClick={() => setMostraInsoluti((v) => !v)}
                    className={cn(
                      "rounded-full px-2.5 py-1 text-xs transition-colors", PASTIGLIA.grave,
                      mostraInsoluti ? "ring-1 ring-current" : "opacity-80 hover:opacity-100",
                    )}
                  >
                    {t("{n} tornate indietro · {importo}", {
                      n: insoluti.data!.totali.quanti,
                      importo: formatCurrency(insoluti.data!.totali.importo),
                    })}
                  </button>
                )}
                {voci.map((v) => {
                  const acceso = v.chiave === "senza_rate" ? soloSenzaRate : stato === v.chiave;
                  return (
                    <button
                      key={v.chiave}
                      type="button"
                      aria-pressed={acceso}
                      onClick={() => accendiFiltro(v.chiave)}
                      className={cn(
                        "rounded-full px-2.5 py-1 text-xs transition-colors",
                        PASTIGLIA[v.tono],
                        acceso ? "ring-1 ring-current" : "opacity-80 hover:opacity-100",
                      )}
                    >
                      {t(v.testo)}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        )}
      </CardHeader>

      <CardContent className="pt-0">
        {/* Gli insoluti aperti: ogni riga dice da quale distinta è tornata, e
            ci porta. Quello del 01/12 da 8.326,50 € cita «30/11/26», cioè la
            distinta che non quadra: è la spiegazione, non una curiosità. */}
        {vista === "distinte" && mostraInsoluti && (insoluti.data?.righe?.length ?? 0) > 0 && (
          <div className="mb-3 space-y-1.5 rounded-xl border border-destructive/30 bg-destructive/5 p-3">
            <p className="text-xs font-semibold text-destructive dark:text-red-400">
              {t("Tornate indietro: {importo} di capitale", {
                importo: formatCurrency(capitaleInsoluto(insoluti.data!.righe)),
              })}
              {insoluti.data!.totali.commissioni > 0 && (
                <span className="font-normal">
                  {" · "}
                  {t("{importo} di spese bancarie", { importo: formatCurrency(insoluti.data!.totali.commissioni) })}
                </span>
              )}
            </p>
            {insoluti.data!.righe.map((r) => (
              <div key={r.movimento_id} className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
                <span className="font-medium tabular-nums">{formatDateIt(r.data)}</span>
                <span className="font-semibold tabular-nums">{formatCurrency(r.importo)}</span>
                {r.commissione && <span className="text-muted-foreground">{t("spese bancarie")}</span>}
                {r.distinta_movimento ? (
                  <button
                    type="button"
                    onClick={() => apri(r.distinta_movimento!)}
                    className="text-primary hover:underline"
                  >
                    {r.distinte_quel_giorno > 1
                      ? t("dalla distinta {strumento} del {data} (quel giorno ce n'erano {n})", {
                          strumento: nomeStrumento(r.distinta_strumento ?? "riba"),
                          data: formatDateIt(r.distinta_data),
                          n: r.distinte_quel_giorno,
                        })
                      : t("dalla distinta {strumento} del {data}", {
                          strumento: nomeStrumento(r.distinta_strumento ?? "riba"),
                          data: formatDateIt(r.distinta_data),
                        })}
                  </button>
                ) : (
                  <span className="text-muted-foreground">{t("la banca non dice da quale distinta")}</span>
                )}
              </div>
            ))}
          </div>
        )}

        {/* Quanto esce al mese: si otteneva cambiando il periodo quattro volte.
            Le righe sono già qui, il mese è un raggruppamento — nessuna
            chiamata in più, e la tabella non perde spazio. */}
        {vista === "distinte" && mesi.length > 1 && (
          /* Le barre crescono dal basso dentro un'altezza fissa, e sono strette:
             allargate a tutta riga leggevano come una barra di avanzamento, e
             41k sembrava alta quanto 163k. Il numero resta scritto sopra: a
             queste altezze l'occhio confronta, non misura. */
          <div className="mb-3 flex items-end gap-3 border-b pb-3">
            {mesi.map((m) => (
              <div key={m.mese} className="flex w-14 shrink-0 flex-col items-center gap-1">
                <span className="text-[10px] tabular-nums text-muted-foreground">
                  {importoBreve(m.importo)}
                </span>
                <div className="flex h-12 w-full items-end rounded-sm bg-muted/60">
                  <div
                    className="w-full rounded-sm bg-primary/70"
                    style={{ height: `${altezzaBarra(m, mesi)}%` }}
                    role="img"
                    aria-label={m.distinte === 1
                      ? t("{mese}: {importo} in una distinta", { mese: m.etichetta, importo: formatCurrency(m.importo) })
                      : t("{mese}: {importo} in {n} distinte", {
                          mese: m.etichetta, importo: formatCurrency(m.importo), n: m.distinte,
                        })}
                  />
                </div>
                <span className="truncate text-[10px] text-muted-foreground">{m.etichetta}</span>
              </div>
            ))}
          </div>
        )}

        {vista === "fornitori" ? (
          <DistinteFornitori
            companyId={companyId}
            dal={scelto.dal}
            al={scelto.al}
            strumento={strumento}
            /* Dal fornitore si torna nel registro, sulla sua distinta: è il
               giro che chiude la domanda del telefono. */
            onApriDistinta={(movimentoId) => { setVista("distinte"); apri(movimentoId); }}
          />
        ) : registro.isLoading ? <Skeleton className="h-40 rounded-xl" />
          : registro.isError ? (
            <p role="alert" className="py-6 text-sm text-destructive">
              {t("Non riesco a leggere le distinte.")}{" "}
              <Button variant="link" size="sm" onClick={() => void registro.refetch()}>{t("Riprova")}</Button>
            </p>
          ) : righe.length === 0 ? (
            /* «Nessuna distinta in questo periodo» era una frase in mezzo al
               bianco, senza una via d'uscita. Ora la via d'uscita è un
               bottone: togli il filtro, o allarga il periodo. */
            <div className="flex flex-col items-center gap-2 py-10 text-center">
              <SearchX aria-hidden="true" className="h-8 w-8 text-muted-foreground/50" />
              <p className="text-sm font-medium">
                {soloSenzaRate || stato !== "tutti"
                  ? t("Nessuna distinta con questo filtro.")
                  : t("Nessuna distinta ritirata in questo periodo.")}
              </p>
              <p className="max-w-sm text-xs text-muted-foreground">
                {soloSenzaRate || stato !== "tutti"
                  ? t("Le distinte ci sono, ma nessuna ha questo stato.")
                  : t("La banca non ha ritirato Ri.Ba. né RID fra {dal} e {al}.", {
                      dal: formatDateIt(scelto.dal), al: formatDateIt(scelto.al),
                    })}
              </p>
              {soloSenzaRate || stato !== "tutti" ? (
                <Button variant="outline" size="sm" className="mt-1 h-8 gap-1.5 text-xs"
                  onClick={() => { setSoloSenzaRate(false); setStato("tutti"); }}>
                  <RotateCcw aria-hidden="true" className="h-3.5 w-3.5" /> {t("Togli il filtro")}
                </Button>
              ) : periodo !== "anno" ? (
                <Button variant="outline" size="sm" className="mt-1 h-8 text-xs" onClick={() => setPeriodo("anno")}>
                  {t("Guarda tutto l'anno")}
                </Button>
              ) : null}
            </div>
          ) : (
            <>
              {/* Sul telefono la tabella porterebbe fuori schermo proprio le due
                  colonne per cui si apre questa pagina — lo scarto e lo stato —
                  e si vedrebbero solo data e importo. Quindi: una riga alta, con
                  tutto dentro. */}
              <ul className="md:hidden">
                {righe.map((r) => {
                  const tono = tonoRiga(r);
                  const pct = percentualeScarto(r);
                  return (
                    <li key={r.movimento_id}>
                      <button
                        type="button"
                        onClick={() => apri(r.movimento_id)}
                        className="flex w-full items-start justify-between gap-3 border-b py-3 text-left last:border-0"
                      >
                        <span className="min-w-0">
                          <span className="block text-sm font-medium">
                            {formatDateIt(r.data)}
                            <span className="ml-2 text-xs font-normal text-muted-foreground">{nomeStrumento(r.strumento)}</span>
                          </span>
                          <span className={cn("mt-1 inline-block rounded-full px-2 py-0.5 text-xs", PASTIGLIA[tono])}>
                            {senzaSpiegazione(r) ? t("Nessuna Ri.Ba. nostra") : t(etichettaStato(r.stato))}
                          </span>
                        </span>
                        <span className="shrink-0 text-right">
                          <span className="block font-semibold tabular-nums">{formatCurrency(r.importo_banca)}</span>
                          {/* Su una distinta senza nessuna Ri.Ba. nostra lo dice già la
                              pastiglia, e lo scarto è l'intero addebito: ripeterlo due
                              volte non aggiunge niente. */}
                          {!senzaSpiegazione(r) && (
                            <>
                              <span className="mt-0.5 block text-xs text-muted-foreground">
                                {t("nostre {importo} ({n})", { importo: formatCurrency(r.importo_nostro), n: r.riba_nostre })}
                              </span>
                              {scartoGrave(r.scarto) && (
                                <span className={cn("mt-0.5 block text-xs font-semibold tabular-nums", TONO[tono])}>
                                  {t("scarto")} {formatCurrency(Number(r.scarto))}{pct ? ` ${pct}` : ""}
                                </span>
                              )}
                            </>
                          )}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>

              <div className="hidden overflow-x-auto md:block">
              <table className="w-full whitespace-nowrap text-left text-sm [&_td]:px-3 [&_th]:px-3 [&_td]:py-2.5 [&_th]:py-2">
                <thead className="border-b text-xs font-normal text-muted-foreground">
                  <tr>
                    {/* Ordinare per importo o per scarto è il modo di trovare
                        «la più grossa» e «quella che sbaglia di più»: due
                        domande vere, che prima si risolvevano a occhio. */}
                    <Th colonna="data" ordine={ordine} onOrdina={cambiaOrdine}>{t("Ritirata il")}</Th>
                    <Th colonna="importo_banca" ordine={ordine} onOrdina={cambiaOrdine} destra>{t("Addebitato")}</Th>
                    <Th colonna="importo_nostro" ordine={ordine} onOrdina={cambiaOrdine} destra>{t("Nostre Ri.Ba.")}</Th>
                    <Th colonna="scarto" ordine={ordine} onOrdina={cambiaOrdine} destra>{t("Scarto")}</Th>
                    <th>{t("Stato")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {righe.map((r) => {
                    const tono = tonoRiga(r);
                    const pct = percentualeScarto(r);
                    return (
                      <tr
                        key={r.movimento_id}
                        onClick={() => apri(r.movimento_id)}
                        className="cursor-pointer border-b last:border-0 hover:bg-muted/50"
                      >
                        <td>
                          <span className="font-medium">{formatDateIt(r.data)}</span>
                          <span className="ml-2 text-xs text-muted-foreground">{nomeStrumento(r.strumento)}</span>
                        </td>
                        <td className="text-right font-semibold tabular-nums">{formatCurrency(r.importo_banca)}</td>
                        <td className="text-right tabular-nums">
                          {senzaSpiegazione(r)
                            ? <span className="text-muted-foreground">{t("nessuna")}</span>
                            : <>{formatCurrency(r.importo_nostro)} <span className="text-xs text-muted-foreground">({r.riba_nostre})</span></>}
                        </td>
                        <td className={cn("text-right tabular-nums", scartoGrave(r.scarto) ? cn("font-semibold", TONO[tono]) : "text-muted-foreground")}>
                          {r.scarto == null ? "—" : formatCurrency(r.scarto)}
                          {pct && <span className="ml-1 text-xs font-normal">{pct}</span>}
                        </td>
                        <td>
                          <span className={cn("rounded-full px-2 py-0.5 text-xs", PASTIGLIA[tono])}>
                            {senzaSpiegazione(r) ? t("Nessuna Ri.Ba. nostra") : t(etichettaStato(r.stato))}
                          </span>
                        </td>
                        {/* Il clic sulla riga è la comodità; questo è il modo di aprirla
                            da tastiera, che una riga con onClick da sola non dà. */}
                        <td className="w-8 text-right">
                          <button
                            type="button"
                            aria-label={t("Apri la distinta del {data}", { data: formatDateIt(r.data) })}
                            onClick={(e) => { e.stopPropagation(); apri(r.movimento_id); }}
                            className="rounded p-0.5 text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          >
                            <ChevronRight aria-hidden="true" className="h-4 w-4" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
                {righe.length > 1 && (somma ?? totali) && (
                  <tfoot className="border-t text-xs text-muted-foreground">
                    <tr>
                      <td>{somma ? t("Totale di queste righe") : t("Totale del periodo")}</td>
                      <td className="text-right font-semibold tabular-nums text-foreground">{formatCurrency((somma ?? totali!).addebitato)}</td>
                      <td className="text-right tabular-nums">{formatCurrency((somma ?? totali!).nostro)}</td>
                      <td className={cn("text-right tabular-nums", scartoGrave((somma ?? totali!).scarto) && "font-semibold")}>
                        {formatCurrency((somma ?? totali!).scarto)}
                      </td>
                      <td colSpan={2} />
                    </tr>
                  </tfoot>
                )}
              </table>
              </div>
            </>
          )}
      </CardContent>

      {/* Una finestra al centro, non un pannello che entra da destra: è la
          stessa forma del banco di lavoro, così la distinta si apre sempre
          allo stesso modo, e ci sta dentro il confronto per intero. */}
      <Dialog open={!!apertaId && !lavora} onOpenChange={(v) => !v && !lavora && apri(null)}>
        <DialogContent className="flex max-h-[92dvh] w-[96vw] max-w-4xl flex-col gap-0 overflow-hidden p-0">
          <DialogHeader className="shrink-0 space-y-2 border-b px-4 py-3 pr-10">
            <DialogTitle className="flex items-center gap-2 text-base">
              <Landmark aria-hidden="true" className="h-4 w-4" />
              {t("Distinta del {data}", { data: testa ? formatDateIt(testa.data) : "" })}
              {testa && <span className="text-xs font-normal text-muted-foreground">{nomeStrumento(testa.strumento)}</span>}
            </DialogTitle>
            <DialogDescription className="sr-only">
              {t("Gli effetti di questa distinta, i documenti e le correzioni.")}
            </DialogDescription>
            {/* Tre colonne non reggono tre importi a sei cifre su un telefono, e un
                importo troncato non è un importo: sotto i 640 px si impilano. */}
            {testa && (
              <div className="grid gap-2 text-left sm:grid-cols-3 sm:gap-3">
                {[
                  { k: "banca", e: t("Addebitato dalla banca"), v: formatCurrency(testa.importo_banca), c: "" },
                  { k: "nostro", e: t("Nelle nostre Ri.Ba."), v: formatCurrency(testa.importo_nostro), c: "" },
                  { k: "scarto", e: t("Scarto"), v: formatCurrency(Number(testa.scarto ?? 0)),
                    c: scartoGrave(testa.scarto) ? TONO[tonoRiga(testa)] : "text-muted-foreground" },
                ].map((x) => (
                  <div key={x.k} className="flex items-baseline justify-between gap-3 rounded-lg border bg-muted/30 px-3 py-1.5 sm:block sm:py-2">
                    <p className="text-[11px] text-muted-foreground">{x.e}</p>
                    <p className={cn("font-semibold tabular-nums sm:mt-0.5", x.c)}>{x.v}</p>
                  </div>
                ))}
              </div>
            )}
          </DialogHeader>

          <div className="min-h-0 flex-1 overflow-y-auto px-4 py-4">
            {dettaglio.isLoading ? <Skeleton className="h-60 rounded-xl" />
              : !dettaglio.data?.trovata ? (
                <p className="text-sm text-muted-foreground">
                  {t(dettaglio.data?.motivo ?? "Distinta non disponibile.")}
                </p>
              ) : (
                <div className="space-y-5">
                  {/* Prima di ogni cosa: da questa distinta è tornato indietro
                      qualcosa? È la causa più concreta di uno scarto, e stava
                      scritta solo nell'estratto conto. */}
                  {insolutiDellaDistinta(insoluti.data, apertaId).length > 0 && (
                    <div className="rounded-xl border border-destructive/30 bg-destructive/5 p-3">
                      <p className="text-xs font-semibold text-destructive dark:text-red-400">
                        {t("Da questa distinta sono tornate indietro Ri.Ba. per {importo}", {
                          importo: formatCurrency(capitaleInsoluto(insolutiDellaDistinta(insoluti.data, apertaId))),
                        })}
                      </p>
                      {insolutiDellaDistinta(insoluti.data, apertaId).map((r) => (
                        <p key={r.movimento_id} className="mt-1 text-xs text-muted-foreground">
                          {formatDateIt(r.data)} · {formatCurrency(r.importo)}
                          {r.commissione ? ` · ${t("spese bancarie")}` : ""}
                          {r.causale ? ` — ${r.causale}` : ""}
                        </p>
                      ))}
                      <p className="mt-1.5 text-[11px] text-muted-foreground">
                        {t("Un insoluto riapre il debito verso il fornitore: la rata non è pagata, e la spesa bancaria è un costo in più.")}
                      </p>
                    </div>
                  )}

                  {/* Il confronto, cioè le associazioni: cosa torna, cosa ha un
                      nome e cosa aspetta una persona. Il classificatore lo sa
                      dal 01/12; fino a oggi non lo chiedeva nessuno. */}
                  {apertaId && (
                    <DistintaConfronto
                      movimentoId={apertaId}
                      insoluti={insolutiAperta}
                      correzioni={dettaglio.data.correzioni}
                      onCambiato={() => { void registro.refetch(); void dettaglio.refetch(); }}
                    />
                  )}

                  {dettaglio.data.documenti.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold">{t("Documenti caricati")}</p>
                      {dettaglio.data.documenti.map((d) => (
                        <p key={d.id} className="flex items-center gap-2 text-xs text-muted-foreground">
                          <FileText aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                          <span className="truncate">{d.nome_file}</span>
                          <span className="shrink-0">· {t("{n} effetti", { n: d.effetti })}</span>
                          {d.importo_totale != null && <span className="shrink-0">· {formatCurrency(d.importo_totale)}</span>}
                          {d.via_lettura === "testo" && <span className="shrink-0">· {t("letto dal testo")}</span>}
                          {d.via_lettura === "vista" && <span className="shrink-0">· {t("letto dall'immagine")}</span>}
                        </p>
                      ))}
                    </div>
                  )}

                  {dettaglio.data.correzioni.length > 0 && (
                    <div className="space-y-1.5">
                      <p className="text-xs font-semibold">{t("Correzioni fatte")}</p>
                      {dettaglio.data.correzioni.map((k) => (
                        <div key={k.id} className="flex items-start justify-between gap-3">
                          <p className={cn("text-xs text-muted-foreground", k.disfatta_il && "line-through")}>
                            {formatDateIt(k.fatta_il)}
                            {/* Chi, non solo quando: in un'amministrazione di tre
                                persone «quando» non basta a chiedere conto di
                                una decisione. */}
                            {chiHaFatto(k) ? ` · ${chiHaFatto(k)}` : ""}
                            {" · "}{NOME_CORREZIONE(t, k.famiglia)} → {NOME_CORREZIONE(t, k.azione)}
                            {k.importo != null && ` · ${formatCurrency(k.importo)}`}
                            {k.nota ? ` — ${k.nota}` : ""}
                            {k.disfatta_il && (
                              <> · {t("disfatta il {data}", { data: formatDateIt(k.disfatta_il) })}
                                {chiHaFatto({ fatta_da_nome: k.disfatta_da_nome, fatta_da_email: k.disfatta_da_email })
                                  ? ` ${t("da")} ${chiHaFatto({ fatta_da_nome: k.disfatta_da_nome, fatta_da_email: k.disfatta_da_email })}`
                                  : ""}
                              </>
                            )}
                          </p>
                          {/* Una correzione sbagliata si disfa: le rate tornano
                              come stavano, e il database rifiuta se intanto
                              qualcuno ha pagato. */}
                          {!k.disfatta_il && (
                            <Button
                              variant="ghost" size="sm"
                              className="h-6 shrink-0 gap-1 px-2 text-[11px]"
                              disabled={disfa.isPending}
                              onClick={() => disfa.mutate(k.id)}
                            >
                              <Undo2 aria-hidden="true" className="h-3 w-3" /> {t("Disfa")}
                            </Button>
                          )}
                        </div>
                      ))}
                    </div>
                  )}

                  {dettaglio.isFetching && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground">
                      <Loader2 aria-hidden="true" className="h-3 w-3 animate-spin" /> {t("Aggiorno…")}
                    </p>
                  )}
                </div>
              )}
          </div>

          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-3">
            <p className="text-xs text-muted-foreground">
              {testa ? t("Ritirata il {data}", { data: formatDateIt(testa.data) }) : ""}
            </p>
            <div className="flex items-center gap-2">
              <Button variant="outline" size="sm" className="h-8 gap-1 text-xs" onClick={esporta}>
                <Download aria-hidden="true" className="h-3.5 w-3.5" /> {t("Esporta CSV")}
              </Button>
              {/* La stampa del pannello: lo stesso documento del periodo, con
                  questa sola distinta, aperto in una scheda — da lì il browser
                  stampa o salva. Stampare la finestra del browser darebbe il
                  pannello tagliato, con i filtri attorno. */}
              <Button variant="outline" size="sm" className="h-8 gap-1 text-xs"
                disabled={generando || !dettaglio.data?.trovata} onClick={() => void stampaDistinta()}>
                {generando
                  ? <Loader2 aria-hidden="true" className="h-3.5 w-3.5 animate-spin" />
                  : <Printer aria-hidden="true" className="h-3.5 w-3.5" />}
                {t("Stampa")}
              </Button>
              {/* Senza questo la pagina è un vicolo cieco: si legge che a un
                  addebito non corrisponde niente e non si può fare niente. */}
              {companyId && apertaId && (
                <Button size="sm" className="h-8 gap-1 text-xs" onClick={() => setLavora(apertaId)}>
                  <Wrench aria-hidden="true" className="h-3.5 w-3.5" /> {t("Lavora questa distinta")}
                </Button>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {companyId && lavora && (
        <DistintaRibaDialog
          companyId={companyId}
          movimentoId={lavora}
          /* Chiuso il banco di lavoro si torna alla distinta da cui si è partiti,
             coi numeri rifatti: `apertaId` non è mai stato spento, e nemmeno
             l'indirizzo. */
          onClose={() => { setLavora(null); void registro.refetch(); void dettaglio.refetch(); }}
        />
      )}
    </Card>
  );
}
