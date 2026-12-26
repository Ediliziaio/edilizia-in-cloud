/**
 * Scheda persona → Ruolo: cosa fa, dove e con chi. È l'unico punto in cui si sceglie la mansione: prima si poteva
 * cambiare anche in Anagrafica, con due menu diversi e due salvataggi diversi.
 */
import type { UseFormReturn } from "react-hook-form";
import type { HrMansione, HrProfilo } from "@/types/hr";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import { mansioneDiversaDalCatalogo } from "@/lib/personale/schedaPersona";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { Campo, GrigliaCampi, SezioneScheda } from "./CampiScheda";

const stesso = (a?: string | null, b?: string | null) =>
  (a ?? "").trim().toLocaleLowerCase("it") === (b ?? "").trim().toLocaleLowerCase("it");

export function SchedaRuolo({ form, profiloId, allProfili, esclusi, sedi, puoAssegnare, mansioni, catalogoInErrore, ricaricaCatalogo, extra }: {
  form: UseFormReturn<Partial<HrProfilo>>; profiloId?: string; allProfili: HrProfilo[]; esclusi: Set<string>; sedi: {id:string;nome:string;attiva:boolean|null}[]; puoAssegnare: boolean;
  mansioni: HrMansione[]; catalogoInErrore: boolean; ricaricaCatalogo: () => void; extra: string;
}) {
  const t = useT();
  const { register, setValue, watch } = form;
  const mansione = watch("mansione") ?? "";
  const mansioneId = watch("mansione_id");
  const voci = mansioni.filter((m) => m.attivo || m.id === mansioneId);
  const scelta = voci.find((m) => m.id === mansioneId);
  const nomi = new Set(voci.map((m) => m.nome.toLocaleLowerCase("it")));
  const storiche = Array.from(new Set(["Operaio", ...allProfili.map((p) => p.mansione), mansione]))
    .filter((nome): nome is string => !!nome && !nomi.has(nome.toLocaleLowerCase("it")))
    .sort((a, b) => a.localeCompare(b, "it"));
  // Il nome che gira nel gestionale (elenco, organigramma, intestazione) è il testo: se non è quello del catalogo si dice.
  const diverso = scelta && mansioneDiversaDalCatalogo(scelta.nome, mansione) ? scelta : null;
  const valore = diverso ? `testo:${mansione}` : mansioneId || voci.find((m) => stesso(m.nome, mansione))?.id || (mansione ? `testo:${mansione}` : "");
  const imposta = (voce: HrMansione | undefined, nome: string | null) => {
    setValue("mansione_id", voce?.id ?? null, { shouldDirty: true });
    setValue("mansione", voce?.nome ?? nome, { shouldDirty: true });
  };

  return (
    <SezioneScheda titolo={t("Posizione in azienda")}>
      <GrigliaCampi>
        <Campo id="hr-mansione" etichetta={t("Mansione")}
          avviso={diverso ? <>
            {t("Nel catalogo questa persona risulta «{nome}».", { nome: diverso.nome })}{" "}
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={() => imposta(diverso, null)}>
              {t("Usa «{nome}»", { nome: diverso.nome })}
            </Button>
          </> : undefined}
          aiuto={catalogoInErrore ? (
            <Button type="button" variant="link" size="sm" className="h-auto p-0 text-xs" onClick={ricaricaCatalogo}>{t("Ricarica catalogo mansioni")}</Button>
          ) : undefined}>
          <UniformSelect className="w-full" value={valore} onChange={(e) => {
            const v = e.target.value;
            const voce = voci.find((m) => m.id === v);
            imposta(voce, v.startsWith("testo:") ? v.slice(6) : null);
          }}>
            <option value="">{t("Nessuna mansione")}</option>
            {mansioneId && !scelta && !valore.startsWith("testo:") && <option value={mansioneId}>{mansione || t("Mansione attuale")}</option>}
            {voci.map((m) => <option key={m.id} value={m.id}>{m.nome}{m.area ? ` · ${m.area}` : ""}</option>)}
            {storiche.map((nome) => <option key={nome} value={`testo:${nome}`}>{nome}</option>)}
          </UniformSelect>
        </Campo>
        <Campo id="hr-reparto" etichetta={t("Reparto")}><Input {...register("reparto")} list="hr-reparti" /></Campo>
        <Campo id="hr-responsabile" etichetta={t("Responsabile")} className={extra}>
          <UniformSelect className="w-full" {...register("responsabile_id")}>
            <option value="">{t("Nessun responsabile")}</option>
            {allProfili.filter((p) => p.id !== profiloId && !esclusi.has(p.id)).map((p) => (
              <option key={p.id} value={p.id}>{p.nome} {p.cognome}{p.mansione ? ` · ${p.mansione}` : ""}</option>
            ))}
          </UniformSelect>
        </Campo>
        <Campo id="hr-sede" etichetta={t("Sede")} className={extra}>
          <UniformSelect className="w-full" disabled={!puoAssegnare} {...register("sede_id")}>
            <option value="">{t("Nessuna sede")}</option>
            {sedi.map((s) => <option key={s.id} value={s.id}>{s.nome}{!s.attiva ? ` ${t("(inattiva)")}` : ""}</option>)}
          </UniformSelect>
        </Campo>
        <Campo id="hr-colore" etichetta={t("Colore nell'organigramma")} className={extra}>
          <Input type="color" {...register("colore_avatar")} className="w-20 cursor-pointer p-1" />
        </Campo>
      </GrigliaCampi>
      <datalist id="hr-reparti">
        {Array.from(new Set(allProfili.map((p) => p.reparto).filter(Boolean))).map((r) => <option key={r} value={r!} />)}
      </datalist>
    </SezioneScheda>
  );
}
