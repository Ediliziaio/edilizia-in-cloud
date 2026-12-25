import { useState, useRef } from "react";
import { Button } from "@/components/ui/button";
import { ripetiNota } from "@/lib/programmazione/ripetiNota";
import { giornoBreve, type Giornata } from "@/lib/programmazione/giornata";
import {
  etichettaProblema,
  type AnteprimaGiornate,
  type NomeDi,
  type OpzioniSalvaGiornate,
  type ProblemaGiornate,
} from "@/lib/programmazione/salvataggi";
import {
  togliImpedimenti,
  type FuoriDallaCopia,
} from "@/lib/programmazione/copie";
import { ElencoFuori } from "./ChiRestaFuori";

export interface OperazioniNota {
  base: Giornata;
  verifica: (g: Giornata[]) => Promise<AnteprimaGiornate>;
  salva: (g: Giornata[], o: OpzioniSalvaGiornate) => Promise<unknown>;
  /** Il nome di una persona, per dire chi resta fuori. */
  nomeDi?: NomeDi;
  /** Feste e chiusure dell'azienda: «feriali» le salta. */
  chiusure?: ReadonlySet<string>;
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
    avvisi: ProblemaGiornate[];
    fuori: FuoriDallaCopia[];
    restano: ProblemaGiornate[];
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
        const tutte = ripetiNota(testo, ops.base, ops.chiusure);
        const controlli = await ops.verifica(tutte);
        const nuove = tutte.filter(
          (g) =>
            controlli.versioni[g.giorno] === 0 &&
            !controlli.precedenti?.[g.giorno]?.interventi?.length,
        );
        const suoi = controlli.problemi.filter((x) =>
          nuove.some((g) => g.giorno === x.giorno),
        );
        // Chi quel giorno è assente resta fuori e si dice chi è: le altre date si possono confermare.
        const resto = togliImpedimenti(nuove, {}, suoi);
        mostra({
          nuove: resto.restano.length ? nuove : resto.giornate,
          saltate: tutte.filter((g) => !nuove.includes(g)).map((g) => g.giorno),
          avvisi: suoi.filter((x) => !x.bloccante),
          fuori: resto.restano.length ? [] : resto.fuori,
          restano: resto.restano,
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
  const nomeDi: NomeDi = (id) => ops?.nomeDi?.(id);
  return (
    <div className="basis-full space-y-2 rounded-lg border bg-card p-3">
      <p className="text-xs leading-5 text-slate-600">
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
            {piano.nuove.map((g) => giornoBreve(g.giorno)).join(", ")}
          </p>
          {!!piano.saltate.length && (
            <p>Già preparate · {piano.saltate.map(giornoBreve).join(", ")}</p>
          )}
          <ElencoFuori fuori={piano.fuori} nomeDi={nomeDi} />
          {[...piano.restano, ...piano.avvisi].map((x, i) => (
            <p role="alert" key={i} className="text-orange-800 dark:text-orange-300">
              {etichettaProblema(x, nomeDi)}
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
          (!!piano && (!piano.nuove.length || !!piano.restano.length))
        }
        onClick={() => void esegui()}
      >
        {piano ? "Conferma nuove bozze" : "Controlla date e disponibilità"}
      </Button>
      {esito && <p role="status">{esito}</p>}
    </div>
  );
}
