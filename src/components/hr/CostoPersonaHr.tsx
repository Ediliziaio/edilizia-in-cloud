/**
 * Costo della persona per le commesse, nel Personale (26/09/2026, Florin: «il
 * costo dell'operaio non lo devo vedere in Manodopera ma nel Personale, perché
 * lì hanno accesso tutti»). Richiede i permessi Personale e Costi.
 *
 * Ha il suo «Salva», separato da quello della scheda: una bozza non salvata si segnala con useBozzaScheda.
 */
import { useState } from "react";
import { Loader2, Wallet } from "lucide-react";
import { useBozzaScheda } from "@/components/hr/scheda/bozze";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { messaggioErroreOperai, oggiRoma, useCostoPersona, useSalvaCostoPersona } from "@/hooks/useOperai";
import { formatCurrency, formatDateShort } from "@/lib/formatters";
import { costiSchedaPersona } from "@/lib/authorization/consultazioniAccess";
import { usePermissions } from "@/hooks/usePermissions";
import { FullLaborCostCalculator } from "@/components/hr/FullLaborCostCalculator";
import { HrLaborReconciliation } from "@/components/hr/HrLaborReconciliation";
import { pagaOraria, parseHrCostAmount, type HrCostSaveDraft } from "@/lib/personale/laborCostPlan";
import { ETICHETTA_PROFILO, type ProfiloCosto } from "@/lib/costoPersonale";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const testo = (n: number | null | undefined) => (n == null ? "" : String(n).replace(".", ","));

export function CostoPersonaHr({ profiloId, inScheda }: { profiloId: string; inScheda?: boolean }) {
  const permissions = costiSchedaPersona(usePermissions());
  if (!permissions.canViewPersone || !permissions.canViewCosts || permissions.isLoading) return null;
  return <ModuloCosto inScheda={inScheda} key={profiloId} profiloId={profiloId} permissions={permissions} />;
}

function ModuloCosto({ profiloId, permissions, inScheda }: { inScheda?: boolean; profiloId: string; permissions: ReturnType<typeof usePermissions> }) {
  const t = useT();
  const { data, isLoading, error } = useCostoPersona(profiloId);
  const salva = useSalvaCostoPersona(profiloId);
  const tipo = (data?.tipo && data.tipo in ETICHETTA_PROFILO ? data.tipo : null) as ProfiloCosto | null;
  const server = {
    costo_orario: testo(data?.costo_orario_scritto), stipendio_lordo: testo(data?.stipendio_lordo),
    ore_mese: testo(data?.ore_mese), contributi_percento: testo(data?.contributi_percento),
    netto_mese: testo(data?.stipendio_netto),
  };
  const [edit, setEdit] = useState<{ values: typeof server; baseline: typeof server } | null>(null);
  // Da quando vale il costo nuovo: oggi, oppure una data passata (un aumento «dal 1° del mese»).
  // I rapportini con la data del lavoro da lì in poi prendono il costo nuovo quando vengono approvati.
  // Vuoto = oggi, letto al momento del salvataggio (la scheda può restare aperta oltre la mezzanotte).
  const oggi = oggiRoma();
  const unAnnoFa = (() => { const d = new Date(`${oggi}T12:00:00Z`); d.setUTCDate(d.getUTCDate() - 366); return d.toISOString().slice(0, 10); })();
  const [dal, setDal] = useState("");
  const v = edit?.values ?? server;
  const dirty = !!edit && JSON.stringify(edit.values) !== JSON.stringify(edit.baseline);
  useBozzaScheda(dirty, t("Costo per le commesse"), "contratto");
  const remoteChange = !!edit && JSON.stringify(server) !== JSON.stringify(edit.baseline);
  const canEdit = permissions.canEditPersone && !permissions.solaLettura && !permissions.isLoading;
  const netto = parseHrCostAmount(v.netto_mese);
  const lordo = parseHrCostAmount(v.stipendio_lordo);
  const ore = parseHrCostAmount(v.ore_mese);
  const change = (key: keyof typeof server, value: string) => setEdit(old => ({ baseline: old?.baseline ?? server, values: { ...(old?.values ?? server), [key]: value } }));

  if (error) return <p role="alert" className="text-sm text-destructive">{t("Costo della persona non disponibile. Chiudi e riapri la scheda per riprovare.")}</p>;

  const campo = (k: keyof typeof v) => ({
    id: `costo-${k}`,
    value: v[k],
    inputMode: "decimal" as const,
    disabled: !canEdit || salva.isPending || isLoading,
    onChange: (e: { target: { value: string } }) => change(k, e.target.value),
  });

  const conferma = () => {
    if (!canEdit || remoteChange || salva.isPending || !edit) return;
    const patch: HrCostSaveDraft = {};
    for (const key of Object.keys(v) as (keyof typeof v)[]) if (v[key] !== edit.baseline[key]) patch[key] = v[key];
    if (!Object.keys(patch).length) { setEdit(null); return; }
    const oggiOra = oggiRoma();
    if (dal && dal > oggiOra) { toast.error(t("Il costo non può valere da una data futura: scrivilo quel giorno.")); return; }
    if (dal && dal < unAnnoFa) { toast.error(t("Il costo può valere al massimo da un anno fa.")); return; }
    const retroattivo = !!dal && dal < oggiOra;
    if (retroattivo) patch.decorrenza = dal;
    salva.mutate(patch, {
      onSuccess: () => {
        setEdit(null); setDal("");
        toast.success(retroattivo ? t("Costo aggiornato: vale dal {dal}", { dal: formatDateShort(dal) }) : t("Costo aggiornato per i prossimi rapportini"));
      },
      onError: (err) => toast.error(messaggioErroreOperai(err, "Non sono riuscito a salvare il costo. Riprova tra qualche secondo.")),
    });
  };

  return (
    <div className={inScheda ? "space-y-3" : "space-y-3 rounded-xl border bg-muted/30 p-3"}>
      <div>
        {!inScheda && <h4 className="flex items-center gap-1.5 text-sm font-semibold text-slate-800">
          <Wallet className="h-4 w-4 text-orange-600" aria-hidden="true" />{t("Costo per le commesse")}
          {isLoading && <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" aria-hidden="true" />}
        </h4>}
        <p className="text-xs text-muted-foreground">{t("Serve a dare un costo alle ore sulle commesse.")}</p>
      </div>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
        <div className="space-y-1"><Label htmlFor="costo-stipendio_lordo">{t("Lordo al mese (€)")}</Label><Input {...campo("stipendio_lordo")} placeholder={t("Es. 2.100")} /></div>
        <div className="space-y-1"><Label htmlFor="costo-netto_mese">{t("Netto al mese (€)")}</Label><Input {...campo("netto_mese")} placeholder={t("Es. 1.600")} /></div>
        <div className="space-y-1"><Label htmlFor="costo-ore_mese">{t("Ore al mese")}</Label><Input {...campo("ore_mese")} placeholder={t("Es. 173")} /></div>
        <div className="space-y-1"><Label htmlFor="costo-contributi_percento">{t("INPS ditta (%)")}</Label><Input {...campo("contributi_percento")} placeholder={data?.inps_del_tipo != null ? testo(data.inps_del_tipo) : ""} /></div>
        <div className="space-y-1"><Label htmlFor="costo-costo_orario">{t("Oppure costo orario (€)")}</Label><Input {...campo("costo_orario")} placeholder={t("Es. 24,50")} /></div>
      </div>
      {netto != null && lordo != null && lordo > 0 && netto > lordo && (
        <p className="text-xs text-amber-800">{t("Il netto è più alto del lordo: controlla i due importi.")}</p>
      )}
      <dl className="grid grid-cols-3 gap-2">
        {[
          { nome: t("Netto all'ora"), nota: t("indicativo"), valore: pagaOraria(netto, ore) },
          { nome: t("Lordo all'ora"), nota: t("indicativo"), valore: pagaOraria(lordo, ore) },
          { nome: t("Costo azienda all'ora"), nota: data?.costo_orario ? t("va sulle commesse") : t("da scrivere"), valore: data?.costo_orario || null },
        ].map((r, i) => (
          <div key={r.nome} className={`rounded-lg border p-2 ${i === 2 ? "border-orange-200 bg-orange-50" : "bg-background"}`}>
            <dt className="text-[11px] leading-tight text-muted-foreground">{r.nome}</dt>
            <dd className="text-base font-bold tabular-nums text-slate-900">{r.valore != null ? formatCurrency(r.valore) : "—"}</dd>
            <dd className="text-[11px] leading-tight text-muted-foreground">{r.nota}</dd>
          </div>
        ))}
      </dl>
      {dirty && (
        <div className="flex flex-wrap items-end gap-3">
          <div className="space-y-1">
            <Label htmlFor="costo-decorrenza">{t("Vale dal")}</Label>
            <Input id="costo-decorrenza" type="date" className="w-44" value={dal || oggi} min={unAnnoFa} max={oggi} disabled={!canEdit || salva.isPending}
              onChange={(e) => setDal(e.target.value === oggi ? "" : e.target.value)} />
          </div>
          <p className="pb-2 text-xs text-muted-foreground">
            {dal && dal < oggi
              ? t("I rapportini dal {dal} prendono il costo nuovo quando vengono approvati; quelli già approvati restano come sono.", { dal: formatDateShort(dal) })
              : t("Vale per il lavoro da oggi. Per un aumento con decorrenza passata scegli la data.")}
          </p>
          {data?.valido_dal && (dal || oggi) < data.valido_dal.slice(0, 10) && (
            <p role="alert" className="pb-2 text-xs text-amber-800">{t("C'è un costo più recente, dal {data}: salvando da prima, le variazioni successive vengono sostituite.", { data: formatDateShort(data.valido_dal) })}</p>
          )}
        </div>
      )}
      {data?.valido_dal && (
        <p className="text-xs text-muted-foreground">
          {data.costo_precedente != null
            ? t("Costo in vigore dal {data}; prima {costo_precedente} all'ora.", { data: formatDateShort(data.valido_dal), costo_precedente: formatCurrency(data.costo_precedente) })
            : t("Costo in vigore dal {data}.", { data: formatDateShort(data.valido_dal) })}
          {(data.rapportini_col_costo_di_prima ?? 0) > 0 && (
            <span className="text-amber-800">{" "}{data.rapportini_col_costo_di_prima === 1
              ? t("1 rapportino già approvato da quella data ha ancora il costo di prima: restano come sono stati approvati.")
              : t("{n} rapportini già approvati da quella data hanno ancora il costo di prima: restano come sono stati approvati.", { n: data.rapportini_col_costo_di_prima ?? 0 })}</span>
          )}
        </p>
      )}
      <div className="flex items-center justify-between gap-3">
        <p className="text-xs text-muted-foreground">
          {tipo
            ? t("Se scrivi il costo orario vale quello. Altrimenti lo calcoliamo da lordo e ore, con mensilità, INAIL, Cassa Edile e TFR dell’{tipo}; l’INPS vuoto vale quello del tipo.", { tipo: t(ETICHETTA_PROFILO[tipo]).toLowerCase() })
            : t("Se scrivi il costo orario vale quello. Altrimenti lo calcoliamo da lordo e ore, con mensilità, INAIL, Cassa Edile e TFR del tipo di dipendente; l’INPS vuoto vale quello del tipo.")}
        </p>
        <Button type="button" size="sm" variant="outline" onClick={conferma} disabled={!canEdit || !dirty || remoteChange || salva.isPending || isLoading} className="shrink-0 gap-1.5">
          {salva.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />}{t("Salva il costo")}
        </Button>
      </div>
      {remoteChange && <div role="alert" className="text-sm text-amber-800">{t("Il costo è cambiato mentre scrivevi. La bozza è conservata; rileggi i dati aggiornati prima di salvare.")}
        <Button type="button" variant="outline" size="sm" className="mt-2 block" onClick={() => { setEdit(null); setDal(""); }}>{t("Rileggi e scarta la bozza")}</Button>
      </div>}
      <FullLaborCostCalculator disabled={!canEdit || salva.isPending || isLoading || remoteChange} onPropose={rate => change("costo_orario", testo(rate))} />
      {permissions.canViewCosts && <HrLaborReconciliation profiloId={profiloId} />}
    </div>
  );
}
