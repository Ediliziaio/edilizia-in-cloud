import { perSettore } from "./configPopup";
import { useState, useRef, useLayoutEffect } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Archivio } from "./Archivio";
import { useContesto } from "./Contesto";
import { Dettaglio, type Bozza } from "./Dettaglio";
import { Richieste } from "./Richieste";
import { useTracciaServizio } from "./useTracciaServizio";
import type { Apertura } from "./apriServizio";
import { Button } from "@/components/ui/button";
export default function ModuloServizio({
  azienda,
  scope,
  vista,
  bozza,
  aggiorna,
  blocca,
}: {
  azienda: string;
  scope: string;
  vista: Apertura;
  bozza?: Bozza;
  aggiorna: (b?: Bozza) => void;
  blocca: (v: boolean) => void;
}) {
  const params = new URL(vista.url, location.origin).searchParams;
  const servizio = params.get("servizio");
  const [pratica, seleziona] = useState(params.get("pratica") || "");
  const [archivio, mostra] = useState(!!pratica);
  const [salvata, conferma] = useState(false);
  const contesto = useContesto(azienda, scope, params);
  const traccia = useTracciaServizio(
    azienda,
    contesto.data,
    servizio || undefined,
  );
  const client = useQueryClient();
  const scroll = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (scroll.current) scroll.current.scrollTop = 0;
  }, [archivio, pratica, salvata]);
  return (
    <div
      ref={scroll}
      className="flex-1 min-h-0 overflow-auto overscroll-contain p-3 sm:p-5"
    >
      <Archivio
        azienda={azienda}
        scope={scope}
        corpo={(dati, salva, scarica) => {
          if (archivio)
            return (
              <Richieste
                dati={dati}
                pratica={pratica}
                selezionaPratica={seleziona}
                salva={salva}
                scarica={scarica}
              />
            );
          if (contesto.isLoading)
            return <p role="status">Preparazione della richiesta…</p>;
          const s = dati.schede.find((x) => x.id === servizio);
          if (!s)
            return (
              <p role="alert">
                Il servizio non è più disponibile per la tua impresa.
              </p>
            );

          return (
            <>
              {salvata ? (
                <div
                  role="status"
                  className="rounded-xl p-4 bg-card flex flex-wrap items-center justify-between gap-3"
                >
                  <p>
                    Bozza salvata senza allegati. Puoi riaprirla da questo
                    pulsante finché resti nel gestionale senza ricaricarlo.
                  </p>
                  <Button variant="outline" onClick={() => conferma(false)}>
                    Riprendi la bozza
                  </Button>
                </div>
              ) : (
                <Dettaglio
                  finestra
                  azienda={azienda}
                  s={perSettore(s, contesto.data?.settore)}
                  dati={dati}
                  contesto={contesto.data}
                  mancante={!contesto.data && !bozza}
                  iniziale={params.get("voce") || undefined}
                  indietro={() => mostra(true)}
                  bozza={bozza}
                  salvaBozza={(b) => {
                    aggiorna(b);
                    conferma(true);
                  }}
                  invia={async (a) => {
                    blocca(true);
                    try {
                      const ok = await salva(a);
                      if (ok) {
                        aggiorna();
                        seleziona(a.op!);
                        mostra(true);
                        void Promise.resolve(traccia?.(a.op)).finally(() =>
                          client.invalidateQueries({
                            queryKey: ["servizi-per-te", scope],
                          }),
                        );
                      }
                      return ok;
                    } finally {
                      blocca(false);
                    }
                  }}
                />
              )}
            </>
          );
        }}
      />
    </div>
  );
}
