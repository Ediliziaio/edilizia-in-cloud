/**
 * «N persone senza costo orario» nel Personale, con l'elenco da compilare in fila
 * (14/12/2026). Senza costo le ore sulle commesse restano a zero.
 *
 * Il salvataggio è quello della scheda (useSalvaCostoPersona → personale_salva_costo):
 * stessi controlli, stessi permessi, stessa rilettura di conferma.
 */
import { useState, type FormEvent } from "react";
import { AlertTriangle, Loader2 } from "lucide-react";
import { useQueryClient } from "@tanstack/react-query";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  chiavePersoneSenzaCosto, messaggioErroreOperai, oggiRoma, usePersoneSenzaCosto, useSalvaCostoPersona,
  type PersonaSenzaCosto,
} from "@/hooks/useOperai";
import { usePermissions } from "@/hooks/usePermissions";
import { useEffectiveCompanyId } from "@/hooks/useEffectiveCompanyId";
import { normalizeHrCostSave, parseHrCostAmount, type HrCostSaveDraft } from "@/lib/personale/laborCostPlan";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const testo = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));
const CAMPI = ["stipendio_lordo", "ore_mese", "costo_orario"] as const;
type Campo = (typeof CAMPI)[number];

export function PersoneSenzaCosto() {
  const t = useT();
  const { data: persone } = usePersoneSenzaCosto();
  const permissions = usePermissions();
  const [aperto, setAperto] = useState(false);
  // Da quando valgono i costi scritti qui: vuoto = oggi, letto al salvataggio (come nella scheda).
  const [dal, setDal] = useState("");
  const oggi = oggiRoma();
  const unAnnoFa = (() => { const d = new Date(`${oggi}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 366); return d.toISOString().slice(0, 10); })();
  const canEdit = !permissions.isLoading && permissions.canEditPersone && !permissions.solaLettura;
  const n = persone?.length ?? 0;

  // Elenco non letto (senza permesso, errore) = nessun avviso: meglio niente di un numero finto.
  if (!persone || (!n && !aperto)) return null;

  return (
    <>
      {n > 0 && (
        <button type="button" onClick={() => setAperto(true)}
          className="tap-compact flex w-full items-center gap-2 rounded-md border border-amber-200 bg-amber-50 px-3 py-1.5 text-left text-xs text-amber-900 hover:bg-amber-100 dark:bg-amber-950 dark:text-amber-200 sm:w-auto">
          <AlertTriangle className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">{n === 1 ? t("1 persona senza costo orario") : t("{n} persone senza costo orario", { n })}</span>
          <span className="shrink-0 font-semibold underline">{canEdit ? t("Compila") : t("Vedi")}</span>
        </button>
      )}
      <Sheet open={aperto} onOpenChange={setAperto}>
        <SheetContent className="w-full overflow-y-auto p-4 sm:max-w-2xl">
          <SheetHeader className="space-y-1 text-left">
            <SheetTitle className="text-base">{t("Persone senza costo orario")}</SheetTitle>
            <SheetDescription className="text-xs">{t("Scrivi lordo e ore, oppure il costo orario. Invio salva la riga.")}</SheetDescription>
          </SheetHeader>
          {canEdit && n > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              <Label htmlFor="senza-costo-dal" className="text-xs">{t("Vale dal")}</Label>
              <Input id="senza-costo-dal" type="date" className="h-8 w-40" value={dal || oggi} min={unAnnoFa} max={oggi}
                onChange={(e) => setDal(e.target.value === oggi ? "" : e.target.value)} />
              <p className="text-xs text-muted-foreground">{t("Con una data passata prendono il costo anche le ore già registrate da quel giorno.")}</p>
            </div>
          )}
          {n === 0
            ? <p role="status" className="mt-4 text-sm text-muted-foreground">{t("Tutte le persone attive hanno un costo orario.")}</p>
            : (
              <ul className="mt-3 divide-y rounded-lg border">
                {persone.map((p) => (
                  <RigaPersona key={p.profilo_id} persona={p} canEdit={canEdit} dal={dal} oggi={oggi} unAnnoFa={unAnnoFa} />
                ))}
              </ul>
            )}
        </SheetContent>
      </Sheet>
    </>
  );
}

function RigaPersona({ persona, canEdit, dal, oggi, unAnnoFa }: {
  persona: PersonaSenzaCosto; canEdit: boolean; dal: string; oggi: string; unAnnoFa: string;
}) {
  const t = useT();
  const qc = useQueryClient();
  const companyId = useEffectiveCompanyId();
  const salva = useSalvaCostoPersona(persona.profilo_id);
  const [iniziali] = useState<Record<Campo, string>>(() => ({
    stipendio_lordo: testo(persona.stipendio_lordo), ore_mese: testo(persona.ore_mese), costo_orario: "",
  }));
  const [v, setV] = useState(iniziali);
  const nome = [persona.cognome, persona.nome].filter(Boolean).join(" ");
  const modificata = CAMPI.some((k) => v[k] !== iniziali[k]);

  const invia = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!canEdit || salva.isPending || !modificata) return;
    const patch: HrCostSaveDraft = {};
    for (const k of CAMPI) if (v[k] !== iniziali[k]) patch[k] = v[k];
    try {
      normalizeHrCostSave(patch); // stessi controlli sui numeri della scheda
    } catch (err) {
      toast.error(t((err as Error).message));
      return;
    }
    const positivo = (k: Campo) => (parseHrCostAmount(v[k]) ?? 0) > 0;
    if (!positivo("costo_orario") && !(positivo("stipendio_lordo") && positivo("ore_mese"))) {
      toast.error(t("Scrivi lordo e ore, oppure il costo orario."));
      return;
    }
    if (dal && dal > oggi) { toast.error(t("Il costo non può valere da una data futura: scrivilo quel giorno.")); return; }
    if (dal && dal < unAnnoFa) { toast.error(t("Il costo può valere al massimo da un anno fa.")); return; }
    if (dal && dal < oggi) patch.decorrenza = dal;

    // La riga salvata sparisce: si passa alla successiva, sulla stessa colonna.
    const riga = e.currentTarget.closest("li");
    const colonna = (document.activeElement as HTMLInputElement | null)?.name || "stipendio_lordo";
    const prossima = riga?.nextElementSibling ?? riga?.previousElementSibling;
    try {
      await salva.mutateAsync(patch);
    } catch (err) {
      toast.error(messaggioErroreOperai(err, t("Non sono riuscito a salvare il costo. Riprova tra qualche secondo.")));
      return;
    }
    toast.success(t("Costo salvato per {nome}", { nome }));
    qc.setQueriesData<PersonaSenzaCosto[]>({ queryKey: chiavePersoneSenzaCosto(companyId) },
      (elenco) => elenco?.filter((x) => x.profilo_id !== persona.profilo_id));
    prossima?.querySelector<HTMLInputElement>(`input[name="${colonna}"]`)?.focus();
  };

  const campo = (k: Campo, etichetta: string) => (
    <label className="min-w-0 space-y-0.5">
      <span className="block text-[11px] leading-tight text-muted-foreground">{etichetta}</span>
      <Input name={k} className="h-8" inputMode="decimal" value={v[k]} disabled={!canEdit || salva.isPending}
        aria-label={`${etichetta} — ${nome}`} onChange={(e) => setV((old) => ({ ...old, [k]: e.target.value }))} />
    </label>
  );

  return (
    <li className="p-2">
      <form onSubmit={invia} className="space-y-1">
        <p className="truncate text-[13px] font-semibold leading-tight">
          {nome}
          {persona.mansione && <span className="ml-1.5 font-normal text-muted-foreground">{persona.mansione}</span>}
        </p>
        <div className="grid grid-cols-[1fr_1fr_1fr_auto] items-end gap-2">
          {campo("stipendio_lordo", t("Lordo al mese (€)"))}
          {campo("ore_mese", t("Ore al mese"))}
          {campo("costo_orario", t("Costo orario (€)"))}
          <Button type="submit" size="sm" variant="outline" className="h-8" disabled={!canEdit || !modificata || salva.isPending}
            aria-label={t("Salva il costo di {nome}", { nome })}>
            {salva.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" /> : t("Salva")}
          </Button>
        </div>
      </form>
    </li>
  );
}
