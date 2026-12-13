import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { ripetiNota } from "@/lib/programmazione/ripetiNota";
import type { Giornata } from "@/lib/programmazione/giornata";
import {
  etichettaProblema,
  type AnteprimaGiornate,
  type OpzioniSalvaGiornate,
} from "@/lib/programmazione/salvataggi";

export interface OperazioniNota {
  base: Giornata;
  verifica: (g: Giornata[]) => Promise<AnteprimaGiornate>;
  salva: (g: Giornata[], o: OpzioniSalvaGiornate) => Promise<unknown>;
}
export function RipetiNota({
  ops,
  nota,
  revisione,
  testo,
  pronta,
}: {
  ops?: OperazioniNota;
  nota: number;
  revisione: number;
  testo: string;
  pronta: boolean;
}) {
  const [piano, mostra] = useState<{
    nuove: Giornata[];
    saltate: string[];
    controlli: AnteprimaGiornate;
    richiesta: string;
  }>();
  const [esito, segnala] = useState("");
  const [attesa, attendi] = useState(false);
  const lock = useRef(false);
  async function esegui() {
    if (lock.current || !ops || !pronta) return;
    lock.current = true;
    attendi(true);
    segnala("");
    try {
      if (!piano) {
        const tutte = ripetiNota(testo, ops.base);
        const controlli = await ops.verifica(tutte);
        const nuove = tutte.filter(
          (g) =>
            controlli.versioni[g.giorno] === 0 &&
            !controlli.precedenti?.[g.giorno]?.interventi?.length,
        );
        mostra({
          nuove,
          saltate: tutte.filter((g) => !nuove.includes(g)).map((g) => g.giorno),
          controlli,
          richiesta: crypto.randomUUID(),
        });
      } else {
        await ops.salva(piano.nuove, {
          versioni: Object.fromEntries(piano.nuove.map((g) => [g.giorno, 0])),
          richiesta: piano.richiesta,
          origineNota: { giorno: ops.base.giorno, revisione, nota },
        });
        segnala(
          "Bozze salvate: " +
            piano.nuove.length +
            ". Nessuna pubblicazione automatica.",
        );
        mostra(undefined);
      }
    } catch (e) {
      segnala(
        piano && (e as { code?: string })?.code === "PT409"
          ? "La nota o una giornata è cambiata. Ricarica e verifica le date."
          : piano && (e as { code?: string })?.code === "22023"
            ? "Verifica disponibilità di mezzi e personale prima di riprovare."
            : piano
              ? "Salvataggio non confermato. Ricontrolla le date o ritenta la stessa operazione."
              : e instanceof Error
                ? e.message
                : "Verifica non riuscita. Riprova.",
      );
    } finally {
      attendi(false);
      lock.current = false;
    }
  }
  const problemi =
    piano?.controlli.problemi.filter((x) =>
      piano.nuove.some((g) => g.giorno === x.giorno),
    ) ?? [];
  return (
    <div className="space-y-2">
      <p>
        Ripeti la giornata salvata dal giorno successivo. “Feriali” include
        lunedì–venerdì. Le date già preparate e gli appuntamenti collegati
        vengono esclusi.
      </p>
      {!ops && <p>Prima salva la giornata di partenza.</p>}
      {piano && (
        <>
          {piano.nuove[0]?.interventi.map((i) => (
            <p key={i.id}>
              {i.titolo} {i.inizio}–{i.fine} · {i.persone.length} persone ·{" "}
              {i.mezzi.length} mezzi · {i.note}
            </p>
          ))}
          <p>
            Nuove bozze ({piano.nuove.length}) ·{" "}
            {piano.nuove.map((g) => g.giorno).join(", ")}
          </p>
          {!!piano.saltate.length && (
            <p>Già preparate · {piano.saltate.join(", ")}</p>
          )}
          {problemi.map((x, i) => (
            <p role="alert" key={i}>
              {etichettaProblema(x)}
            </p>
          ))}
          <Button
            variant="outline"
            disabled={attesa}
            onClick={() => {
              mostra(undefined);
              segnala("");
            }}
          >
            Rivedi date
          </Button>
        </>
      )}
      <Button
        disabled={
          !ops ||
          !pronta ||
          attesa ||
          (!!piano &&
            (!piano.nuove.length || problemi.some((x) => x.bloccante)))
        }
        onClick={() => void esegui()}
      >
        {piano ? "Conferma nuove bozze" : "Controlla date e disponibilità"}
      </Button>
      {esito && <p role="status">{esito}</p>}
    </div>
  );
}
