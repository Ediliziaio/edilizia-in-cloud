/** Scheda persona → App e accessi: tutto ciò che la persona usa per entrare, timbrare e scrivere all'ufficio. */
import type { ReactNode } from "react";
import type { UseFormReturn } from "react-hook-form";
import type { HrProfilo } from "@/types/hr";
import { Input } from "@/components/ui/input";
import { LinguaAppDipendente } from "@/components/hr/LinguaAppDipendente";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Campo, GrigliaCampi, RigaInterruttore, SezioneScheda } from "./CampiScheda";

export function SchedaAccessi({ form, badgeOccupatoDa, userId, whatsapp, extra }: {
  form: UseFormReturn<Partial<HrProfilo>>; badgeOccupatoDa?: string; userId?: string | null; whatsapp?: ReactNode; extra: string;
}) {
  const t = useT();
  const { register, setValue, watch } = form;
  const inCantiere = watch("lavora_in_cantiere") ?? false;
  const cambia = (campo: "lavora_in_cantiere" | "timbra_dall_app" | "vede_telefono_clienti") => (v: boolean) =>
    setValue(campo, v, { shouldDirty: true });
  return (
    <>
      <SezioneScheda titolo={t("App del cantiere")}>
        <RigaInterruttore id="hr-lavora-in-cantiere" etichetta={t("Lavora in cantiere")} attivo={inCantiere} onCambia={cambia("lavora_in_cantiere")}
          aiuto={t("Usa questa stessa scheda in Manodopera e Mezzi per squadre e commesse. Puoi attivare l’app in seguito dalla scheda operaio.")} />
        {inCantiere && <>
          <RigaInterruttore id="hr-timbra-dall-app" etichetta={t("Timbra dall'app")} attivo={watch("timbra_dall_app") ?? true} onCambia={cambia("timbra_dall_app")}
            aiuto={t("Spento: nell'app non vede la timbratura, le ore le segna il caposquadra o l'ufficio. Vale solo se la timbratura dall'app è accesa per l'azienda (Regole dell'area operai).")} />
          <RigaInterruttore id="hr-vede-telefono" etichetta={t("Vede il telefono dei clienti")} attivo={watch("vede_telefono_clienti") ?? false} onCambia={cambia("vede_telefono_clienti")}
            aiuto={t("Conta solo se l'azienda ha scelto «Solo chi ha la spunta» (Regole dell'area operai).")} />
        </>}
        {userId && <LinguaAppDipendente userId={userId} />}
      </SezioneScheda>

      {whatsapp}

      <SezioneScheda titolo={t("Badge e timbratura")} className={extra}>
        <GrigliaCampi>
          <Campo id="hr-badge" etichetta={t("Badge ID")}
            errore={badgeOccupatoDa ? t("Già assegnato a {nome}: ogni persona deve avere un badge diverso.", { nome: badgeOccupatoDa }) : undefined}
            aiuto={t("Numero del badge o del tesserino, uno per persona. Non è l'accesso all'app.")}>
            <Input {...register("badge_id")} autoComplete="off" />
          </Campo>
          {/* new-password: senza, il browser ci scriveva da solo la password di chi compila. */}
          <Campo id="hr-pin" etichetta={t("PIN Timbratura")} aiuto={t("Codice che la persona digita per timbrare. Non è la password di accesso.")}>
            <Input {...register("pin_timbratura")} type="password" autoComplete="new-password" />
          </Campo>
        </GrigliaCampi>
      </SezioneScheda>
    </>
  );
}
