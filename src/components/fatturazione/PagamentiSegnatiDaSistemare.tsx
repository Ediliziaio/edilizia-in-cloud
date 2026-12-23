/**
 * «Segnate pagate, ma i soldi non risultano usciti» (26/11/2026).
 *
 * Una fattura può risultare pagata mentre il calcolo del residuo dice che quei soldi si
 * devono ancora: succede quando le bandierine vengono accese senza passare da
 * `registra_pagamento_costo`, che è quello che scrive il pagamento in prima nota. Finché
 * la riga sta in quello stato il pagamento vero, quando arriva in banca, non ha più niente
 * a cui attaccarsi. Dal 30/11/2026 l'elenco comprende anche le fatture dove la data sta solo
 * sulla fattura (riga senza rata: si passa come `p_costi`).
 *
 * 11/12/2026, rifatto per lavorarci sopra con 500 righe:
 *  - si parte senza niente spuntato: ogni comando agisce solo su ciò che si sceglie, e il
 *    pulsante dice quante fatture e quanti euro;
 *  - le righe stanno raggruppate per fornitore (sottototale, spunta di gruppo) oppure in
 *    elenco ordinabile; filtri per ricerca, anno, «la banca ha un movimento che combacia» e
 *    «chi l'ha segnata» (un import senza utente è il sospetto principale);
 *  - tre comandi: «Abbina alla banca» (il movimento diventa la prova, la fattura resta
 *    pagata: `prova_ricevuta`), «Segna pagate…» (riapre e registra con data, metodo e conto)
 *    e «Riapri» (toglie la dichiarazione, mai un movimento);
 *  - con i filtri accesi i comandi toccano solo le righe mostrate; si passano sempre gli id.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { AlertTriangle, ArrowDown, ArrowUp, Banknote, ChevronDown, ChevronRight, Download, Landmark, Loader2, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import {
  Dialog, DialogBody, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { eseguiInBlocco } from "@/lib/fatturazione/azioniInBlocco";
import { abbinaMovimento, CHIAVI_DA_RINFRESCARE, chiamataRpc as chiamata, riapriPagamenti } from "@/lib/fatturazione/pagamentiSegnatiAzioni";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { exportToCSV } from "@/lib/csvExport";
import {
  FILTRI_VUOTI, anniDisponibili, arricchisci, contaPerBanca, contaPerMetodo, contaPerOrigine, filtra,
  filtriAttivi, intervalloChiavi, leggiVista, ordinaRighe, raggruppaPerFornitore, righeAbbinabili, sommaResiduo, suggerisci,
  type ChiaveOrdine, type DettaglioFattura, type Filtri, type MovimentoCandidato, type RigaArricchita, type RigaDaSistemare,
} from "@/lib/fatturazione/pagamentiSegnatiLogica";
import { PagamentiSegnatiMovimenti } from "@/components/fatturazione/PagamentiSegnatiMovimenti";
import { PagamentiSegnatiRegistra, type EsitoRegistrazione } from "@/components/fatturazione/PagamentiSegnatiRegistra";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export type { RigaDaSistemare } from "@/lib/fatturazione/pagamentiSegnatiLogica";

const PAGINA = 100;

function Chip({ attivo, onClick, children }: { attivo: boolean; onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      aria-pressed={attivo}
      onClick={onClick}
      className={cn(
        "shrink-0 rounded-full border px-2.5 py-0.5 text-[11px] transition-colors",
        attivo ? "border-primary bg-primary/10 font-medium text-primary" : "border-border text-muted-foreground hover:bg-muted",
      )}
    >
      {children}
    </button>
  );
}

export function PagamentiSegnatiDaSistemare({ companyId }: { companyId?: string }) {
  const t = useT();
  const qc = useQueryClient();
  const [aperto, setAperto] = useState(false);
  const chiaveVista = `pagamenti-segnati-vista:${companyId ?? ""}`;
  const vista = useMemo(() => {
    try { return leggiVista(localStorage.getItem(chiaveVista)); } catch { return null; }
  }, [chiaveVista]);
  const [filtri, setFiltri] = useState<Filtri>(vista ? { ...FILTRI_VUOTI, ...vista.filtri } : FILTRI_VUOTI);
  const [scelte, setScelte] = useState<Set<string>>(new Set());
  const [raggruppa, setRaggruppa] = useState(vista?.raggruppa ?? true);
  const [ordine, setOrdine] = useState<{ chiave: ChiaveOrdine; verso: 1 | -1 }>(vista?.ordine ?? { chiave: "residuo", verso: -1 });
  const [aperti, setAperti] = useState<Set<string>>(new Set());
  const [limite, setLimite] = useState(PAGINA);
  const [registra, setRegistra] = useState(false);
  const ultimaSpunta = useRef<string | null>(null);
  const [conferma, setConferma] = useState(false);
  const [scegliMovimento, setScegliMovimento] = useState<RigaArricchita | null>(null);
  const [esito, setEsito] = useState<{ titolo: string; fallite: { numero: string; motivo: string }[] } | null>(null);

  const elenco = useQuery({
    queryKey: ["pagamenti-segnati-da-sistemare", companyId],
    enabled: !!companyId,
    staleTime: 60_000,
    queryFn: async ({ signal }) =>
      ((await chiamata("pagamenti_segnati_da_sistemare", { p_company: companyId }, signal)) ??
        []) as RigaDaSistemare[],
  });
  // I movimenti candidati sono un di più: se la chiamata fallisce, l'elenco funziona lo stesso.
  const candidati = useQuery({
    queryKey: ["pagamenti-segnati-candidati", companyId],
    enabled: !!companyId && (elenco.data?.length ?? 0) > 0,
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) =>
      ((await chiamata("pagamenti_segnati_movimenti_candidati", { p_company: companyId }, signal)) ??
        []) as MovimentoCandidato[],
  });

  const dettagli = useQuery({
    queryKey: ["pagamenti-segnati-dettagli", companyId],
    enabled: !!companyId && (elenco.data?.length ?? 0) > 0,
    staleTime: 60_000,
    retry: false,
    queryFn: async ({ signal }) =>
      ((await chiamata("pagamenti_segnati_dettagli", { p_company: companyId }, signal)) ?? []) as DettaglioFattura[],
  });

  const righe = useMemo(
    () => arricchisci(elenco.data ?? [], candidati.data ?? [], dettagli.data ?? []),
    [elenco.data, candidati.data, dettagli.data],
  );
  const mostrate = useMemo(() => filtra(righe, filtri), [righe, filtri]);
  const gruppi = useMemo(
    () => (raggruppa ? raggruppaPerFornitore(mostrate, ordine.chiave, ordine.verso) : []),
    [raggruppa, mostrate, ordine],
  );
  const piatte = useMemo(
    () => (raggruppa ? [] : ordinaRighe(mostrate, ordine.chiave, ordine.verso)),
    [raggruppa, mostrate, ordine],
  );

  // Vista ricordata per azienda: filtri, vista, ordine (non la ricerca né la scelta delle righe).
  useEffect(() => {
    if (!companyId) return;
    const { cerca: _cerca, ...f } = filtri;
    try { localStorage.setItem(chiaveVista, JSON.stringify({ raggruppa, ordine, filtri: f })); } catch { /* spazio finito: pazienza */ }
  }, [companyId, chiaveVista, filtri, raggruppa, ordine]);

  const aggiorna = () => {
    refreshFinancialQueries(qc);
    for (const k of CHIAVI_DA_RINFRESCARE) {
      void qc.invalidateQueries({ queryKey: [k] });
    }
  };
  const chiudi = () => {
    setAperto(false); setScelte(new Set()); setEsito(null); setLimite(PAGINA);
    setFiltri((f) => ({ ...f, cerca: "" }));
  };

  const riapri = useMutation({
    mutationFn: async (rr: RigaDaSistemare[]) => riapriPagamenti(companyId!, rr),
    onSuccess: (quanti) => {
      toast.success(
        quanti === 1
          ? t("Un pagamento riaperto: è tornato fra quelli da pagare")
          : t("{n} pagamenti riaperti: sono tornati fra quelli da pagare", { n: quanti }),
      );
      aggiorna();
      setScelte(new Set());
      setEsito(null);
    },
    onError: (e: Error) => toast.error(t("Non sono riuscito a riaprirli"), { description: e.message }),
  });

  // «Applica i suggerimenti»: abbina dove la banca ha un movimento sicuro, riapre le RiBa/RID senza
  // movimento (le chiude la distinta). Il resto non si tocca: lo decide una persona.
  const applica = useMutation({
    mutationFn: async (s: ReturnType<typeof suggerisci>) => {
      const e = await eseguiInBlocco(
        s.abbina.map((r) => ({ fatturaId: r.fattura_id!, numero: r.numero_fattura ?? "—", movimento: r.movimento! })),
        async (x) => { await abbinaMovimento(x.fatturaId, x.movimento); },
      );
      const riaperte = s.riapri.length > 0 ? await riapriPagamenti(companyId!, s.riapri) : 0;
      return { e, riaperte };
    },
    onSuccess: ({ e, riaperte }) => {
      aggiorna();
      setScelte(new Set());
      setConferma(false);
      toast.success(t("{a} abbinate alla banca, {r} riaperte", { a: e.riuscite.length, r: riaperte }));
      setEsito(e.fallite.length > 0
        ? { titolo: t("{n} non abbinate: restano nell'elenco.", { n: e.fallite.length }),
            fallite: e.fallite.map((f) => ({ numero: f.riga.numero, motivo: f.motivo })) }
        : null);
    },
    onError: (e: Error) => { aggiorna(); setScelte(new Set()); setConferma(false); toast.error(t("Non sono riuscito ad applicare i suggerimenti"), { description: e.message }); },
  });

  const abbina = useMutation({
    mutationFn: async (aa: { fatturaId: string; numero: string; movimento: MovimentoCandidato }[]) =>
      eseguiInBlocco(aa, async (x) => { await abbinaMovimento(x.fatturaId, x.movimento); }),
    onSuccess: (e) => {
      aggiorna();
      setScelte(new Set());
      setScegliMovimento(null);
      if (e.riuscite.length > 0) {
        toast.success(
          e.riuscite.length === 1
            ? t("Una fattura abbinata al movimento della banca")
            : t("{n} fatture abbinate al movimento della banca", { n: e.riuscite.length }),
        );
      }
      setEsito(e.fallite.length > 0
        ? { titolo: t("{n} non abbinate: restano nell'elenco.", { n: e.fallite.length }),
            fallite: e.fallite.map((f) => ({ numero: f.riga.numero, motivo: f.motivo })) }
        : null);
    },
    onError: (e: Error) => toast.error(t("Non sono riuscito ad abbinarle"), { description: e.message }),
  });

  if (companyId && elenco.isError) return (
    <div role="alert" className="flex items-center gap-2 text-sm text-destructive">
      {t("Impossibile caricare i pagamenti")}
      <Button variant="outline" disabled={elenco.isFetching} onClick={() => void elenco.refetch()}>{t("Riprova")}</Button>
    </div>
  );
  if (!companyId || elenco.isLoading || righe.length === 0) return null;


  const totale = sommaResiduo(righe);
  // Le righe sono rate o fatture: una fattura a due rate conta una volta sola nel titolo.
  const fatture = new Set(righe.map((r) => r.fattura_id ?? `costo:${r.costo_id}`)).size;
  const perBanca = contaPerBanca(righe);
  const perOrigine = contaPerOrigine(righe);
  const perMetodo = contaPerMetodo(righe);
  const anni = anniDisponibili(righe);

  const scelta = (r: RigaArricchita) => scelte.has(r.chiave);
  const azione = mostrate.filter(scelta);
  const documenti = new Set(azione.map(r => r.fattura_id ?? r.chiave));
  const incluse = new Set(azione.map(r => r.chiave));
  // Se il costo è pagato, il trigger di riapertura opera su tutte le sue rate.
  const costiInteri = new Set(azione.filter(r => r.costo_pagato).map(r => r.costo_id));
  const costoIncompleto = righe.some(r => costiInteri.has(r.costo_id) && !scelta(r));
  const altreRate = mostrate.filter(r => !scelta(r) &&
    (costiInteri.has(r.costo_id) || (r.fattura_id && documenti.has(r.fattura_id))));
  // Il saldo riguarda l'intero documento, anche se una delle sue rate è nascosta dai filtri.
  const incompleta = righe.some(r => r.fattura_id && documenti.has(r.fattura_id) && !incluse.has(r.chiave));
  const nascoste = scelte.size - azione.length;
  const abbinabili = righeAbbinabili(azione);
  const abbinabiliTutte = righeAbbinabili(righe);
  // Scorciatoia dal banner: l'elenco si apre già sulle fatture con un movimento sicuro, tutte spuntate.
  const apriSullaBanca = () => {
    setFiltri({ ...FILTRI_VUOTI, banca: "unico" });
    setRaggruppa(false);
    setScelte(new Set(abbinabiliTutte.map((r) => r.chiave)));
    setLimite(PAGINA);
    setAperto(true);
  };
  const sugg = suggerisci(righe);
  const nSugg = sugg.abbina.length + sugg.riapri.length;
  const occupato = riapri.isPending || abbina.isPending || applica.isPending;

  const imposta = (rr: RigaArricchita[], si: boolean) =>
    setScelte((prima) => {
      const dopo = new Set(prima);
      for (const r of rr) { if (si) dopo.add(r.chiave); else dopo.delete(r.chiave); }
      return dopo;
    });
  const tocca = (k: ChiaveOrdine) =>
    setOrdine((o) => (o.chiave === k ? { chiave: k, verso: (o.verso * -1) as 1 | -1 } : { chiave: k, verso: k === "residuo" ? -1 : 1 }));
  const filtro = (p: Partial<Filtri>) => { setFiltri((f) => ({ ...f, ...p })); setLimite(PAGINA); };

  const testa = (k: ChiaveOrdine, nome: string, className?: string) => (
    <th key={k} className={cn("px-2 py-1.5 font-medium", className)} aria-sort={ordine.chiave === k ? (ordine.verso === 1 ? "ascending" : "descending") : "none"}>
      <button type="button" className="inline-flex items-center gap-0.5 hover:text-foreground" onClick={() => tocca(k)}>
        {nome}
        {ordine.chiave === k && (ordine.verso === 1 ? <ArrowUp className="h-3 w-3" aria-hidden="true" /> : <ArrowDown className="h-3 w-3" aria-hidden="true" />)}
      </button>
    </th>
  );

  const visibiliPiatte = piatte.slice(0, limite);
  const visibiliGruppi = gruppi.slice(0, limite);
  const pagina = raggruppa ? visibiliGruppi.flatMap(g => g.righe) : visibiliPiatte;
  const rigaFattura = (r: RigaArricchita, conFornitore: boolean) => {
    const numero = r.numero_fattura ?? "—";
    return (
      <tr key={r.chiave} className={cn("border-t border-border/60 hover:bg-muted/40", scelta(r) && "bg-primary/5")}>
        <td className="px-3 py-1">
          <Checkbox aria-label={t("Seleziona {numero}", { numero })} checked={scelta(r)}
            onClick={(e) => {
              // Maiusc+clic: spunta (o toglie) tutte le righe fra l'ultima toccata e questa, come in una casella di posta.
              const prima = ultimaSpunta.current;
              ultimaSpunta.current = r.chiave;
              if (!e.shiftKey || !prima) return;
              e.preventDefault();
              const ordineVisibile = (raggruppa ? visibiliGruppi.flatMap((g) => (aperti.has(g.chiave) ? g.righe : [])) : visibiliPiatte).map((x) => x.chiave);
              const fra = new Set(intervalloChiavi(ordineVisibile, prima, r.chiave));
              imposta(mostrate.filter((x) => fra.has(x.chiave)), !scelta(r));
            }}
            onCheckedChange={(v) => imposta([r], v === true)} />
        </td>
        <td className={cn("whitespace-nowrap px-2 py-1", !conFornitore && "pl-8")}>
          {r.fattura_id ? (
            <Link
              to={`/azienda/documenti/fatture-ricevute?fattura=${r.fattura_id}`}
              className="inline-block max-w-[7rem] truncate align-bottom font-medium text-primary hover:underline sm:max-w-none"
              title={t("Apri la fattura")}
            >
              {numero}
            </Link>
          ) : numero}
          {r.rata_numero && r.rata_numero > 1 ? (
            <span className="ml-1 text-muted-foreground">· {t("Rata {n}", { n: r.rata_numero })}</span>
          ) : null}
          {r.banca === "unico" && r.movimento && (
            <span className="mt-0.5 flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400" title={r.movimento.descrizione ?? undefined}>
              <Landmark className="h-3 w-3 shrink-0" aria-hidden="true" />
              {t("Banca: {data} · {importo}", { data: formatDateIt(r.movimento.data), importo: formatCurrency(r.movimento.importo) })}
            </span>
          )}
          {r.banca === "piu" && (
            <button type="button" className="mt-0.5 flex items-center gap-1 text-[10px] text-amber-700 hover:underline dark:text-amber-400" onClick={() => setScegliMovimento(r)}>
              <Landmark className="h-3 w-3 shrink-0" aria-hidden="true" />
              {t("{n} movimenti possibili: scegli quale", { n: r.movimenti.length })}
            </button>
          )}
        </td>
        {conFornitore && (
          <td className="max-w-[18rem] truncate px-2 py-1 max-sm:max-w-[7rem]" title={r.fornitore ?? undefined}>{r.fornitore ?? "—"}</td>
        )}
        <td className="whitespace-nowrap px-2 py-1 max-sm:hidden">{formatDateIt(r.scadenza)}</td>
        <td className="whitespace-nowrap px-3 py-1 text-right">{formatCurrency(Number(r.residuo || 0))}</td>
      </tr>
    );
  };

  const esporta = () => {
    const colonneCsv = [
      { key: "fattura", label: t("Fattura") }, { key: "fornitore", label: t("Fornitore") },
      { key: "scadenza", label: t("Scadenza") }, { key: "residuo", label: t("Residuo") },
      { key: "pagata_il", label: t("Data scritta sulla fattura") }, { key: "metodo", label: t("Metodo") },
      { key: "banca", label: t("Movimento in banca") }, { key: "origine", label: t("Segnata da") },
    ];
    const rr = mostrate.map((r) => ({
      fattura: r.numero_fattura ?? "", fornitore: r.fornitore ?? "", scadenza: r.scadenza ?? "",
      residuo: String(Number(r.residuo || 0).toFixed(2)).replace(".", ","), pagata_il: r.pagata_il ?? "", metodo: r.metodo ?? "",
      banca: r.banca === "unico" ? `${r.movimento?.data ?? ""} ${r.movimento?.importo ?? ""}`.trim() : r.banca === "piu" ? t("Più movimenti") : t("Nessuno"),
      origine: r.da_persona === false ? t("Import senza utente") : r.da_persona ? t("Una persona") : "",
    }));
    exportToCSV(rr, colonneCsv, `pagamenti-da-sistemare-${new Date().toLocaleDateString("en-CA")}.csv`);
  };

  const colonne = raggruppa ? 4 : 5;
  const restanti = raggruppa ? gruppi.length - visibiliGruppi.length : piatte.length - visibiliPiatte.length;

  return (
    <div role="status" className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-800 dark:bg-amber-950/30 max-sm:px-2.5 max-sm:py-1.5">
      {/* Da telefono una riga sola con la freccia: la spiegazione è al computer e nella finestra. */}
      <div className="flex flex-wrap items-start gap-2 max-sm:items-center">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700 dark:text-amber-400" aria-hidden="true" />
        <div className="min-w-0 flex-1">
          <p className="font-medium text-amber-900 dark:text-amber-200 max-sm:text-xs max-sm:leading-snug">
            {fatture === 1
              ? t("Una fattura risulta pagata, ma il pagamento non è registrato")
              : t("{n} fatture risultano pagate, ma il pagamento non è registrato", { n: fatture })}
            {" · "}
            {formatCurrency(totale)}
          </p>
          <p className="mt-0.5 text-xs text-amber-900/80 dark:text-amber-200/80 max-sm:hidden">
            {abbinabiliTutte.length > 0
              ? t("Per {n} la banca ha già un movimento che combacia: si abbinano in un clic. Le altre vanno segnate pagate con il conto giusto, oppure riaperte.", { n: abbinabiliTutte.length })
              : t("Finché restano così non si possono riconciliare con il movimento della banca. Apri l'elenco: scegli quelle da sistemare, non parte niente da solo.")}
          </p>
        </div>
        {abbinabiliTutte.length > 0 && (
          <Button size="sm" className="shrink-0" onClick={apriSullaBanca}>
            <Landmark className="mr-1.5 h-4 w-4" aria-hidden="true" />
            {t("Abbina {n} alla banca", { n: abbinabiliTutte.length })}
          </Button>
        )}
        <Button size="sm" variant="outline" className="shrink-0 max-sm:h-10 max-sm:w-10 max-sm:px-0" onClick={() => setAperto(true)}>
          <span className="max-sm:sr-only">{t("Mostra l'elenco")} {t("({n})", { n: righe.length })}</span>
          <ChevronRight className="h-4 w-4 sm:hidden" aria-hidden="true" />
        </Button>
      </div>

      <Dialog open={aperto} onOpenChange={(o) => { if (!o) chiudi(); else setAperto(true); }}>
        <DialogContent className="flex max-h-[90vh] max-w-5xl flex-col gap-0 p-0">
          <DialogHeader className="px-4 pb-2 pt-4">
            <DialogTitle>
              {t("Risultano pagate, ma il pagamento non è registrato")}
              {" · "}
              {formatCurrency(totale)}
            </DialogTitle>
            <DialogDescription asChild>
              <div className="space-y-1 text-left text-xs max-sm:text-[11px] max-sm:leading-snug">
                <p>
                  {t("Niente è spuntato: scegli le fatture, poi un comando. «Abbina alla banca» usa il movimento trovato come prova e la fattura resta pagata. «Segna pagate» la registra davvero, con data, metodo e conto. «Riapri» toglie solo la dichiarazione senza prova e la riporta fra quelle da pagare.")}
                </p>
                <p>
                  {t("Non si cancella niente: le fatture restano dove sono. Le utenze e gli addebiti automatici sono spesso pagati sul serio: conviene abbinarli al movimento della banca.")}
                </p>
              </div>
            </DialogDescription>
          </DialogHeader>

          {nSugg > 0 && (
            <div className="flex flex-wrap items-center gap-2 border-t bg-emerald-50 px-4 py-2 text-xs dark:bg-emerald-950/20 max-sm:px-2">
              <span className="min-w-0 flex-1">
                {t("Suggerimento: {a} da abbinare alla banca, {r} RiBa/RID da riaprire (le chiude la distinta). {x} le decidi tu.", { a: sugg.abbina.length, r: sugg.riapri.length, x: righe.length - nSugg })}
              </span>
              <Button size="sm" disabled={occupato} onClick={() => setConferma(true)}>
                {applica.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
                {t("Applica i suggerimenti ({n})", { n: nSugg })}
              </Button>
            </div>
          )}

          <div className="space-y-2 border-y bg-muted/30 px-4 py-2 max-sm:px-2">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[12rem] flex-1">
                <Search className="pointer-events-none absolute left-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
                <Input
                  value={filtri.cerca}
                  onChange={(e) => filtro({ cerca: e.target.value })}
                  placeholder={t("Cerca fornitore o numero")}
                  aria-label={t("Cerca fornitore o numero")}
                  className="h-8 pl-7 text-xs"
                />
              </div>
              <Button size="sm" variant="ghost" className="h-8 max-sm:px-2 max-sm:text-xs" onClick={() => imposta(pagina, true)} disabled={mostrate.length === 0}>
                {t("Seleziona tutte le {n} mostrate", { n: pagina.length })}
              </Button>
              {filtriAttivi(filtri) && (
                <Button size="sm" variant="ghost" className="h-8 max-sm:px-2 max-sm:text-xs" onClick={() => filtro(FILTRI_VUOTI)}>
                  {t("Togli i filtri")}
                </Button>
              )}
              <Button size="sm" variant="ghost" className="h-8 max-sm:px-2 max-sm:text-xs" onClick={() => setScelte(new Set())} disabled={scelte.size === 0}>
                {t("Nessuna")}
              </Button>
              <Button size="sm" variant="ghost" className="h-8 max-sm:px-2" onClick={esporta} disabled={mostrate.length === 0} aria-label={t("Esporta CSV")} title={t("Esporta CSV")}>
                <Download className="h-3.5 w-3.5" aria-hidden="true" />
              </Button>
              <Button size="sm" variant="outline" className="h-8 max-sm:px-2 max-sm:text-xs" aria-pressed={raggruppa} onClick={() => { setRaggruppa((v) => !v); setLimite(PAGINA); }}>
                {raggruppa ? t("Vista: per fornitore") : t("Vista: elenco")}
              </Button>
            </div>
            <div className="flex gap-1.5 overflow-x-auto pb-0.5">
              <Chip attivo={filtri.banca === "tutte"} onClick={() => filtro({ banca: "tutte" })}>{t("Tutte")}</Chip>
              <Chip attivo={filtri.banca === "unico"} onClick={() => filtro({ banca: "unico" })}>{t("Con movimento in banca ({n})", { n: perBanca.unico })}</Chip>
              <Chip attivo={filtri.banca === "piu"} onClick={() => filtro({ banca: "piu" })}>{t("Più movimenti ({n})", { n: perBanca.piu })}</Chip>
              <Chip attivo={filtri.banca === "nessuno"} onClick={() => filtro({ banca: "nessuno" })}>{t("Senza movimento ({n})", { n: perBanca.nessuno })}</Chip>
              <span className="mx-1 w-px shrink-0 bg-border" aria-hidden="true" />
              <Chip attivo={filtri.origine === "import"} onClick={() => filtro({ origine: filtri.origine === "import" ? "tutte" : "import" })}>{t("Da un import, senza utente ({n})", { n: perOrigine.import })}</Chip>
              <Chip attivo={filtri.origine === "persona"} onClick={() => filtro({ origine: filtri.origine === "persona" ? "tutte" : "persona" })}>{t("Segnate da una persona ({n})", { n: perOrigine.persona })}</Chip>
              {perMetodo.length > 1 && (
                <>
                  <span className="mx-1 w-px shrink-0 bg-border" aria-hidden="true" />
                  {perMetodo.map(([m, n]) => (
                    <Chip key={m} attivo={filtri.metodo === m} onClick={() => filtro({ metodo: filtri.metodo === m ? "" : m })}>{t("Metodo {metodo} ({n})", { metodo: m.toUpperCase(), n })}</Chip>
                  ))}
                </>
              )}
              {anni.length > 1 && (
                <>
                  <span className="mx-1 w-px shrink-0 bg-border" aria-hidden="true" />
                  {anni.map((a) => (
                    <Chip key={a} attivo={filtri.anno === a} onClick={() => filtro({ anno: filtri.anno === a ? "" : a })}>{t("Scadenza {anno}", { anno: a })}</Chip>
                  ))}
                </>
              )}
            </div>
            {raggruppa && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-muted-foreground">
                <span>{t("Ordina i fornitori per")}</span>
                {([["residuo", "Importo"], ["fornitore", "Nome"], ["scadenza", "Scadenza"]] as const).map(([k, nome]) => (
                  <Chip key={k} attivo={ordine.chiave === k} onClick={() => tocca(k)}>
                    {t(nome)}{ordine.chiave === k ? (ordine.verso === 1 ? " ↑" : " ↓") : ""}
                  </Chip>
                ))}
                <Button size="sm" variant="ghost" className="ml-auto h-6 px-2 text-[11px]"
                  onClick={() => setAperti(aperti.size > 0 ? new Set() : new Set(gruppi.map((g) => g.chiave)))}>
                  {aperti.size > 0 ? t("Chiudi tutti") : t("Apri tutti")}
                </Button>
              </div>
            )}
          </div>

          <DialogBody className="min-h-0 flex-1 overflow-auto p-0">
            <table className="w-full text-xs tabular-nums">
              <thead className="sticky top-0 z-10 bg-muted/90 text-left text-[11px] text-muted-foreground backdrop-blur">
                <tr>
                  <th className="w-8 px-3 py-1.5" />
                  {raggruppa ? (
                    <>
                      <th className="px-2 py-1.5 font-medium">{t("Fattura")}</th>
                      <th className="px-2 py-1.5 font-medium max-sm:hidden">{t("Scadenza")}</th>
                      <th className="px-3 py-1.5 text-right font-medium">{t("Residuo")}</th>
                    </>
                  ) : (
                    <>
                      {testa("fattura", t("Fattura"))}
                      {testa("fornitore", t("Fornitore"))}
                      {testa("scadenza", t("Scadenza"), "max-sm:hidden")}
                      {testa("residuo", t("Residuo"), "text-right")}
                    </>
                  )}
                </tr>
              </thead>
              <tbody>
                {raggruppa
                  ? visibiliGruppi.flatMap((g) => {
                      const dentro = g.righe.filter(scelta).length;
                      const aperta = aperti.has(g.chiave);
                      const intestazione = (
                        <tr key={`g:${g.chiave}`} className="border-t border-border bg-muted/40">
                          <td className="px-3 py-1.5">
                            <Checkbox
                              aria-label={t("Seleziona tutte le fatture di {fornitore}", { fornitore: g.fornitore ?? "—" })}
                              checked={dentro === 0 ? false : dentro === g.righe.length ? true : "indeterminate"}
                              onCheckedChange={(v) => imposta(g.righe, v === true)}
                            />
                          </td>
                          <td colSpan={colonne - 2} className="px-2 py-1.5">
                            <button
                              type="button"
                              aria-expanded={aperta}
                              className="flex w-full items-center gap-1 text-left font-medium"
                              onClick={() => setAperti((p) => { const d = new Set(p); if (d.has(g.chiave)) d.delete(g.chiave); else d.add(g.chiave); return d; })}
                            >
                              {aperta ? <ChevronDown className="h-3.5 w-3.5 shrink-0" aria-hidden="true" /> : <ChevronRight className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />}
                              <span className="truncate">{g.fornitore ?? "—"}</span>
                              <span className="ml-1 shrink-0 font-normal text-muted-foreground">
                                {g.righe.length === 1 ? t("1 fattura") : t("{n} fatture", { n: g.righe.length })}
                                {g.conBanca > 0 ? ` · ${t("{n} con movimento", { n: g.conBanca })}` : ""}
                              </span>
                            </button>
                          </td>
                          <td className="whitespace-nowrap px-3 py-1.5 text-right font-medium">{formatCurrency(g.totale)}</td>
                        </tr>
                      );
                      return aperta ? [intestazione, ...g.righe.map((r) => rigaFattura(r, false))] : [intestazione];
                    })
                  : visibiliPiatte.map((r) => rigaFattura(r, true))}
                {mostrate.length === 0 && (
                  <tr><td colSpan={5} className="p-4 text-center text-muted-foreground">{t("Nessuna fattura con questi filtri")}</td></tr>
                )}
              </tbody>
            </table>
            {restanti > 0 && (
              <div className="p-2 text-center">
                <Button size="sm" variant="ghost" onClick={() => setLimite((l) => l + PAGINA)}>
                  {t("Mostra altre {n}", { n: Math.min(PAGINA, restanti) })}
                </Button>
              </div>
            )}
          </DialogBody>

          {esito && (
            <div role="alert" className="border-t bg-destructive/5 px-4 py-2 text-xs">
              <p className="font-medium text-destructive">{esito.titolo}</p>
              <ul className="mt-1 max-h-24 space-y-0.5 overflow-y-auto text-muted-foreground">
                {esito.fallite.map((f, i) => <li key={`${f.numero}:${i}`}>{f.numero}: {f.motivo}</li>)}
              </ul>
            </div>
          )}

          <DialogFooter className="flex-row flex-wrap items-center gap-2 border-t px-4 py-2.5 max-sm:px-2">
            <span className="mr-auto text-xs text-muted-foreground tabular-nums">
              {t("{n} scelte su {tot} · {importo}", { n: azione.length, tot: mostrate.length, importo: formatCurrency(sommaResiduo(azione)) })}
              {nascoste > 0 ? ` · ${t("{n} scelte sono nascoste dai filtri e non si toccano", { n: nascoste })}` : ""}
            </span>
            {altreRate.length > 0 && (
              <Button size="sm" variant="outline" disabled={occupato} onClick={() => imposta(altreRate, true)}>
                {t("Aggiungi le altre rate")} ({altreRate.length} · {formatCurrency(sommaResiduo(altreRate))})
              </Button>
            )}
            {(incompleta || costoIncompleto) && !altreRate.length && <span role="status">{t("Togli i filtri per includere tutte le rate")}</span>}
            <Button variant="ghost" size="sm" className="max-sm:hidden" onClick={chiudi}>{t("Chiudi")}</Button>
            <Button size="sm" variant="outline" className="max-sm:flex-1" disabled={occupato || incompleta || abbinabili.length === 0} onClick={() => abbina.mutate(abbinabili.map((r) => ({ fatturaId: r.fattura_id!, numero: r.numero_fattura ?? "—", movimento: r.movimento! })))}>
              {abbina.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Landmark className="mr-1.5 h-4 w-4" />}
              {t("Abbina alla banca ({n})", { n: abbinabili.length })}
            </Button>
            <Button size="sm" variant="outline" className="max-sm:flex-1" disabled={occupato || costoIncompleto || incompleta || azione.every((r) => !r.fattura_id)} onClick={() => setRegistra(true)}>
              <Banknote className="mr-1.5 h-4 w-4" />
              {t("Segna pagate…")}
            </Button>
            <Button size="sm" className="max-sm:w-full" disabled={occupato || costoIncompleto || azione.length === 0} onClick={() => riapri.mutate(azione)}>
              {riapri.isPending ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
              {documenti.size === 1
                ? t("Riapri una fattura · {importo}", { importo: formatCurrency(sommaResiduo(azione)) })
                : t("Riapri {n} fatture · {importo}", { n: documenti.size, importo: formatCurrency(sommaResiduo(azione)) })}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={conferma} onOpenChange={setConferma}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Applicare i suggerimenti?")}</AlertDialogTitle>
            <AlertDialogDescription>
              {t("Abbino {a} fatture al movimento della banca (restano pagate) e riapro {r} RiBa/RID senza movimento. Non si cancella niente. Le altre {x} non si toccano.", { a: sugg.abbina.length, r: sugg.riapri.length, x: righe.length - nSugg })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Annulla")}</AlertDialogCancel>
            <AlertDialogAction disabled={applica.isPending} onClick={(e) => { e.preventDefault(); applica.mutate(sugg); }}>
              {t("Applica")}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {scegliMovimento && (
        <PagamentiSegnatiMovimenti
          riga={scegliMovimento}
          occupato={abbina.isPending}
          onClose={() => setScegliMovimento(null)}
          onScegli={(m) => abbina.mutate([{ fatturaId: scegliMovimento.fattura_id!, numero: scegliMovimento.numero_fattura ?? "—", movimento: m }])}
        />
      )}

      {registra && (
        <PagamentiSegnatiRegistra
          companyId={companyId}
          righe={azione}
          onClose={() => setRegistra(false)}
          onFatto={(e: EsitoRegistrazione) => {
            setRegistra(false);
            aggiorna();
            setScelte(new Set());
            if (e.fallite.length) toast.error(t("{n} pagamenti da verificare", { n: e.fallite.length }));
            if (e.registrate > 0) {
              toast.success(e.registrate === 1 ? t("Una fattura registrata come pagata") : t("{n} fatture registrate come pagate", { n: e.registrate }));
            }
            setEsito(e.fallite.length > 0
              ? { titolo: t("{n} pagamenti da verificare", { n: e.fallite.length }), fallite: e.fallite }
              : null);
          }}
        />
      )}
    </div>
  );
}
