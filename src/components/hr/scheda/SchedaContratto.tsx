/** Scheda persona → Contratto: rapporto di lavoro e orario. Costo, CCNL e saldi hanno il loro salvataggio e stanno sotto. */
import type { UseFormReturn } from "react-hook-form";
import { isValidIBAN } from "ibantools";
import type { HrProfilo } from "@/types/hr";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { OrarioPersonaFields } from "@/components/hr/OrarioPersonaFields";
import { pulisciIbanConto } from "@/lib/fatturazione/contiAzienda";
import type { HrCostSaveDraft } from "@/lib/personale/laborCostPlan";
import { TIPI_CONTRATTO } from "@/lib/personale/schedaPersona";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Campo, GrigliaCampi, RigaInterruttore, SezioneScheda } from "./CampiScheda";

type Modulo = UseFormReturn<Partial<HrProfilo>>;

export function SchedaContratto({ form, nuovo, extra }: { form: Modulo; nuovo: boolean; extra: string }) {
  const t = useT();
  const { register, setValue, watch } = form;
  const iban = pulisciIbanConto(watch("iban"));
  const attivo = watch("attivo") ?? true;
  const cessazione = watch("data_cessazione");
  return (
    <>
      <SezioneScheda titolo={t("Rapporto di lavoro")}>
        <GrigliaCampi>
          <Campo id="hr-tipo-contratto" etichetta={t("Tipo di contratto")}>
            <UniformSelect className="w-full" {...register("tipo_contratto")}>
              <option value="">{t("Da definire")}</option>
              {TIPI_CONTRATTO.map((o) => <option key={o.value} value={o.value}>{t(o.label)}</option>)}
            </UniformSelect>
          </Campo>
          <Campo id="hr-matricola" etichetta={t("Matricola")}><Input {...register("matricola")} /></Campo>
          <Campo id="hr-assunzione" etichetta={t("Data di assunzione")}><Input type="date" {...register("data_assunzione")} /></Campo>
          <Campo id="hr-cessazione" etichetta={t("Fine del rapporto")}
            aiuto={watch("tipo_contratto") === "determinato" ? t("Per un contratto a termine indica la scadenza.") : undefined}>
            <Input type="date" {...register("data_cessazione")} />
          </Campo>
          <Campo id="hr-iban" etichetta={t("IBAN per lo stipendio")} largo className={extra}
            avviso={iban && !isValidIBAN(iban) ? t("L'IBAN non torna: controlla le cifre.") : undefined}>
            <Input {...register("iban")} autoComplete="off" />
          </Campo>
          {nuovo && <Campo id="hr-ccnl" etichetta={t("CCNL (facoltativo)")}><Input {...register("ccnl")} /></Campo>}
          {nuovo && <Campo id="hr-livello" etichetta={t("Livello (facoltativo)")}><Input {...register("livello_ccnl")} /></Campo>}
        </GrigliaCampi>
        <RigaInterruttore id="hr-attivo" etichetta={t("Persona attiva")} attivo={attivo}
          aiuto={t("I profili inattivi restano nello storico ma non compaiono nei flussi operativi.")}
          onCambia={(v) => setValue("attivo", v, { shouldDirty: true })} />
        {(cessazione || !attivo) && (
          <p className="rounded-lg border border-orange-200 bg-orange-50 p-3 text-sm text-orange-900">
            {t("Verifica accessi, badge, beni da restituire e attività future. La data di cessazione non revoca l’account.")}
          </p>
        )}
      </SezioneScheda>
      <OrarioPersonaFields register={register} watch={watch} />
    </>
  );
}

/** Il costo già alla creazione: gli stessi importi del riquadro della scheda, scritti insieme alla persona. */
export function CostoNuovaPersona({ costo, onCambia }: { costo: HrCostSaveDraft; onCambia: (costo: HrCostSaveDraft) => void }) {
  const t = useT();
  const campi = [["stipendio_lordo", t("Lordo al mese (€)"), t("Es. 2.100")], ["netto_mese", t("Netto al mese (€)"), t("Es. 1.600")],
    ["ore_mese", t("Ore al mese"), t("Es. 173")], ["costo_orario", t("Oppure costo orario (€)"), t("Es. 24,50")]] as const;
  return (
    <SezioneScheda titolo={t("Costo per le commesse")} descrizione={t("Serve a dare un costo alle ore sulle commesse.")}>
      <GrigliaCampi>
        {campi.map(([chiave, etichetta, esempio]) => (
          <Campo key={chiave} id={`hr-nuovo-${chiave}`} etichetta={etichetta}>
            <Input inputMode="decimal" autoComplete="off" placeholder={esempio} value={costo[chiave] ?? ""} onChange={(e) => onCambia({ ...costo, [chiave]: e.target.value })} />
          </Campo>
        ))}
      </GrigliaCampi>
    </SezioneScheda>
  );
}

/** Giorni di ferie, ore di permesso e ROL della scheda: valgono finché non si passa al conto in ore; i ROL sempre. */
export function SaldiInGiorni({ form }: { form: Modulo }) {
  const t = useT();
  const { register } = form;
  const numero = { valueAsNumber: true } as const;
  return (
    <details className="rounded-lg border p-3">
      <summary className="cursor-pointer text-sm font-medium">{t("Modifica giorni all'anno e ROL")}</summary>
      <p className="my-2 text-xs text-muted-foreground">{t("Ferie e permessi scritti qui valgono finché non li conti in ore. I ROL si scrivono sempre qui.")}</p>
      <GrigliaCampi>
        <Campo id="hr-ferie-anno" etichetta={t("Ferie Annuali (gg)")}><Input type="number" step="0.5" {...register("ferie_anno_giorni", numero)} /></Campo>
        <Campo id="hr-ferie-residue" etichetta={t("Ferie Residue (gg)")}><Input type="number" step="0.5" {...register("ferie_residue", numero)} /></Campo>
        <Campo id="hr-permessi-anno" etichetta={t("Permessi Annuali (ore)")}><Input type="number" step="0.5" {...register("permessi_anno_ore", numero)} /></Campo>
        <Campo id="hr-permessi-residui" etichetta={t("Permessi Residui (ore)")}><Input type="number" step="0.5" {...register("permessi_residui_ore", numero)} /></Campo>
        <Campo id="hr-rol-anno" etichetta={t("ROL Annuali (ore)")}><Input type="number" step="0.5" {...register("rol_anno_ore", numero)} /></Campo>
        <Campo id="hr-rol-residui" etichetta={t("ROL Residui (ore)")}><Input type="number" step="0.5" {...register("rol_residuo_ore", numero)} /></Campo>
      </GrigliaCampi>
    </details>
  );
}
