import { StatoMarketing } from "@/components/portali/Stato";
/** Un cliente per scheda: chi è, come va e cosa chiede. Le larghezze seguono il riquadro, non lo schermo: la barra laterale ne mangia un pezzo. */
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { AVVISO, BENE, ConVariazione, GRAVE } from "@/components/agenzia/comuni";
import { LogoCliente } from "@/components/agenzia/LogoCliente";
import type { Misura, SchedaCliente } from "@/lib/agenzia/lavoro";
import type { AvvisoAgenzia, ClienteAgenzia, Indici } from "@/lib/agenzia/riepilogo";
import { testoScarto, versoScarto, type RigaStorico, type SolitoCliente } from "@/lib/agenzia/storico";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

export type RigaCliente = ClienteAgenzia & { scheda?: SchedaCliente; avvisi: AvvisoAgenzia[]; ix: Indici; obiettivoLead?: Misura; solito?: SolitoCliente };

/** «Rispetto al solito: lead −25% · vendite +40% · costo per lead +12%». Le voci senza percentuale si dicono in breve. */
function Solito({ s, quale }: { s: SolitoCliente; quale: string }) {
  const voce = (nome: string, r: RigaStorico) => {
    const t = testoScarto(r), v = versoScarto(r);
    return <span key={nome} className="whitespace-nowrap">{nome} {t ? <span className={cn("font-medium tabular-nums", v === "bene" && BENE, v === "male" && GRAVE)}>{t}</span> : <span className="text-muted-foreground">{(r.nota ?? "n.d.").toLowerCase()}</span>}</span>;
  };
  return (
    <p className="mt-2 flex flex-wrap gap-x-3 gap-y-0.5 text-xs" title={`Contro ${quale}`}>
      <span className="text-muted-foreground">Rispetto al solito:</span>
      {s.lead.solito === 0 && s.vendite.solito === 0 ? <span className="text-muted-foreground">niente lead né vendite nei periodi prima</span>
        : <>{voce("lead", s.lead)}{voce("vendite", s.vendite)}{voce("costo per lead", s.cpl)}</>}
    </p>
  );
}

/** Gli zeri dopo la virgola non dicono niente: si tolgono, i centesimi veri restano. */
const soldi = (v: number) => (v > 0 ? formatCurrency(v).replace(/,00(?=\D*$)/, "") : "—");
const ore = (v: number | null) => (v === null ? "—" : v >= 48 ? `${formatCount(Math.round(v / 24))} giorni` : `${String(v).replace(".", ",")} ore`);

/** L'andamento a colpo d'occhio: al massimo 31 colonnine, i periodi lunghi si raggruppano. I numeri stanno scritti accanto. */
function Andamento({ serie }: { serie: { lead: number }[] }) {
  const passo = Math.max(1, Math.ceil(serie.length / 31));
  const gruppi = Array.from({ length: Math.ceil(serie.length / passo) }, (_, i) => serie.slice(i * passo, (i + 1) * passo).reduce((t, g) => t + g.lead, 0));
  const massimo = Math.max(0, ...gruppi);
  if (massimo === 0) return null;
  return (
    <span aria-hidden="true" className="flex h-8 w-28 shrink-0 items-end gap-px">
      {gruppi.map((n, i) => <span key={i} className={cn("min-w-0 flex-1 rounded-t-[1px]", n ? "bg-[#2a78d6]" : "bg-border")} style={{ height: n ? `${Math.max(12, (n / massimo) * 100)}%` : 1 }} />)}
    </span>
  );
}

function Dato({ titolo, nota, children, className }: { titolo: string; nota?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={cn("min-w-0", className)}>
      <dt className="text-xs text-muted-foreground">{titolo}</dt>
      <dd className="mt-0.5 text-base font-semibold leading-6 tabular-nums">{children}</dd>
      {nota && <dd className="text-xs tabular-nums text-muted-foreground">{nota}</dd>}
    </div>
  );
}

export function ElencoClienti({ righe, periodo, inApertura, entra, avviso, quale = "la media dei 3 mesi prima" }: {
  righe: RigaCliente[]; periodo: string; inApertura: string | null; entra: (c: RigaCliente) => void; quale?: string;
  avviso: (c: RigaCliente, a: AvvisoAgenzia, testo: string, stile: string) => ReactNode;
}) {
  return (
    <ul aria-label="Clienti" className="divide-y [container-type:inline-size]">
      {righe.map((c) => {
        const grave = c.avvisi.some((a) => a.grave), stato = grave ? "Urgente" : c.avvisi.length ? "Da guardare" : "Tutto a posto";
        const ob = c.obiettivoLead;
        return (
          <li key={c.company_id} className="relative px-3 py-3.5 transition-colors hover:bg-muted/40 sm:px-4">
            <div className="flex items-center gap-3">
              <span className="relative shrink-0">
                <LogoCliente nome={c.nome} logo={c.logo_url} className="size-10 [&>span]:text-[13px]" />
                <span title={stato} className={cn("absolute -bottom-0.5 -right-0.5 size-3 rounded-full border-2 border-card", grave ? "bg-red-600" : c.avvisi.length ? "bg-amber-500" : "bg-emerald-600")}><span className="sr-only">{stato}</span></span>
              </span>
              <div className="min-w-0 flex-1">
                {/* Il nome copre tutta la scheda: si apre il report toccandola ovunque, tranne su ciò che ha un suo gesto. */}
                <Link to={`/agenzia/clienti/${c.company_id}?periodo=${periodo}`} aria-label={`Report di ${c.nome}`} className="break-words text-[15px] font-semibold leading-5 after:absolute after:inset-0 hover:underline hover:underline-offset-2 focus-visible:outline-none focus-visible:after:ring-2 focus-visible:after:ring-inset focus-visible:after:ring-ring">{c.nome}</Link>
                <StatoMarketing r={c} />
                <p className="text-xs text-muted-foreground">{[c.propria ? "la tua azienda" : null, c.citta, c.scheda?.referente ? `lo segue ${c.scheda.referente}` : null].filter(Boolean).join(" · ")}</p>
              </div>
              <Button size="sm" variant="outline" className="relative z-10 h-8 shrink-0 gap-1.5 border-primary/30 px-3 text-xs text-primary hover:bg-primary hover:text-primary-foreground max-lg:h-10 max-lg:text-sm" disabled={inApertura !== null} aria-label={`Apri il marketing di ${c.nome}`} onClick={() => entra(c)}>
                {inApertura === c.company_id ? "Apertura…" : <>Entra <ArrowRight aria-hidden="true" className="size-3.5" /></>}
              </Button>
            </div>

            <div className="mt-3 min-w-0">
              <dl className="grid grid-cols-2 gap-x-4 gap-y-3 [@container(min-width:640px)]:grid-cols-[minmax(15.5rem,1.8fr)_repeat(4,minmax(0,1fr))]">
                <div className="col-span-2 flex min-w-0 items-start justify-between gap-3 [@container(min-width:640px)]:col-span-1 [@container(min-width:640px)]:justify-start">
                  <Dato titolo="Lead" nota={ob && <span className="flex items-center gap-1.5 whitespace-nowrap"><span aria-hidden="true" className="h-1 w-10 shrink-0 overflow-hidden rounded-full bg-muted"><span className={cn("block h-full rounded-full", ob.esito === "fuori" ? "bg-red-600" : ob.esito === "attenzione" ? "bg-amber-500" : "bg-emerald-600")} style={{ width: `${Math.min(100, ((ob.fatto ?? 0) / ob.obiettivo) * 100)}%` }} /></span>obiettivo {formatCount(ob.obiettivo)}</span>}>
                    <ConVariazione valore={formatCount(c.lead)} adesso={c.lead} prima={c.lead_prec} />
                  </Dato>
                  <Andamento serie={c.lead_giorni} />
                </div>
                <Dato titolo="Appuntamenti">{formatCount(c.appuntamenti)}</Dato>
                <Dato titolo="Venduto" nota={c.vendite === 1 ? "1 vendita" : `${formatCount(c.vendite)} vendite`}>{soldi(c.valore_vendite)}</Dato>
                <Dato titolo="Spesa" nota={c.ix.cpl !== null ? `${formatCurrency(c.ix.cpl)} a lead` : c.ix.spesa > 0 ? "nessun lead" : undefined}>{soldi(c.ix.spesa)}</Dato>
                <Dato titolo="Primo contatto"><span className={cn(c.ore_primo_contatto !== null && (c.ore_primo_contatto > 24 ? AVVISO : c.ore_primo_contatto <= 2 && BENE))}>{ore(c.ore_primo_contatto)}</span></Dato>
              </dl>
              {c.solito && <Solito s={c.solito} quale={quale} />}
              {c.avvisi.length > 0 && <div className="relative z-10 mt-3 flex w-fit max-w-full flex-wrap gap-1.5">{c.avvisi.map((a) => avviso(c, a, a.testo, cn(
                "inline-flex min-h-6 max-w-full items-center rounded-md px-2 py-0.5 text-left text-xs font-medium underline-offset-2 hover:underline max-lg:min-h-8",
                a.grave ? cn("bg-red-50 dark:bg-red-950/40", GRAVE) : cn("bg-amber-50 dark:bg-amber-950/40", AVVISO))))}</div>}
            </div>
          </li>
        );
      })}
    </ul>
  );
}
