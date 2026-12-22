/** Scheda persona → Anagrafica: chi è e come si contatta. Lavoro, contratto e app stanno nelle loro schede. */
import type { UseFormReturn } from "react-hook-form";
import type { HrProfilo } from "@/types/hr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { UniformSelect } from "@/components/ui/uniform-select";
import { CampoIndirizzo } from "@/components/shared/CampoIndirizzo";
import { riempiCampi } from "@/lib/indirizzi/ricercaIndirizzi";
import { codiceFiscaleValido } from "@/lib/preventivatore/datiFiscaliCliente";
import { datiDaCodiceFiscale } from "@/lib/personale/schedaPersona";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Campo, GrigliaCampi, SezioneScheda } from "./CampiScheda";

export function SchedaAnagrafica({ form, extra, conProvincia }: { form: UseFormReturn<Partial<HrProfilo>>; extra: string; conProvincia: boolean }) {
  const t = useT();
  const { register, setValue, watch } = form;
  const cf = (watch("codice_fiscale") ?? "").trim();
  const cfValido = !!cf && codiceFiscaleValido(cf);
  const dalCf = cfValido ? datiDaCodiceFiscale(cf) : null;
  const proponi = dalCf && (!watch("data_nascita") || !watch("sesso"));

  return (
    <>
      <SezioneScheda titolo={t("Dati personali")}>
        <GrigliaCampi>
          <Campo id="hr-nome" etichetta={t("Nome *")}><Input {...register("nome")} required autoComplete="off" /></Campo>
          <Campo id="hr-cognome" etichetta={t("Cognome *")}><Input {...register("cognome")} required autoComplete="off" /></Campo>
          <Campo id="hr-cf" etichetta={t("Codice Fiscale")}
            avviso={cf && !cfValido ? t("Il codice fiscale non torna: controllalo sul documento.") : undefined}
            aiuto={proponi ? (
              <Button type="button" variant="link" size="sm" className={cn("h-auto p-0 text-xs", extra)} onClick={() => {
                if (!watch("data_nascita")) setValue("data_nascita", dalCf.data, { shouldDirty: true });
                if (!watch("sesso")) setValue("sesso", dalCf.sesso, { shouldDirty: true });
              }}>{t("Compila data di nascita e sesso")}</Button>
            ) : undefined}>
            <Input {...register("codice_fiscale")} className="uppercase" autoComplete="off" />
          </Campo>
          <Campo id="hr-sesso" etichetta={t("Sesso")} className={extra}>
            <UniformSelect className="w-full" {...register("sesso")}>
              <option value="">{t("Non indicato")}</option><option value="M">{t("Maschio")}</option>
              <option value="F">{t("Femmina")}</option><option value="altro">{t("Altro")}</option>
            </UniformSelect>
          </Campo>
          <Campo id="hr-nascita" etichetta={t("Data di nascita")} className={extra}><Input type="date" {...register("data_nascita")} /></Campo>
          <Campo id="hr-luogo-nascita" etichetta={t("Luogo di nascita")} className={extra}><Input {...register("luogo_nascita")} /></Campo>
          <Campo id="hr-nazionalita" etichetta={t("Nazionalità")} className={extra}><Input {...register("nazionalita")} /></Campo>
          <Campo id="hr-stato-civile" etichetta={t("Stato civile")} className={extra}><Input {...register("stato_civile")} /></Campo>
        </GrigliaCampi>
      </SezioneScheda>

      <SezioneScheda titolo={t("Contatti")}>
        <GrigliaCampi>
          <Campo id="hr-email" etichetta={t("Email di lavoro")}><Input type="email" {...register("email")} /></Campo>
          <Campo id="hr-telefono" etichetta={t("Telefono di lavoro")}><Input type="tel" {...register("telefono")} /></Campo>
          <Campo id="hr-email-privata" etichetta={t("Email privata")} className={extra}><Input type="email" {...register("email_privata")} /></Campo>
          <Campo id="hr-telefono-privato" etichetta={t("Telefono privato")} className={extra}><Input type="tel" {...register("telefono_privato")} /></Campo>
        </GrigliaCampi>
      </SezioneScheda>

      <SezioneScheda titolo={t("Residenza")} className={extra}>
        <GrigliaCampi>
          <Campo id="hr-indirizzo" etichetta={t("Indirizzo")} largo>
            <CampoIndirizzo
              value={watch("indirizzo") ?? ""}
              onChange={(v) => setValue("indirizzo", v, { shouldDirty: true })}
              onScegli={(a) => riempiCampi(a, (campo, valore) => {
                if (campo === "via") setValue("indirizzo", valore, { shouldDirty: true });
                else if (campo === "citta") setValue("citta_residenza", valore, { shouldDirty: true });
                else if (campo === "cap") setValue("cap_residenza", valore, { shouldDirty: true });
                else if (campo === "provincia" && conProvincia) setValue("provincia_residenza", valore, { shouldDirty: true });
              })}
            />
          </Campo>
          <Campo id="hr-citta" etichetta={t("Città")}><Input {...register("citta_residenza")} /></Campo>
          <Campo id="hr-cap" etichetta={t("CAP")}><Input inputMode="numeric" {...register("cap_residenza")} /></Campo>
          {conProvincia && <Campo id="hr-provincia" etichetta={t("Provincia")}><Input maxLength={2} className="uppercase" {...register("provincia_residenza")} /></Campo>}
        </GrigliaCampi>
      </SezioneScheda>

      <SezioneScheda titolo={t("Contatto di emergenza")} className={extra}>
        <GrigliaCampi>
          <Campo id="hr-emergenza-nome" etichetta={t("Nome")}><Input {...register("contatto_emergenza_nome")} /></Campo>
          <Campo id="hr-emergenza-telefono" etichetta={t("Telefono")}><Input type="tel" {...register("contatto_emergenza_telefono")} /></Campo>
        </GrigliaCampi>
      </SezioneScheda>

      <SezioneScheda titolo={t("Note interne")} className={extra}>
        <Textarea aria-label={t("Note interne")} {...register("note_interne")} rows={3} />
      </SezioneScheda>
    </>
  );
}
