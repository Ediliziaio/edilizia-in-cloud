import { useContext, useEffect, useMemo, useState } from "react";
import { ArrowLeft, ChevronDown, PlayCircle, Search } from "lucide-react";
import { Input } from "@/components/ui/input";
import { ContestoPagina } from "@/components/guide/Guide";
import { Guida, Scelte } from "@/components/guide/RisposteGuide";
import { usePermissions } from "@/hooks/usePermissions";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { caricaArchivio, creaRicerca, filtroPermessi, type Archivio, type VoceArchivio } from "@/lib/guide/archivio";
import { raggruppaPerArea } from "@/lib/guide/aree";
import { guideDiTuttiIGiorni } from "@/lib/guide/categorie";
import { macroAreas } from "@/lib/sidebarConfig";

const MENU = macroAreas.flatMap(a => a.items.map(i => i.url));

/** Ricerca, lavori di tutti i giorni e guide pagina per pagina. Sta in «Guide e video» e nella formazione. */
export default function GuideContenuto() {
  const ctx = useContext(ContestoPagina);
  const { isAdmin } = usePermissions();
  const { voci } = useVociImpostazioni();
  const [archivio, imposta] = useState<Archivio | null>();
  const [ricerca, setRicerca] = useState("");
  const [aperta, apri] = useState<VoceArchivio>();
  const [areaAperta, apriArea] = useState<string>();
  const [argomento, apriArgomento] = useState<string>();

  useEffect(() => {
    let vivo = true;
    caricaArchivio().then(a => vivo && imposta(a), () => vivo && imposta(null));
    return () => { vivo = false; };
  }, []);

  const vociMenu = ctx?.vociMenu;
  const guide = useMemo(() => {
    const ammessa = filtroPermessi({ menu: MENU, ammesse: vociMenu ?? [], impostazioni: voci.map(v => v.url), isAdmin });
    return (archivio?.guide ?? []).filter(g => ammessa(g.percorso));
  }, [archivio, vociMenu, voci, isAdmin]);
  const aree = useMemo(() => raggruppaPerArea(guide), [guide]);
  const argomenti = useMemo(() => guideDiTuttiIGiorni(guide), [guide]);
  const scelto = argomenti.find(c => c.id === argomento);
  const domanda = ricerca.trim();
  const cercando = domanda.length >= 3;
  const motore = useMemo(() => cercando ? creaRicerca(guide) : undefined, [guide, cercando]);
  const esito = motore?.cerca(domanda);
  const trovate = (!esito ? [] : esito.tipo === "trovata" ? [esito.guida, ...esito.altre]
    : esito.tipo === "nessuna" ? esito.vicine : esito.guide) as VoceArchivio[];

  return (
    <div className="space-y-4">
      <div className="relative">
        <Search aria-hidden className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
        <Input className="pl-9" aria-label="Cerca nelle guide" placeholder="Scrivi cosa devi fare o cosa non va" maxLength={150} autoComplete="off"
          value={ricerca} onChange={e => { setRicerca(e.target.value); apri(undefined); }} />
      </div>

      {archivio === undefined && <p role="status">Carico le guide…</p>}
      {archivio === null && <p role="alert">Le guide non si sono caricate. Ricarica la pagina.</p>}

      {archivio && (aperta ? (
        <div className="space-y-3">
          <button type="button" className="inline-flex items-center gap-1 text-sm underline" onClick={() => apri(undefined)}><ArrowLeft aria-hidden className="h-4 w-4" />Torna all’elenco</button>
          <Guida voce={aperta} archivio={archivio} vicine={guide} apri={apri} chiudi={() => {}} assistenza={ctx?.assistenza} avvia={p => ctx?.avvia(p)} />
        </div>
      ) : cercando ? (
        trovate.length ? <Scelte titolo="Risultati" guide={trovate} apri={apri} />
          : <p role="status" className="text-sm">Nessuna guida trovata. Prova a dirlo con altre parole.</p>
      ) : scelto ? (
        <div className="space-y-3">
          <button type="button" className="inline-flex items-center gap-1 text-sm underline" onClick={() => apriArgomento(undefined)}><ArrowLeft aria-hidden className="h-4 w-4" />Tutti gli argomenti</button>
          <Scelte titolo={scelto.titolo} guide={scelto.guide} apri={apri} />
        </div>
      ) : (
        <div className="space-y-6">
          {!aree.length && <p className="text-sm">Per questo profilo non ci sono ancora guide.</p>}
          {argomenti.length > 0 && (
            <section aria-label="I lavori di tutti i giorni">
              <h2 className="mb-2 font-semibold">I lavori di tutti i giorni</h2>
              <div className="grid gap-3 sm:grid-cols-2">
                {argomenti.map(c => (
                  <button key={c.id} type="button" onClick={() => apriArgomento(c.id)} className="rounded-xl border bg-card p-4 text-left hover:border-primary hover:bg-muted">
                    <span className="block font-semibold">{c.titolo}</span>
                    <span className="mt-1 block text-sm text-muted-foreground">{c.testo}</span>
                    <span className="mt-2 block text-xs font-medium text-primary">{c.guide.length === 1 ? "1 guida" : `${c.guide.length} guide`}</span>
                  </button>
                ))}
              </div>
            </section>
          )}
          {aree.length > 0 && (
            <section aria-label="Pagina per pagina" className="space-y-2">
              <h2 className="font-semibold">Pagina per pagina, come nel menu</h2>
          {aree.map(area => (
            <section key={area.titolo} className="rounded-xl border bg-card">
              <button type="button" aria-expanded={areaAperta === area.titolo} onClick={() => apriArea(areaAperta === area.titolo ? undefined : area.titolo)}
                className="flex w-full items-center gap-2 p-4 text-left">
                <h2 className="flex-1 font-semibold">{area.titolo}</h2>
                <span className="text-xs text-muted-foreground">{area.totale} guide</span>
                <ChevronDown aria-hidden className={"h-4 w-4 transition-transform " + (areaAperta === area.titolo ? "rotate-180" : "")} />
              </button>
              {areaAperta === area.titolo && (
                <div className="space-y-2 border-t p-3">
                  {area.pagine.map(pagina => (
                    <details key={pagina.titolo} open={area.pagine.length === 1} className="rounded-lg border p-2">
                      <summary className="cursor-pointer text-sm font-medium">{pagina.titolo} · {pagina.guide.length}</summary>
                      <ul className="mt-2 divide-y">
                        {pagina.guide.map(g => (
                          <li key={g.id}><button type="button" onClick={() => apri(g)} className="flex w-full items-center gap-2 rounded p-2 text-left text-sm hover:bg-muted"><span className="flex-1">{g.titolo}</span>{g.video && <PlayCircle aria-label="Con video" className="h-4 w-4 shrink-0 text-primary" />}</button></li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              )}
            </section>
          ))}
            </section>
          )}
        </div>
      ))}
    </div>
  );
}
