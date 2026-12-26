/**
 * /azienda/mezzi/pedaggi — i pedaggi Telepass (o, con ?tipo=carburante, i rifornimenti) del mese, ognuno col suo furgone e la sua commessa.
 *
 * La pagina è in ordine di lavoro: i Telepass senza furgone, le giornate pronte da confermare tutte insieme, quelle in
 * cui deve scegliere la persona, e in fondo i totali per commessa. Una riga è un furgone in un giorno: si decide una
 * volta e vale per tutti i suoi pedaggi. Niente qui crea un costo: la spesa è la fattura Telepass, e i totali dicono
 * come dividerla.
 */
import { useIsMobile } from "@/hooks/use-mobile";
import { TestataScheda } from "@/components/orders/TestataScheda";
import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ArrowLeft, Check, CheckCircle2, ChevronDown, ChevronLeft, ChevronRight, Copy, FileText, Fuel, Loader2, Receipt, TriangleAlert, Upload } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { BOTTONE_NUOVO, BOTTONE_SECONDARIO } from "@/components/orders/TestataScheda";
import { CommessaCombobox } from "@/components/orders/CommessaCombobox";
import { CaricaPedaggiDialog } from "@/components/mezzi/CaricaPedaggiDialog";
import { ConsumiCarburante } from "@/components/mezzi/ConsumiCarburante";
import { DividiFatturaDialog } from "@/components/mezzi/DividiFatturaDialog";
import { useFattureMezzi } from "@/hooks/useFattureMezzi";
import { useAzioniPedaggi, useMeseSenzaFile, usePedaggi, type ElencoPedaggi, type SceltaPedaggio } from "@/hooks/usePedaggi";
import { usePermissions } from "@/hooks/usePermissions";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { fattureProposte, quoteFattura, statoDivisione } from "@/lib/mezzi/fatturaMovimenti";
import { giornate, riepilogo, type FonteProva, type Giornata, type TipoMovimento } from "@/lib/mezzi/pedaggi";
import { cn } from "@/lib/utils";
import { formatData, oggiIso } from "@/types/mezzi";

type Salva = (s: SceltaPedaggio[], messaggio: string) => Promise<void>;
const spostaMese = (mese: string, n: number) => {
  const [a, m] = mese.split("-").map(Number);
  return new Date(Date.UTC(a, m - 1 + n, 1)).toISOString().slice(0, 7);
};
const fineMese = (mese: string) => new Date(Date.parse(`${spostaMese(mese, 1)}-01T00:00:00Z`) - 86_400_000).toISOString().slice(0, 10);
const Carburante = createContext(false);
/** «3 pedaggi» o «3 rifornimenti», secondo la pagina aperta. */
function useQuanti() {
  const t = useT();
  const carburante = useContext(Carburante);
  return (n: number) => (carburante ? (n === 1 ? t("1 rifornimento") : t("{n} rifornimenti", { n })) : n === 1 ? t("1 pedaggio") : t("{n} pedaggi", { n }));
}
const errore = (e: unknown) => (e instanceof Error ? e.message : "Riprova tra qualche secondo.");
const scelte = (g: Giornata, destinazione: SceltaPedaggio["destinazione"], order: string | null): SceltaPedaggio[] =>
  g.pedaggi.map((p) => ({ id: p.id, destinazione, order_id: order, mezzo_id: p.mezzo_id }));
const SELECT = "h-8 w-full min-w-0 rounded-md border bg-background px-2 text-xs max-sm:h-9";
/** Le colonne della tabella, uguali in tutti i gruppi. Sotto i 1024px ogni riga va su due colonne. */
const COLONNE = "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 lg:grid-cols-[5.5rem_minmax(0,1fr)_5rem_minmax(0,1.5fr)_minmax(0,13rem)_7rem]";

export default function MezziPedaggi() {
  const t = useT();
  const telefono = useIsMobile();
  const perms = usePermissions();
  const puoVedere = perms.isAdmin || (perms.canViewMezzi && perms.canViewOrders && perms.canViewCosts);
  const puoModificare = puoVedere && (perms.isAdmin || perms.canEditMezzi) && !perms.solaLettura;
  const [params, setParams] = useSearchParams();
  const chiesto = params.get("mese") ?? "";
  const mese = /^20\d{2}-(0[1-9]|1[0-2])$/.test(chiesto) ? chiesto : oggiIso().slice(0, 7);
  const vaiA = (m: string) => setParams((p) => { const n = new URLSearchParams(p); n.set("mese", m); return n; }, { replace: true });
  const tipo: TipoMovimento = params.get("tipo") === "carburante" ? "carburante" : "pedaggio";
  const carburante = tipo === "carburante";
  const mostra = (x: TipoMovimento) => setParams((p) => { const n = new URLSearchParams(p); if (x === "carburante") n.set("tipo", x); else n.delete("tipo"); return n; }, { replace: true });
  const [carico, setCarico] = useState(false);
  const [divido, setDivido] = useState(false);
  const { data: delMese, isLoading, error, refetch } = usePedaggi(`${mese}-01`, fineMese(mese), puoVedere, tipo);
  const manca = useMeseSenzaFile(puoVedere, tipo);
  const { decidi, annulla } = useAzioniPedaggi();

  // Le scelte dei tre mesi fino a quello aperto: da qui le strade fatte di solito. Un distributore non dice dove si lavora.
  const { data: recenti } = usePedaggi(new Date(Date.parse(`${fineMese(mese)}T00:00:00Z`) - 92 * 86_400_000).toISOString().slice(0, 10), fineMese(mese), puoModificare && !carburante);
  const data = useMemo(() => (delMese && recenti && !carburante ? { ...delMese, commesse: { ...recenti.commesse, ...delMese.commesse } } : delMese), [delMese, recenti, carburante]);
  const righe = useMemo(() => (data ? giornate(data.movimenti, data.prove, carburante ? [] : recenti?.movimenti.filter((x) => !x.order_id || data.commesse[x.order_id])) : []), [data, recenti, carburante]);
  const conti = useMemo(() => riepilogo(data?.movimenti ?? []), [data]);
  const aperte = righe.filter((g) => g.destinazione === "da_decidere" || g.destinazione === "mista");
  const pronte = aperte.filter((g) => g.destinazione === "da_decidere" && g.proposta.certezza === "sicura");
  const senzaFurgone = aperte.filter((g) => !g.mezzo_id && g.apparato);
  const daScegliere = aperte.filter((g) => !pronte.includes(g) && !senzaFurgone.includes(g));
  const decise = righe.filter((g) => !aperte.includes(g));

  // La divisione si legge dal costo della fattura, non da un segno a parte: se qualcuno la cambia da Fatture, qui si vede.
  const { data: fatture } = useFattureMezzi(mese, puoModificare && (perms.isAdmin || perms.canViewBilling) && conti.commesse.length > 0);
  const divisa = useMemo(() => {
    const ids = fatture ? fattureProposte(fatture, tipo, conti.totale, conti.commesse) : [];
    return !!fatture?.some((f) => ids.includes(f.id) && statoDivisione(f, quoteFattura(conti.commesse, conti.totale, f.imponibile)) === "divisa");
  }, [fatture, tipo, conti]);

  const salva: Salva = async (s, messaggio) => {
    try { await decidi.mutateAsync(s); toast.success(messaggio); } catch (e) { toast.error(t("Non salvato"), { description: t(errore(e)) }); }
  };
  const togliCaricamento = async (lotto: string, nome: string, decisi: number) => {
    if (!window.confirm(decisi ? t("Togliere {nome}? Si perdono anche {n} scelte già fatte.", { nome, n: decisi }) : t("Togliere {nome}?", { nome }))) return;
    try { await annulla.mutateAsync(lotto); toast.success(t("Caricamento tolto")); } catch (e) { toast.error(t("Non salvato"), { description: t(errore(e)) }); }
  };

  if (perms.isLoading) return <Attesa />;
  if (!puoVedere) return <p className="py-10 text-center text-sm text-muted-foreground">{t("Per i pedaggi servono i permessi Mezzi, Commesse e Costi.")}</p>;
  const nomeMese = new Date(`${mese}-15T12:00:00Z`).toLocaleDateString(intlCampo(), { month: "long", year: "numeric" });
  const comuni = { puoModificare, occupato: decidi.isPending, onSalva: salva };

  return (
    <Carburante.Provider value={carburante}>
    <div className="space-y-3">
      {telefono && <TestataScheda titolo={carburante ? t("Carburante") : t("Pedaggi Telepass")} icona={carburante ? Fuel : Receipt}
        nuovo={puoModificare ? { etichetta: t("Carica file"), icona: Upload, onClick: () => setCarico(true) } : undefined} />}
      <div className="flex flex-wrap items-center gap-2">
        <Button asChild size="icon" variant="ghost" className="tap-compact -ml-2 size-8 max-md:hidden">
          <Link to="/azienda/manodopera?tab=mezzi" aria-label={t("Mezzi e attrezzature")} title={t("Mezzi e attrezzature")}><ArrowLeft className="size-4" /></Link>
        </Button>
        {!telefono && <h1 className="sr-only">{carburante ? t("Carburante") : t("Pedaggi Telepass")}</h1>}
        <div role="group" aria-label={t("Cosa vuoi vedere")} className="flex rounded-lg bg-muted p-0.5">
          {([["pedaggio", t("Pedaggi")], ["carburante", t("Carburante")]] as const).map(([x, nome]) => (
            <button key={x} type="button" aria-pressed={tipo === x} onClick={() => mostra(x)}
              className={cn("tap-compact rounded-md px-3 py-1 text-sm font-semibold text-muted-foreground", tipo === x && "bg-card text-foreground shadow-sm")}>{nome}</button>
          ))}
        </div>
        <div className="ml-2 flex items-center rounded-lg border bg-card max-sm:ml-0 max-sm:w-full max-sm:justify-between">
          <Button size="icon" variant="ghost" className="size-8" aria-label={t("Mese prima")} onClick={() => vaiA(spostaMese(mese, -1))}><ChevronLeft className="size-4" /></Button>
          <span className="min-w-[7.5rem] text-center text-sm font-medium first-letter:uppercase" aria-live="polite">{nomeMese}</span>
          <Button size="icon" variant="ghost" className="size-8" aria-label={t("Mese dopo")} onClick={() => vaiA(spostaMese(mese, 1))}><ChevronRight className="size-4" /></Button>
        </div>
        {!!data?.movimenti.length && (
          <div className="ml-auto flex items-center gap-1.5 max-sm:ml-0 max-sm:w-full">
            <Popover>
              <PopoverTrigger asChild>
                <Button size="sm" variant="outline" className={cn(BOTTONE_SECONDARIO, "max-sm:h-9 max-sm:flex-1")}>
                  <FileText aria-hidden="true" />{t("File caricati")}<span className="font-semibold tabular-nums">{data.caricamenti.length}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent align="end" className="max-h-[60vh] w-[min(24rem,calc(100vw-2rem))] overflow-y-auto p-2">
                <ul className="divide-y text-sm">
                  {data.caricamenti.map((c) => (
                    <li key={c.lotto} className="flex items-center gap-2 px-1 py-1.5">
                      <span className="min-w-0 flex-1"><span className="block truncate" title={c.nome_file}>{c.nome_file}</span>
                        <span className="text-xs text-muted-foreground"><Quanti n={c.movimenti} /></span></span>
                      {puoModificare && <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={annulla.isPending} onClick={() => void togliCaricamento(c.lotto, c.nome_file, c.decisi)}>{t("Togli")}</Button>}
                    </li>
                  ))}
                </ul>
              </PopoverContent>
            </Popover>
            {puoModificare && !telefono && <Button size="sm" className={BOTTONE_NUOVO} onClick={() => setCarico(true)}><Upload className="size-3.5" />{t("Carica file")}</Button>}
          </div>
        )}
      </div>

      {manca && manca !== mese && (
        <button type="button" onClick={() => vaiA(manca)} className="tap-compact flex items-center gap-1.5 text-left text-sm font-medium text-orange-800 hover:underline dark:text-orange-300">
          <TriangleAlert className="size-4 shrink-0" aria-hidden="true" />{t("Manca il file di {mese}", { mese: new Date(`${manca}-15T12:00:00Z`).toLocaleDateString(intlCampo(), { month: "long" }) })}
        </button>
      )}

      {error ? (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-4 text-sm">
          <p>{t(errore(error))}</p><Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
        </div>
      ) : isLoading || !data ? <Attesa /> : data.movimenti.length === 0 ? (
        <div className="rounded-xl border bg-card px-4 py-10 text-center">
          <Receipt className="mx-auto size-8 text-orange-600" aria-hidden="true" />
          <h2 className="mt-3 font-semibold">{carburante ? t("Nessun rifornimento in questo mese") : t("Nessun pedaggio in questo mese")}</h2>
          <p className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{carburante ? t("Carica il file della carta carburante: ogni rifornimento trova il suo furgone, tu confermi la commessa.") : t("Carica il file dei movimenti Telepass: ogni pedaggio trova il suo furgone, tu confermi la commessa.")}</p>
          {puoModificare && <Button size="sm" className={cn(BOTTONE_NUOVO, "mt-4")} onClick={() => setCarico(true)}><Upload className="size-4" />{t("Carica file")}</Button>}
        </div>
      ) : (
        <>
          <Avanzamento conti={conti} />

          {/* Una tabella sola, divisa in gruppi: stesse colonne dall'inizio alla fine (22/12/2026). */}
          <div className="overflow-hidden rounded-xl border bg-card">
          <div className={cn(COLONNE, "border-b px-3 py-1.5 text-xs text-muted-foreground max-lg:hidden")} aria-hidden="true">
            <span>{t("Giorno")}</span><span>{t("Furgone")}</span><span className="text-right">{t("Importo")}</span><span>{t("Commessa")}</span><span>{t("Perché")}</span><span />
          </div>

          {senzaFurgone.length > 0 && <SenzaFurgone righe={senzaFurgone} {...comuni} data={data} />}

          {pronte.length > 0 && (
            <Sezione titolo={t("Pronti da confermare")} n={pronte.length} aiuto={t("Quel giorno il furgone era in un solo cantiere.")}
              azione={puoModificare && (
                <Button size="sm" className="h-7 gap-1 px-2.5 text-xs max-sm:h-9" disabled={decidi.isPending}
                  onClick={() => void salva(pronte.flatMap((g) => scelte(g, "commessa", g.proposta.order_id)), pronte.length === 1 ? t("Giornata confermata") : t("{n} giornate confermate", { n: pronte.length }))}>
                  <Check className="size-3.5" />{t("Conferma tutti")}
                </Button>
              )}>
              {pronte.map((g) => <Riga key={g.chiave} g={g} pronta {...comuni} data={data} />)}
            </Sezione>
          )}

          {daScegliere.length > 0 && (
            <Sezione titolo={t("Scegli tu la commessa")} n={daScegliere.length} aiuto={t("Qui il cantiere non è sicuro.")}>
              {daScegliere.map((g) => <Riga key={`${g.chiave}|${g.proposta.order_id ?? ""}`} g={g} {...comuni} data={data} />)}
            </Sezione>
          )}

          {aperte.length === 0 && (
            <p className="flex items-center gap-2 border-b px-3 py-2 text-sm font-medium text-emerald-700 dark:text-emerald-400"><CheckCircle2 className="size-4" aria-hidden="true" />{carburante ? t("Tutti i rifornimenti di questo mese hanno una destinazione.") : t("Tutti i pedaggi di questo mese hanno una destinazione.")}</p>
          )}

          {decise.length > 0 && <Assegnati righe={decise} {...comuni} data={data} divisa={divisa} onDividi={fatture ? () => setDivido(true) : undefined} />}
          </div>
          {carburante && <ConsumiCarburante mese={mese} fine={fineMese(mese)} />}
        </>
      )}
      {divido && fatture && data && <DividiFatturaDialog tipo={tipo} conti={conti} commesse={data.commesse} fatture={fatture} onClose={() => setDivido(false)} />}
      {carico && <CaricaPedaggiDialog tipo={tipo} onClose={() => setCarico(false)} onCaricato={(g) => { setCarico(false); vaiA(g.slice(0, 7)); }} />}
    </div>
    </Carburante.Provider>
  );
}

const Quanti = ({ n }: { n: number }) => <>{useQuanti()(n)}</>;

const Attesa = () => <div className="flex justify-center py-10"><Loader2 className="size-6 animate-spin text-muted-foreground" /></div>;

/** I numeri del mese in una striscia, come nella pagina Mezzi; sotto, quanta parte è già a posto. */
function Avanzamento({ conti }: { conti: ReturnType<typeof riepilogo> }) {
  const t = useT();
  const parti = [
    { nome: t("Sulle commesse"), n: conti.commesse.reduce((s, c) => s + c.importo, 0), colore: "bg-emerald-600", testo: "text-emerald-700 dark:text-emerald-400" },
    { nome: t("Spese generali"), n: conti.generale, colore: "bg-slate-400", testo: "" },
    { nome: t("Da decidere"), n: conti.daDecidere, colore: "bg-orange-400", testo: "text-orange-700 dark:text-orange-400" },
  ];
  const base = parti.reduce((s, p) => s + Math.max(p.n, 0), 0) || 1;
  return (
    <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
      <dl className="grid grid-cols-2 gap-px bg-border lg:grid-cols-4">
        {[{ nome: t("Totale"), n: conti.totale, testo: "" }, ...parti].map((p) => (
          <div key={p.nome} className="flex items-center justify-between gap-2 bg-card px-3 py-2 max-sm:flex-col max-sm:items-start max-sm:gap-0">
            <dt className="truncate text-xs font-semibold text-muted-foreground">{p.nome}</dt>
            <dd className={cn("text-base font-bold tabular-nums", p.n > 0 && p.testo)}>{formatCurrency(p.n)}</dd>
          </div>
        ))}
      </dl>
      <div className="flex h-1 bg-muted" aria-hidden="true">
        {parti.filter((p) => p.n > 0).map((p) => <span key={p.nome} className={p.colore} style={{ width: `${(p.n / base) * 100}%` }} />)}
      </div>
    </div>
  );
}

/** Un gruppo della tabella: una fascia bassa col titolo e, se c'è, il suo bottone. */
function Sezione({ titolo, n, aiuto, azione, children }: { titolo: string; n?: number; aiuto?: string; azione?: ReactNode; children: ReactNode }) {
  return (
    <section className="[&:not(:last-child)]:border-b">
      <div className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-b bg-muted/50 px-3 py-1.5">
        <h2 className="text-sm font-semibold">{titolo}{n != null && <span className="ml-1.5 font-medium tabular-nums text-muted-foreground">{n}</span>}</h2>
        {aiuto && <p className="min-w-0 flex-1 text-xs text-muted-foreground max-sm:order-last max-sm:basis-full">{aiuto}</p>}
        {azione && <div className="ml-auto">{azione}</div>}
      </div>
      <ul className="divide-y">{children}</ul>
    </section>
  );
}

interface Comuni { data: ElencoPedaggi; puoModificare: boolean; occupato: boolean; onSalva: Salva }

/** Un Telepass si collega al furgone una volta sola: da lì in poi i suoi pedaggi si riconoscono da soli. */
function SenzaFurgone({ righe, data, puoModificare, occupato, onSalva }: Comuni & { righe: Giornata[] }) {
  const t = useT();
  const carburante = useContext(Carburante);
  const quanti = useQuanti();
  const { collega } = useAzioniPedaggi();
  const perApparato = new Map<string, Giornata[]>();
  for (const g of righe) perApparato.set(g.apparato!, [...(perApparato.get(g.apparato!) ?? []), g]);
  const scegli = async (apparato: string, sue: Giornata[], valore: string) => {
    if (!valore) return;
    if (valore === "generale") return onSalva(sue.flatMap((g) => scelte(g, "generale", null)), t("Salvato"));
    const dal = sue.map((g) => g.giorno).sort()[0];
    try { await collega.mutateAsync({ apparato, mezzo: valore, dal }); toast.success(carburante ? t("Carta collegata al furgone") : t("Telepass collegato al furgone")); }
    catch (e) { toast.error(t("Non salvato"), { description: t(errore(e)) }); }
  };
  return (
    <Sezione titolo={t("Su quale furgone è?")} n={perApparato.size} aiuto={carburante ? t("Lo dici una volta, poi la carta si riconosce da sola.") : t("Lo dici una volta, poi il Telepass si riconosce da solo.")}>
      {[...perApparato].map(([apparato, sue]) => (
        <li key={apparato} className={cn(COLONNE, "px-3 py-1.5 text-sm")}>
          <span className="min-w-0 truncate font-medium lg:col-span-2">{carburante ? t("Carta {n}", { n: `…${apparato.slice(-4)}` }) : `Telepass ${apparato}`}<span className="ml-2 text-xs font-normal text-muted-foreground">{quanti(sue.reduce((s, g) => s + g.pedaggi.length, 0))}</span></span>
          <strong className="text-right tabular-nums">{formatCurrency(sue.reduce((s, g) => s + g.totale, 0))}</strong>
          {puoModificare && (
            <select className={cn(SELECT, "max-lg:col-span-2")} aria-label={t("Scegli il furgone")} value="" disabled={collega.isPending || occupato} onChange={(e) => void scegli(apparato, sue, e.target.value)}>
              <option value="">{t("Scegli il furgone")}</option>
              {data.mezzi.map((m) => <option key={m.id} value={m.id}>{[m.nome, m.targa].filter(Boolean).join(" · ")}</option>)}
              <option value="generale">{t("Non è un nostro mezzo: spese generali")}</option>
            </select>
          )}
        </li>
      ))}
    </Sezione>
  );
}

/** Un furgone in un giorno. «Pronta» mostra la commessa trovata; altrimenti si sceglie qui. */
function Riga({ g, pronta = false, data, puoModificare, occupato, onSalva }: Comuni & { g: Giornata; pronta?: boolean }) {
  const t = useT();
  const quanti = useQuanti();
  const [aperta, setAperta] = useState(false);
  const [cambio, setCambio] = useState(false);
  const p = g.proposta;
  const [scelta, setScelta] = useState<string | null>(p.order_id);
  const mezzo = data.mezzi.find((m) => m.id === g.mezzo_id);
  const fonti: Record<FonteProva, string> = { gps: "GPS", rapportino: t("rapportino"), viaggio: t("viaggio"), timbratura: t("timbratura"), assegnazione: t("furgone assegnato lì"), abitudine: t("strada fatta di solito per questa commessa") };
  const perche = g.destinazione === "mista" ? t("Scelte diverse nella stessa giornata")
    : p.certezza === "sicura" ? t("Trovata con: {fonte}", { fonte: p.fonti.map((f) => fonti[f]).join(", ") })
      : p.certezza === "probabile" ? t("Probabile: {fonte}", { fonte: fonti[p.fonti[0] ?? "assegnazione"] })
        : p.certezza === "piu_cantieri" ? t("Più cantieri quel giorno")
          : p.certezza === "senza_furgone" ? t("Furgone da riconoscere") : t("Nessuna prova di dove fosse");
  return (
    <li className="px-3 py-1.5 text-sm">
      <div className={COLONNE}>
        <button type="button" className="tap-compact flex min-w-0 items-center gap-1.5 text-left lg:order-2" aria-expanded={aperta} onClick={() => setAperta((v) => !v)}>
          <span className="truncate font-medium">{mezzo?.nome ?? g.targa ?? t("Furgone non indicato")}</span>
          <span className="flex shrink-0 items-center text-xs text-muted-foreground">{quanti(g.pedaggi.length)}<ChevronDown className={cn("size-3.5 transition-transform", aperta && "rotate-180")} aria-hidden="true" /></span>
        </button>
        <strong className="text-right tabular-nums lg:order-3">{formatCurrency(g.totale)}</strong>
        <span className="tabular-nums text-muted-foreground max-lg:col-span-2 max-lg:text-xs lg:order-1">{formatData(g.giorno)}</span>
        <div className="min-w-0 lg:order-4">
          {(pronta && !cambio) || !puoModificare
            ? <span className="block truncate" title={data.commesse[p.order_id ?? ""]}>{p.order_id ? data.commesse[p.order_id] ?? t("Commessa non visibile") : "—"}</span>
            : p.certezza === "piu_cantieri" ? (
              <select aria-label={t("Commessa")} className={SELECT} value={scelta ?? ""} onChange={(e) => setScelta(e.target.value || null)}>
                <option value="">{t("Scegli la commessa")}</option>
                {p.candidate.map((id) => <option key={id} value={id}>{data.commesse[id] ?? id}</option>)}
              </select>
            ) : <CommessaCombobox value={scelta} onChange={setScelta} ariaLabel={t("Commessa")} nessunaLabel={t("Scegli la commessa")} className="h-8 w-full text-xs max-sm:h-9" />}
        </div>
        <div className="flex justify-end lg:order-6">
          {!puoModificare ? null : pronta && !cambio
            ? <Button size="sm" variant="ghost" className="h-7 text-xs" disabled={occupato} onClick={() => setCambio(true)}>{t("Cambia")}</Button>
            : scelta
              ? <Button size="sm" variant="outline" className="h-8 text-xs max-sm:h-9" disabled={occupato} onClick={() => void onSalva(scelte(g, "commessa", scelta), t("Salvato"))}>{t("Conferma")}</Button>
              : <Button size="sm" variant="outline" className="h-8 text-xs max-sm:h-9" disabled={occupato} onClick={() => void onSalva(scelte(g, "generale", null), t("Salvato"))}>{t("Spese generali")}</Button>}
        </div>
        <div className="min-w-0 text-xs text-muted-foreground max-lg:col-span-2 lg:order-5">
          <p>{perche}</p>
          {g.daControllare && <p className="flex items-start gap-1 text-orange-800 dark:text-orange-300"><TriangleAlert className="mt-px size-3.5 shrink-0" aria-hidden="true" />{t("Fine settimana o notte: da controllare")}</p>}
        </div>
      </div>
      {aperta && <Dettaglio g={g} />}
    </li>
  );
}

function Dettaglio({ g }: { g: Giornata }) {
  const t = useT();
  const carburante = useContext(Carburante);
  return (
    <ul className="mt-2 space-y-1 rounded-md bg-muted/50 px-3 py-2 text-xs text-muted-foreground">
      {g.pedaggi.map((x) => (
        <li key={x.id} className="flex justify-between gap-3">
          <span className="min-w-0">{[x.ora, [x.entrata, x.uscita].filter(Boolean).join(" → "), x.descrizione, x.litri != null && `${x.litri.toLocaleString(intlCampo())} L`, x.km != null && `${x.km.toLocaleString(intlCampo())} km`].filter(Boolean).join(" · ") || (carburante ? t("Rifornimento") : t("Pedaggio"))}</span>
          <span className="tabular-nums">{formatCurrency(x.importo)}</span>
        </li>
      ))}
    </ul>
  );
}

/** I totali per commessa: da qui si divide la fattura, o si copiano. */
function Assegnati({ righe, data, puoModificare, occupato, onSalva, divisa, onDividi }: Comuni & { righe: Giornata[]; divisa: boolean; onDividi?: () => void }) {
  const t = useT();
  const gruppi = new Map<string, Giornata[]>();
  for (const g of righe) { const k = g.order_id ?? "generale"; gruppi.set(k, [...(gruppi.get(k) ?? []), g]); }
  const voci = [...gruppi].map(([k, gs]) => ({
    k, gs, nome: k === "generale" ? t("Spese generali") : data.commesse[k] ?? t("Commessa non visibile"),
    importo: Math.round(gs.reduce((s, g) => s + g.totale, 0) * 100) / 100,
  })).sort((a, b) => Number(a.k === "generale") - Number(b.k === "generale") || b.importo - a.importo);
  const copia = async () => {
    try { await navigator.clipboard.writeText(voci.map((v) => `${v.nome}\t${v.importo.toFixed(2).replace(".", ",")}`).join("\n")); toast.success(t("Copiato")); }
    catch { toast.error(t("Copia non riuscita: selezionala a mano.")); }
  };
  return (
    <Sezione titolo={t("Assegnati")} aiuto={divisa ? t("Il costo della fattura è già su queste commesse.") : t("Dividi la fattura: il costo resta uno solo.")}
      azione={<div className="flex gap-1.5">
        <Button size="sm" variant="ghost" className="h-7 gap-1 px-2.5 text-xs max-sm:h-9" onClick={() => void copia()}><Copy className="size-3.5" />{t("Copia i totali")}</Button>
        {onDividi && <Button size="sm" variant={divisa ? "outline" : "default"} className="h-7 gap-1 px-2.5 text-xs max-sm:h-9" onClick={onDividi}>{divisa && <Check className="size-3.5" />}{divisa ? t("Fattura divisa") : t("Dividi la fattura")}</Button>}
      </div>}>
      {voci.map((v) => (
        <li key={v.k}>
          <details className="group">
            <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm [&::-webkit-details-marker]:hidden">
              <ChevronRight className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-90" aria-hidden="true" />
              <span className="min-w-0 flex-1 truncate font-medium">{v.nome}</span><strong className="tabular-nums">{formatCurrency(v.importo)}</strong>
            </summary>
            <ul className="space-y-0.5 px-3 pb-2 pl-9 text-sm">
              {v.gs.map((g) => (
                <li key={g.chiave} className="flex items-center gap-3">
                  <span className="min-w-0 flex-1 truncate text-muted-foreground">{formatData(g.giorno)} · {data.mezzi.find((m) => m.id === g.mezzo_id)?.nome ?? g.targa ?? g.apparato ?? t("Furgone non indicato")}</span>
                  <span className="tabular-nums">{formatCurrency(g.totale)}</span>
                  {puoModificare && <Button size="sm" variant="ghost" className="h-7" disabled={occupato} onClick={() => void onSalva(scelte(g, "da_decidere", null), t("Tornato da decidere"))}>{t("Cambia")}</Button>}
                </li>
              ))}
            </ul>
          </details>
        </li>
      ))}
    </Sezione>
  );
}
