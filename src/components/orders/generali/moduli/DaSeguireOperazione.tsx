import { useState } from "react";
import { ArrowUpRight, CalendarClock, ChevronLeft, ChevronRight, ClipboardList, ListChecks, ListTree, PackageCheck, PackageSearch, Truck, Wallet, type LucideIcon } from "lucide-react";
import { Link, useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import { Skeleton } from "@/components/ui/skeleton";
import { UniformSelect } from "@/components/ui/uniform-select";
import { useCassaOperazione } from "@/hooks/useCassaOperazione";
import { useFasiConsegna, useReferentiPriorita } from "@/hooks/useDettagliPrioritaOperazione";
import type { MovimentiOperazione } from "@/hooks/useMovimentiOperazione";
import { aggiungiGiorni, fasiCronoprogramma, giornoLocale, lavoroRealeFasi, ritardoFase } from "@/lib/orders/cronoprogramma";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { CATEGORIE_PRIORITA, nelPeriodoRegistro, RIGHE_REGISTRO, type CategoriaPriorita, type PeriodoRegistro } from "@/lib/orders/generali/registroOperazione";
import { planningDay } from "@/lib/orders/planning";
import { formattaFabbisogno, MOTIVI_FABBISOGNO, type ConsegnaFase } from "@/lib/orders/generali/consegneFasi";
import { formatCurrency } from "@/lib/formatters";
import { dataBreve } from "../piano/formato";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { useTabellaAScelta } from "@/components/tabelle/useTabellaAScelta";
import { SceltaColonne } from "@/components/tabelle/SceltaColonne";

type CommessaPriorita = { codice: string | null; nome: string | null };
type Consegna = { id: string; titolo: string };
type VocePriorita = {
  id: string;
  orderId: string | null;
  tipo: string;
  titolo: string;
  data: string | null;
  quando: string;
  prossima: string;
  icona: LucideIcon;
  ordine: number;
  dettaglio?: string;
  dataOrigine?: string | null;
  consegna?: Consegna;
  oda?: { id: string; numero: string };
} & ({ href: string; azione?: never } | { azione: () => void; href?: never });

export function DaSeguireOperazione({
  dati, riepilogo, commesse, categoria, periodo, pagina, scegliCategoria, scegliPagina,
  edifici, edificio, scegliEdificio, edificioPerCommessa, periodoControlli,
  inCaricamento, errore, riprova, apriFase, apriRapportino, consegneFasi, apriMateriali, avvisoMateriali,
}: {
  dati?: MovimentiOperazione;
  riepilogo: RiepilogoGenerale;
  commesse: ReadonlyMap<string, CommessaPriorita>;
  categoria: CategoriaPriorita;
  periodo: PeriodoRegistro;
  pagina: number;
  scegliCategoria: (categoria: CategoriaPriorita) => void;
  scegliPagina: (pagina: number) => void;
  edifici: string[];
  edificio: string;
  edificioPerCommessa: ReadonlyMap<string, string>;
  periodoControlli: React.ReactNode;
  scegliEdificio: (nome: string) => void;
  inCaricamento: boolean;
  errore: boolean;
  riprova: () => void;
  apriFase: (commessaId: string, faseId: string) => void;
  apriRapportino: (commessaId: string, rapportinoId: string) => void;
  consegneFasi?: ConsegnaFase[];
  apriMateriali?: (orderId: string, faseId: string, articolo?: string) => void;
  avvisoMateriali?: React.ReactNode;
}) {
  const t = useT();
  const [parametri] = useSearchParams();
  const [consegnaAperta, setConsegnaAperta] = useState<Consegna | null>(null);
  const vedeCassa = riepilogo.permessi.importi && riepilogo.permessi.costi;
  const piano = new URLSearchParams(parametri);
  piano.set("scheda", "piano");
  piano.set("vista-piano", "cassa");
  piano.set("cassa-base", "attesi");
  piano.set("cassa-periodo", "futuro");
  const oggi = giornoLocale(new Date().toISOString());
  const solo = (tipo: CategoriaPriorita) => categoria === "tutte" || categoria === tipo;
  const perId = new Map(dati?.fasi.map(f => [f.id, f]));
  const fasi = solo("fasi") && dati ? fasiCronoprogramma(dati.fasi.map(f => ({
    ...f, percentuale: f.percentuale ?? 0, completata_il: f.completata_il ? giornoLocale(f.completata_il) : null,
  })), lavoroRealeFasi(dati.rapportiniCronoprogramma), oggi) : [];
  const voci: VocePriorita[] = [
    ...(solo("materiali") && apriMateriali ? consegneFasi ?? [] : []).flatMap((r): VocePriorita[] => {
      if (!nelPeriodoRegistro(r.serveEntro, periodo) || (categoria === "tutte" && !r.aRischio)) return [];
      const dettaglio = r.unitaDaVerificare ? t("Unità di misura da verificare") : t("Mancano {mancanti}", { mancanti: formattaFabbisogno(r.mancanti, r.unita) });
      return [{
        id: r.id, orderId: r.orderId, titolo: r.articolo, tipo: MOTIVI_FABBISOGNO[r.motivo],
        icona: PackageSearch, ordine: r.aRischio ? 0 : 2, data: r.serveEntro,
        quando: r.serveEntro ? t("Serve entro il {data}", { data: dataBreve(r.serveEntro) }) : t("Data fabbisogno da impostare"),
        dettaglio: `${r.fase} · ${dettaglio}`, prossima: "Apri materiale",
        oda: r.oda ? { id: r.oda.id, numero: r.oda.oda_number } : undefined,
        azione: () => apriMateriali?.(r.orderId, r.idFase, r.articolo),
      }];
    }),
    ...fasi.flatMap((fase): VocePriorita[] => {
      if (fase.stato === "completata") return [];
      const ritardo = ritardoFase(fase);
      const dateDaVerificare = fase.dateIncoerenti || !fase.previstoInizio || !fase.previstoFine;
      if (!ritardo && !dateDaVerificare) return [];
      const orderId = perId.get(fase.id)!.order_id;
      const data = ritardo?.su === "inizio" ? fase.previstoInizio : fase.previstoFine ?? fase.previstoInizio;
      if (!nelPeriodoRegistro(data, periodo)) return [];
      const tipo = !ritardo ? "Date da verificare" : ritardo.su === "inizio" ? "Avvio in ritardo" : "Fine in ritardo";
      return [{
        id: fase.id, orderId, titolo: fase.nome, tipo, icona: CalendarClock, ordine: 1, data,
        quando: data ? t(ritardo?.su === "inizio" || !fase.previstoFine ? "Avvio previsto {data}" : "Fine prevista {data}", { data: dataBreve(data) }) : t("Scadenza da impostare"),
        dettaglio: ritardo ? t("+{n} gg", { n: ritardo.giorni }) : undefined,
        prossima: "Apri lavorazione",
        azione: () => apriFase(orderId, fase.id),
      }];
    }),
    ...(solo("ordini") ? (dati?.ordini ?? []) : []).map((o): VocePriorita => {
      const titolo = o.oda_number ?? t("Ordine d’acquisto");
      return {
        id: o.id, orderId: o.order_id, titolo, tipo: "Consegna in ritardo", icona: PackageCheck,
        ordine: 1, data: o.expected_delivery_date, quando: o.expected_delivery_date ? t("Attesa il {data}", { data: dataBreve(o.expected_delivery_date) }) : t("Scadenza da impostare"),
        dettaglio: o.supplier_id && dati?.fornitori[o.supplier_id] || undefined,
        href: `/azienda/ordini-acquisto/${o.id}`, prossima: "Apri ordine", consegna: { id: o.id, titolo },
      };
    }),
    ...(solo("ddt") ? (dati?.ddt ?? []) : []).map((d): VocePriorita => ({
      id: d.id, orderId: d.order_id, titolo: d.numero_ddt ?? "Bolla",
      tipo: d.stato === "non_conforme" ? "Bolla non conforme" : "Bolla da verificare",
      icona: Truck, ordine: d.stato === "non_conforme" ? 0 : 2, data: d.data_ricezione, href: `/azienda/ddt/${d.id}`,
      quando: t("Scadenza da impostare"), dataOrigine: d.data_ricezione,
      prossima: "Apri bolla",
    })),
    ...(solo("rapportini") ? (dati?.rapportini ?? []) : []).map((r): VocePriorita => ({
      id: r.id, orderId: r.order_id, titolo: r.descrizione_lavori || t("Rapportino"), tipo: "Rapportino da approvare",
      icona: ClipboardList, ordine: 2, data: r.data_lavoro,
      quando: t("Scadenza da impostare"), dataOrigine: r.data_lavoro,
      prossima: "Apri rapportino", azione: () => apriRapportino(r.order_id, r.id),
    })),
  ];
  voci.sort((a, b) => a.ordine - b.ordine || (a.data ?? "9999").localeCompare(b.data ?? "9999") || a.id.localeCompare(b.id));
  const paginate = categoria === "fasi" || categoria === "materiali";
  const mostrate = categoria === "tutte" ? voci.slice(0, 8) : paginate
    ? voci.slice((pagina - 1) * RIGHE_REGISTRO, pagina * RIGHE_REGISTRO) : voci;
  const altre = paginate ? voci.length > pagina * RIGHE_REGISTRO
    : categoria === "ordini" || categoria === "ddt" || categoria === "rapportini" ? !!dati?.pagine?.[categoria]?.altre : false;

  return (
    <section aria-labelledby="cantiere-priorita" className="overflow-hidden rounded-xl border bg-card">
      <header className="generale-registro-header">
        <h3 id="cantiere-priorita" className="flex items-center gap-2 text-sm font-semibold">
          <ListChecks className="size-4 text-primary" aria-hidden="true" /> {t("Priorità del cantiere")}
        </h3>
        <div className="generale-registro-strumenti">
          <div role="group" aria-label={t("Tipo di priorità")} className="generale-registro-categorie">
            {CATEGORIE_PRIORITA.filter(([id]) => (id !== "cassa" || vedeCassa) && (id !== "materiali" || apriMateriali)).map(([id, label]) => (
              <Button key={id} type="button" size="sm" variant={categoria === id ? "secondary" : "outline"}
                aria-pressed={categoria === id} onClick={() => scegliCategoria(id)} className="h-8 gap-1 px-2 text-xs">
                {id === "cassa" && <Wallet className="size-3.5" aria-hidden="true" />}{t(label)}
              </Button>
            ))}
          </div>
          {edifici.length > 0 && <UniformSelect aria-label={t("Edificio delle priorità")} className="h-8"
            value={edificio} onChange={event => scegliEdificio(event.target.value)}>
            <option value="">{t("Tutti gli edifici")}</option>
            {edifici.map(nome => <option key={nome} value={nome}>{nome}</option>)}
          </UniformSelect>}
          {periodoControlli}
        </div>
        {/* Il pulsantino col portafoglio (07/12/2026) andava a capo da solo sotto i filtri, accanto
            a «Cassa» con la stessa icona: ora è un collegamento dentro la vista «Cassa». */}
      </header>
      {categoria === "cassa" && vedeCassa ? (
        <ScadenzePriorita riepilogo={riepilogo} periodo={periodo} pagina={pagina} scegliPagina={scegliPagina} commesse={commesse} edificioPerCommessa={edificioPerCommessa} oggi={oggi} indicatori={piano.toString()} />
      ) : inCaricamento ? (
        <div className="p-3"><Skeleton className="h-28 w-full" /></div>
      ) : errore || !dati ? (
        <p role="alert" className="px-3 py-4 text-sm">{t("Priorità non disponibili.")} <Button size="sm" variant="link" onClick={riprova}>{t("Riprova")}</Button></p>
      ) : (
        <>
          {avvisoMateriali}
          {(categoria !== "materiali" || consegneFasi) &&
            <ListaPriorita voci={mostrate} commesse={commesse} edificioPerCommessa={edificioPerCommessa} apriConsegna={setConsegnaAperta} />}
          {categoria === "tutte" ? (
            (voci.length > 8 || Object.values(dati.pagine ?? {}).some(p => p.altre)) && (
              <p className="border-t px-3 py-2 text-xs text-muted-foreground">{t("Prime {n} priorità. Scegli una categoria per scorrere l’elenco.", { n: mostrate.length })}</p>
            )
          ) : <PaginePriorita pagina={pagina} altre={altre} righe={mostrate.length} scegliPagina={scegliPagina} />}
        </>
      )}
      <Sheet open={!!consegnaAperta} onOpenChange={open => { if (!open) setConsegnaAperta(null); }}>
        {consegnaAperta && <SheetContent className="space-y-4 p-4 sm:max-w-md sm:p-5">
          <LavorazioniConsegna consegna={consegnaAperta} commesse={commesse} apriFase={(ordineId, faseId) => {
            setConsegnaAperta(null);
            apriFase(ordineId, faseId);
          }} />
        </SheetContent>}
      </Sheet>
    </section>
  );
}

function ListaPriorita({ voci, commesse, edificioPerCommessa, apriConsegna }: {
  voci: VocePriorita[];
  commesse: ReadonlyMap<string, CommessaPriorita>;
  edificioPerCommessa: ReadonlyMap<string, string>;
  apriConsegna?: (c: Consegna) => void;
}) {
  const t = useT();
  const referenti = useReferentiPriorita(voci.flatMap(voce => voce.orderId && commesse.has(voce.orderId) ? [voce.orderId] : []));
  const mostraDate = voci.some(voce => voce.dataOrigine);
  // Tutte della stessa commessa: la colonna ripeteva «O-0002 · Via Callimaco 28» su ogni riga (07/12/2026).
  const mostraCommessa = new Set(voci.map(voce => voce.orderId ?? "")).size > 1;
  const mostraAzioni = voci.some(voce => voce.oda || (apriConsegna && voce.consegna));
  const nomeCommessa = (voce: VocePriorita) => {
    const c = voce.orderId ? commesse.get(voce.orderId) : undefined;
    return [c?.codice, c?.nome !== c?.codice ? c?.nome : undefined].filter(Boolean).join(" · ");
  };
  // Colonne a scelta e ordinamento col clic sulla testa (07/12/2026). Senza ordinamento resta
  // l'ordine delle priorità.
  const tab = useTabellaAScelta<VocePriorita>("cantiere_priorita", [
    { chiave: "elemento", titolo: t("Elemento"), prima: true, valore: (v) => v.titolo },
    { chiave: "priorita", titolo: t("Priorità"), valore: (v) => v.ordine },
    ...(mostraCommessa ? [{ chiave: "commessa", titolo: t("Commessa"), valore: nomeCommessa }] : []),
    ...(edificioPerCommessa.size > 0 ? [{ chiave: "edificio", titolo: t("Edificio"), valore: (v: VocePriorita) => (v.orderId ? edificioPerCommessa.get(v.orderId) : null) }] : []),
    ...(mostraDate ? [{ chiave: "data_documento", titolo: t("Data documento"), valore: (v: VocePriorita) => v.dataOrigine ?? null }] : []),
    { chiave: "scadenza", titolo: t("Scadenza"), valore: (v) => v.data },
    { chiave: "referente", titolo: t("Referente"), valore: (v) => (v.orderId ? referenti.data?.[v.orderId] ?? null : null) },
    ...(mostraAzioni ? [{ chiave: "azioni", titolo: t("Azioni"), ultima: true }] : []),
  ]);
  if (!voci.length) return <p className="px-3 py-4 text-sm text-muted-foreground">{t("Nessuna priorità per questo filtro.")}</p>;
  return (
    <div className="overflow-x-auto">
      <div className="flex justify-end px-2 pt-1 max-sm:hidden"><SceltaColonne colonne={tab.scelta} compatto /></div>
      <table aria-label={t("Priorità operative")} className="generale-registro-tabella generale-priorita-tabella">
        <thead><tr>{tab.teste()}</tr></thead>
        <tbody>
          {tab.ordina(voci).map(voce => {
            const commessa = voce.orderId ? commesse.get(voce.orderId) : undefined;
            const referente = voce.orderId ? referenti.data?.[voce.orderId] : undefined;
            const nome = [commessa?.codice, commessa?.nome !== commessa?.codice ? commessa?.nome : undefined].filter(Boolean).join(" · ");
            const chi = referenti.isLoading ? t("In caricamento") : referente === null ? t("Da assegnare") : referente ?? t("Non disponibile");
            const Icona = voce.icona;
            const classe = "generale-registro-testo rounded text-left font-medium text-primary hover:underline";
            const etichetta = `${voce.titolo} · ${t(voce.tipo)} · ${t(voce.prossima)}`;
            const titoloCompleto = [voce.titolo, voce.dettaglio].filter(Boolean).join(" · ");
            const contenuto = (
              <>
                {voce.titolo}
                {voce.dettaglio && <span className="ml-1.5 text-xs font-normal text-muted-foreground">· {voce.dettaglio}</span>}
              </>
            );
            return (
              <tr key={`${voce.tipo}:${voce.id}`}>
                {tab.celle({
                  elemento: <td className="generale-priorita-elemento">
                    {voce.href ? <Link to={voce.href} aria-label={etichetta} title={titoloCompleto} className={classe}>{contenuto}</Link>
                      : <button type="button" onClick={voce.azione} aria-label={etichetta} title={titoloCompleto} className={classe}>{contenuto}</button>}
                  </td>,
                  priorita: <td className="generale-priorita-stato"><span className="generale-registro-stato" data-tono={voce.tipo === "Bolla non conforme" ? "rosso" : voce.ordine <= 1 ? "arancio" : "blu"}>
                    <Icona className="size-3.5" aria-hidden="true" /> {t(voce.tipo)}
                  </span></td>,
                  commessa: <td className="generale-priorita-meta" data-etichetta={t("Commessa")} title={nome}><span className="block max-w-40 truncate">{nome || "—"}</span></td>,
                  edificio: <td className="generale-priorita-meta" data-etichetta={t("Edificio")}>{voce.orderId ? edificioPerCommessa.get(voce.orderId) ?? "—" : "—"}</td>,
                  data_documento: <td data-etichetta={t("Documento")} className="generale-priorita-meta tabular-nums text-muted-foreground">{dataBreve(voce.dataOrigine ?? null)}</td>,
                  scadenza: <td data-etichetta={t("Scadenza")} className="generale-priorita-meta text-muted-foreground">{voce.quando}</td>,
                  referente: <td className="generale-priorita-meta" data-etichetta={t("Referente")}>{nome ? chi : "—"}</td>,
                  azioni: <td className="generale-priorita-azioni" data-vuoto={!voce.oda && !(voce.consegna && apriConsegna)}>{voce.oda ? <Link className="text-xs text-primary hover:underline"
                    to={`/azienda/ordini-acquisto/${voce.oda.id}`}>{voce.oda.numero}</Link>
                    : voce.consegna && apriConsegna ? <Button type="button" size="sm" variant="outline" className="h-7 px-2 text-xs"
                      onClick={() => apriConsegna(voce.consegna!)}><ListTree className="size-3.5" aria-hidden="true" /> {t("Fasi collegate")}</Button> : "—"}</td>,
                })}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function PaginePriorita({ pagina, altre, righe, scegliPagina }: { pagina: number; altre: boolean; righe: number; scegliPagina: (p: number) => void }) {
  const t = useT();
  if (pagina === 1 && !altre) return null;
  return (
    <nav aria-label={t("Pagine delle priorità")} className="generale-registro-pagine flex flex-wrap items-center justify-between gap-2 border-t px-3 py-1">
      <span className="text-xs tabular-nums text-muted-foreground">
        {righe > 0 ? t("Pagina {pagina} · Righe {da}–{a}", { pagina, da: (pagina - 1) * RIGHE_REGISTRO + 1, a: (pagina - 1) * RIGHE_REGISTRO + righe }) : t("Pagina {pagina}", { pagina })}
      </span>
      <div className="flex gap-1">
        {pagina > 1 && righe === 0 && <Button type="button" size="sm" variant="ghost" className="h-8" onClick={() => scegliPagina(1)}>{t("Prima pagina")}</Button>}
        <Button type="button" size="sm" variant="outline" className="h-8" disabled={pagina <= 1}
          onClick={() => scegliPagina(pagina - 1)}><ChevronLeft className="size-4" aria-hidden="true" /> {t("Indietro")}</Button>
        <Button type="button" size="sm" variant="outline" className="h-8" disabled={!altre}
          onClick={() => scegliPagina(pagina + 1)}>{t("Avanti")} <ChevronRight className="size-4" aria-hidden="true" /></Button>
      </div>
    </nav>
  );
}

function LavorazioniConsegna({ consegna, commesse, apriFase }: {
  consegna: Consegna;
  commesse: ReadonlyMap<string, CommessaPriorita>;
  apriFase: (commessaId: string, faseId: string) => void;
}) {
  const t = useT();
  const q = useFasiConsegna(consegna.id, new Set(commesse.keys()));
  return (
    <>
      <SheetHeader className="pr-8 text-left">
        <SheetTitle>{t("Lavorazioni collegate")}</SheetTitle>
        <SheetDescription>{t("{titolo} · Associazioni dalle righe materiali", { titolo: consegna.titolo })}</SheetDescription>
      </SheetHeader>
      {q.isLoading ? <Skeleton className="h-20 w-full" /> : q.isError ? (
        <p role="alert" className="text-sm">{t("Lavorazioni non disponibili.")} <Button size="sm" variant="link" onClick={() => void q.refetch()}>{t("Riprova")}</Button></p>
      ) : q.data?.length ? (
        <ul className="divide-y rounded-lg border">
          {q.data.map(f => <li key={f.id}>
            <button type="button" className="flex w-full items-center justify-between gap-2 p-3 text-left hover:bg-muted/40" onClick={() => apriFase(f.order_id, f.id)}>
              <span><span className="block text-sm font-medium">{f.name}</span><span className="text-xs text-muted-foreground">{commesse.get(f.order_id)?.nome}</span></span>
              <ArrowUpRight className="size-4 text-primary" aria-hidden="true" />
            </button>
          </li>)}
        </ul>
      ) : <p className="text-sm text-muted-foreground">{t("Nessuna fase collegata alle righe di questo ordine.")}</p>}
      <Button asChild size="sm" variant="outline"><Link to={`/azienda/ordini-acquisto/${consegna.id}`}>{t("Apri ordine")}</Link></Button>
    </>
  );
}

function ScadenzePriorita({ riepilogo, periodo, pagina, scegliPagina, commesse, edificioPerCommessa, oggi, indicatori }: {
  riepilogo: RiepilogoGenerale;
  periodo: PeriodoRegistro;
  pagina: number;
  scegliPagina: (pagina: number) => void;
  commesse: ReadonlyMap<string, CommessaPriorita>;
  edificioPerCommessa: ReadonlyMap<string, string>;
  oggi: string;
  /** Indirizzo (search) di «Cassa e indicatori» nel piano economico. */
  indicatori?: string;
}) {
  const t = useT();
  const q = useCassaOperazione(riepilogo);
  if (q.isLoading) return <div className="p-3"><Skeleton className="h-28 w-full" /></div>;
  if (q.isError) return <p role="alert" className="p-3 text-sm">{t("Scadenze di cassa non disponibili.")} <Button size="sm" variant="link" onClick={q.refetch}>{t("Riprova")}</Button></p>;
  const predefinito = !periodo.dal && !periodo.al;
  const intervallo = predefinito ? { dal: "", al: aggiungiGiorni(oggi, 30) } : periodo;
  const scadenze = [...new Map(q.previsti.map(m => [m.id, m])).values()].filter(m => !m.possibleDuplicate);
  const dataScadenza = (data: string | null) => data?.startsWith("9999") ? "" : planningDay(data);
  const senzaData = scadenze.filter(m => !dataScadenza(m.date)).length;
  const voci = scadenze.flatMap((m): VocePriorita[] => {
    const data = dataScadenza(m.date);
    if (!data || !nelPeriodoRegistro(data, intervallo)) return [];
    const entrata = m.direction === "in";
    return [{
      id: m.id, orderId: m.orderId ?? null, titolo: m.description, tipo: entrata ? "Incasso atteso" : "Pagamento atteso", icona: Wallet,
      ordine: 0, data, quando: t(data < oggi ? "Scaduto il {data}" : "Scade il {data}", { data: dataBreve(data) }),
      dettaglio: [formatCurrency(m.cents / 100), m.estimated && t("Stimato"), m.counterparty].filter(Boolean).join(" · "),
      prossima: m.href === "/azienda/costi" && m.costId ? "Apri costo" : "Apri fonte",
      href: m.href === "/azienda/costi" && m.costId ? `/azienda/costi?costo=${encodeURIComponent(m.costId)}` : m.href,
    }];
  }).sort((a, b) => a.data!.localeCompare(b.data!) || a.id.localeCompare(b.id));
  const mostrate = voci.slice((pagina - 1) * RIGHE_REGISTRO, pagina * RIGHE_REGISTRO);
  const daRiconciliare = q.previsti.length - scadenze.length;
  return (
    <>
      <p className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b px-3 py-2 text-xs text-muted-foreground">
        <span>{t(predefinito ? "Cassa dell’intera operazione · Scadute e prossimi 30 giorni · IVA inclusa" : "Cassa dell’intera operazione · Periodo selezionato · IVA inclusa")}</span>
        {indicatori !== undefined && <Link to={{ search: indicatori }} className="generale-text-link inline-flex items-center gap-1">
          {t("Cassa e indicatori")} <ArrowUpRight className="size-3" aria-hidden="true" />
        </Link>}
      </p>
      <ListaPriorita voci={mostrate} commesse={commesse} edificioPerCommessa={edificioPerCommessa} />
      {(senzaData > 0 || daRiconciliare > 0 || q.avvisi.length > 0) && <p role="status" className="border-t px-3 py-2 text-xs text-amber-800 dark:text-amber-300">
        {[senzaData > 0 && t("{n} senza data", { n: senzaData }), daRiconciliare > 0 && t("{n} da riconciliare", { n: daRiconciliare }), ...q.avvisi].filter(Boolean).join(" · ")}
      </p>}
      <PaginePriorita pagina={pagina} altre={voci.length > pagina * RIGHE_REGISTRO} righe={mostrate.length} scegliPagina={scegliPagina} />
    </>
  );
}
