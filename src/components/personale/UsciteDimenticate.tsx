import { useState } from "react";
import { ChevronRight } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { usePermissions } from "@/hooks/usePermissions";
import { useAggiungiUscita, useUsciteDimenticate } from "@/hooks/useUsciteDimenticate";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { UscitaDimenticata } from "@/lib/personale/usciteDimenticate";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Chi ha dimenticato di timbrare l'uscita: un pulsante piccolo che apre l'elenco. Se non manca niente non si vede.
 * Prima l'elenco stava aperto in cima alle Timbrature e spingeva giù il resto (Florin, 22/12/2026).
 */
export function UsciteDimenticate({ aperte = false }: { /** Si arriva già con l'elenco aperto, dalla Regia. */ aperte?: boolean }) {
  const t = useT();
  const permessi = usePermissions();
  const { uscite, isError, refetch } = useUsciteDimenticate();
  const [aperto, setAperto] = useState(aperte);
  if (isError) return <HrQueryError label={t("Uscite non timbrate")} onRetry={refetch} />;
  if (!uscite.length) return null;
  const scrive = !permessi.isLoading && !!permessi.canEditPersone && !permessi.solaLettura;
  return <>
    <Button type="button" variant="ghost" size="sm" className="min-h-9 gap-2 font-normal max-sm:min-h-11" aria-haspopup="dialog" onClick={() => setAperto(true)}>
      <span className="h-2 w-2 rounded-full bg-amber-500" aria-hidden="true" />{t("Uscite non timbrate")} · {uscite.length}
      <ChevronRight className="h-4 w-4 text-muted-foreground" aria-hidden="true" />
    </Button>
    <Dialog open={aperto} onOpenChange={setAperto}>
      <DialogContent className="flex max-h-[85dvh] flex-col sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>{t("Uscite non timbrate")} · {uscite.length}</DialogTitle>
          <DialogDescription>{t("Senza uscita le ore di quel giorno non si contano. Metti l'orario: le ore si calcolano da sole.")}</DialogDescription>
        </DialogHeader>
        <ul className="min-h-0 divide-y overflow-y-auto rounded-lg border">
          {uscite.map((u) => <Riga key={`${u.profiloId}-${u.giorno}`} uscita={u} scrive={scrive} />)}
        </ul>
      </DialogContent>
    </Dialog>
  </>;
}

function Riga({ uscita, scrive }: { uscita: UscitaDimenticata; scrive: boolean }) {
  const t = useT();
  const [ora, setOra] = useState(uscita.proposta);
  const aggiungi = useAggiungiUscita();
  const giorno = new Date(`${uscita.giorno}T12:00:00`).toLocaleDateString(intlCampo(), { weekday: "short", day: "numeric", month: "short" });
  const troppoPresto = !!ora && ora <= uscita.ultima;
  return (
    <li className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
      <div className="min-w-0 flex-1 basis-40">
        <p className="truncate text-sm font-medium">{uscita.nome}</p>
        <p className="text-xs text-muted-foreground">{giorno} · {t("entrata alle {ora}", { ora: uscita.entrata })}</p>
        {troppoPresto && <p role="alert" className="text-xs text-destructive">{t("L'uscita deve venire dopo le {ora}", { ora: uscita.ultima })}</p>}
      </div>
      {scrive && <form className="flex items-center gap-2" onSubmit={(e) => {
        e.preventDefault();
        aggiungi.mutate({ uscita, ora }, {
          onSuccess: () => toast.success(t("Uscita aggiunta: {nome}, {ora}", { nome: uscita.nome, ora })),
          onError: (err) => toast.error(messaggioErrore(err, t("Uscita non salvata. Riprova."))),
        });
      }}>
        <Input type="time" required aria-label={t("Uscita di {nome}, {giorno}", { nome: uscita.nome, giorno })} className="h-10 w-28" value={ora} onChange={(e) => setOra(e.target.value)} />
        <Button type="submit" size="sm" className="h-10" disabled={!ora || troppoPresto || aggiungi.isPending}>{t("Salva")}</Button>
      </form>}
    </li>
  );
}
