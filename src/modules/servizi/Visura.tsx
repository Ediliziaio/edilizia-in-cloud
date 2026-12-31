import { etichetta } from "./presentazione";
import { useEffect, useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import type { Richiesta } from "./modello";
export const servizioTest =
  import.meta.env.DEV &&
  import.meta.env.VITE_SUPABASE_URL === "http://127.0.0.1:58980";
export function provaDisponibile(id: string, voce: string) {
  return (
    (id === "visure" &&
      ["Visura camerale ordinaria", "Ispezione ipotecaria"].includes(voce)) ||
    (id === "rischio" && voce === "Verifica IBAN e intestatario")
  );
}
export function useSandbox(attivo: boolean) {
  const [stato, set] = useState<"controllo" | "pronta" | "assente" | "errore">(
    "controllo",
  );
  useEffect(() => {
    if (!attivo) return;
    let vivo = true;
    async function verifica() {
      try {
        const r = await fetch(
          "http://127.0.0.1:58980/functions/v1/visura-test",
          { signal: AbortSignal.timeout(10000) },
        );
        if (!r.ok) throw Error();
        const cfg = await r.json();
        if (vivo) set(cfg.sandbox ? "pronta" : "assente");
      } catch {
        if (vivo) set("errore");
      }
    }
    void verifica();
    window.addEventListener("focus", verifica);
    return () => {
      vivo = false;
      window.removeEventListener("focus", verifica);
    };
  }, [attivo]);
  return stato;
}
const attivi = new Map<string, Promise<{ stato: string; errore?: string }>>();
export function avviaVisura(id: string) {
  const attuale = attivi.get(id);
  if (attuale) return attuale;
  const avvio = supabase.functions
    .invoke("visura-test", { body: { id } })
    .then(({ data, error }) => {
      if (error || !data) throw Error();
      return data as { stato: string; errore?: string };
    })
    .finally(() => attivi.delete(id));
  attivi.set(id, avvio);
  return avvio;
}
export function StatoVisura({ r }: { r: Richiesta }) {
  const [errore, set] = useState("");
  const [ciclo, riprova] = useState(0);
  const demo = r.risposte?.Ambiente === "facsimile";
  const attiva = ["Ricevuta", "In lavorazione"].includes(r.stato);
  useEffect(() => {
    if (!attiva) return;
    let vivo = true,
      timer: number,
      giri = 0;
    async function controlla() {
      if (!vivo) return;
      try {
        const data = await avviaVisura(r.id);
        if (!vivo) return;
        if (data.stato === "errore") {
          set(etichetta(data.errore || "Verifica non disponibile"));
          return;
        }
        window.dispatchEvent(new Event("servizi:aggiorna"));
        if (data.stato !== "attendi") return;
        if (++giri >= 24) {
          set(
            "Elaborazione ancora in corso. Riprendi il controllo per verificare la disponibilità.",
          );
          return;
        }
        timer = window.setTimeout(controlla, demo ? 2600 : 6000);
      } catch {
        if (vivo)
          set(
            "Controllo interrotto. Verifica la connessione e riprendi la pratica.",
          );
      }
    }
    timer = window.setTimeout(controlla, 150);
    return () => {
      vivo = false;
      window.clearTimeout(timer);
    };
  }, [r.id, attiva, demo, ciclo]);
  return (
    <div role="status" className="space-y-1 rounded-xl border bg-muted/40 p-4">
      <strong>
        {demo ? "Facsimile generato in locale" : r.voce + " · Prova"}
      </strong>
      <p className="text-muted-foreground">
        {attiva
          ? errore ||
            "Preparazione del documento. Puoi uscire dalla pratica. Troverai il PDF in Documenti."
          : r.stato === "Consegnata"
            ? "PDF di prova disponibile. Nessun valore ufficiale."
            : r.eventi.at(-1)?.testo}
      </p>
      {attiva && errore && (
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            set("");
            riprova((v) => v + 1);
          }}
        >
          Riprendi controllo
        </Button>
      )}
    </div>
  );
}
