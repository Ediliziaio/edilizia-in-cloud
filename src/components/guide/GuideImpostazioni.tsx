import { type ReactNode, useState } from "react";
import { Link } from "react-router-dom";
import { ArrowRight, ChevronDown } from "lucide-react";
import { useGruppiImpostazioni } from "@/hooks/useGruppiImpostazioni";
import { useVociImpostazioni } from "@/hooks/useVociImpostazioni";
import { cercaImpostazioni, type VoceRicercabile } from "@/lib/impostazioni/indiceImpostazioni";
import { nascostaDaTelefono } from "@/lib/impostazioni/visibilitaTelefono";
import { useMetricheGuide } from "./statisticheGuide";
import { GiudizioGuida } from "./MetricheGuide";
import { istruzioniImpostazioni } from "./istruzioniImpostazioni";

type Props = { ricerca: string; vuoto: ReactNode; assistenza?: () => void; chiudi: () => void };

function percorso(voce: VoceRicercabile) {
  return ["Impostazioni", ...voce.percorso, ...(voce.madre === voce.url ? [] : [voce.title])].join(" › ");
}

export default function GuideImpostazioni({ ricerca, vuoto, assistenza, chiudi }: Props) {
  const metriche = useMetricheGuide();
  const gruppi = useGruppiImpostazioni();
  const { voci, isMobile } = useVociImpostazioni();
  const [scelta, scegli] = useState<{ filtro: string; url: string }>();
  const menu = new Set(gruppi.flatMap(g => g.items.filter(i => !isMobile || !nascostaDaTelefono(i)).map(i => i.to)));
  // L'indice include anche scorciatoie esterne alle Impostazioni. Mantieni solo
  // le pagine e le schede disponibili qui, senza ricavare link dai testi.
  const disponibili = voci.filter(v => v.url.startsWith("/azienda/impostazioni/") &&
    (!v.madre || menu.has(v.madre)));
  const filtro = ricerca.trim().toLowerCase();
  const risultati: VoceRicercabile[] = filtro && filtro !== "impostazioni"
    ? cercaImpostazioni(disponibili.map(v => ({
      ...v,
      keywords: [...(v.keywords ?? []), "Impostazioni", ...v.percorso, ...(istruzioniImpostazioni[v.url] ?? [])],
    })), ricerca)
    : disponibili.filter(v => !v.madre || v.madre === v.url || istruzioniImpostazioni[v.url]);
  if (!risultati.length) return <>{vuoto}</>;

  return (
    <section className="mb-6" aria-label="Guide delle impostazioni">
      <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground">Impostazioni</h3>
      <div className="divide-y rounded-xl border">
        {risultati.map(voce => {
          const attiva = scelta?.filtro === filtro && scelta.url === voce.url;
          const pagina = voce.url.split(/[?#]/)[0];
          const passi = istruzioniImpostazioni[pagina];
          const elenco = attiva && passi?.length > 0 && (
            <ol className="list-decimal space-y-2 pl-5">
              {passi.map((passo, i) => <li key={i}>{passo}</li>)}
            </ol>
          );
          const collegate = attiva && voce.madre === voce.url
            ? disponibili.filter(v => v.madre === voce.url && v.url !== voce.url) : [];
          return (
            <div key={voce.url} className="text-sm">
              <button type="button" aria-expanded={attiva} onClick={() => {
                if (!attiva) metriche?.registra("apertura");
                scegli({ filtro, url: attiva ? "" : voce.url });
              }}
                className="flex w-full items-center gap-2 rounded-lg p-3 text-left hover:bg-muted">
                <span className="flex-1">
                  <strong className="font-medium">{voce.title}</strong>
                  <span className="mt-1 block text-muted-foreground">{voce.description ?? percorso(voce)}</span>
                </span>
                <ChevronDown aria-hidden className={attiva ? "h-4 w-4 rotate-180" : "h-4 w-4"} />
              </button>
              {attiva && (
                <div className="space-y-3 px-3 pb-3">
                  {voce.description && <p className="text-xs text-muted-foreground">{percorso(voce)}</p>}
                  {pagina === voce.url ? elenco : elenco && (
                    <details>
                      <summary className="mb-2 cursor-pointer font-medium">Leggi la guida generale della pagina</summary>
                      {elenco}
                    </details>
                  )}
                  <Link to={voce.url} onClick={chiudi} className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-primary px-3 py-2 font-medium text-primary-foreground">
                    Apri {voce.title}<ArrowRight aria-hidden className="h-4 w-4" />
                  </Link>
                  <GiudizioGuida assistenza={assistenza} />
                  {collegate.length > 0 && (
                    <div>
                      <h4 className="font-medium">In questa pagina</h4>
                      <ul className="divide-y">
                        {collegate.map(v => (
                          <li key={v.url}>
                            <Link to={v.url} onClick={chiudi} className="block rounded py-2 hover:bg-muted">
                              <span className="font-medium text-primary">{v.title}</span>
                              {v.description && <span className="block text-xs text-muted-foreground">{v.description}</span>}
                            </Link>
                          </li>
                        ))}
                      </ul>
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>
    </section>
  );
}
