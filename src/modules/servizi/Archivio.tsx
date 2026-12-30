import { Anteprima } from "./Documenti";
import { avviaVisura, servizioTest } from "./Visura";
import { useState, useEffect, useRef } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Pannello } from "./Pannello";
import { Catalogo } from "./Catalogo";
import type { Dati, Salva, Azione, Scarica, FileLocale } from "./modello";

// RPC disponibile unicamente nello schema di prova caricato su Supabase locale.
type Versione = Dati & { revisione: number };
type Rpc = (
  nome: string,
  args: {
    impresa: string | null;
    azione: Azione | { tipo: "scarica"; dati: { id: string } } | null;
    versione: number;
  },
) => PromiseLike<{ data: Versione | null; error: unknown }>;
export function Archivio({
  azienda,
  scope,
  nome,
}: {
  azienda?: string;
  scope?: string;
  nome?: string;
}) {
  const [dati, set] = useState<Versione>();
  const [errore, avvisa] = useState("");
  const letturaInCorso = useRef(false);
  const giro = useRef(0);
  const blocco = useRef(false);
  const locale =
    import.meta.env.DEV &&
    /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/?$/.test(
      import.meta.env.VITE_SUPABASE_URL,
    );
  const rpc = (
    azione: Azione | { tipo: "scarica"; dati: { id: string } } | null,
    versione: number,
  ) =>
    (supabase.rpc as unknown as Rpc)("servizi_v2", {
      impresa: azienda ?? null,
      azione,
      versione,
    });
  useEffect(() => {
    if (!locale) return;
    let attivo = true;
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
          set(data);
          avvisa("");
        }
      } catch {
        if (attivo && lettura === giro.current)
          avvisa(
            "Archivio non disponibile. Verifica lo schema locale e i permessi.",
          );
      } finally {
        letturaInCorso.current = false;
      }
    }
    const avvio = window.setTimeout(carica, 0);
    const timer = window.setInterval(carica, 15000);
    window.addEventListener("focus", carica);
    window.addEventListener("servizi:aggiorna", carica);
    document.addEventListener("visibilitychange", carica);
    return () => {
      attivo = false;
      letturaInCorso.current = false;
      window.clearTimeout(avvio);
      window.clearInterval(timer);
      window.removeEventListener("focus", carica);
      window.removeEventListener("servizi:aggiorna", carica);
      document.removeEventListener("visibilitychange", carica);
    };
  }, [azienda, locale]);
  const salva: Salva = async (azione) => {
    if (!locale || !dati || blocco.current) return false;
    giro.current++;
    blocco.current = true;
    try {
      const { error, data } = await rpc(
        { ...azione, op: azione.op || crypto.randomUUID() },
        dati.revisione,
      );
      if (error || !data) throw Error();
      set(data);
      if (azienda && servizioTest && azione.tipo === "richiesta") {
        const r = data.richieste.find((x) => x.id === azione.op);
        if (
          r?.servizio === "visure" &&
          r.voce === "Visura camerale ordinaria" &&
          r.risposte?.Ambiente
        ) {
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
        mostraPdf({ nome: f.nome, blob });
        return;
      }
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = f.nome;
      link.click();
      setTimeout(() => URL.revokeObjectURL(link.href), 30000);
    } catch {
      avvisa("Documento non disponibile.");
    } finally {
      carica(false);
    }
  };
  if (!locale)
    return (
      <p>
        Per questa prova è necessario Supabase locale. Nessuna connessione
        esterna effettuata dal modulo Servizi.
      </p>
    );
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
        <p className="text-destructive" role="alert">
          {errore}
        </p>
      )}
      {dati ? (
        azienda ? (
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
        !errore && <p>Caricamento servizi…</p>
      )}
    </>
  );
}
