import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import type { Controllo } from "@/lib/programmazione/controlliPubblicazione";
import type { Giornata } from "@/lib/programmazione/giornata";
import {
  etichettaProblema,
  type AnteprimaGiornate,
} from "@/lib/programmazione/salvataggi";
export function ControlloPubblicazione(p: {
  cambio?: ReturnType<
    typeof import("@/lib/programmazione/sostituzioni").suggerisciCambio
  >;
  sostituisci?: (id: string) => void;
  scope: string;
  g: Giornata;
  versione: number;
  controlli: Controllo[];
  verifica: (g: Giornata[]) => Promise<AnteprimaGiornate>;
  pronta: boolean;
  apri: (id: string) => void;
  chiudi: () => void;
  conferma: (comunica: boolean) => void;
}) {
  const q = useQuery({
    queryKey: [
      "programmazione",
      "controlla",
      p.scope,
      p.versione,
      p.g.interventi,
    ],
    enabled: p.pronta,
    queryFn: () => p.verifica([p.g]),
    retry: false,
    gcTime: 0,
    refetchOnWindowFocus: true,
  });
  const controlli: Controllo[] = [
    ...p.controlli,
    ...(q.data?.problemi ?? []).map((x) => ({
      testo: etichettaProblema(x),
      blocco: x.bloccante,
      id: x.interventoId,
    })),
  ];
  const obsoleta = !!q.data && q.data.versioni[p.g.giorno] !== p.versione;
  const attesa = !p.pronta || q.isFetching || !q.data;
  const bloccata =
    attesa || q.isError || obsoleta || controlli.some((x) => x.blocco);
  return (
    <Dialog
      open
      onOpenChange={(v) => {
        if (!v) p.chiudi();
      }}
    >
      <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-xl">
        <DialogTitle>Controlla la giornata del {p.g.giorno}</DialogTitle>
        <DialogDescription>
          {p.g.interventi.length} interventi ·{" "}
          {new Set(p.g.interventi.flatMap((i) => i.persone)).size} persone. La
          pubblicazione aggiorna Campo e avvisa chi è interessato dalle
          variazioni. Per WhatsApp scegli i destinatari nel passaggio
          successivo.
        </DialogDescription>
        {!p.g.interventi.length && (
          <p role="alert">
            La giornata è vuota. Pubblicandola comunichi la rimozione delle
            assegnazioni precedenti.
          </p>
        )}
        {obsoleta ? (
          <p role="alert">
            La giornata è cambiata. Ricarica prima di pubblicare.
          </p>
        ) : q.isError ? (
          <Button variant="outline" onClick={() => void q.refetch()}>
            Controllo non riuscito · Riprova
          </Button>
        ) : attesa ? (
          <p role="status">
            Attendo salvataggio e verifica delle disponibilità…
          </p>
        ) : (
          !controlli.length && (
            <p role="status" className="text-emerald-700">
              Nessun conflitto rilevato
            </p>
          )
        )}
        {controlli.length > 0 && (
          <ul className="divide-y text-sm">
            {controlli
              .sort((a, b) => Number(b.blocco) - Number(a.blocco))
              .map((x, k) => (
                <li
                  key={k}
                  className="flex items-center justify-between gap-2 py-2"
                >
                  <span
                    className={x.blocco ? "text-destructive" : "text-amber-800"}
                  >
                    <strong>{x.blocco ? "Bloccante" : "Da verificare"}</strong>{" "}
                    · {x.testo}
                  </span>
                  {x.id && (
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={() => p.apri(x.id!)}
                    >
                      Apri
                    </Button>
                  )}
                </li>
              ))}
          </ul>
        )}
        {p.cambio && p.sostituisci && !attesa && !obsoleta && !q.isError && (
          <section className="rounded-xl border bg-slate-50 p-3 text-sm">
            <h3 className="font-semibold">
              Sostituisci {p.cambio.uscente.nome} {p.cambio.uscente.cognome} ·{" "}
              {p.cambio.da.titolo}
            </h3>
            {p.cambio.da.capoId === p.cambio.uscente.id && (
              <p>Scegli poi il nuovo caposquadra nella scheda.</p>
            )}
            {!p.cambio.opzioni.length && (
              <p>
                Nessun sostituto disponibile con i requisiti richiesti. Apri la
                scheda per cambiare orario.
              </p>
            )}
            {p.cambio.opzioni.map((x) => (
              <button
                key={x.personaId}
                type="button"
                className="mt-2 block min-h-11 w-full rounded-lg border bg-white px-3 py-2 text-left hover:border-primary"
                onClick={() => p.sostituisci?.(x.personaId)}
              >
                <strong className="text-primary">
                  Sostituisci con {x.persona.nome} {x.persona.cognome}
                </strong>{" "}
                · {x.motivo}
              </button>
            ))}
          </section>
        )}
        <DialogFooter>
          <Button variant="outline" onClick={p.chiudi}>
            Annulla
          </Button>
          <Button disabled={bloccata} onClick={() => p.conferma(false)}>
            Pubblica
          </Button>
          <Button
            disabled={bloccata || !p.g.interventi.length}
            onClick={() => p.conferma(true)}
          >
            Pubblica e comunica
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
