import { archivioVisibile, nomeDocumento } from "./presentazione";
import { Anteprima } from "./Documenti";
import { avviaVisura, servizioTest, provaDisponibile } from "./Visura";
import { useState, useEffect, useRef, useCallback } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Pannello } from "./Pannello";
import { Catalogo } from "./Catalogo";
import type { Dati, Salva, Azione, Scarica, FileLocale } from "./modello";

type Versione = Dati & { revisione: number };
type Rpc = (
  nome: string,
  args: {
    impresa: string | null;
    azione: Azione | { tipo: "scarica"; dati: { id: string } } | null;
    versione: number;
  },
) => PromiseLike<{ data: Versione | null; error: unknown }>;
type Corpo = (dati: Dati, salva: Salva, scarica: Scarica) => React.ReactNode;
function Contenuto({
  render,
  dati,
  salva,
  scarica,
}: {
  render: Corpo;
  dati: Dati;
  salva: Salva;
  scarica: Scarica;
}) {
  return render(dati, salva, scarica);
}
export function Archivio({
  azienda,
  scope,
  nome,
  corpo,
}: {
  azienda?: string;
  scope?: string;
  nome?: string;
  corpo?: Corpo;
}) {
  const [dati, set] = useState<Versione>();
  const [errore, avvisa] = useState("");
  const riprova = useRef<() => void>(() => {});
  const letturaInCorso = useRef(false);
  const giro = useRef(0);
  const blocco = useRef(false);
  const rpc = useCallback((
    azione: Azione | { tipo: "scarica"; dati: { id: string } } | null,
    versione: number,
  ) =>
    (supabase.rpc as unknown as Rpc)("servizi_v2", {
      impresa: azienda ?? null,
      azione,
      versione,
    }), [azienda]);
  useEffect(() => {
    let attivo = true;
    let aggiornato = 0;
    function alRientro() {
      if (Date.now() - aggiornato > 5000) void carica();
    }
    async function carica() {
      if (
        blocco.current ||
        letturaInCorso.current ||
        document.visibilityState === "hidden" ||
        document.querySelector("[data-editor-servizi]")
      )
        return;
      letturaInCorso.current = true;
      const lettura = ++giro.current;
      try {
        const { error, data } = await rpc(null, 0);
        if (error || !data) throw Error();
        if (
          attivo &&
          lettura === giro.current &&
          !document.querySelector("[data-editor-servizi]")
        ) {
          aggiornato = Date.now();
          const nuovo = archivioVisibile(data);
          set((precedente) =>
            precedente && JSON.stringify(precedente) === JSON.stringify(nuovo)
              ? precedente
              : nuovo,
          );
          avvisa("");
        }
      } catch {
        if (attivo && lettura === giro.current)
          avvisa(
            "Archivio non disponibile. Controlla la connessione e i permessi.",
          );
      } finally {
        letturaInCorso.current = false;
      }
    }
    riprova.current = () => {
      if (letturaInCorso.current) return;
      avvisa("");
      void carica();
    };
    const avvio = window.setTimeout(carica, 0);
    const timer = window.setInterval(alRientro, 30000);
    window.addEventListener("focus", alRientro);
    window.addEventListener("servizi:aggiorna", carica);
    document.addEventListener("visibilitychange", alRientro);
    return () => {
      attivo = false;
      letturaInCorso.current = false;
      window.clearTimeout(avvio);
      window.clearInterval(timer);
      window.removeEventListener("focus", alRientro);
      window.removeEventListener("servizi:aggiorna", carica);
      document.removeEventListener("visibilitychange", alRientro);
    };
  }, [rpc]);
  const salva: Salva = async (azione) => {
    if (!dati || blocco.current) return false;
    giro.current++;
    blocco.current = true;
    try {
      const { error, data } = await rpc(
        { ...azione, op: azione.op || crypto.randomUUID() },
        dati.revisione,
      );
      if (error || !data) throw Error();
      set(archivioVisibile(data));
      if (azienda && servizioTest && azione.tipo === "richiesta") {
        const r = data.richieste.find((x) => x.id === azione.op);
        if (r && provaDisponibile(r.servizio, r.voce) && r.risposte?.Ambiente) {
          void avviaVisura(r.id).catch(() => {
            /* La pratica consente di riprendere il controllo. */
          });
        }
      }
      avvisa("");
      return true;
    } catch {
      avvisa(
        "Operazione non salvata. Ricarica per verificare i dati aggiornati.",
      );
      return false;
    } finally {
      blocco.current = false;
    }
  };
  const [pdf, mostraPdf] = useState<{ nome: string; blob: Blob }>();
  const [caricamento, carica] = useState(false);
  const scarica: Scarica = async (id, anteprima = false) => {
    if (caricamento) return;
    carica(true);
    avvisa("");
    try {
      const { data, error } = await rpc({ tipo: "scarica", dati: { id } }, 0);
      if (!data || error) throw Error();
      const f = data as unknown as FileLocale;
      const bytes = Uint8Array.from(atob(f.base64), (c) => c.charCodeAt(0));
      const valido =
        /\.pdf$/i.test(f.nome) &&
        new TextDecoder().decode(bytes.slice(0, 5)) === "%PDF-";
      const blob = new Blob([bytes], {
        type: valido ? "application/pdf" : "application/octet-stream",
      });
      if (anteprima) {
        if (!valido) throw Error();
        mostraPdf({ nome: nomeDocumento(f.nome), blob });
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = nomeDocumento(f.nome);
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      avvisa("Documento non disponibile.");
    } finally {
      carica(false);
    }
  };
  return (
    <>
      {pdf && <Anteprima file={pdf} chiudi={() => mostraPdf(undefined)} />}
      {caricamento && (
        <p
          role="status"
          className="fixed bottom-20 left-1/2 z-50 -translate-x-1/2 rounded-xl border bg-card px-4 py-2 text-sm shadow"
        >
          Apertura documento…
        </p>
      )}
      {errore && (
        <div className="space-y-3">
          <p className="text-destructive" role="alert">{errore}</p>
          {!dati && (
            <button type="button" onClick={() => riprova.current()}
              className="inline-flex min-h-11 items-center justify-center rounded-lg bg-primary px-4 font-semibold text-primary-foreground">
              Riprova
            </button>
          )}
        </div>
      )}
      {dati ? (
        corpo ? (
          <Contenuto
            render={corpo}
            dati={dati}
            salva={salva}
            scarica={scarica}
          />
        ) : azienda ? (
          <Catalogo
            scope={scope!}
            azienda={azienda}
            nome={nome ?? ""}
            dati={dati}
            salva={salva}
            scarica={scarica}
          />
        ) : (
          <Pannello dati={dati} salva={salva} scarica={scarica} />
        )
      ) : (
        !errore && (
          <div role="status" className="space-y-3">
            <span className="sr-only">Caricamento servizi…</span>
            {[0, 1, 2].map((i) => <div key={i} aria-hidden="true" className="h-24 animate-pulse rounded-xl bg-muted" />)}
          </div>
        )
      )}
    </>
  );
}
