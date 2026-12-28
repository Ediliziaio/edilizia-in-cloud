import { type ReactNode, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft, ArrowRight, ChevronRight, Play } from "lucide-react";
import { usePermissions } from "@/hooks/usePermissions";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { apribile, caricaArchivio, creaRicerca, filtroPermessi, type Archivio, type DettaglioGuida, type VoceArchivio } from "@/lib/guide/archivio";
import { macroAreas } from "@/lib/sidebarConfig";
import { haPuntatore, type Procedura } from "./ancore";
import { GiudizioGuida } from "./MetricheGuide";
import { VideoGuida } from "./VideoGuida";
import { useMetricheGuide } from "./statisticheGuide";

type Props = {
  ricerca: string; vociMenu: string[]; chiudi: () => void; assistenza?: () => void; avvia: (p: Procedura) => void;
  /** Le altre guide: dice loro se qui c'è già una risposta. */
  children: (trovata: boolean) => ReactNode;
};
const MENU = macroAreas.flatMap(a => a.items.map(i => i.url));

function Blocco({ titolo, children }: { titolo: string; children?: ReactNode }) {
  return children ? <p><strong>{titolo}</strong> {children}</p> : null;
}

export function Guida({ voce, archivio, vicine, apri, chiudi, assistenza, avvia }: {
  voce: VoceArchivio; archivio: Archivio; vicine: VoceArchivio[]; apri: (v: VoceArchivio) => void;
} & Pick<Props, "chiudi" | "assistenza" | "avvia">) {
  const [letta, leggi] = useState<{ id: string; d?: DettaglioGuida }>();
  const [tentativo, riprova] = useState(0);
  const { isAdmin } = usePermissions();
  const { isMobile } = useVociImpostazioni();
  useEffect(() => {
    let vivo = true;
    archivio.dettaglio(voce).then(d => vivo && leggi({ id: voce.id, d }), () => vivo && leggi({ id: voce.id }));
    return () => { vivo = false; };
  }, [archivio, voce, tentativo]);
  const d = letta?.id === voce.id ? letta.d : undefined;
  const correlate = (d?.correlate ?? []).flatMap(id => vicine.filter(v => v.id === id)).slice(0, 4);
  return (
    <article className="space-y-3 rounded-xl border p-3 text-sm" aria-label={voce.titolo}>
      <h3 className="text-base font-semibold">{voce.titolo}</h3>
      {!voce.verificata && <p className="text-xs font-medium text-amber-700">Da verificare nell’app: non visibile ai clienti</p>}
      {letta?.id !== voce.id && <p role="status">Apro la guida…</p>}
      {letta?.id === voce.id && !d && <p role="alert">La guida non si è aperta. <button type="button" className="underline" onClick={() => { leggi(undefined); riprova(n => n + 1); }}>Riprova</button></p>}
      {d && <>
        {d.risposta && <p>{d.risposta}</p>}
        {d.video && <VideoGuida key={d.video} file={d.video} titolo={voce.titolo} />}
        <Blocco titolo="Prima di iniziare">{d.requisiti}</Blocco>
        <Blocco titolo="Come ci arrivi">{d.percorsoMenu}</Blocco>
        <ol className="list-decimal space-y-2 pl-5">{d.passi.map((t, i) => <li key={i}>{t}</li>)}</ol>
        <div className="flex flex-wrap gap-2">
          {apribile(voce.percorso) && (
            <Link to={voce.percorso} onClick={chiudi} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 py-2 font-medium text-primary-foreground">
              Apri la pagina<ArrowRight aria-hidden className="h-4 w-4" />
            </Link>
          )}
          {isAdmin && !isMobile && haPuntatore(voce.id) && (
            <button type="button" className="inline-flex min-h-10 items-center gap-2 rounded-lg border px-3 py-2 font-medium hover:bg-muted" onClick={() => avvia({
              numero: Number(voce.id), percorso: voce.percorso, titolo: voce.titolo, passi: d.passi, attenzione: d.attenzione ?? "", verifica: d.verifica ?? "",
            })}><Play aria-hidden className="h-4 w-4" />Guidami sullo schermo</button>
          )}
        </div>
        <Blocco titolo="Come sai che è riuscito">{d.verifica}</Blocco>
        <Blocco titolo="Attenzione">{d.attenzione}</Blocco>
        <Blocco titolo="Esempio">{d.esempio}</Blocco>
        <Blocco titolo="Campi e scelte">{d.campi}</Blocco>
        <Blocco titolo="Cosa cambia">{d.effetti}</Blocco>
        <Blocco titolo="Come correggere">{d.correzione}</Blocco>
        <Blocco titolo="E adesso">{d.dopo}</Blocco>
        {[...d.errori, ...d.faq].map(([q, a]) => (
          <details key={q} className="rounded-md border p-2"><summary className="cursor-pointer font-medium">{q}</summary><p className="mt-2">{a}</p></details>
        ))}
        {correlate.length > 0 && <Scelte titolo="Guide collegate" guide={correlate} apri={apri} />}
        <GiudizioGuida key={voce.id} assistenza={assistenza} />
      </>}
    </article>
  );
}

export function Scelte({ titolo, guide, apri }: { titolo: string; guide: VoceArchivio[]; apri: (v: VoceArchivio) => void }) {
  return (
    <section aria-label={titolo}>
      <h3 className="mb-2 text-sm font-semibold">{titolo}</h3>
      <div className="divide-y rounded-xl border">
        {guide.map(g => (
          <button key={g.id} type="button" onClick={() => apri(g)} className="flex w-full items-center gap-2 rounded-lg p-3 text-left text-sm hover:bg-muted">
            <span className="flex-1 font-medium">{g.titolo}</span>{g.video && <Play aria-label="Con video" className="h-3.5 w-3.5 shrink-0 text-primary" />}<ChevronRight aria-hidden className="h-4 w-4" />
          </button>
        ))}
      </div>
    </section>
  );
}

export default function RisposteGuide({ ricerca, vociMenu, chiudi, assistenza, avvia, children }: Props) {
  const metriche = useMetricheGuide();
  const { isAdmin } = usePermissions();
  const { voci } = useVociImpostazioni();
  const [archivio, imposta] = useState<Archivio | null>();
  const [scelta, scegli] = useState<{ domanda: string; voce: VoceArchivio }>();
  useEffect(() => {
    let vivo = true;
    caricaArchivio().then(a => vivo && imposta(a), () => vivo && imposta(null));
    return () => { vivo = false; };
  }, []);

  const guide = useMemo(() => {
    const ammessa = filtroPermessi({ menu: MENU, ammesse: vociMenu, impostazioni: voci.map(v => v.url), isAdmin });
    return (archivio?.guide ?? []).filter(g => ammessa(g.percorso));
  }, [archivio, vociMenu, voci, isAdmin]);
  const domanda = ricerca.trim();
  // L'indice si costruisce alla prima ricerca, non all'apertura del pannello.
  const cercando = domanda.length >= 3;
  const motore = useMemo(() => cercando ? creaRicerca(guide) : undefined, [guide, cercando]);
  const esito = useMemo(() => motore?.cerca(domanda), [motore, domanda]);

  if (!cercando || !archivio || !esito) return <>{children(false)}</>;
  const apri = (voce: VoceArchivio) => { metriche?.registra("apertura"); scegli({ domanda, voce }); };
  const aperta = scelta?.domanda === domanda ? scelta.voce : undefined;
  const comuni = { archivio, vicine: guide, apri, chiudi, assistenza, avvia };
  const tutte = (g: unknown[]) => g as VoceArchivio[];

  return <>
    <div className="mb-6 space-y-4" aria-live="polite">
      {aperta ? <>
        <button type="button" className="inline-flex items-center gap-1 text-sm underline" onClick={() => scegli(undefined)}><ArrowLeft aria-hidden className="h-4 w-4" />Torna ai risultati</button>
        <Guida voce={aperta} {...comuni} />
      </> : esito.tipo === "trovata" ? <>
        <Guida voce={esito.guida as VoceArchivio} {...comuni} />
        {esito.altre.length > 0 && <Scelte titolo="Non è questo? Forse cercavi" guide={tutte(esito.altre)} apri={apri} />}
      </> : esito.tipo === "scegli" ? <Scelte titolo="Quale di queste ti serve?" guide={tutte(esito.guide)} apri={apri} />
        : esito.tipo === "generica" ? <Scelte titolo="Cosa ti succede di preciso?" guide={tutte(esito.guide)} apri={apri} />
          : esito.vicine.length > 0 && <>
            <p className="text-sm" role="status">Non ho una guida precisa per questa domanda. Prova a dirlo con altre parole{assistenza ? " o apri l’assistenza" : ""}.</p>
            <Scelte titolo="Le più vicine" guide={tutte(esito.vicine)} apri={apri} />
          </>}
    </div>
    {children(esito.tipo !== "nessuna" || esito.vicine.length > 0)}
  </>;
}
