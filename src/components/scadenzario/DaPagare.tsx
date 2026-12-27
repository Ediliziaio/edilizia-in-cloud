import { lazy, Suspense, useMemo, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { CheckCheck, ChevronLeft, ChevronRight, FileSpreadsheet, FileText, Landmark, Loader2, Search } from "lucide-react";
import { toast } from "sonner";
import { OfficeSelect } from "@/components/orders/OfficeSelect";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";
import { useTabellaAScelta, type ColonnaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useContiPrimaNota } from "@/hooks/useContiPrimaNota";
import { useIsMobile } from "@/hooks/use-mobile";
import type { Scadenza, ScadenzarioFilters } from "@/hooks/useScadenzario";
import { supabase } from "@/integrations/supabase/client";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { oggiIso } from "@/lib/finance/collegamentiFinanza";
import { gruppoMetodo } from "@/lib/finance/metodoScadenza";
import { giornoPrima } from "@/lib/finance/riepilogoPeriodoScadenzario";
import type { Registro } from "@/lib/finance/distinteRegistro";
import { formatCurrency } from "@/lib/formatters";
import { registerExpensePayment } from "@/lib/orders/expensePayments";
import { refreshFinancialQueries } from "@/lib/orders/financialRefresh";
import { dataIt, generaPdf, generaXlsx, MIME_PDF, MIME_XLSX, scaricaBuffer, type MetaExport } from "@/lib/scadenzario/esportaScadenzario";
import { distintaCheCopre, metodoPagamento, pagabileInsieme, scelta, unaAllaVolta, type TipoDaPagare } from "@/lib/scadenzario/pagaInsieme";
import { cercaRighe, colonneRiba, meseRibaCorrente, periodoRiba, righeRiba, spostaMeseRiba, totaleRiba, type MeseRiba, type RigaRiba } from "@/lib/scadenzario/ribaFineMese";
import { DaPagareDettaglio } from "./DaPagareDettaglio";
import { DaPagareElenco } from "./DaPagareElenco";
import { MovimentoInBanca } from "./MovimentoInBanca";

const DistintaRibaDialog = lazy(() => import("@/components/tesoreria/DistintaRibaDialog").then(m => ({ default: m.DistintaRibaDialog })));

interface Props {
  companyId: string;
  azienda?: string;
  /** La stessa lettura dell'esportazione: qui cambiano solo i filtri. */
  carica: (filtri: ScadenzarioFilters) => Promise<Scadenza[]>;
  onApri: (s: Scadenza) => void;
  /** Corregge una scadenza scritta a mano. */
  onModifica?: (s: Scadenza) => void;
  /** Può registrare pagamenti e fatture da qui. */
  puoPagare?: boolean;
  /** Vede la Tesoreria: per le arretrate si cerca l'addebito in banca. */
  vedeBanca?: boolean;
}

const TIPI: Array<{ valore: TipoDaPagare; nome: string; titolo: string; file: string }> = [
  { valore: "riba", nome: "Ri.Ba.", titolo: "Ri.Ba. da pagare", file: "riba_da_pagare" },
  { valore: "bonifico", nome: "Bonifici", titolo: "Bonifici da pagare", file: "bonifici_da_pagare" },
  { valore: "rid", nome: "SDD", titolo: "SDD da pagare", file: "sdd_da_pagare" },
  { valore: "tutto", nome: "Tutto", titolo: "Pagamenti da fare", file: "da_pagare" },
];

const COLONNE: ColonnaAScelta<RigaRiba>[] = [
  { chiave: "scadenza", titolo: "Scadenza", valore: r => r.data },
  { chiave: "fornitore", titolo: "Fornitore", valore: r => r.controparte },
  { chiave: "fattura", titolo: "Fattura", valore: r => r.numero },
  { chiave: "cantiere", titolo: "Cantiere", valore: r => r.cantiere },
  { chiave: "lavorazione", titolo: "Lavorazione", valore: r => r.lavorazione },
  { chiave: "modalita", titolo: "Modalità", valore: r => r.modalita },
  { chiave: "importo", titolo: "Importo", valore: r => r.importo, destra: true, spenta: true },
  { chiave: "residuo", titolo: "Da pagare", valore: r => r.residuo, destra: true },
  { chiave: "stato", titolo: "Stato", valore: r => r.stato },
  { chiave: "note", titolo: "Note", valore: r => r.note, spenta: true },
];

/**
 * «Da pagare» (22/12/2026): un clic e l'elenco del giro di fine mese è pronto, un altro e
 * c'è il file. Prima servivano sei passaggi (periodo personalizzato, due date, linguetta,
 * modalità, colonne, formato) e bastava saltarne uno per avere un elenco sbagliato.
 */
export function DaPagare(props: Props) {
  const t = useT();
  const [aperto, setAperto] = useState(false);
  // Mentre registra non si chiude: resterebbe a metà senza dire dove è arrivato.
  const [occupato, setOccupato] = useState(false);
  return <>
    <Button type="button" variant="outline" size="sm" className="h-8 shrink-0 gap-1.5 px-2.5 text-xs max-md:h-10" onClick={() => setAperto(true)}>
      <Landmark aria-hidden="true" className="h-3.5 w-3.5" />{t("Da pagare")}
    </Button>
    <Dialog open={aperto} onOpenChange={v => { if (v || !occupato) setAperto(v); }}>
      <DialogContent className="flex max-h-[92dvh] flex-col gap-3 overflow-hidden sm:h-[92dvh] sm:w-[95vw] sm:max-w-[1500px]">
        <DialogHeader>
          <DialogTitle>{t("Da pagare ai fornitori")}</DialogTitle>
          <DialogDescription>{t("Le scadenze di fine mese, fino al 10 del mese dopo. Clicca una riga per vederla e correggerla.")}</DialogDescription>
        </DialogHeader>
        {aperto && <Contenuto {...props} onOccupato={setOccupato} />}
      </DialogContent>
    </Dialog>
  </>;
}

function Contenuto({ companyId, azienda, carica, onApri, onModifica, puoPagare = false, vedeBanca = false, onOccupato }: Props & { onOccupato: (v: boolean) => void }) {
  const t = useT();
  const qc = useQueryClient();
  const [tipo, setTipo] = useState<TipoDaPagare>("riba");
  const oggi = oggiIso();
  const [mese, setMese] = useState<MeseRiba>(() => meseRibaCorrente(oggi));
  const [date, setDate] = useState(() => periodoRiba(mese));
  const [cerca, setCerca] = useState("");
  const [aperta, setAperta] = useState<string | null>(null);
  const telefono = useIsMobile();
  const colonne = useMemo(() => COLONNE.map(c => ({ ...c, titolo: t(c.titolo) })), [t]);
  const tabella = useTabellaAScelta<RigaRiba>("da_pagare", colonne);
  const [conArretrate, setConArretrate] = useState(false);
  const [inCorso, setInCorso] = useState<"xlsx" | "pdf" | null>(null);
  // Segnare pagate: data e conto valgono per tutte le righe spuntate.
  const [paga, setPaga] = useState(false);
  const [giorno, setGiorno] = useState(oggi);
  const [contoScelto, setConto] = useState("");
  const [aMano, setAMano] = useState<ReadonlyMap<string, boolean>>(new Map());
  const [conferma, setConferma] = useState<"paga" | "registra" | null>(null);
  const [avanzamento, setAvanzamento] = useState<{ fatte: number; tutte: number } | null>(null);
  const [errori, setErrori] = useState<Array<{ nome: string; messaggio: string }>>([]);
  const [distinta, setDistinta] = useState<string | null>(null);
  // La stessa riga con gli stessi dati è la stessa richiesta: riprovare non paga due volte.
  const richieste = useRef(new Map<string, string>());
  const scelto = TIPI.find(x => x.valore === tipo)!;
  const { dal, al } = date;
  const dateValide = !!dal && !!al && dal <= al;

  const vai = (passo: number) => { const m = spostaMeseRiba(mese, passo); setMese(m); setDate(periodoRiba(m)); setConferma(null); };
  const filtri: ScadenzarioFilters = { direction: "uscita", soloAperte: true, ...(tipo === "tutto" ? {} : { metodo: tipo }) };

  const periodo = useQuery({
    queryKey: ["scadenzario", "da-pagare", companyId, dal, al],
    enabled: dateValide,
    staleTime: 30_000,
    // Tutte le modalità in una lettura: si passa dall'una all'altra senza aspettare e si vede dove sono.
    queryFn: () => carica({ direction: "uscita", soloAperte: true, dateFrom: dal, dateTo: al }),
  });
  const prima = useQuery({
    queryKey: ["scadenzario", "da-pagare", companyId, tipo, "prima", dal],
    // Dopo l'elenco del periodo, non insieme: due letture pesanti in parallelo superavano il tempo concesso e si
    // apriva «Riprova scadenze» invece dell'elenco.
    enabled: dateValide && !periodo.isPending,
    staleTime: 30_000,
    // Già scadute: spostandosi avanti di un mese le scadenze future del giro in corso non sono arretrati.
    queryFn: () => carica({ ...filtri, dateFrom: null, dateTo: giornoPrima(dal < oggi ? dal : oggi) }),
  });

  const delPeriodo = useMemo(() => righeRiba(periodo.data ?? [], oggi), [periodo.data, oggi]);
  const diTipo = (v: TipoDaPagare) => v === "tutto" ? delPeriodo : delPeriodo.filter(r => gruppoMetodo(r.scadenza.payment_method) === v);
  const nelPeriodo = useMemo(() => tipo === "tutto" ? delPeriodo : delPeriodo.filter(r => gruppoMetodo(r.scadenza.payment_method) === tipo), [delPeriodo, tipo]);
  const arretrate = useMemo(() => righeRiba(prima.data ?? [], oggi).filter(r => r.data && r.data < dal), [prima.data, oggi, dal]);
  const tutte = useMemo(() => conArretrate ? [...arretrate, ...nelPeriodo] : nelPeriodo, [conArretrate, arretrate, nelPeriodo]);
  // Totale, file e pagamenti valgono per quello che si vede: mai una riga nascosta dalla ricerca.
  const righe = useMemo(() => cercaRighe(tutte, cerca), [tutte, cerca]);
  const daRegistrare = useMemo(() => righe.filter(r => r.daRegistrare), [righe]);
  const pagabili = useMemo(() => righe.filter(r => pagabileInsieme(r.scadenza)), [righe]);
  const spuntate = pagabili.filter(r => scelta(r, giorno, aMano));
  const idPagabili = useMemo(() => new Set(pagabili.map(r => r.id)), [pagabili]);
  const conti = useContiPrimaNota(companyId, paga);
  const contiBanca = (conti.data ?? []).filter(c => !(c.cassa ?? (!c.bank_account_id && /\bcassa\b/i.test(c.account_label))));
  const valoreConto = contoScelto || (contiBanca.length === 1 ? contiBanca[0].valore : "");
  const conto = contiBanca.find(c => c.valore === valoreConto);
  const giornoValido = !!giorno && giorno <= oggi;
  const registro = useQuery({
    queryKey: ["scadenzario", "da-pagare", "distinte", companyId],
    enabled: vedeBanca && conArretrate && arretrate.length > 0,
    staleTime: 30_000,
    queryFn: async () => {
      const { data, error } = await supabase.rpc("distinte_registro" as never, { p_company_id: companyId } as never);
      if (error) throw new Error((error as { message: string }).message);
      return (data as unknown as Registro).righe ?? [];
    },
  });
  const idArretrate = useMemo(() => new Set(arretrate.map(r => r.id)), [arretrate]);
  const cercaInBanca = vedeBanca && conArretrate && !paga && !registro.isLoading && arretrate.length <= 30;
  const lavora = !!avanzamento;

  const spunta = (ids: string[], valore: boolean) => { setConferma(null); setAMano(m => new Map([...m, ...ids.map(id => [id, valore] as const)])); };
  const cambiaTipo = (v: TipoDaPagare) => { setTipo(v); setAperta(null); setConferma(null); setErrori([]); setAMano(new Map()); };

  const esegui = async (voci: RigaRiba[], fai: (r: RigaRiba) => Promise<unknown>, riuscite: (n: number) => string) => {
    setConferma(null); setErrori([]); setAvanzamento({ fatte: 0, tutte: voci.length }); onOccupato(true);
    try {
      const esito = await unaAllaVolta(voci, fai, fatte => setAvanzamento({ fatte, tutte: voci.length }));
      if (esito.fatte.length) toast.success(riuscite(esito.fatte.length));
      setErrori(esito.errori.map(e => ({ nome: [e.voce.controparte, e.voce.numero].filter(Boolean).join(" · "), messaggio: e.messaggio })));
      if (esito.errori.length) toast.error(t("{n} non riuscite: il motivo è nell'elenco", { n: esito.errori.length }));
      return esito;
    } finally {
      onOccupato(false); setAvanzamento(null);
      refreshFinancialQueries(qc);
    }
  };
  const registraPagamenti = async () => {
    // In ordine di scadenza: di una fattura a rate si chiude prima la più vecchia.
    const voci = [...spuntate].sort((a, b) => a.data.localeCompare(b.data));
    const esito = await esegui(voci, r => {
      const chiave = [r.id, r.residuo, giorno, valoreConto].join("|");
      if (!richieste.current.has(chiave)) richieste.current.set(chiave, crypto.randomUUID());
      return registerExpensePayment({
        costId: r.scadenza.cost_id!, requestId: richieste.current.get(chiave)!, amount: r.residuo, date: giorno,
        method: metodoPagamento(r.scadenza.payment_method),
        account: { bankAccountId: conto?.bank_account_id ?? null, liquidityAccountId: conto?.conto_liquidita_id ?? null },
      });
    }, n => t("{n} pagamenti registrati", { n }));
    if (!esito.errori.length) { setPaga(false); setAMano(new Map()); }
  };
  const registraFatture = () => {
    // Più rate della stessa fattura: si registra una volta sola.
    const voci = [...new Map(daRegistrare.map(r => [r.scadenza.fattura_ricevuta_id, r])).values()];
    return esegui(voci, async r => {
      const { data, error } = await supabase.rpc("contabilizza_fattura_ricevuta" as never, { p_fattura_id: r.scadenza.fattura_ricevuta_id! } as never);
      if (error) throw error;
      if (!(data as { company_cost_id?: string | null } | null)?.company_cost_id) throw new Error(t("La fattura non ha prodotto un costo: aprila e registrala a mano."));
    }, n => t("{n} fatture registrate tra i costi", { n }));
  };
  const nFatture = new Set(daRegistrare.map(r => r.scadenza.fattura_ricevuta_id)).size;
  const nomeMese = new Date(mese.anno, mese.mese - 1, 1).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });

  const esporta = async (formato: "xlsx" | "pdf") => {
    if (inCorso) return;
    setInCorso(formato);
    try {
      const meta: MetaExport = {
        titolo: scelto.titolo, azienda, periodo: `${dataIt(dal)} - ${dataIt(al)}`, ordine: "data", dataStampa: new Date(), soloPagamenti: true,
        filtri: [tipo === "tutto" ? "Fornitori, ancora da pagare" : `${scelto.nome} fornitori ancora da pagare`, ...(conArretrate && arretrate.length ? ["comprese le scadute prima"] : []), ...(cerca.trim() ? [`ricerca «${cerca.trim()}»`] : [])],
      };
      const nome = `${scelto.file}_${dal}_${al}`;
      const inFile = colonneRiba(righe, tabella.scelta.colonne.map(c => c.chiave));
      if (formato === "xlsx") scaricaBuffer(await generaXlsx(righe, meta, inFile), `${nome}.xlsx`, MIME_XLSX);
      else scaricaBuffer(await generaPdf(righe, meta, inFile), `${nome}.pdf`, MIME_PDF);
      toast.success(`${righe.length} ${t("scadenze esportate")}`);
    } catch {
      toast.error(t("Errore durante l'export"));
    } finally {
      setInCorso(null);
    }
  };

  return <>
    <div className="flex flex-wrap items-center gap-2">
      <div role="group" aria-label={t("Modalità di pagamento")} className="flex rounded-md border p-0.5 max-sm:w-full">
        {TIPI.map(x => <Button key={x.valore} type="button" size="sm" variant={tipo === x.valore ? "secondary" : "ghost"} aria-pressed={tipo === x.valore} disabled={lavora}
          className="h-8 px-2.5 text-xs max-sm:h-9 max-sm:flex-1" onClick={() => cambiaTipo(x.valore)}>{t(x.nome)}{periodo.data && <span aria-hidden="true" className="ml-1 tabular-nums opacity-70">{diTipo(x.valore).length}</span>}</Button>)}
      </div>
      <div role="group" aria-label={t("Mese da pagare")} className="flex items-center gap-0.5 max-sm:w-full">
        <Button type="button" variant="outline" size="icon" className="size-9 shrink-0" aria-label={t("Mese prima")} disabled={lavora} onClick={() => vai(-1)}><ChevronLeft className="h-4 w-4" /></Button>
        <span className="min-w-[9rem] flex-1 text-center text-sm font-semibold first-letter:uppercase" aria-live="polite">{nomeMese}</span>
        <Button type="button" variant="outline" size="icon" className="size-9 shrink-0" aria-label={t("Mese dopo")} disabled={lavora} onClick={() => vai(1)}><ChevronRight className="h-4 w-4" /></Button>
      </div>
      <div className="flex items-center gap-1.5 max-sm:w-full">
        <Input type="date" aria-label={t("Da")} value={dal} max={al || undefined} onChange={e => setDate({ dal: e.target.value, al })} className="h-9 min-w-0 px-2 text-sm sm:w-[140px]" />
        <span className="text-muted-foreground">–</span>
        <Input type="date" aria-label={t("A")} value={al} min={dal || undefined} onChange={e => setDate({ dal, al: e.target.value })} className="h-9 min-w-0 px-2 text-sm sm:w-[140px]" />
      </div>
      <div className="flex min-w-0 flex-1 items-center gap-2 max-sm:w-full max-sm:flex-none sm:min-w-[14rem]">
        <div className="relative min-w-0 flex-1">
          <Search aria-hidden="true" className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input type="search" aria-label={t("Cerca tra le scadenze")} placeholder={t("Fornitore, fattura, cantiere, importo…")} value={cerca} disabled={lavora}
            onChange={e => { setCerca(e.target.value); setConferma(null); }} className="h-9 pl-8 text-sm" />
        </div>
        {!telefono && <SceltaColonne colonne={tabella.scelta} />}
      </div>
    </div>

    {!dateValide ? <p role="alert" className="text-sm text-destructive">{t("La data finale deve essere uguale o successiva a quella iniziale.")}</p>
      : periodo.isError ? <div role="alert" className="flex flex-wrap items-center gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-3 text-sm">
        {t("Non riesco a caricare le scadenze. Riprova senza modificare i filtri.")}
        <Button size="sm" variant="outline" onClick={() => void periodo.refetch()}>{t("Riprova scadenze")}</Button>
      </div>
      : periodo.isLoading ? <div role="status" aria-label={t("Caricamento scadenze")} className="flex justify-center py-12"><Loader2 className="h-7 w-7 animate-spin text-muted-foreground" /></div>
      : <>
        {arretrate.length > 0 && <label className="flex min-h-9 cursor-pointer items-center gap-2 text-sm">
          <Checkbox checked={conArretrate} onCheckedChange={c => setConArretrate(c === true)} />
          <span>{t("Aggiungi le scadute prima, ancora da pagare")}: <span className="font-medium tabular-nums">{arretrate.length} · {formatCurrency(totaleRiba(arretrate))}</span></span>
        </label>}
        {prima.isError && <p role="alert" className="text-sm text-amber-700 dark:text-amber-300">{t("Non riesco a controllare se ce ne sono di già scadute.")}</p>}

        {paga && <div className="space-y-2 rounded-lg border bg-muted/30 p-3">
          <div className="grid gap-2 sm:grid-cols-[150px_1fr]">
            <label className="min-w-0 space-y-1 text-xs font-medium"><span>{t("Data dell'addebito")}</span>
              <Input type="date" value={giorno} max={oggi} disabled={lavora} onChange={e => { setGiorno(e.target.value); setConferma(null); }} className="h-9 px-2 text-sm" /></label>
            <div className="min-w-0 space-y-1 text-xs font-medium"><span>{t("Conto del pagamento")}</span>
              <OfficeSelect label={t("Conto del pagamento")} value={valoreConto} disabled={lavora} onValueChange={v => { setConto(v); setConferma(null); }}
                options={[{ value: "", label: t("Scegli il conto effettivo…") }, ...contiBanca.map(c => ({ value: c.valore, label: c.etichetta }))]} /></div>
          </div>
          {!giornoValido && <p role="alert" className="text-xs text-destructive">{t("La data non può essere nel futuro.")}</p>}
          <p className="text-xs text-muted-foreground">{t("Sono già spuntate quelle scadute a questa data: togli quelle non passate. Quando arriva l'addebito in banca si collega a questi pagamenti, senza contarli due volte.")}</p>
        </div>}
        {errori.length > 0 && <ul role="alert" className="max-h-28 shrink-0 space-y-1 overflow-y-auto rounded-lg border border-destructive/30 bg-destructive/5 p-2 text-xs">
          {errori.map((e, i) => <li key={i}><span className="font-medium">{e.nome}</span>: {e.messaggio}</li>)}
        </ul>}

        <div className="min-h-0 flex-1 overflow-auto rounded-lg border">
          {righe.length === 0 ? <div className="space-y-3 px-3 py-10 text-center text-sm text-muted-foreground">
            {tutte.length > 0 ? <p>{t("Nessuna scadenza corrisponde alla ricerca.")}</p>
              : tipo !== "tutto" && delPeriodo.length > 0 ? <>
                <p>{t("Niente con questa modalità in queste date. Con le altre, o senza modalità indicata, ce ne sono {n}.", { n: delPeriodo.length })}</p>
                <Button type="button" size="sm" variant="outline" onClick={() => cambiaTipo("tutto")}>{t("Vedi tutto")}</Button>
              </> : <p>{t("Niente da pagare in queste date.")}</p>}
          </div>
          : <DaPagareElenco righe={righe} tabella={tabella} telefono={telefono} oggi={oggi} aperta={aperta} onAperta={setAperta} bloccato={lavora}
            scelta={paga ? { puo: id => idPagabili.has(id), si: r => scelta(r, giorno, aMano), cambia: spunta } : undefined}
            dettaglio={r => <DaPagareDettaglio companyId={companyId} riga={r} puoModificare={puoPagare} onApri={onApri} onModifica={onModifica} />}
            sotto={r => cercaInBanca && idArretrate.has(r.id) ? <MovimentoInBanca companyId={companyId} costId={r.scadenza.cost_id ?? null} puoCollegare={puoPagare}
              distinta={distintaCheCopre(r.data, r.scadenza.payment_method, registro.data ?? [])} onDistinta={setDistinta} /> : null} />}
        </div>
        {daRegistrare.length > 0 && !paga && <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-muted-foreground">
          <p className="min-w-0 flex-1 basis-60">{t("{n} «Da registrare»: sono comprese nel totale e nel file, ma la fattura non è ancora tra i costi.", { n: daRegistrare.length })}</p>
          {puoPagare && (conferma === "registra"
            ? <span className="flex flex-wrap items-center gap-2"><span className="text-foreground">{t("Registro {n} fatture tra i costi?", { n: nFatture })}</span>
              <Button type="button" size="sm" className="h-8 max-sm:h-10" onClick={() => void registraFatture()}>{t("Sì, registra")}</Button>
              <Button type="button" size="sm" variant="ghost" className="h-8 max-sm:h-10" onClick={() => setConferma(null)}>{t("Annulla")}</Button></span>
            : <Button type="button" size="sm" variant="outline" className="h-8 max-sm:h-10" disabled={lavora} onClick={() => setConferma("registra")}>{t("Registra le fatture ({n})", { n: nFatture })}</Button>)}
        </div>}

        <div className="flex flex-wrap items-center justify-between gap-2 border-t pt-3">
          {avanzamento ? <p role="status" className="flex items-center gap-2 text-sm"><Loader2 className="h-4 w-4 animate-spin" />{t("Registro {fatte} di {tutte}…", avanzamento)}</p>
          : paga ? <>
            <p className="text-sm" aria-live="polite">{conferma === "paga"
              ? t("Segno pagate {n} scadenze per {importo}, il {data}?", { n: spuntate.length, importo: formatCurrency(totaleRiba(spuntate)), data: dataIt(giorno) })
              : <>{t("Scelte")} <span className="text-muted-foreground">({spuntate.length})</span> <strong className="ml-1 text-base tabular-nums">{formatCurrency(totaleRiba(spuntate))}</strong></>}</p>
            <div className="flex gap-2 max-sm:w-full">
              <Button type="button" variant="ghost" className="max-sm:flex-1" onClick={() => conferma ? setConferma(null) : setPaga(false)}>{t("Annulla")}</Button>
              {conferma === "paga"
                ? <Button type="button" className="gap-1.5 max-sm:flex-1" onClick={() => void registraPagamenti()}><CheckCheck className="h-4 w-4" />{t("Sì, segna pagate")}</Button>
                : <Button type="button" className="max-sm:flex-1" disabled={!spuntate.length || !giornoValido || conti.isLoading || conti.isError || periodo.isFetching || (contiBanca.length > 0 && !conto)} onClick={() => setConferma("paga")}>{t("Segna pagate")}</Button>}
            </div>
          </> : <>
          <p className="text-sm">{t("Totale da pagare")} <span className="text-muted-foreground">({righe.length})</span> <strong className="ml-1 text-base tabular-nums">{formatCurrency(totaleRiba(righe))}</strong></p>
          <div className="flex flex-wrap gap-2 max-sm:w-full">
            {puoPagare && <Button type="button" variant="outline" className="gap-1.5 max-sm:w-full" disabled={!pagabili.length || periodo.isFetching} onClick={() => { setPaga(true); setConferma(null); setErrori([]); }}>
              <CheckCheck className="h-4 w-4" />{t("Segna pagate")}</Button>}
            <Button type="button" className="gap-1.5 max-sm:flex-1" disabled={!righe.length || !!inCorso || periodo.isFetching} onClick={() => void esporta("xlsx")}>
              {inCorso === "xlsx" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileSpreadsheet className="h-4 w-4" />}{t("Scarica Excel")}</Button>
            <Button type="button" variant="secondary" className="gap-1.5 max-sm:flex-1" disabled={!righe.length || !!inCorso || periodo.isFetching} onClick={() => void esporta("pdf")}>
              {inCorso === "pdf" ? <Loader2 className="h-4 w-4 animate-spin" /> : <FileText className="h-4 w-4" />}{t("Scarica PDF")}</Button>
          </div></>}
        </div>
      </>}
    {distinta && <Suspense fallback={null}><DistintaRibaDialog companyId={companyId} movimentoId={distinta} onClose={() => setDistinta(null)} /></Suspense>}
  </>;
}
