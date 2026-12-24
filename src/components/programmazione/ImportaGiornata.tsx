import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import {
  spostaGiorno,
  copiaGiornata,
  giornoBreve,
  type Giornata,
} from "@/lib/programmazione/giornata";
import {
  etichettaProblema,
  type AnteprimaGiornate,
  type NomeDi,
  type ProblemaGiornate,
} from "@/lib/programmazione/salvataggi";
import {
  togliImpedimenti,
  ultimaPreparata,
  type FuoriDallaCopia,
} from "@/lib/programmazione/copie";
import { ElencoFuori } from "./ChiRestaFuori";

interface Props {
  ambito: string;
  attuale: Giornata;
  versione: number;
  assenti: Set<string>;
  leggi: (giorno: string) => Promise<Giornata | null>;
  verifica: (g: Giornata[]) => Promise<AnteprimaGiornate>;
  applica: (g: Giornata) => void;
  nomeDi?: NomeDi;
  chiudi: () => void;
}
export default function ImportaGiornata(p: Props) {
  // Finché non si sceglie una data: l'ultima giornata preparata (di lunedì il giorno prima è domenica).
  const [scelta, scegli] = useState<string | null>(null);
  const nomeDi: NomeDi = (id) => p.nomeDi?.(id);
  const [scelte, seleziona] = useState({
    persone: true,
    mezzi: true,
    lavorazioni: true,
  });
  const [esclusi, escludi] = useState<string[]>([]);
  const [piano, mostra] = useState<{
    g: Giornata;
    firma: string;
    avvisi: ProblemaGiornate[];
    fuori: FuoriDallaCopia[];
    restano: ProblemaGiornate[];
  }>();
  const [errore, segnala] = useState("");
  const [attesa, attendi] = useState(false);
  const firma = JSON.stringify([p.versione, p.attuale.interventi]);
  const q = useQuery({
    queryKey: ["programmazione", "importa", p.ambito, p.attuale.giorno, scelta],
    enabled: scelta !== "" && scelta !== p.attuale.giorno,
    queryFn: () =>
      scelta ? p.leggi(scelta) : ultimaPreparata(p.leggi, p.attuale.giorno),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: false,
  });
  const fonte =
    scelta ?? q.data?.giorno ?? spostaGiorno(p.attuale.giorno, -1);
  const righe =
    q.data?.interventi.filter(
      (i) =>
        i.tipo === "commessa" ||
        i.tipo === "altro" ||
        (i.tipo === "commissione" && !i.fonteId),
    ) ?? [];
  const doppio = (i: Giornata["interventi"][number]) =>
    p.attuale.interventi.some(
      (x) =>
        x.tipo === i.tipo &&
        x.inizio === i.inizio &&
        (i.orderId ? i.orderId === x.orderId : i.titolo === x.titolo),
    );
  const scelteValide = righe.filter(
    (i) => !doppio(i) && !esclusi.includes(i.id),
  );
  async function controlla() {
    attendi(true);
    segnala("");
    try {
      const copia = copiaGiornata(
        { giorno: fonte, interventi: scelteValide },
        p.attuale.giorno,
        p.assenti,
      );
      const aggiunti = copia.interventi.map((i) => ({
        ...i,
        persone: scelte.persone ? i.persone : [],
        capoId: scelte.persone ? i.capoId : null,
        esterni: scelte.persone ? i.esterni : [],
        mezzi: scelte.mezzi ? i.mezzi : [],
        faseId: scelte.lavorazioni ? i.faseId : null,
        note: scelte.lavorazioni ? i.note : null,
      }));
      const g = {
        ...p.attuale,
        interventi: [...p.attuale.interventi, ...aggiunti],
        parziale: false,
      };
      const esito = await p.verifica([g]);
      if (esito.versioni[g.giorno] !== p.versione) throw Error();
      // Ciò che il server non accetterebbe resta fuori dalla copia, e si dice; le schede che ci sono già non si toccano.
      const resto = togliImpedimenti(
        [g],
        { [g.giorno]: p.attuale },
        esito.problemi,
      );
      const assenti = !scelte.persone
        ? []
        : scelteValide.flatMap((i) =>
            i.persone
              .filter((id) => p.assenti.has(id))
              .map((personaId): FuoriDallaCopia => ({
                giorno: g.giorno,
                titolo: i.titolo,
                motivo: "assenza",
                personaId,
              })),
          );
      mostra({
        g: resto.giornate[0] ?? { ...g, interventi: p.attuale.interventi },
        firma,
        avvisi: esito.problemi.filter((x) => !x.bloccante),
        fuori: [...assenti, ...resto.fuori],
        restano: resto.restano,
      });
    } catch {
      segnala(
        "Impossibile verificare la giornata. Ricarica prima di riprovare.",
      );
    } finally {
      attendi(false);
    }
  }
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) p.chiudi();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>
            Importa nella giornata di {giornoBreve(p.attuale.giorno)}
          </DialogTitle>
          <DialogDescription>
            Le schede presenti restano al loro posto. Assenti, appuntamenti
            collegati e consuntivi non vengono copiati.
          </DialogDescription>
        </DialogHeader>
        {!piano ? (
          <fieldset disabled={attesa} className="grid gap-3 text-sm">
            <label>
              Copia dal{" "}
              <input
                type="date"
                className="rounded border p-2"
                value={fonte}
                onChange={(e) => {
                  scegli(e.target.value);
                  escludi([]);
                  segnala("");
                }}
              />
            </label>
            {(["persone", "mezzi", "lavorazioni"] as const).map((k) => (
              <label key={k}>
                <input
                  type="checkbox"
                  checked={scelte[k]}
                  onChange={(e) =>
                    seleziona({ ...scelte, [k]: e.target.checked })
                  }
                />{" "}
                {k === "persone"
                  ? "Persone e squadre"
                  : k === "mezzi"
                    ? "Mezzi e attrezzature"
                    : "Fasi e istruzioni"}
              </label>
            ))}
            {q.isFetching
              ? "Caricamento…"
              : q.isError
                ? "Lettura non riuscita"
                : !righe.length
                  ? "Nessuna scheda da copiare"
                  : righe.map((i) => (
                      <label key={i.id}>
                        <input
                          type="checkbox"
                          disabled={doppio(i)}
                          checked={!esclusi.includes(i.id) && !doppio(i)}
                          onChange={(e) =>
                            escludi(
                              e.target.checked
                                ? esclusi.filter((id) => id !== i.id)
                                : [...esclusi, i.id],
                            )
                          }
                        />{" "}
                        {i.titolo} {i.inizio} {doppio(i) && "· già presente"}
                      </label>
                    ))}
            {errore && <p role="alert">{errore}</p>}
            <Button
              disabled={!scelteValide.length || q.isFetching || q.isError}
              onClick={() => void controlla()}
            >
              Controlla anteprima
            </Button>
          </fieldset>
        ) : (
          <>
            {piano.g.interventi.slice(p.attuale.interventi.length).map((i) => (
              <p key={i.id}>
                {i.titolo} · {i.persone.length} persone · {i.mezzi.length} mezzi{" "}
                {i.note}
              </p>
            ))}
            <ElencoFuori fuori={piano.fuori} nomeDi={nomeDi} />
            {[...piano.restano, ...piano.avvisi].map((x, k) => (
              <p role="alert" key={k}>
                {etichettaProblema(x, nomeDi)}
              </p>
            ))}
            {piano.g.interventi.length === p.attuale.interventi.length &&
              !piano.restano.length && (
                <p role="alert">Non resta niente da aggiungere.</p>
              )}
            {firma !== piano.firma && (
              <p role="alert">La giornata è cambiata. Ripeti il controllo.</p>
            )}
            <DialogFooter>
              <Button variant="outline" onClick={() => mostra(undefined)}>
                Indietro
              </Button>
              <Button
                disabled={
                  firma !== piano.firma ||
                  !!piano.restano.length ||
                  piano.g.interventi.length === p.attuale.interventi.length
                }
                onClick={() => {
                  p.applica(piano.g);
                  p.chiudi();
                }}
              >
                Aggiungi alla bozza
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
