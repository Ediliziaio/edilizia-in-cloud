/**
 * Costo orario della manodopera edile, provincia per provincia (tabella condivisa
 * `manodopera_tariffa`): una riga per provincia con le quattro qualifiche. Solo costi ufficiali.
 */
import { useRef, useState } from "react";
import { AlertCircle, ChevronRight, Download, ExternalLink, FileSpreadsheet, HardHat, Loader2, MoreHorizontal, Percent, Plus, Search } from "lucide-react";
import { toast } from "sonner";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { HeroAurora } from "@/components/admin/HeroAurora";
import { AdeguaDialog } from "@/components/admin/manodopera/AdeguaDialog";
import { SchedaManodopera } from "@/components/admin/manodopera/SchedaManodopera";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { formatCurrency } from "@/lib/formatters";
import { useManodoperaTariffe, useSalvaManodopera } from "@/lib/prezzario/manodopera";
import {
  anniDisponibili, conId, leggiCsv, manodoperaPerProvincia, mediaCosto, QUALIFICHE, scriviCsv, type RigaProvincia,
} from "@/lib/prezzario/manodoperaPerProvincia";

const TABELLE_MINISTERO = "https://www.lavoro.gov.it/temi-e-priorita/rapporti-di-lavoro-e-relazioni-industriali/focus-on/Analisi-economiche-costo-lavoro/Pagine/Settore-delle-imprese-edili-e-affini";
const COLONNE = "grid grid-cols-[minmax(0,1fr)_5rem_5rem_1rem] items-center gap-x-3 px-3 md:grid-cols-[minmax(0,1fr)_repeat(4,7.5rem)_1rem] md:px-4";
type Filtro = "tutte" | "incomplete";
type Ordine = "regione" | "costo";
const incompleta = (r: RigaProvincia) => QUALIFICHE.some((q) => r.costi[q.id] == null);

function Riga({ r, conRegione, onApri }: { r: RigaProvincia; conRegione: boolean; onApri: () => void }) {
  const manca = r.tariffe.length === 0;
  return (
    <li>
      <button type="button" onClick={onApri} className={`${COLONNE} w-full py-2 text-left text-sm transition-colors hover:bg-muted/50 focus-visible:bg-muted/50 focus-visible:outline-none`}>
        <span className="min-w-0 truncate">
          <span className="font-medium">{r.nome}</span>
          {r.sigla && r.sigla !== r.nome && <span className="ml-1.5 text-xs text-muted-foreground">{r.sigla}</span>}
          {conRegione && <span className="ml-2 text-xs text-muted-foreground max-md:hidden">{r.regione}</span>}
        </span>
        {manca ? (
          <span className="col-span-2 text-right md:col-span-4"><span className="rounded-full bg-red-100 px-2 py-0.5 text-xs font-medium text-red-800 dark:bg-red-950 dark:text-red-300">Manca</span></span>
        ) : QUALIFICHE.map((q) => (
          // Da telefono bastano i due estremi più usati; gli altri sono nel popup.
          <span key={q.id} className={`text-right tabular-nums ${q.id === "qualificato" || q.id === "quarto_livello" ? "max-md:hidden" : ""}`}>
            {r.costi[q.id] == null ? "—" : formatCurrency(r.costi[q.id]!)}
          </span>
        ))}
        <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
      </button>
    </li>
  );
}

export default function ManodoperaTariffe() {
  const { permissions } = useSuperAdminPermissions();
  const { data: tariffe = [], isLoading, error } = useManodoperaTariffe();
  const salva = useSalvaManodopera();
  const [annoScelto, setAnnoScelto] = useState<number | null>(null);
  const [filtro, setFiltro] = useState<Filtro>("tutte");
  const [ordine, setOrdine] = useState<Ordine>("regione");
  const [cerca, setCerca] = useState("");
  // null = chiusa; "" = nuova, con la provincia da scegliere.
  const [aperta, setAperta] = useState<string | null>(null);
  const [adeguaAperto, setAdeguaAperto] = useState(false);
  const [avvisi, setAvvisi] = useState<string[]>([]);
  const file = useRef<HTMLInputElement>(null);

  const anni = anniDisponibili(tariffe);
  const anno = annoScelto ?? anni[0] ?? new Date().getFullYear();
  const righe = manodoperaPerProvincia(tariffe, anno);

  // La route è già protetta da RequireSuperAdmin: qui lo stesso permesso delle altre pagine.
  if (!permissions.can_manage_companies) return <AccessDenied />;

  const province = righe.filter((r) => r.chiave === r.sigla);
  const coperte = province.filter((r) => r.tariffe.length > 0);
  const incomplete = righe.filter(incompleta).length;
  const testo = cerca.trim().toLocaleLowerCase("it");
  const visibili = righe.filter((r) =>
    (filtro === "tutte" || incompleta(r))
    && (!testo || `${r.nome} ${r.regione}`.toLocaleLowerCase("it").includes(testo) || r.sigla?.toLocaleLowerCase("it") === testo));
  const conCosti = visibili.filter((r) => r.tariffe.length > 0);
  const gruppi: [string, RigaProvincia[]][] = ordine === "costo"
    ? [["", [...visibili].sort((a, b) => (b.costi.specializzato ?? 0) - (a.costi.specializzato ?? 0))]]
    : [...new Set(visibili.map((r) => r.regione))].map((reg): [string, RigaProvincia[]] => [reg, visibili.filter((r) => r.regione === reg)]);
  const fonti = [...new Set(righe.map((r) => r.fonte).filter((f): f is string => !!f))];
  const media = (id: "comune" | "specializzato") => {
    const m = mediaCosto(righe, id);
    return m === null ? "—" : formatCurrency(m);
  };
  const pronto = !isLoading && !error;

  async function importa(f: File) {
    setAvvisi([]);
    const { righe: nuove, errori } = leggiCsv(await f.text());
    if (nuove.length === 0) {
      setAvvisi(errori.length ? errori : ["Il file non ha righe da importare."]);
      return;
    }
    const daScrivere = conId(nuove, tariffe);
    const note = nuove.length > daScrivere.length ? [`${nuove.length - daScrivere.length} righe ripetute nel file: vale l'ultima.`] : [];
    salva.mutate(daScrivere, {
      onSuccess: () => { setAvvisi([...errori, ...note]); toast.success(`${daScrivere.length} costi importati`); },
      onError: (e: Error) => toast.error("Import non riuscito: nessun costo è cambiato", { description: e.message }),
    });
  }

  function esporta() {
    const url = URL.createObjectURL(new Blob([scriviCsv(visibili.flatMap((r) => r.tariffe))], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `costo-manodopera-${anno}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  const pillola = (attiva: boolean) =>
    `h-8 whitespace-nowrap rounded-full border px-3 max-sm:px-2 text-sm transition-colors ${attiva ? "border-primary/40 bg-primary/10 font-medium text-primary" : "text-muted-foreground hover:bg-muted"}`;

  return (
    <div className="space-y-3">
      <header className="relative overflow-hidden rounded-xl bg-eic-navy-deep text-white">
        <HeroAurora />
        <div className="relative z-10 flex flex-wrap items-center gap-x-7 gap-y-3 px-3 py-3 sm:px-5 sm:py-4">
          <div className="flex items-center gap-3 max-md:sr-only">
            <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-gradient-to-br from-orange-500 to-eic-amber"><HardHat className="h-5 w-5" /></span>
            <h1 className="text-lg font-semibold">Costo manodopera</h1>
          </div>
          <dl className="flex items-baseline gap-x-7 max-sm:w-full max-sm:justify-between max-sm:gap-x-2 md:border-l md:border-white/15 md:pl-7">
            {[
              { l: "Province coperte", v: `${coperte.length} su ${province.length}` },
              { l: "Media comune", v: media("comune") },
              { l: "Media specializzato", v: media("specializzato") },
            ].map((k) => (
              <div key={k.l}>
                <dt className="whitespace-nowrap text-[11px] leading-tight text-blue-50/75 sm:text-xs">{k.l}</dt>
                <dd className="mt-0.5 whitespace-nowrap text-base font-semibold leading-tight tabular-nums sm:text-lg">{pronto ? k.v : "—"}</dd>
              </div>
            ))}
          </dl>
          {/* Da telefono si consulta e si corregge una provincia: file e modifiche in blocco dal computer. */}
          <div className="ml-auto flex gap-2 max-md:hidden">
            <Button size="sm" disabled={!pronto} onClick={() => setAperta("")} className="gap-1.5"><Plus className="h-4 w-4" /> Aggiungi costi</Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button size="icon" variant="ghost" aria-label="Altre azioni" disabled={!pronto || salva.isPending} className="h-9 w-9 text-white hover:bg-white/10 hover:text-white">
                  {salva.isPending ? <Loader2 className="h-4 w-4 animate-spin" /> : <MoreHorizontal className="h-4 w-4" />}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem onSelect={() => file.current?.click()}><FileSpreadsheet className="mr-2 h-4 w-4" /> Importa da CSV</DropdownMenuItem>
                <DropdownMenuItem disabled={conCosti.length === 0} onSelect={esporta}><Download className="mr-2 h-4 w-4" /> Esporta in CSV</DropdownMenuItem>
                <DropdownMenuItem disabled={conCosti.length === 0} onSelect={() => setAdeguaAperto(true)}><Percent className="mr-2 h-4 w-4" /> Adegua in percentuale</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input ref={file} type="file" accept=".csv,text/csv" aria-label="File CSV dei costi" className="hidden"
              onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; if (f) void importa(f); }} />
          </div>
        </div>
      </header>

      <div className="flex flex-wrap items-center gap-2">
        {anni.length > 1 && (
          <select aria-label="Anno" value={anno} onChange={(e) => setAnnoScelto(Number(e.target.value))} className="h-8 rounded-full border bg-background px-3 text-sm font-medium">
            {anni.map((a) => <option key={a} value={a}>{a}</option>)}
          </select>
        )}
        <button type="button" aria-pressed={ordine === "regione"} onClick={() => setOrdine("regione")} className={pillola(ordine === "regione")}>Per regione</button>
        <button type="button" aria-pressed={ordine === "costo"} onClick={() => setOrdine("costo")} className={pillola(ordine === "costo")}>Dal più caro</button>
        {pronto && (incomplete > 0 || filtro === "incomplete") && (
          <button type="button" aria-pressed={filtro === "incomplete"} onClick={() => setFiltro(filtro === "incomplete" ? "tutte" : "incomplete")} className={pillola(filtro === "incomplete")}>
            Da completare <span className="tabular-nums opacity-70">{incomplete}</span>
          </button>
        )}
        <div className="relative max-sm:w-full sm:ml-auto sm:w-60">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder="Cerca provincia o regione" aria-label="Cerca provincia o regione" className="h-8 pl-8" />
        </div>
      </div>

      {avvisi.length > 0 && (
        <Alert>
          <AlertCircle className="h-4 w-4" />
          <AlertTitle className="flex items-center justify-between gap-3">Da controllare nel file <button type="button" className="text-sm font-normal text-primary hover:underline" onClick={() => setAvvisi([])}>Chiudi</button></AlertTitle>
          <AlertDescription>
            <ul className="list-disc pl-5">{avvisi.slice(0, 10).map((a) => <li key={a}>{a}</li>)}</ul>
            {avvisi.length > 10 && <p>E altre {avvisi.length - 10}.</p>}
            <p className="mt-1">Colonne attese: regione, provincia, anno, qualifica, costo, fonte.</p>
          </AlertDescription>
        </Alert>
      )}

      {isLoading ? (
        <p className="flex items-center gap-2 py-8 text-sm text-muted-foreground"><Loader2 className="h-4 w-4 animate-spin" /> Carico i costi…</p>
      ) : error ? (
        <Alert variant="destructive">
          <AlertCircle className="h-4 w-4" />
          <AlertDescription>I costi non si sono caricati: {error.message}</AlertDescription>
        </Alert>
      ) : (
        <div className="overflow-hidden rounded-xl border bg-card">
          <div aria-hidden className={`${COLONNE} border-b bg-muted py-2 text-xs font-medium text-muted-foreground`}>
            <span><span className="max-md:hidden">Provincia · </span>€/ora {anno}</span>
            {QUALIFICHE.map((q) => <span key={q.id} className={`text-right max-md:truncate ${q.id === "qualificato" || q.id === "quarto_livello" ? "max-md:hidden" : ""}`}>{q.breve}</span>)}
          </div>
          {visibili.length === 0 && <p className="py-8 text-center text-sm text-muted-foreground">{filtro === "incomplete" && !testo ? "Non manca nessun costo." : "Nessuna provincia trovata."}</p>}
          {gruppi.map(([regione, lista]) => (
            <section key={regione || "tutte"} aria-label={regione || "Tutte le province"}>
              {regione && <h2 className="border-b bg-muted/40 px-3 py-1.5 text-sm font-semibold md:px-4">{regione}</h2>}
              <ul className="divide-y border-b last:border-b-0">
                {lista.map((r) => <Riga key={r.chiave} r={r} conRegione={!regione} onApri={() => setAperta(r.chiave)} />)}
              </ul>
            </section>
          ))}
        </div>
      )}

      <p className="flex flex-wrap gap-x-3 gap-y-1 text-sm text-muted-foreground">
        {pronto && fonti.length > 0 && <span>Fonte: {fonti.length === 1 ? fonti[0] : `${fonti.length} diverse, scritte in ogni provincia`}</span>}
        <a href={TABELLE_MINISTERO} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">Tabelle del Ministero <ExternalLink className="h-3 w-3" /></a>
      </p>

      {aperta !== null && (
        <SchedaManodopera key={aperta} tariffe={tariffe} chiave={aperta} anno={anno} onChiudi={() => setAperta(null)} />
      )}
      {adeguaAperto && <AdeguaDialog righe={conCosti} anno={anno} onChiudi={() => setAdeguaAperto(false)} />}
    </div>
  );
}
