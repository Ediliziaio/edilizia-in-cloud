/**
 * RegistroPagamenti — chi ha pagato e chi no, mese per mese.
 *
 * Una riga per CLIENTE (contact_id: chi compra tre servizi è uno solo), una
 * colonna per mese. Il pagamento si segna cliccando la casella; il nome apre la
 * scheda coi contratti. In cima chi deve ancora pagare.
 */
import { useCallback, useMemo, useState } from "react";
import { AlertTriangle, CalendarClock, CalendarX2, ChevronLeft, ChevronRight, Loader2, Plus, Search, Send, Users } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { BarraElenco, RICERCA_ELENCO } from "@/components/orders/BarraElenco";
import { TENDINA_STATO_BARRA } from "@/components/orders/TestataScheda";
import { cn } from "@/lib/utils";
import { CasellaMese } from "./CasellaMese";
import { IncassoPiuMesiDialog } from "./IncassoPiuMesiDialog";
import { SollecitoDialog } from "./SollecitoDialog";
import { SchedaClienteServizi, type AzioniContratto, type ClienteRegistro } from "./SchedaClienteServizi";
import { CONTO_VUOTO, caselleMesi, daSollecitareOggi, finestraMesi, giorniAllaScadenza, giorniRitardo, mesiDaRegistrare, incassiScoperti, ricorrenteMese, seguitoCliente, sollecitabile, sommaConti, urgenza, type ContoContratto, type EventoCliente, type IncassoRegistro, type Promessa } from "./contiServizi";
import { cifra, eur, giornoMese, meseAnno, meseBreve, oggiLocale, testoScadenza, type ContrattoRiga, type Servizio } from "./formatoServizi";

const MESI = 6;
const ORDINE_STATO: Record<string, number> = { attivo: 0, pausa: 1, cessato: 2 };
type Filtro = "tutti" | "debito" | "sollecitare" | "scadenza" | "mancanti" | "fermi";

interface Props<T extends ContrattoRiga> extends AzioniContratto<T> {
  contratti: T[];
  incassi: IncassoRegistro[];
  /** solleciti e promesse, di tutti i clienti */
  eventi: EventoCliente[];
  conti: Map<string, ContoContratto>;
  servizi: Servizio[];
  meseCorrente: string;
  isLoading: boolean;
  isError: boolean;
  /** l'ultima rilettura non è riuscita: si vedono i dati di prima */
  nonAggiornato: boolean;
  onRiprova: () => void;
  onNuovo: () => void;
  onFatto: () => void;
}

export function RegistroPagamenti<T extends ContrattoRiga>({ contratti, incassi, eventi, conti, servizi, meseCorrente, isLoading, isError, nonAggiornato, onRiprova, onNuovo, onFatto, ...azioni }: Props<T>) {
  const [cerca, setCerca] = useState("");
  const [servizio, setServizio] = useState("tutti");
  const [filtro, setFiltro] = useState<Filtro>("tutti");
  const [indietro, setIndietro] = useState(0);
  const [apertoId, setApertoId] = useState<string | null>(null);
  const [sollecitoId, setSollecitoId] = useState<string | null>(null);
  const [piuMesiId, setPiuMesiId] = useState<string | null>(null);
  const oggi = oggiLocale();
  const perServizio = useMemo(() => new Map(servizi.map((s) => [s.id, s])), [servizi]);
  const perContratto = useMemo(() => {
    const m = new Map<string, IncassoRegistro[]>();
    for (const b of incassi) m.set(b.service_client_id, [...(m.get(b.service_client_id) ?? []), b]);
    return m;
  }, [incassi]);
  const mesi = useMemo(() => finestraMesi(meseCorrente, MESI, indietro), [meseCorrente, indietro]);
  const primoMese = useMemo(() => [...contratti.map((c) => c.data_inizio ?? ""), ...incassi.map((b) => b.periodo)].filter(Boolean).sort()[0]?.slice(0, 7), [contratti, incassi]);

  const eventiCliente = useMemo(() => {
    const m = new Map<string, EventoCliente[]>();
    for (const e of eventi) m.set(e.contact_id, [...(m.get(e.contact_id) ?? []), e]);
    return m;
  }, [eventi]);

  const raggruppa = useCallback((elenco: T[]) => {
    const gruppi = new Map<string, T[]>();
    for (const r of elenco) {
      const chiave = r.contact_id ?? r.id;
      gruppi.set(chiave, [...(gruppi.get(chiave) ?? []), r]);
    }
    return [...gruppi.entries()].map(([id, rs]): ClienteRegistro<T> => {
      const righe = [...rs].sort((a, b) => (ORDINE_STATO[a.stato] ?? 9) - (ORDINE_STATO[b.stato] ?? 9) || (b.data_inizio ?? "").localeCompare(a.data_inizio ?? ""));
      const conto = sommaConti(righe.map((r) => conti.get(r.id) ?? CONTO_VUOTO));
      const suoi = eventiCliente.get(id) ?? [];
      const seguito = seguitoCliente(suoi, incassiScoperti(righe.flatMap((r) => perContratto.get(r.id) ?? []), meseCorrente), oggi);
      return {
        id, righe, nome: righe[0].cliente_nome,
        attivi: righe.filter((r) => r.stato === "attivo").length,
        alMese: righe.reduce((t, r) => t + ricorrenteMese(r), 0),
        mancanti: righe.reduce((t, r) => t + mesiDaRegistrare(r, (perContratto.get(r.id) ?? []).map((b) => b.periodo), meseCorrente).length, 0),
        conto, ritardo: giorniRitardo(conto.scopertoDa, oggi),
        ...seguito, eventi: suoi,
        daSollecitare: daSollecitareOggi(conto.inRitardo, seguito.promessa, seguito.sollecitato, oggi),
        scadenza: righe.flatMap((r) => { const giorni = giorniAllaScadenza(r, oggi); return giorni == null ? [] : [{ contratto: r, data: r.scadenza!, giorni }]; }).sort((a, b) => a.giorni - b.giorni)[0] ?? null,
      };
    // In cima chi non ha mantenuto la promessa, poi chi è in ritardo da più tempo.
    }).sort((a, b) => urgenza(b.ritardo, b.promessa) - urgenza(a.ritardo, a.promessa) || b.ritardo - a.ritardo || b.conto.daIncassare - a.conto.daIncassare || Number(!!b.scadenza) - Number(!!a.scadenza) || Number(b.attivi > 0) - Number(a.attivi > 0) || b.alMese - a.alMese || a.nome.localeCompare(b.nome, "it"));
  }, [conti, perContratto, eventiCliente, meseCorrente, oggi]);
  const tutti = useMemo(() => raggruppa(contratti), [raggruppa, contratti]);
  // Col filtro restano solo i contratti di quel servizio: caselle e totali non devono contare gli altri.
  const filtrati = useMemo(() => (servizio === "tutti" ? tutti : raggruppa(contratti.filter((c) => c.product_line_id === servizio))), [raggruppa, tutti, contratti, servizio]);

  const passa = (c: ClienteRegistro<T>, f: Filtro) => f === "tutti" || (f === "debito" ? c.conto.daIncassare > 0 : f === "sollecitare" ? c.daSollecitare : f === "scadenza" ? !!c.scadenza : f === "mancanti" ? c.mancanti > 0 : c.attivi === 0);
  const visibili = useMemo(() => {
    const parole = cerca.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return filtrati.filter((c) => {
      const testo = c.righe.map((r) => `${r.cliente_nome} ${r.commerciale ?? ""} ${perServizio.get(r.product_line_id)?.nome ?? ""}`).join(" ").toLowerCase();
      return parole.every((p) => testo.includes(p));
    });
  }, [filtrati, perServizio, cerca]);
  const righe = visibili.filter((c) => passa(c, filtro)).map((c) => ({ c, caselle: caselleMesi(c.righe, perContratto, mesi, meseCorrente) }));
  const totali = mesi.map((_, i) => righe.reduce((t, r) => ({ dovuto: t.dovuto + r.caselle[i].dovuto, incassato: t.incassato + r.caselle[i].incassato }), { dovuto: 0, incassato: 0 }));
  const cliente = (id: string | null) => tutti.find((c) => c.id === id) ?? null;

  if (isLoading) return <div className="flex justify-center py-16 text-muted-foreground"><Loader2 className="h-5 w-5 animate-spin" /></div>;
  if (isError) return (
    <div className="flex flex-col items-center gap-3 rounded-xl border py-14 text-center">
      <AlertTriangle className="h-9 w-9 text-orange-500/60" />
      <p className="text-sm text-muted-foreground">Non riesco a leggere contratti e incassi.</p>
      <Button variant="outline" size="sm" onClick={onRiprova}>Riprova</Button>
    </div>
  );
  if (!contratti.length) return (
    <div className="flex flex-col items-center gap-3 rounded-xl border px-4 py-14 text-center">
      <Users className="h-9 w-9 text-muted-foreground/40" />
      <p className="max-w-md text-sm text-muted-foreground">Ancora nessun contratto. Nascono da un'opportunità vinta nel CRM, oppure li crei da qui.</p>
      <Button variant="outline" size="sm" onClick={onNuovo}><Plus className="h-4 w-4" /> Nuovo contratto</Button>
    </div>
  );

  const gg = (n: number) => `${n} ${n === 1 ? "giorno" : "giorni"}`;
  const parole = (p: Promessa) => `${p.mancata ? "promesso il" : "paga il"} ${giornoMese(p.data)}`;
  const tinta = (p: Promessa) => (p.mancata ? "font-semibold text-red-700 dark:text-red-300" : "font-medium text-primary");
  const tintaScadenza = (giorni: number) => cn("font-medium", giorni < 0 ? "text-red-700 dark:text-red-300" : "text-orange-700 dark:text-orange-300");
  const daReg = (n: number) => `${n} ${n === 1 ? "mese" : "mesi"} da registrare`;
  const serviziDi = (c: ClienteRegistro<T>) => [...new Set(c.righe.map((r) => r.product_line_id))].map((id) => perServizio.get(id));
  const casella = (c: ClienteRegistro<T>, k: (typeof righe)[number]["caselle"][number]) => (
    <CasellaMese casella={k} nome={c.nome} meseCorrente={meseCorrente} servizi={perServizio} onFatto={onFatto} onDettagli={azioni.onIncassi} />
  );

  return (
    <div className="space-y-3">
      {nonAggiornato && <p role="status" className="flex flex-wrap items-center gap-x-2 rounded-lg border border-orange-200 bg-orange-50 px-3 py-1.5 text-sm text-orange-800 dark:border-orange-900 dark:bg-orange-500/20 dark:text-orange-200">Non riesco ad aggiornare: questi numeri possono essere vecchi. <button type="button" className="font-medium underline" onClick={onRiprova}>Riprova</button></p>}
      <BarraElenco label="Ricerca e filtri" classeFiltri="max-sm:flex-wrap">
        <div className={cn(RICERCA_ELENCO, "max-sm:basis-full")}>
          <Search aria-hidden className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca cliente…" aria-label="Cerca cliente, servizio o commerciale" className="h-8 pl-8 text-xs" />
        </div>
        <Select value={filtro} onValueChange={(v) => setFiltro(v as Filtro)}>
          <SelectTrigger className={cn(TENDINA_STATO_BARRA, "max-sm:w-auto max-sm:flex-1")} aria-label="Situazione del cliente"><SelectValue /></SelectTrigger>
          <SelectContent>
            {([["tutti", "Tutti"], ["debito", "Da incassare"], ["sollecitare", "Da sollecitare"], ["mancanti", "Da registrare"], ["scadenza", "In scadenza"], ["fermi", "Fermi"]] as const)
              // Le scadenze si propongono solo quando ce n'è una.
              .filter(([v]) => v !== "scadenza" || filtro === v || visibili.some((c) => passa(c, v))).map(([v, l]) => (
              <SelectItem key={v} value={v} title={v === "sollecitare" ? "Promessa non mantenuta, o in ritardo e non sentiti da almeno 7 giorni" : v === "scadenza" ? "Contratti che scadono entro 30 giorni o già scaduti" : undefined}>
                {l} ({visibili.filter((c) => passa(c, v)).length})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        <Select value={servizio} onValueChange={setServizio}>
          <SelectTrigger className={cn(TENDINA_STATO_BARRA, "max-sm:w-auto max-sm:flex-1")} aria-label="Servizio"><SelectValue /></SelectTrigger>
          <SelectContent>
            <SelectItem value="tutti">Tutti i servizi</SelectItem>
            {servizi.map((s) => <SelectItem key={s.id} value={s.id}>{s.nome}</SelectItem>)}
          </SelectContent>
        </Select>
      </BarraElenco>

      {righe.length === 0 ? (
        <p className="rounded-xl border py-12 text-center text-sm text-muted-foreground">{filtro === "debito" && !cerca && servizio === "tutti" ? "Hanno pagato tutti: niente da incassare." : filtro === "mancanti" && !cerca && servizio === "tutti" ? "Tutti i mesi sono registrati." : filtro === "sollecitare" && !cerca && servizio === "tutti" ? "Oggi non c'è nessuno da sollecitare." : filtro === "scadenza" && !cerca && servizio === "tutti" ? "Nessun contratto in scadenza." : "Nessun cliente corrisponde ai filtri."}</p>
      ) : <>
        {/* Da telefono: una riga per cliente; i mesi e il pagamento stanno nella scheda. */}
        <ul className="divide-y rounded-xl border bg-card md:hidden">
          {righe.map(({ c, caselle }) => (
            <li key={c.id}>
              <button type="button" onClick={() => setApertoId(c.id)} className={cn("flex w-full items-center gap-3 px-3 py-2.5 text-left", c.attivi === 0 && c.conto.daIncassare === 0 && "opacity-60")}>
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-sm font-semibold">{c.nome}</span>
                  <span className="mt-1.5 flex gap-1" aria-hidden="true">
                    {caselle.map((k) => (
                      <span key={k.periodo} className={cn("h-2 w-5 rounded-sm",
                        (k.stato === "vuoto" || k.stato === "esente") && "bg-muted", k.stato === "manca" && "border border-dashed border-muted-foreground/50",
                        k.stato === "incassato" && "bg-emerald-500", k.stato === "parziale" && cn("bg-gradient-to-r from-emerald-500 from-50% to-50%", k.periodo.slice(0, 7) < meseCorrente ? "to-red-500" : "to-orange-400"),
                        k.stato === "dovuto" && (k.periodo.slice(0, 7) < meseCorrente ? "bg-red-500" : "bg-orange-400"))} />
                    ))}
                  </span>
                </span>
                <span className="shrink-0 text-right leading-tight">
                  {c.conto.daIncassare > 0 ? <>
                    <span className="block text-sm font-bold tabular-nums text-orange-700 dark:text-orange-300">{eur(c.conto.daIncassare)}</span>
                    {c.promessa ? <span className={cn("text-[11px]", tinta(c.promessa))}>{parole(c.promessa)}</span> : c.ritardo > 0 ? <span className="text-[11px] text-red-700 dark:text-red-300">{gg(c.ritardo)} di ritardo</span> : <span className="text-[11px] text-muted-foreground">questo mese</span>}
                  </> : <span className="text-xs text-muted-foreground">{c.mancanti > 0 ? daReg(c.mancanti) : c.attivi === 0 ? "fermo" : "in regola"}</span>}
                  {c.conto.daIncassare > 0 && c.mancanti > 0 && <span className="block text-[11px] text-muted-foreground">{daReg(c.mancanti)}</span>}
                  {c.scadenza && <span className={cn("block text-[11px]", tintaScadenza(c.scadenza.giorni))}>{testoScadenza(c.scadenza.data, c.scadenza.giorni)}</span>}
                </span>
                <ChevronRight className="h-4 w-4 shrink-0 text-muted-foreground" />
              </button>
            </li>
          ))}
        </ul>

        <div className="hidden overflow-x-auto rounded-xl border bg-card md:block">
          <table className="w-full min-w-[46rem] xl:min-w-[58rem] table-fixed border-separate border-spacing-0">
            <colgroup><col className="w-56 xl:w-80" />{mesi.map((m) => <col key={m} />)}<col className="w-32 xl:w-48 min-[1400px]:w-60" /></colgroup>
            <thead>
              <tr className="[&>th]:border-b [&>th]:align-bottom">
                <th scope="col" className="sticky left-0 z-10 bg-card px-3 py-1.5 text-left">
                  <span className="flex items-center gap-1">
                    <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Mesi precedenti" disabled={!primoMese || mesi[0].slice(0, 7) <= primoMese} onClick={() => setIndietro((n) => n + 3)}><ChevronLeft className="h-4 w-4" /></Button>
                    <Button variant="outline" size="icon" className="h-7 w-7" aria-label="Mesi successivi" disabled={indietro === 0} onClick={() => setIndietro((n) => Math.max(0, n - 3))}><ChevronRight className="h-4 w-4" /></Button>
                    <span className="ml-1.5 text-xs font-normal text-muted-foreground">{meseAnno(mesi[0])} – {meseAnno(mesi[MESI - 1])}</span>
                  </span>
                </th>
                {mesi.map((m, i) => {
                  const t = totali[i];
                  return (
                    <th key={m} scope="col" className="px-0.5 py-1.5 text-center font-normal">
                      <span className={cn("block text-xs uppercase tracking-wide", m.slice(0, 7) === meseCorrente ? "font-bold text-foreground" : "font-medium text-muted-foreground")}>{meseBreve(m)}</span>
                      <span className="mt-1 block h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden="true">
                        <span className={cn("flex h-full", t.dovuto > 0 && "bg-orange-400")}><span className="bg-emerald-500" style={{ width: `${t.dovuto > 0 ? Math.min(100, (t.incassato / t.dovuto) * 100) : 0}%` }} /></span>
                      </span>
                      <span className="mt-0.5 block truncate text-[11px] tabular-nums text-muted-foreground">{t.dovuto > 0 ? <>{cifra(t.incassato)}<span className="hidden xl:inline"> di {cifra(t.dovuto)}</span></> : "—"}</span>
                    </th>
                  );
                })}
                <th scope="col" className="px-3 py-1.5 text-right text-xs font-medium text-muted-foreground">Da incassare</th>
              </tr>
            </thead>
            <tbody>
              {righe.map(({ c, caselle }) => (
                <tr key={c.id} className="group [&:not(:last-child)>*]:border-b">
                  <th scope="row" className="sticky left-0 z-10 bg-card p-0 text-left font-normal">
                    <button type="button" onClick={() => setApertoId(c.id)} className={cn("flex h-9 w-full items-center gap-2 px-3 text-left hover:bg-muted/50", c.attivi === 0 && "opacity-60")}>
                      <span className="flex shrink-0 gap-0.5">
                        {serviziDi(c).map((s, i) => <span key={s?.id ?? i} title={s?.nome} className="h-2 w-2 shrink-0 rounded-full" style={{ background: s?.colore ?? "hsl(var(--chart-1))" }} />)}
                      </span>
                      <span className="min-w-0 flex-1 truncate text-sm font-semibold" title={c.nome}>{c.nome}</span>
                      {c.scadenza ? <span className={cn("shrink-0 text-xs", tintaScadenza(c.scadenza.giorni))} title={[perServizio.get(c.scadenza.contratto.product_line_id)?.nome, testoScadenza(c.scadenza.data, c.scadenza.giorni), c.alMese > 0 && `${eur(c.alMese)} al mese`].filter(Boolean).join(" · ")}><CalendarX2 className="h-3.5 w-3.5 xl:hidden" aria-hidden /><span className="max-xl:sr-only">{testoScadenza(c.scadenza.data, c.scadenza.giorni)}</span></span>
                      : <span className="hidden shrink-0 text-xs tabular-nums text-muted-foreground xl:inline">{c.attivi === 0 ? (c.righe.some((r) => r.stato === "pausa") ? "In pausa" : "Chiuso") : c.alMese > 0 ? `${eur(c.alMese)} al mese` : c.righe.length === 1 ? "1 servizio" : `${c.righe.length} servizi`}</span>}
                    </button>
                  </th>
                  {caselle.map((k) => <td key={k.periodo} className="px-0.5 py-0.5">{casella(c, k)}</td>)}
                  <td className="whitespace-nowrap px-3 text-right text-[11px] text-muted-foreground"><span className="flex items-center justify-end">
                    {c.mancanti > 0 && <span className={c.ritardo > 0 || c.promessa ? "hidden" : c.conto.daIncassare > 0 ? "mr-2 hidden xl:inline" : ""}>{c.mancanti} <span className="hidden xl:inline">{c.mancanti === 1 ? "mese" : "mesi"} </span>da registrare</span>}
                    {c.conto.daIncassare > 0 ? <>
                      {c.promessa && <span className={cn("mr-1 xl:hidden", tinta(c.promessa))} title={[parole(c.promessa), c.promessa.nota].filter(Boolean).join(" · ")}><CalendarClock className="h-3.5 w-3.5" aria-hidden /><span className="sr-only">{parole(c.promessa)}</span></span>}
                      {c.promessa ? <span className={cn("mr-2 hidden xl:inline", tinta(c.promessa))} title={[c.promessa.nota, c.ritardo > 0 && `${gg(c.ritardo)} di ritardo`].filter(Boolean).join(" · ") || undefined}>{parole(c.promessa)}</span> : c.ritardo > 0 ? <span className="mr-2 hidden text-red-700 dark:text-red-300 xl:inline" title={`In ritardo dalla fine di ${meseAnno(c.conto.scopertoDa!)}${c.mancanti > 0 ? ` · ${daReg(c.mancanti)}` : ""}`}>{gg(c.ritardo)}</span> : c.mancanti === 0 && <span className="mr-2 hidden xl:inline">questo mese</span>}
                      <span className="text-sm font-bold tabular-nums text-orange-700 dark:text-orange-300">{eur(c.conto.daIncassare)}</span>
                      {sollecitabile(c.conto.inRitardo, c.promessa) && <Button variant="ghost" size="sm" className={cn("ml-1 h-7 min-w-7 gap-1 px-1.5 text-[11px] font-normal", c.sollecitato ? "text-muted-foreground" : "text-red-700 dark:text-red-300")} title={c.sollecitato ? `Sollecitato il ${giornoMese(c.sollecitato)}` : "Prepara il sollecito"} aria-label={`Sollecita ${c.nome}${c.sollecitato ? `, sollecitato il ${giornoMese(c.sollecitato)}` : ""}`} onClick={() => setSollecitoId(c.id)}><Send className="h-3.5 w-3.5" />{c.sollecitato && <span className="hidden min-[1400px]:inline">{giornoMese(c.sollecitato)}</span>}</Button>}
                    </> : c.mancanti === 0 && (c.conto.registrati > 0 ? <span className="font-medium text-emerald-700 dark:text-emerald-400">in regola</span> : "—")}
                  </span></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </>}

      <SollecitoDialog cliente={cliente(sollecitoId)} onClose={() => setSollecitoId(null)} incassi={perContratto} meseCorrente={meseCorrente} servizi={perServizio} onFatto={onFatto} />
      <IncassoPiuMesiDialog cliente={cliente(piuMesiId)} onClose={() => setPiuMesiId(null)} incassi={perContratto} meseCorrente={meseCorrente} servizi={perServizio} onFatto={onFatto} />
      <SchedaClienteServizi onSollecita={setSollecitoId} onPiuMesi={setPiuMesiId} cliente={cliente(apertoId)} onClose={() => setApertoId(null)} mesi={finestraMesi(meseCorrente, 12)} meseCorrente={meseCorrente} incassi={perContratto} conti={conti} servizi={perServizio} onFatto={onFatto} {...azioni} />
    </div>
  );
}
