import { useState } from "react";
import { Button } from "@/components/ui/button";

/** Nessuna sovrascrittura automatica: la bozza resta nell'editor fino alla scelta esplicita. */
export function ConflittoSalvataggioFattura({ bozza, ricarica }: { bozza: unknown; ricarica: () => Promise<void> }) {
  const [conferma, setConferma] = useState(false);
  const [caricamento, setCaricamento] = useState(false);
  const [errore, setErrore] = useState("");
  const scarica = () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(bozza, null, 2)], { type: "application/json" }));
    const a = document.createElement("a"); a.href = url; a.download = "modifiche-fattura-non-salvate.json";
    document.body.appendChild(a); a.click(); a.remove();
    const revoca = URL.revokeObjectURL.bind(URL);
    setTimeout(() => revoca(url), 1000);
  };
  return <section role="alert" className="mx-4 my-3 rounded-lg border border-amber-300 bg-amber-50 p-4 text-amber-950">
    <p className="font-semibold">Il documento è stato aggiornato in un'altra sessione</p>
    <p className="mt-1 text-sm">Il salvataggio automatico è sospeso. Le tue modifiche sono ancora qui e non hanno sovrascritto quelle online.</p>
    <div className="mt-3 flex flex-wrap gap-2">
      <Button variant="outline" onClick={scarica}>Scarica copia delle mie modifiche</Button>
      {!conferma ? <Button variant="outline" onClick={() => setConferma(true)}>Ricarica versione online</Button> : <>
        <p className="basis-full text-sm">Ricaricando sostituisci le modifiche locali. Scarica prima una copia se vuoi conservarle.</p>
        <Button disabled={caricamento} onClick={async () => {
          setCaricamento(true); setErrore("");
          try { await ricarica(); } catch { setErrore("Lettura non riuscita. Le tue modifiche restano qui."); }
          finally { setCaricamento(false); }
        }}>{caricamento ? "Lettura in corso…" : "Conferma e ricarica"}</Button>
        <Button variant="ghost" onClick={() => setConferma(false)}>Resta sulle mie modifiche</Button>
      </>}
    </div>
    {errore && <p className="mt-2 text-sm">{errore}</p>}
  </section>;
}
