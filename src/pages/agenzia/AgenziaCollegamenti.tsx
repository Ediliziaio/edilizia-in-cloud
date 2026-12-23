/** /agenzia/collegamenti — Business Manager, account pubblicitari, pagine e moduli di ogni cliente: cosa funziona e cosa no. Si collega dentro l'azienda del cliente. */
import { Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AVVISO, Attesa, BENE, Errore, Fascia, GRAVE, NessunCliente, Pillole, Testata, Vuoto } from "@/components/agenzia/comuni";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import { OperationalSummaryMetric } from "@/components/shared/OperationalSummary";
import { useApriCliente } from "@/hooks/agenzia/useApriCliente";
import { useFiltriUrl } from "@/hooks/agenzia/useFiltriUrl";
import { useCollegamenti } from "@/hooks/agenzia/useLavoroAgenzia";
import { useSEO } from "@/hooks/useSEO";
import { daSistemare, giorno, statoAccount, statoGoogle, statoMeta, type Stato } from "@/lib/agenzia/commerciale";
import { NOMI_DISPONIBILITA, coperturaCliente, riassuntoCopertura, type Disponibilita } from "@/lib/agenzia/copertura";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const COLORE: Record<Stato["esito"], string> = { bene: BENE, attenzione: AVVISO, fuori: GRAVE, assente: "text-muted-foreground" };
const COLORE_COPERTURA: Record<Disponibilita, string> = { disponibile: BENE, parziale: AVVISO, autorizzazione: GRAVE, non_collegata: "text-muted-foreground", non_disponibile: "text-muted-foreground" };

/** §5: ogni metrica con fonte, dettaglio, stato e chi la sistema. Chiusa di base: si apre quando serve. */
function Copertura({ c }: { c: Parameters<typeof coperturaCliente>[0] }) {
  const righe = coperturaCliente(c), r = riassuntoCopertura(righe);
  return (
    <details className="group border-t">
      <summary className="flex min-h-10 cursor-pointer list-none items-center gap-2 px-3 text-xs font-medium hover:bg-muted/50 sm:px-4 lg:min-h-9 [&::-webkit-details-marker]:hidden">
        <span>Copertura dei dati</span>
        <span className="font-normal text-muted-foreground">· {r.disponibili} su {r.totale} disponibili{r.daSistemare > 0 ? `, ${r.daSistemare} da sistemare` : ""}</span>
        <span aria-hidden="true" className="ml-auto text-muted-foreground transition-transform group-open:rotate-180">▾</span>
      </summary>
      <div className="overflow-x-auto px-3 pb-3 sm:px-4">
        <table className="w-full text-xs sm:min-w-[40rem] max-sm:[&_thead]:hidden max-sm:[&_td]:block max-sm:[&_td]:py-0.5 max-sm:[&_th]:block max-sm:[&_tr]:block max-sm:[&_tr]:py-1.5">
          <thead><tr className="border-b text-left text-muted-foreground">
            <th scope="col" className="py-1.5 pr-3 font-medium">Metrica</th><th scope="col" className="py-1.5 pr-3 font-medium">Fonte e dettaglio</th>
            <th scope="col" className="py-1.5 pr-3 font-medium">Stato</th><th scope="col" className="py-1.5 font-medium">Cosa fare</th></tr></thead>
          <tbody className="divide-y">{righe.map((x) => (
            <tr key={x.metrica} className="align-top">
              <th scope="row" className="py-1.5 pr-3 text-left font-medium">{x.metrica}</th>
              <td className="py-1.5 pr-3"><span className="block">{x.fonte}</span><span className="block text-muted-foreground">{x.dettaglio}</span></td>
              <td className="py-1.5 pr-3"><span className={cn("block font-medium", COLORE_COPERTURA[x.stato])}>{NOMI_DISPONIBILITA[x.stato]}</span><span className="block text-muted-foreground">{x.nota}</span></td>
              <td className="py-1.5">{x.intervento ? <><span className="block">{x.intervento}</span><span className="block text-muted-foreground">{x.chi}</span></> : <span className="text-muted-foreground">—</span>}</td>
            </tr>))}</tbody>
        </table>
      </div>
    </details>
  );
}
/** La spesa si mostra nella valuta dell'account: in euro sarebbe un altro numero. */
const spesa = (v: number | null, valuta: string | null) => (!v ? "—" : !valuta || valuta === "EUR" ? formatCurrency(v) : `${v.toLocaleString("it-IT", { maximumFractionDigits: 2 })} ${valuta}`);

export default function AgenziaCollegamenti() {
  useSEO({ title: "Collegamenti dei clienti", noindex: true });
  const { leggi, cambia } = useFiltriUrl();
  const { data, error, isPending, refetch } = useCollegamenti();
  const { apri, inApertura } = useApriCliente();
  const cliente = leggi("cliente");
  const righe = (data ?? []).filter((c) => !cliente || c.company_id === cliente).map((c) => ({ c, guai: daSistemare(c) })).sort((a, b) => Number(b.guai.length > 0) - Number(a.guai.length > 0) || a.c.azienda.localeCompare(b.c.azienda, "it"));
  const soloGuai = !cliente && leggi("vista") === "sistemare", conGuai = righe.filter((r) => r.guai.length > 0), visibili = soloGuai ? conGuai : righe;

  return (
    <div className="space-y-3 lg:space-y-4">
      <Testata titolo="Collegamenti" />
      {error ? <Errore errore={error} riprova={refetch} /> : isPending ? <Attesa>Caricamento dei collegamenti…</Attesa> : righe.length === 0 ? <NessunCliente /> : <>
        <Fascia label="Numeri dei collegamenti" title="Piattaforme pubblicitarie" icon={Plug}>
          <OperationalSummaryMetric label="Collegati a Meta" value={`${righe.filter((r) => statoMeta(r.c).esito !== "assente").length} su ${righe.length}`} />
          <OperationalSummaryMetric label="Collegati a Google Ads" value={`${righe.filter((r) => statoGoogle(r.c).esito !== "assente").length} su ${righe.length}`} />
          <OperationalSummaryMetric label="Account pubblicitari" value={formatCount(righe.reduce((t, r) => t + r.c.account.length, 0))} hint={`${formatCount(righe.reduce((t, r) => t + r.c.account.filter((a) => a.spesa_30).length, 0))} con spesa negli ultimi 30 giorni`} />
          <OperationalSummaryMetric label="Clienti da sistemare" value={formatCount(conGuai.length)} tone={conGuai.length > 0 ? "amber" : undefined} />
        </Fascia>
        {!cliente && <Pillole etichetta="Quali clienti" scelta={soloGuai ? "sistemare" : ""} onChange={(v) => cambia({ vista: v })} voci={[{ value: "", label: "Tutti", n: righe.length }, { value: "sistemare", label: "Da sistemare", n: conGuai.length }]} />}
        {visibili.length === 0 && <div className="rounded-xl border bg-card"><Vuoto>Tutto collegato e funzionante.</Vuoto></div>}
        <ul className="grid gap-3 2xl:grid-cols-2">{visibili.map(({ c, guai }) => {
          const m = statoMeta(c), g = statoGoogle(c), business = [...new Set(c.pagine.map((p) => p.business).filter(Boolean))];
          return (
            <li key={c.company_id} className="min-w-0 rounded-xl border bg-card shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-2.5 border-b p-3 sm:px-4">
                <LogoCliente nome={c.azienda} />
                <div className="min-w-0 flex-1"><h2 className="break-words text-sm font-semibold">{c.azienda}</h2>
                  {guai.map((s) => <p key={s} className={cn("mt-0.5 break-words text-xs font-medium", AVVISO)}>{s}</p>)}</div>
                <Button size="sm" variant="outline" disabled={inApertura !== null} aria-label={`Integrazioni di ${c.azienda}`} onClick={() => void apri(c.company_id, "/azienda/impostazioni/integrazioni")}>{inApertura === c.company_id ? "Apertura…" : "Integrazioni"}</Button>
              </div>
              <div className="grid gap-4 p-3 text-sm sm:px-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,1fr)]">
                <section aria-label={`Meta di ${c.azienda}`} className="min-w-0">
                  <h3 className="font-medium">Facebook e Instagram <span className={cn("font-normal", COLORE[m.esito])}>· {m.testo}</span></h3>
                  {m.esito !== "assente" && <>
                    {c.account.length > 0 && <ul className="mt-2 divide-y rounded-lg border">{c.account.map((a) => { const s = statoAccount(a); return (
                      <li key={a.id} className="grid gap-x-3 gap-y-1 p-2.5 sm:grid-cols-[minmax(0,1fr)_auto_auto] sm:items-center">
                        <span className="min-w-0"><span className="block break-words font-medium">{a.nome}</span><span className="block break-all text-xs text-muted-foreground">{a.id.replace(/^act_/, "")}</span>{s && <span className={cn("block text-xs font-medium", GRAVE)}>{s}</span>}</span>
                        <span className="text-xs tabular-nums sm:text-right"><span className="text-muted-foreground">Spesa 30 giorni </span><span className="text-sm font-medium sm:block">{spesa(a.spesa_30, a.valuta)}</span></span>
                        <span className="text-xs tabular-nums sm:w-28 sm:text-right"><span className="text-muted-foreground">Ultima spesa </span><span className="text-sm font-medium sm:block">{giorno(a.ultima_spesa)}</span></span>
                      </li>); })}</ul>}
                    <dl className="mt-2 grid gap-x-4 gap-y-1.5 grid-cols-3">
                      <div className="col-span-3 min-w-0"><dt className="text-xs text-muted-foreground">Pagine</dt><dd className="break-words">{c.pagine.length > 0 ? c.pagine.map((p) => p.nome).join(", ") : "Nessuna pagina scelta"}</dd></div>
                      {business.length > 0 && <div className="col-span-3 min-w-0"><dt className="text-xs text-muted-foreground">Business Manager</dt><dd className="break-words">{business.join(", ")}</dd></div>}
                      <div><dt className="text-xs text-muted-foreground">Moduli lead attivi</dt><dd className="tabular-nums">{formatCount(c.moduli)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Ultimo lead arrivato</dt><dd className="tabular-nums">{giorno(c.ultimo_lead_meta)}</dd></div>
                      <div><dt className="text-xs text-muted-foreground">Altri account non usati</dt><dd className="tabular-nums">{formatCount(c.account_non_scelti)}</dd></div>
                    </dl>
                  </>}
                </section>
                <section aria-label={`Google Ads di ${c.azienda}`} className="min-w-0">
                  <h3 className="font-medium">Google Ads</h3>
                  <p className={COLORE[g.esito]}>{g.testo}</p>
                  {c.google && g.esito !== "assente" && <p className="mt-1 break-words text-xs text-muted-foreground">{[c.google.account, c.google.ultimo_ok ? `letto il ${giorno(c.google.ultimo_ok)}` : null].filter(Boolean).join(" · ")}</p>}
                </section>
              </div>
              <Copertura c={c} />
            </li>
          );
        })}</ul>
      </>}
    </div>
  );
}
