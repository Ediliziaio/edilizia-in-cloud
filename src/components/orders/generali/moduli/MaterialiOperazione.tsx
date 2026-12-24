import { MaterialCoverageSummary } from "./MaterialCoverageSummary";
import { useMemo, useState } from "react";
import { ChevronLeft, ChevronRight, Layers, PackageSearch, Search, ShoppingCart, Sparkles } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { NavigazioneArticoli } from "@/components/orders/materiali/NavigazioneArticoli";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Skeleton } from "@/components/ui/skeleton";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useEdificiPriorita } from "@/hooks/useDettagliPrioritaOperazione";
import { useCodaMaterialiOperazione, useIndiceMaterialiOperazione, useMagazzinoMaterialiOperazione, useMaterialiOperazione, type RegistroMateriale } from "@/hooks/useMaterialiOperazione";
import { usePermissions } from "@/hooks/usePermissions";
import { gruppiNavigazioneArticoli, type VistaArticoli } from "@/lib/distinta/navigazioneArticoli";
import { ETICHETTA_STATO_MATERIALE } from "@/lib/distinta/statoMateriale";
import { acquistabile, ETICHETTA_STATO_FASE } from "@/lib/distinta/statiFase";
import { CODE_MATERIALI, nellaCodaMateriali, prontoDaOrdinare, quoteGiacenzaMateriali, type CodaMateriali } from "@/lib/distinta/registroMaterialiOperazione";
import { ODA_STATUS_COLORS, ODA_STATUS_LABELS } from "@/lib/odaStatus";
import { eImmobiliare, type RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { cercaNellOperazione, paginaRegistro, RIGHE_REGISTRO } from "@/lib/orders/generali/registroOperazione";
import { unitaMateriale, type ProcurementItem } from "@/lib/orders/materialProcurement";
import { dataBreve } from "../piano/formato";
import { AmbitoOperazione } from "./AmbitoOperazione";
import { AcquistiMaterialiOperazione } from "./AcquistiMaterialiOperazione";
import { RipartizioneComputoOperazione } from "./RipartizioneComputoOperazione";
import { ProposteMaterialiOperazione } from "./ProposteMaterialiOperazione";
import { RiservaMaterialeOperazione } from "./RiservaMaterialeOperazione";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

const numero = new Intl.NumberFormat("it", { maximumFractionDigits: 4 });
const quantita = (n: number, riga: ProcurementItem) => `${numero.format(n)} ${unitaMateriale(riga)}`;

function StatoOrdiniMateriale({ riga }: { riga: RegistroMateriale }) {
  const t = useT();
  const parziale = !riga.piano.review && riga.acquisto.stato === "ordinato" && riga.piano.issued > 0
    && riga.piano.issued < Number(riga.quantity);
  const soloScorta = riga.piano.daScorta > 0 && !riga.piano.covered && !riga.piano.senzaOrdine && riga.acquisto.stato !== "installato";
  const stato = soloScorta
    ? (riga.piano.remaining > 0 ? t("Scorta parziale") : t("Da scorta"))
    : parziale ? t("Ordinato in parte") : riga.stock_item_id && riga.acquisto.stato === "da_ordinare"
    ? t("Da magazzino") : t(ETICHETTA_STATO_MATERIALE[riga.acquisto.stato]);
  const odaAttivo = riga.oda.some(o => o.status !== "annullato");
  const collegamento = (o: RegistroMateriale["oda"][number]) => <Link key={o.id}
    className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs text-primary hover:underline"
    to={`/azienda/ordini-acquisto/${o.id}`}>
    {o.oda_number}
    <span className={`rounded px-1 py-0.5 text-[11px] ${ODA_STATUS_COLORS[o.status] ?? "bg-muted text-muted-foreground"}`}>
      {t(ODA_STATUS_LABELS[o.status] ?? o.status)}
    </span>
  </Link>;
  return <div className="flex min-w-32 flex-col items-start gap-0.5 py-0.5">
    <span className="generale-registro-stato" title={riga.acquisto.dettaglio ?? undefined}
      data-tono={riga.acquisto.stato === "consegnato" || riga.acquisto.stato === "installato" ? "verde" : odaAttivo ? "blu" : undefined}>
      {stato}
    </span>
    <MaterialCoverageSummary coverage={riga.coperturaOperativa} unit={unitaMateriale(riga)} />
    {riga.oda.length === 1 && collegamento(riga.oda[0])}
    {riga.oda.length > 1 && <Popover>
      <PopoverTrigger asChild><Button size="sm" variant="link" className="h-auto px-0 text-xs">{t("{n} ordini collegati", { n: riga.oda.length })}</Button></PopoverTrigger>
      <PopoverContent align="start" className="flex w-auto max-w-[90vw] flex-col items-start gap-2 p-3">
        {riga.oda.map(collegamento)}
      </PopoverContent>
    </Popover>}
  </div>;
}

export default function MaterialiOperazione({ riepilogo, apri, genera, apriProposte }: {
  riepilogo: RiepilogoGenerale;
  apri: (id: string, ricerca?: string) => void;
  genera?: (id: string, computoId?: string) => void;
  apriProposte?: (id: string, fase: string | null) => void;
}) {
  const t = useT();
  const { generale, figlie } = riepilogo;
  const [params, setParams] = useSearchParams();
  const permessi = usePermissions();
  const [destinazione, setDestinazione] = useState<string | null>(null);
  const [ripartisci, setRipartisci] = useState(false);
  const [acquisti, setAcquisti] = useState(false);
  const [proposte, setProposte] = useState(false);
  const [riserva, setRiserva] = useState<{ riga: RegistroMateriale; stockId: string; suggerita: number; commessa: string }>();
  const [esitoRiserva, setEsitoRiserva] = useState("");
  const richiestaVista = params.get("vista-materiali");
  const vista: VistaArticoli = richiestaVista === "fornitori" || richiestaVista === "magazzino" ? richiestaVista : "fasi";
  const gruppoRichiesto = params.get("gruppo-materiali");
  const richiesta = eImmobiliare(generale.modello) ? params.get("materiali-edificio") ?? "" : "";
  const ricerca = (params.get("materiali-ricerca") ?? "").trim().slice(0, 100);
  const pagina = paginaRegistro(params.get("materiali-pagina"));
  const richiestaCoda = params.get("materiali-coda");
  const coda = richiestaCoda && Object.hasOwn(CODE_MATERIALI, richiestaCoda) ? richiestaCoda as CodaMateriali : "tutti";
  const edificiQuery = useEdificiPriorita(eImmobiliare(generale.modello) ? generale.id : undefined);
  const edificioDi: ReadonlyMap<string, string> = useMemo(() => new Map((edificiQuery.data ?? []).flatMap(u => u.edificio ? [[u.order_id, u.edificio] as const] : [])), [edificiQuery.data]);
  const edifici = [...new Set(edificioDi.values())].sort((a, b) => a.localeCompare(b, "it", { numeric: true }));
  const edificio = edifici.includes(richiesta) ? richiesta : "";
  const attendeEdificio = !!richiesta && !edificiQuery.data;
  const vistaScorte = vista === "magazzino" && permessi.canViewWarehouse === true;
  const codaAttiva = coda !== "tutti" || vistaScorte;
  const indice = useIndiceMaterialiOperazione(generale.id, edificio, vista === "magazzino", !attendeEdificio && !codaAttiva);
  const registro = useCodaMaterialiOperazione(generale.id, !attendeEdificio && codaAttiva, false, vistaScorte ? "" : edificio);
  const magazzino = useMagazzinoMaterialiOperazione(vistaScorte);
  const quote = useMemo(() => vistaScorte && registro.data && magazzino.data
    ? quoteGiacenzaMateriali(registro.data, magazzino.data.stock, magazzino.data.codici) : null,
  [vistaScorte, registro.data, magazzino.data]);
  const { gruppi, idVisibili } = (() => {
    const fasi = new Map<string, { id: string | null; nome: string; materiali: NonNullable<typeof indice.data> }>();
    const fornitori = new Map<string, string>();
    const unitaVisibili = vistaScorte && edificio ? new Set((edificiQuery.data ?? [])
      .filter(u => u.edificio === edificio).map(u => u.order_id)) : null;
    const dati = codaAttiva ? (registro.data ?? []).filter(r => nellaCodaMateriali(r, coda)
      && (!unitaVisibili || unitaVisibili.has(r.order_id))) : indice.data ?? [];
    const righe = dati.filter(r => cercaNellOperazione(ricerca, [r.name, r.product_code, r.fase?.name, r.fornitore?.name]));
    for (const riga of righe) {
      const nome = riga.fase?.name?.trim();
      const id = nome ? `fase:${nome.replace(/\s+/g, " ").toLocaleLowerCase("it")}` : "_senza";
      const fase = fasi.get(id);
      if (fase) fase.materiali.push(riga);
      else fasi.set(id, { id, nome: nome || t("Senza fase"), materiali: [riga] });
      if (riga.supplier_id && riga.fornitore?.name) fornitori.set(riga.supplier_id, riga.fornitore.name);
    }
    const perNome = [...fasi.values()].sort((a, b) => a.nome.localeCompare(b.nome, "it", { numeric: true }));
    const gruppi = gruppiNavigazioneArticoli(perNome, vista, [...fornitori].map(([id, name]) => ({ id, name })),
      magazzino.data?.stock, magazzino.data?.codici, quote ? id => quote.get(id)?.suggerita ?? 0 : undefined);
    return { gruppi, idVisibili: gruppi.flatMap(g => g.articoli) };
  })();
  const gruppo = gruppi.find(g => g.id === gruppoRichiesto);
  const selezionati = gruppo?.articoli ?? idVisibili;
  const inizioPagina = (pagina - 1) * RIGHE_REGISTRO;
  const attendeMagazzino = vistaScorte && magazzino.isPending;
  const idsPagina = attendeMagazzino ? [] : selezionati.slice(inizioPagina, inizioPagina + RIGHE_REGISTRO);
  const materiali = useMaterialiOperazione(generale.id, edificio, codaAttiva ? [] : idsPagina);
  const commesse = new Map(figlie.map(f => [f.id, f.codice || f.nome]));
  const aggiornaFiltro = (chiave: string, valore: string) => {
    const p = new URLSearchParams(params);
    if (valore) p.set(chiave, valore);
    else p.delete(chiave);
    if (chiave !== "gruppo-materiali") p.delete("gruppo-materiali");
    p.delete("materiali-pagina");
    setParams(p, { replace: true });
  };
  const sfoglia = (n: number) => {
    const p = new URLSearchParams(params);
    if (n > 1) p.set("materiali-pagina", String(n));
    else p.delete("materiali-pagina");
    setParams(p);
  };
  const altre = selezionati.length > inizioPagina + RIGHE_REGISTRO;
  const idsNellaPagina = new Set(idsPagina);
  const righe = codaAttiva ? (registro.data ?? []).filter(r => idsNellaPagina.has(r.id)) : materiali.data ?? [];
  const righePerId = new Map(righe.map(r => [r.id, r]));
  const sezioni = (gruppo ? [gruppo] : gruppi).flatMap(g => {
    const articoli = g.articoli.flatMap(id => {
      const riga = righePerId.get(id);
      return riga ? [riga] : [];
    });
    return articoli.length ? [{ ...g, articoli }] : [];
  });
  const errore = attendeEdificio ? edificiQuery.isError
    : (codaAttiva ? registro.isError : indice.isError || materiali.isError) || (vistaScorte && magazzino.isError);
  const caricamento = !errore && (attendeEdificio || attendeMagazzino
    || (codaAttiva ? registro.isPending : indice.isPending || (idsPagina.length > 0 && materiali.isPending)));
  const opzioniDestinazione = edificio ? figlie.filter(f => edificioDi.get(f.id) === edificio) : figlie;
  const sceltaValida = destinazione === generale.id || opzioniDestinazione.some(f => f.id === destinazione);
  const puoComprare = !permessi.solaLettura && permessi.canEditOrders && permessi.canViewCosts;
  const puoRiservare = vistaScorte && !permessi.solaLettura && permessi.canEditOrders && permessi.canEditWarehouse;
  const nomeCommessa = (r: RegistroMateriale) => (r.order_id === generale.id ? t("Generale") : commesse.get(r.order_id) ?? t("Commessa"));
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026): l'ordine vale dentro ogni
  // gruppo della pagina, i gruppi restano dove sono.
  const tab = useTabellaAScelta<RegistroMateriale>("cantiere_materiali", [
    { chiave: "articolo", titolo: t("Articolo"), prima: true, valore: (r) => r.name },
    { chiave: "acquisto", titolo: t("Acquisto e OdA") },
    { chiave: "commessa", titolo: t("Commessa"), valore: nomeCommessa },
    { chiave: "previsti", titolo: t("Previsti"), destra: true, valore: (r) => Number(r.quantity) || 0 },
    { chiave: "bozza", titolo: t("In bozza"), destra: true, valore: (r) => r.piano.drafted },
    { chiave: "ordinati", titolo: t("Ordinati"), destra: true, valore: (r) => r.piano.issued },
    { chiave: "arrivati", titolo: t("Arrivati"), destra: true, valore: (r) => (r.acquisto.unitaDaVerificare ? null : r.piano.received + r.piano.senzaOrdine) },
    ...(quote ? [
      { chiave: "riservati", titolo: t("Riservati o prelevati"), destra: true, valore: (r: RegistroMateriale) => quote.get(r.id)?.riservata ?? null },
      { chiave: "libero", titolo: t("Libero suggerito"), destra: true, valore: (r: RegistroMateriale) => quote.get(r.id)?.suggerita ?? null },
    ] : []),
    { chiave: "residuo", titolo: quote ? t("Da comprare (stima)") : t("Residuo"), destra: true,
      valore: (r) => (quote ? quote.get(r.id)?.daComprare ?? null : r.piano.remaining) },
    ...(edifici.length > 0 ? [{ chiave: "edificio", titolo: t("Edificio"), valore: (r: RegistroMateriale) => edificioDi.get(r.order_id) ?? null }] : []),
    { chiave: "fase", titolo: t("Fase"), valore: (r) => r.fase?.name ?? null },
    { chiave: "serve_entro", titolo: t("Serve entro"), valore: (r) => r.data_fabbisogno },
    { chiave: "fornitore", titolo: t("Fornitore"), valore: (r) => r.fornitore?.name ?? null },
    { chiave: "verifica", titolo: t("Verifica tecnica") },
  ]);

  return <section aria-label={t("Materiali dell’operazione")} className="min-w-0 overflow-hidden rounded-xl border bg-card">
    <header className="generale-registro-header">
      <h3 className="flex items-center gap-1.5 text-sm font-semibold">
        <PackageSearch className="size-4 text-primary" aria-hidden="true" /> {t("Articoli e materiali")}
      </h3>
      <div className="generale-registro-strumenti">
        {edifici.length > 0 && <UniformSelect aria-label={t("Edificio dei materiali")} value={edificio} className="h-8"
          onChange={e => aggiornaFiltro("materiali-edificio", e.target.value)}>
          <option value="">{t("Tutti gli edifici")}</option>
          {edifici.map(e => <option key={e} value={e}>{e}</option>)}
        </UniformSelect>}
        <form key={ricerca} role="search" aria-label={t("Cerca tra i materiali")} className="flex min-w-0 gap-1" onSubmit={e => {
          e.preventDefault();
          aggiornaFiltro("materiali-ricerca", String(new FormData(e.currentTarget).get("articolo") ?? "").trim().slice(0, 100));
        }}>
          <Input type="search" name="articolo" aria-label={t("Nome del materiale")} placeholder={t("Cerca materiale…")} defaultValue={ricerca}
            maxLength={100} className="h-8 min-w-0 max-w-44 text-xs md:text-xs" />
          <Button type="submit" size="icon" variant="outline" className="size-8 shrink-0" aria-label={t("Cerca materiale")}>
            <Search className="size-4" aria-hidden="true" />
          </Button>
        </form>
        <Button type="button" size="sm" variant="outline" className="h-8 px-2 text-xs" onClick={() => apri(generale.id)}>
          {t("Materiali della generale")}
        </Button>
        {genera && <Button type="button" size="sm" className="h-8 px-2 text-xs" onClick={() => setDestinazione(edificio ? "" : generale.id)}>
          <Sparkles className="size-4" aria-hidden="true" /> {t("Genera dal computo")}
        </Button>}
      </div>
    </header>
    <div className="flex flex-wrap items-center gap-1 border-b px-2 py-1.5">
      <div role="group" aria-label={t("Coda dei materiali")} className="flex flex-wrap gap-1">
        {(Object.entries(CODE_MATERIALI) as [CodaMateriali, string][]).map(([id, label]) =>
          <Button key={id} type="button" size="sm" variant={coda === id ? "scelta" : "outline"} className="h-7 px-2 text-xs"
            aria-pressed={coda === id} onClick={() => aggiornaFiltro("materiali-coda", id === "tutti" ? "" : id)}>{t(label)}</Button>)}
        {apriProposte && <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setProposte(true)}>{t("Proposte dal computo")}</Button>}
      </div>
      <div className="ml-auto flex flex-wrap gap-1">
        {genera && <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setRipartisci(true)}>
          <Layers className="size-3.5" /> {t("Ripartisci il computo")}
        </Button>}
        {puoComprare && <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs" onClick={() => setAcquisti(true)}>
          <ShoppingCart className="size-3.5" /> {t("Prepara per fornitore")}
        </Button>}
      </div>
    </div>
    {quote && <p className="border-b px-3 py-1.5 text-xs text-muted-foreground">
      {t("Il libero suggerito è distribuito per data di fabbisogno su tutta l’operazione. Riserve e prelievi registrati sono indicati a parte.")}
    </p>}
    {esitoRiserva && <p role="status" className="border-b bg-emerald-50 px-3 py-1.5 text-xs text-emerald-800 dark:bg-emerald-950 dark:text-emerald-200">{esitoRiserva}</p>}
    <div className="grid min-w-0 items-start gap-2 p-2 lg:grid-cols-[12.5rem_minmax(0,1fr)]">
      <NavigazioneArticoli vista={vista} onVista={v => aggiornaFiltro("vista-materiali", v === "fasi" ? "" : v)}
        gruppi={gruppi} scelto={gruppo?.id ?? "_tutti"} onGruppo={id => aggiornaFiltro("gruppo-materiali", id === "_tutti" ? "" : id)}
        totale={idVisibili.length} aggiornamento={vista === "magazzino" && magazzino.isFetching} errore={vista === "magazzino" && magazzino.isError} />
      <div className="min-w-0 overflow-hidden rounded-lg border">
    {caricamento ? <Skeleton className="m-2 h-48" /> : errore ? (
      <p role="status" className="p-3 text-sm">
        {t("Elenco dei materiali non disponibile.")} <Button type="button" size="sm" variant="link"
          onClick={() => void (attendeEdificio ? edificiQuery.refetch() : magazzino.isError ? magazzino.refetch()
            : codaAttiva ? registro.refetch() : indice.isError ? indice.refetch() : materiali.refetch())}>{t("Riprova")}</Button>
      </p>
    ) : righe.length === 0 ? (
      <p className="px-3 py-4 text-sm text-muted-foreground">{t("Nessun materiale corrisponde ai filtri.")}</p>
    ) : <div className="overflow-x-auto">
      <div className="flex justify-end px-2 pt-1 max-sm:hidden"><SceltaColonne colonne={tab.scelta} compatto /></div>
      <table aria-label={t("Elenco materiali dell’operazione")} className="generale-registro-tabella generale-registro-materiali">
        <thead><tr>{tab.teste()}</tr></thead>
        {sezioni.map(sezione => <tbody key={sezione.id}>
          <tr><th scope="rowgroup" colSpan={tab.quante} className="bg-muted/70">
            <span className="font-semibold text-foreground">{sezione.nome}</span>
            <span className="ml-2 font-normal tabular-nums">{t("{n} in questa pagina", { n: sezione.articoli.length })}</span>
          </th></tr>
          {tab.ordina(sezione.articoli).map(riga => {
          const commessa = riga.order_id === generale.id ? t("Generale") : commesse.get(riga.order_id) ?? t("Commessa");
          const preparazione = riga.validazione ? t(ETICHETTA_STATO_FASE[riga.validazione]) : null;
          const avviso = riga.piano.review ?? (riga.verifica?.stato === "da_verificare" ? riga.verifica.motivi.join(" · ") || t("Verifica i dati del materiale") : null);
          const giacenza = quote?.get(riga.id);
          const stockId = riga.piano.daScorta > 0 ? riga.stock_item_id
            : !riga.stock_item_id && giacenza?.suggerita ? giacenza.candidato?.id : null;
          const modificaRiserva = puoRiservare && stockId && !riga.posizioni?.length && !riga.supplier_rfq_item_id
            && !riga.auto_deducted && (riga.status === "da_ordinare" || riga.status === "ordinato" || !riga.status)
            && riga.fulfillment_status !== "delivered" && !riga.piano.received && !Number(riga.quantity_received)
            && !avviso;
          return <tr key={riga.id} data-articolo>{tab.celle({
            articolo: <td>
              <button type="button" className="generale-registro-testo text-left font-medium text-primary hover:underline"
                title={t("Apri materiali · {commessa} · {nome}", { commessa, nome: riga.name })} onClick={() => apri(riga.order_id, riga.name)}>
                {riga.product_code && <span className="mr-1.5 font-mono text-xs text-muted-foreground">{riga.product_code}</span>}
                {riga.name}
              </button>
              {modificaRiserva && <Button type="button" variant="outline" size="sm" className="ml-1.5 h-6 px-1.5 text-[11px]"
                aria-label={t(riga.piano.daScorta > 0 ? "Modifica riserva di {nome} · {commessa}" : "Riserva di {nome} · {commessa}", { nome: riga.name, commessa })}
                onClick={() => setRiserva({ riga, stockId, suggerita: giacenza?.suggerita ?? 0, commessa })}>
                {riga.piano.daScorta > 0 ? t("Modifica") : t("Riserva")}
              </Button>}
            </td>,
            acquisto: <td><StatoOrdiniMateriale riga={riga} /></td>,
            commessa: <td className="font-mono text-xs">{commessa}</td>,
            previsti: <td className="text-right tabular-nums">{quantita(Number(riga.quantity) || 0, riga)}</td>,
            bozza: <td className="text-right tabular-nums">{quantita(riga.piano.drafted, riga)}</td>,
            ordinati: <td className="text-right tabular-nums">{quantita(riga.piano.issued, riga)}</td>,
            arrivati: <td className="text-right tabular-nums">{riga.acquisto.unitaDaVerificare ? "—" : quantita(riga.piano.received + riga.piano.senzaOrdine, riga)}</td>,
            riservati: <td className="text-right tabular-nums">
                {giacenza?.riservata ? t("{quantita} riservati", { quantita: quantita(giacenza.riservata, riga) }) : "—"}
                {!!giacenza?.prelevata && <span className="block text-[11px] text-muted-foreground">{t("{quantita} prelevati", { quantita: quantita(giacenza.prelevata, riga) })}</span>}
              </td>,
            libero: <td className="text-right tabular-nums">{giacenza?.verifica ? t("Da verificare") : quantita(giacenza?.suggerita ?? 0, riga)}</td>,
            residuo: <td className="text-right tabular-nums font-medium">{quote
              ? giacenza?.daComprare == null ? "—" : quantita(giacenza.daComprare, riga)
              : avviso || (riga.stock_item_id && !riga.piano.daScorta) ? "—" : quantita(riga.piano.remaining, riga)}</td>,
            edificio: <td>{edificioDi.get(riga.order_id) ?? "—"}</td>,
            fase: <td>{riga.fase?.name || t("Senza fase")}</td>,
            serve_entro: <td>{dataBreve(riga.data_fabbisogno)}</td>,
            fornitore: <td><span className="block max-w-36 truncate" title={riga.fornitore?.name ?? undefined}>{riga.fornitore?.name || "—"}</span></td>,
            verifica: <td>{(avviso || preparazione || prontoDaOrdinare(riga)) ? <span className="generale-registro-stato"
              data-tono={avviso || !acquistabile(riga.validazione) ? "arancio" : "verde"}
              title={avviso ?? undefined}>{avviso ? t("Da verificare") : preparazione ?? t("Pronto da ordinare")}</span> : "—"}</td>,
          })}
          </tr>;
        })}</tbody>)}
      </table>
    </div>}
    {(pagina > 1 || altre) && <nav aria-label={t("Pagine dei materiali")} className="generale-registro-pagine flex items-center justify-between gap-2 border-t px-3 py-1">
      <span className="text-xs text-muted-foreground">{righe.length > 0 ? t("Pagina {pagina} · Righe {da}–{a}", { pagina, da: (pagina - 1) * RIGHE_REGISTRO + 1, a: (pagina - 1) * RIGHE_REGISTRO + righe.length }) : t("Pagina {pagina}", { pagina })}</span>
      <div className="flex gap-1">
        <Button type="button" size="sm" variant="outline" className="h-8" disabled={pagina <= 1} onClick={() => sfoglia(pagina - 1)}>
          <ChevronLeft className="size-4" aria-hidden="true" /> {t("Indietro")}
        </Button>
        <Button type="button" size="sm" variant="outline" className="h-8" disabled={!altre} onClick={() => sfoglia(pagina + 1)}>
          {t("Avanti")} <ChevronRight className="size-4" aria-hidden="true" />
        </Button>
      </div>
    </nav>}
      </div>
    </div>
    {riserva && <RiservaMaterialeOperazione generaleId={generale.id} {...riserva} chiudi={() => setRiserva(undefined)} salvata={q => {
      setEsitoRiserva(q === 0 ? t("Riserva liberata per {commessa}.", { commessa: riserva.commessa })
        : t("{quantita} riservati a {commessa}.", { quantita: quantita(q, riserva.riga), commessa: riserva.commessa }));
      setRiserva(undefined);
    }} />}
    {ripartisci && genera && <RipartizioneComputoOperazione riepilogo={riepilogo} edifici={edificioDi} chiudi={() => setRipartisci(false)} genera={genera} />}
    {acquisti && puoComprare && <AcquistiMaterialiOperazione riepilogo={riepilogo} edificio={edificio} ricerca={ricerca}
      idsGruppo={gruppo ? new Set(gruppo.articoli) : undefined} chiudi={() => setAcquisti(false)} />}
    {proposte && apriProposte && <ProposteMaterialiOperazione riepilogo={riepilogo} edificio={edificio} edifici={edificioDi}
      chiudi={() => setProposte(false)} apri={(id, fase) => { setProposte(false); apriProposte(id, fase); }} />}
    <Dialog open={!!genera && destinazione !== null} onOpenChange={aperto => { if (!aperto) setDestinazione(null); }}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>{t("Genera materiali dal computo")}</DialogTitle>
          <DialogDescription>{t("Scegli dove preparare le proposte. Puoi rivederle prima di aggiungerle agli articoli.")}</DialogDescription>
        </DialogHeader>
        <AmbitoOperazione fissi={[{ id: generale.id, nome: t("Commessa generale"), codice: generale.codice }]}
          figlie={opzioniDestinazione} etichetta={t("Destinazione dei materiali")} valore={destinazione ?? ""} onChange={setDestinazione} />
        <DialogFooter>
          <Button type="button" disabled={!sceltaValida} onClick={() => {
            if (!destinazione || !sceltaValida) return;
            setDestinazione(null);
            genera?.(destinazione);
          }}>{t("Continua al computo")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  </section>;
}
