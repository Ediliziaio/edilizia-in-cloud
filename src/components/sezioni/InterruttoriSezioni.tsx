/**
 * Gli interruttori delle sezioni: la stessa schermata per l'amministratore (Impostazioni → Sezioni attive) e per il
 * superadmin (scheda azienda). Si salva al clic; si chiede conferma solo dove qualcosa continua anche da spento.
 */
import { useMemo, useState, type ReactNode } from "react";
import { AlertCircle, Search } from "lucide-react";
import { toast } from "sonner";
import { VisteElenco } from "@/components/orders/BarraElenco";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Skeleton } from "@/components/ui/skeleton";
import { Switch } from "@/components/ui/switch";
import { useImpostaSezione, useSezioniDi } from "@/hooks/useSezioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { GRUPPI_SEZIONI, type Sezione } from "@/lib/sezioni/catalogo";
import { userErrorMessage } from "@/lib/userErrorMessage";
import { cn } from "@/lib/utils";

type Vista = "tutte" | "accese" | "spente";
const senzaAccenti = (s: string) => s.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
const giorno = new Intl.DateTimeFormat("it-IT", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Europe/Rome" });

export function InterruttoriSezioni({ companyId, disponibile, nota, guida }: {
  companyId: string | undefined;
  /** Senza, si vedono tutte (superadmin). */
  disponibile?: (s: Sezione) => boolean;
  /** Sotto l'elenco: per esempio cosa non è nel piano. */
  nota?: ReactNode;
  /** Cosa succede spegnendo: accanto ai filtri, sotto da telefono. */
  guida?: string;
}) {
  const t = useT();
  const { data, isPending, isError, refetch } = useSezioniDi(companyId);
  const imposta = useImpostaSezione(companyId);
  const [cerca, setCerca] = useState("");
  const [vista, setVista] = useState<Vista>("tutte");
  const [daConfermare, setDaConfermare] = useState<Sezione | null>(null);
  const spente = useMemo(() => new Map((data ?? []).map((r) => [r.sezione, r])), [data]);

  const gruppi = GRUPPI_SEZIONI.map((g) => ({ ...g, sezioni: g.sezioni.filter((s) => !disponibile || disponibile(s)) }));
  const tutte = gruppi.flatMap((g) => g.sezioni);
  const nSpente = tutte.filter((s) => spente.has(s.id)).length;
  const q = senzaAccenti(cerca.trim());
  const visibili = gruppi
    .map((g) => ({ ...g, sezioni: g.sezioni.filter((s) =>
      (vista === "tutte" || (vista === "spente") === spente.has(s.id)) &&
      (!q || senzaAccenti(`${t(s.titolo)} ${t(s.descrizione)}`).includes(q))) }))
    .filter((g) => g.sezioni.length > 0);

  const cambia = (s: Sezione, accesa: boolean, annullabile = true) => imposta.mutate({ id: s.id, accesa }, {
    onSuccess: () => toast.success(t(accesa ? "{nome}: accesa" : "{nome}: spenta", { nome: t(s.titolo) }), {
      id: `sezione-${s.id}`,
      description: accesa ? undefined : t("Non compare più nel menu. I dati restano."),
      action: annullabile ? { label: t("Annulla"), onClick: () => cambia(s, !accesa, false) } : undefined,
    }),
    onError: (e) => toast.error(t("Non salvato: {nome} è rimasta com’era", { nome: t(s.titolo) }), { id: `sezione-${s.id}`, description: userErrorMessage(e) }),
  });
  const chiedi = (s: Sezione, accesa: boolean) => (!accesa && s.resta ? setDaConfermare(s) : cambia(s, accesa));

  if (isPending) return <div className="grid gap-3 lg:grid-cols-2" aria-busy="true">{[0, 1, 2, 3].map((i) => <Skeleton key={i} className="h-44 rounded-2xl" />)}</div>;
  // Senza sapere cosa è spento gli interruttori mentirebbero: si dice e si riprova.
  if (isError) return (
    <div role="alert" className="flex flex-wrap items-center gap-3 rounded-2xl border bg-card p-4 text-sm">
      <AlertCircle aria-hidden="true" className="h-5 w-5 shrink-0 text-amber-600" />
      <span className="min-w-0 flex-1">{t("Non riesco a leggere quali sezioni sono accese.")}</span>
      <Button size="sm" variant="outline" onClick={() => void refetch()}>{t("Riprova")}</Button>
    </div>
  );

  return (
    <div className="space-y-3">
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-0 flex-1 sm:max-w-72">
          <Search aria-hidden="true" className="absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={cerca} onChange={(e) => setCerca(e.target.value)} placeholder={t("Cerca")} aria-label={t("Cerca una sezione")} className="h-9 pl-8" />
        </div>
        <VisteElenco<Vista> label={t("Quali sezioni vedere")} valore={vista} onCambia={setVista} viste={[
          { id: "tutte", nome: `${t("Tutte")} ${tutte.length}` },
          { id: "accese", nome: `${t("Accese")} ${tutte.length - nSpente}` },
          { id: "spente", nome: `${t("Spente")} ${nSpente}` },
        ]} />
        {guida && <p className="text-xs text-muted-foreground max-lg:w-full lg:ml-auto">{guida}</p>}
      </div>

      {visibili.length === 0 && (
        <p className="rounded-2xl border bg-card px-4 py-8 text-center text-sm text-muted-foreground">
          {q ? t("Nessuna sezione con questo nome.") : vista === "spente" ? t("Nessuna sezione spenta: nel menu c’è tutto.") : t("Nessuna sezione accesa fra queste.")}
        </p>
      )}

      <div className="gap-3 lg:columns-2">
        {visibili.map((g) => (
          <section key={g.id} aria-labelledby={`sezioni-${g.id}`} className="mb-3 break-inside-avoid overflow-hidden rounded-2xl border bg-card shadow-sm">
            <h2 id={`sezioni-${g.id}`} className="border-b px-4 py-2.5 text-sm font-bold text-[color:var(--testo-titolo,inherit)]">{t(g.titolo)}</h2>
            <ul className="divide-y">
              {g.sezioni.map((s) => {
                const riga = spente.get(s.id), accesa = !riga, id = `sezione-${s.id}`;
                return (
                  <li key={s.id}>
                    <label htmlFor={id} className="flex min-h-14 cursor-pointer items-center gap-3 px-4 py-2.5 transition-colors hover:bg-muted/40">
                      <span aria-hidden="true" className={cn("flex h-9 w-9 shrink-0 items-center justify-center rounded-lg transition-colors",
                        accesa ? "bg-[color:var(--pastello-blu,#e8eff8)] text-[color:var(--pastello-blu-segno,#264d7c)]" : "bg-muted text-muted-foreground")}>
                        <s.icona className="h-[18px] w-[18px]" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className={cn("block text-sm font-semibold leading-snug", !accesa && "text-muted-foreground")}>{t(s.titolo)}</span>
                        <span id={`${id}-testo`} className="block text-xs leading-snug text-muted-foreground">
                          {!riga ? t(s.descrizione)
                            : riga.spenta_da_nome ? t("Spenta da {nome} il {data}", { nome: riga.spenta_da_nome, data: giorno.format(new Date(riga.spenta_il)) })
                              : t("Spenta il {data}", { data: giorno.format(new Date(riga.spenta_il)) })}
                        </span>
                      </span>
                      <Switch id={id} checked={accesa} onCheckedChange={(v) => chiedi(s, v)} aria-describedby={`${id}-testo`} />
                    </label>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>
      {nota}

      <AlertDialog open={!!daConfermare} onOpenChange={(v) => { if (!v) setDaConfermare(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>{t("Spegnere {nome}?", { nome: daConfermare ? t(daConfermare.titolo) : "" })}</AlertDialogTitle>
            <AlertDialogDescription>{daConfermare?.resta && t(daConfermare.resta)}</AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>{t("Lascia accesa")}</AlertDialogCancel>
            <AlertDialogAction onClick={() => { if (daConfermare) cambia(daConfermare, false); }}>{t("Spegni")}</AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
