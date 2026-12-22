import { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { useRestituisciFerie } from "@/hooks/useChiusuraFerie";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { VoceFerie } from "@/lib/personale/chiusuraFerie";
import { PiedeFesta } from "./PiedeFesta";

/** Una chiusura che ha scalato le ferie: chi c'è dentro, e il modo di annullarla ridando i giorni a tutti. */
export function ChiusuraFerieDialog({ voce, quando, onClose }: { voce: VoceFerie; quando: string; onClose: () => void }) {
  const t = useT();
  const rendi = useRestituisciFerie();
  const [restano, setRestano] = useState(voce.richieste);
  const [errori, setErrori] = useState<Record<string, string>>({});
  const nome = (r: VoceFerie["richieste"][number]) => `${r.profilo?.cognome ?? ""} ${r.profilo?.nome ?? ""}`.trim() || t("Persona senza nome");
  const righe = [...restano].sort((a, b) => nome(a).localeCompare(nome(b), "it"));
  const n = righe.length;

  return <Dialog open onOpenChange={(aperto) => { if (!aperto && !rendi.isPending) onClose(); }}>
    <DialogContent className="max-h-[90dvh] overflow-y-auto sm:max-w-md">
      <DialogHeader>
        <DialogTitle>{voce.descrizione}</DialogTitle>
        <DialogDescription>{n === 1 ? t("{quando}: ferie scalate a 1 persona.", { quando }) : t("{quando}: ferie scalate a {n} persone.", { quando, n })}</DialogDescription>
      </DialogHeader>
      <ul className="max-h-72 divide-y overflow-y-auto rounded-lg border">{righe.map((r) => <li key={r.id} className="px-3 py-2 text-sm">{nome(r)}
        {errori[r.id] && <span role="alert" className="block text-xs text-destructive">{errori[r.id]}</span>}</li>)}</ul>
      <PiedeFesta onClose={onClose} togli={{
        domanda: n === 1 ? t("Annullare la chiusura e ridare le ferie a 1 persona?") : t("Annullare la chiusura e ridare le ferie a {n} persone?", { n }),
        inCorso: rendi.isPending, avanti: t("{n} di {tutti}…", { n: rendi.fatte, tutti: n }),
        onTogli: () => rendi.mutate({ voci: righe }, {
          onSuccess: ({ riuscite, errori: nuovi }) => {
            setErrori(nuovi);
            setRestano(righe.filter((r) => nuovi[r.id]));
            if (riuscite) toast.success(riuscite === 1 ? t("Ferie restituite a 1 persona") : t("Ferie restituite a {n} persone", { n: riuscite }));
            if (!Object.keys(nuovi).length) onClose();
          },
          onError: (e) => toast.error(messaggioErrore(e, t("Ferie non restituite. Riprova."))),
        }),
      }} />
    </DialogContent>
  </Dialog>;
}
