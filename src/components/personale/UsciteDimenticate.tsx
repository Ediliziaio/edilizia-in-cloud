import { useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { HrQueryError } from "@/components/hr/HrQueryError";
import { usePermissions } from "@/hooks/usePermissions";
import { useAggiungiUscita, useUsciteDimenticate } from "@/hooks/useUsciteDimenticate";
import { messaggioErrore } from "@/lib/messaggioErrore";
import type { UscitaDimenticata } from "@/lib/personale/usciteDimenticate";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";

const PRIME = 5;

/** Chi ha dimenticato di timbrare l'uscita, con l'orario da mettere sulla stessa riga. Se non manca niente non si vede. */
export function UsciteDimenticate() {
  const t = useT();
  const permessi = usePermissions();
  const { uscite, isError, refetch } = useUsciteDimenticate();
  const [tutte, setTutte] = useState(false);
  if (isError) return <HrQueryError label={t("Uscite non timbrate")} onRetry={refetch} />;
  if (!uscite.length) return null;
  const scrive = !permessi.isLoading && !!permessi.canEditPersone && !permessi.solaLettura;
  return (
    <section aria-label={t("Uscite non timbrate")} className="overflow-hidden rounded-lg border border-amber-300 bg-card">
      <div className="bg-amber-50 px-3 py-2">
        <h3 className="text-sm font-semibold text-amber-950">{t("Uscite non timbrate")} · {uscite.length}</h3>
        <p className="text-xs text-amber-900">{t("Senza uscita le ore di quel giorno non si contano. Metti l'orario: le ore si calcolano da sole.")}</p>
      </div>
      <ul className="divide-y">
        {(tutte ? uscite : uscite.slice(0, PRIME)).map((u) => <Riga key={`${u.profiloId}-${u.giorno}`} uscita={u} scrive={scrive} />)}
      </ul>
      {uscite.length > PRIME && <Button variant="ghost" size="sm" className="w-full rounded-none border-t" onClick={() => setTutte((v) => !v)}>
        {tutte ? t("Mostra meno") : t("Mostra tutte ({n})", { n: uscite.length })}
      </Button>}
    </section>
  );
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
