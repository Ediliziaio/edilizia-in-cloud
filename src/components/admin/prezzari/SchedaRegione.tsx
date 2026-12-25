/** Popup di una zona: tutte le edizioni a sinistra, le voci di quella scelta a destra. */
import { useState } from "react";
import { Archive, CheckCircle2, ExternalLink, Loader2, Plus, Search } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { useDebounce } from "@/hooks/useDebounce";
import { cn } from "@/lib/utils";
import { PREZZARIO_PAGE_SIZE, usePrezzarioCapitoli, usePrezzarioVociPagina } from "@/lib/prezzario/queries";
import type { RigaRegione } from "@/lib/prezzario/perRegione";
import { descrizioneVoce } from "@/lib/prezzario/descrizioneVoce";
import type { PrezzarioCapitolo, PrezzarioFonte, PrezzarioVoce } from "@/lib/prezzario/tipi";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });
const numero = new Intl.NumberFormat("it-IT", { useGrouping: true });
const percento = new Intl.NumberFormat("it-IT", { style: "percent", maximumFractionDigits: 1 });
const COLONNE = "md:grid-cols-[10rem_minmax(0,1fr)_5rem_6rem_7rem]";

/** Certi prezzari hanno come titolo del capitolo un'intera descrizione: nel menu ne basta l'inizio. */
function nomeCapitolo(c: PrezzarioCapitolo) {
  const nome = c.codice && c.codice !== c.titolo ? `${c.codice} · ${c.titolo}` : c.titolo;
  return nome.length > 90 ? `${nome.slice(0, 90).trimEnd()}…` : nome;
}

function Voce({ v }: { v: PrezzarioVoce }) {
  const [intera, setIntera] = useState(false);
  const { variante, premessa } = descrizioneVoce(v.descrizione);
  return (
    <li className={cn("grid grid-cols-[minmax(0,1fr)_auto] gap-x-4 px-4 py-2.5 text-sm hover:bg-muted/30 md:px-6", COLONNE)}>
      <span className="break-all font-mono text-xs leading-5 text-muted-foreground max-md:col-start-1">{v.codice ?? "senza codice"}</span>
      <button type="button" aria-expanded={intera} onClick={() => setIntera(!intera)} title={intera ? "Riduci" : "Leggi tutta la descrizione"} className="min-w-0 text-left max-md:col-start-1">
        {variante && <span className={cn("block font-medium", !intera && "line-clamp-2")}>{variante}</span>}
        <span className={cn("block", variante && "text-muted-foreground", !intera && "line-clamp-2")}>{premessa}</span>
      </button>
      <span className="text-muted-foreground max-md:col-start-2 max-md:row-start-2 max-md:text-right max-md:text-xs">{v.unita_misura ?? "senza unità"}</span>
      <span className="text-right tabular-nums text-muted-foreground max-md:hidden">{v.incidenza_manodopera_pct == null ? "—" : percento.format(v.incidenza_manodopera_pct)}</span>
      <span className="whitespace-nowrap text-right font-semibold tabular-nums max-md:col-start-2 max-md:row-start-1">{euro.format(v.prezzo)}</span>
    </li>
  );
}

function Voci({ fonte }: { fonte: PrezzarioFonte }) {
  const [cerca, setCerca] = useState("");
  const [pagina, setPagina] = useState(0);
  const [capitolo, setCapitolo] = useState("");
  const { data: capitoli = [] } = usePrezzarioCapitoli(fonte.id);
  const termine = useDebounce(cerca, 300);
  const { data, isFetching, error } = usePrezzarioVociPagina({ fonteId: fonte.id, search: termine, pagina, capitoliIds: capitolo ? [capitolo] : undefined });
  const pagine = Math.max(1, Math.ceil((data?.totale ?? 0) / PREZZARIO_PAGE_SIZE));
  return (
    <>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-4 pb-3 md:px-6">
        <div className="relative min-w-0 flex-1 basis-56 md:max-w-md">
          <Search className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => { setCerca(e.target.value); setPagina(0); }} placeholder="Cerca per codice o descrizione" aria-label="Cerca nelle voci" className="h-9 pl-8 pr-8" />
          {isFetching && <Loader2 className="absolute right-2.5 top-2.5 h-4 w-4 animate-spin text-muted-foreground" />}
        </div>
        {capitoli.length > 1 && (
          <select aria-label="Capitolo" value={capitolo} onChange={(e) => { setCapitolo(e.target.value); setPagina(0); }} className="h-9 w-full min-w-0 rounded-md border bg-background px-2 text-sm md:w-64">
            <option value="">Tutti i capitoli</option>
            {capitoli.map((c) => <option key={c.id} value={c.id}>{nomeCapitolo(c)}</option>)}
          </select>
        )}
        <p className="text-sm tabular-nums text-muted-foreground" aria-live="polite">
          {data ? `${numero.format(data.totale)} ${data.totale === 1 ? "voce" : "voci"}${termine.trim() || capitolo ? (data.totale === 1 ? " trovata" : " trovate") : ""}` : error ? "" : "Conto le voci…"}
        </p>
      </div>
      <div key={`${pagina}-${termine}-${capitolo}`} className="min-h-0 flex-1 overflow-y-auto border-t">
        {error ? (
          <p role="alert" className="p-6 text-sm text-destructive">Le voci non si sono caricate: {error.message}</p>
        ) : !data ? (
          <p className="p-10 text-center text-sm text-muted-foreground">Carico le voci…</p>
        ) : data.voci.length === 0 ? (
          <p className="p-10 text-center text-sm text-muted-foreground">Nessuna voce trovata.</p>
        ) : (
          <>
            <div aria-hidden className={cn("sticky top-0 z-10 hidden gap-x-4 border-b bg-muted px-6 py-2 text-xs font-medium text-muted-foreground md:grid", COLONNE)}>
              <span>Codice</span><span>Descrizione</span><span>Unità</span><span className="text-right">Manodopera</span><span className="text-right">Prezzo</span>
            </div>
            <ul className="divide-y">
              {data.voci.map((v) => <Voce key={v.id} v={v} />)}
            </ul>
          </>
        )}
      </div>
      {pagine > 1 && (
        <div className="flex items-center justify-between border-t px-4 py-2.5 text-sm text-muted-foreground md:px-6">
          <Button size="sm" variant="outline" disabled={pagina === 0} onClick={() => setPagina(pagina - 1)}>Indietro</Button>
          <span className="tabular-nums">Pagina {numero.format(pagina + 1)} di {numero.format(pagine)}</span>
          <Button size="sm" variant="outline" disabled={pagina + 1 >= pagine} onClick={() => setPagina(pagina + 1)}>Avanti</Button>
        </div>
      )}
    </>
  );
}

interface Props {
  riga: RigaRegione;
  inCorso: string | null;
  onChiudi: () => void;
  onAggiungi: () => void;
  onPubblica: (f: PrezzarioFonte) => void;
  onArchivia: (f: PrezzarioFonte) => void;
}

export function SchedaRegione({ riga, inCorso, onChiudi, onAggiungi, onPubblica, onArchivia }: Props) {
  const gruppi = [
    { titolo: "In uso", fonti: riga.inUso },
    { titolo: "Bozze", fonti: riga.bozze },
    { titolo: "Edizioni precedenti", fonti: riga.precedenti },
    { titolo: "Archiviati", fonti: riga.archiviati },
  ].filter((g) => g.fonti.length > 0);
  const tutte = gruppi.flatMap((g) => g.fonti);
  // Per id, non per posizione: pubblicando o archiviando la fonte cambia gruppo ma resta aperta.
  const [scelta, setScelta] = useState<string | null>(tutte[0]?.id ?? null);
  const fonte = tutte.find((f) => f.id === scelta) ?? tutte[0];
  const gruppo = gruppi.find((g) => g.fonti.some((f) => f.id === fonte?.id));

  return (
    <Dialog open onOpenChange={(v) => { if (!v) onChiudi(); }}>
      <DialogContent
        onOpenAutoFocus={(e) => {
          const ricerca = (e.target as HTMLElement | null)?.querySelector<HTMLInputElement>("input");
          if (!ricerca || !window.matchMedia("(min-width: 768px)").matches) return;
          e.preventDefault();
          ricerca.focus();
        }}
        className="flex h-[88vh] max-h-[88vh] w-[calc(100vw-3rem)] max-w-6xl flex-col gap-0 overflow-hidden p-0">
        <header className="flex items-start gap-4 border-b py-4 pl-4 pr-14 md:pl-6">
          <div className="min-w-0 flex-1">
            <DialogTitle className="text-xl">{riga.regione}</DialogTitle>
            <DialogDescription className="mt-0.5">
              {riga.anno === null ? "Nessun prezzario pubblicato: le aziende non ne vedono ancora uno." : `Le aziende consultano l'edizione ${riga.anno}.`}
            </DialogDescription>
          </div>
          <Button variant="outline" size="sm" className="shrink-0 gap-1.5 max-md:hidden" onClick={onAggiungi}><Plus className="h-4 w-4" /> Carica un'altra edizione</Button>
        </header>

        {!fonte ? (
          <p className="p-10 text-center text-sm text-muted-foreground">Qui non c'è ancora nessun prezzario.</p>
        ) : (
          <div className="flex min-h-0 flex-1">
            {tutte.length > 1 && (
              <nav aria-label="Edizioni" className="w-64 shrink-0 space-y-4 overflow-y-auto border-r bg-muted/30 p-3 max-md:hidden">
                {gruppi.map((g) => (
                  <section key={g.titolo}>
                    <h3 className="mb-1 px-2.5 text-xs font-medium text-muted-foreground">{g.titolo}</h3>
                    {g.fonti.map((f) => (
                      <button
                        key={f.id} type="button" aria-current={f.id === fonte.id} onClick={() => setScelta(f.id)}
                        className={cn("block w-full rounded-md px-2.5 py-2 text-left text-sm leading-snug hover:bg-muted", f.id === fonte.id && "bg-primary/10 font-medium text-primary hover:bg-primary/10")}
                      >
                        {f.nome}
                      </button>
                    ))}
                  </section>
                ))}
              </nav>
            )}
            <div className="flex min-w-0 flex-1 flex-col">
              {tutte.length > 1 && (
                <div className="px-4 pt-3 md:hidden">
                  <select aria-label="Edizione" value={fonte.id} onChange={(e) => setScelta(e.target.value)} className="h-9 w-full rounded-md border bg-background px-2 text-sm">
                    {gruppi.map((g) => (
                      <optgroup key={g.titolo} label={g.titolo}>
                        {g.fonti.map((f) => <option key={f.id} value={f.id}>{f.nome}</option>)}
                      </optgroup>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex flex-wrap items-start gap-x-4 gap-y-2 px-4 py-3 md:px-6 md:py-4">
                <div className="min-w-0 flex-1 basis-60">
                  <h3 className={cn("font-semibold leading-snug", tutte.length > 1 && "max-md:sr-only")}>{fonte.nome}</h3>
                  <p className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
                    <span>{gruppo?.titolo === "Bozze" ? "Bozza, non visibile alle aziende" : fonte.stato === "archiviato" ? "Archiviato, non visibile alle aziende" : "Visibile alle aziende"}</span>
                    {fonte.licenza && <span>Licenza: {fonte.licenza}</span>}
                    {fonte.url_fonte && (
                      <a href={fonte.url_fonte} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-primary hover:underline">
                        Sito della fonte <ExternalLink className="h-3 w-3" />
                      </a>
                    )}
                  </p>
                  {fonte.stato === "bozza" && fonte.note && <p className="mt-1.5 text-xs text-orange-700 dark:text-orange-400">{fonte.note}</p>}
                </div>
                <div className="flex gap-2">
                  {fonte.stato !== "archiviato" && (
                    <Button size="sm" variant="ghost" className="text-muted-foreground" disabled={inCorso === fonte.id} onClick={() => onArchivia(fonte)}>
                      <Archive className="mr-1.5 h-3.5 w-3.5" /> Archivia
                    </Button>
                  )}
                  {fonte.stato !== "pubblicato" && (
                    <Button size="sm" variant={fonte.stato === "bozza" ? "default" : "outline"} disabled={inCorso === fonte.id} onClick={() => onPubblica(fonte)}>
                      {inCorso === fonte.id ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <CheckCircle2 className="mr-1.5 h-3.5 w-3.5" />} Pubblica
                    </Button>
                  )}
                </div>
              </div>
              <Voci key={fonte.id} fonte={fonte} />
            </div>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
