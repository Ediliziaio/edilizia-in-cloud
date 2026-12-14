import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RegoleCampo } from "@/lib/campo/regoleCampo";
import type { ModuloSchema } from "../../../supabase/functions/_shared/moduliCantiere";

export function EffettiRapportino({ schema, regole, attivo }: {
  schema: ModuloSchema; regole?: RegoleCampo; attivo: boolean;
}) {
  const t = useT();
  const { materiali, fasi, avanzamento, mezzi } = schema.blocchi;
  const fonti = schema.materiali?.sorgenti ?? ["computo","magazzino","libero"];
  const obbligatori = schema.campi.filter(c => !c.archiviato && c.obbligatorio);
  const squadra = regole?.chiCompila === "ore_proprie"
    ? "Se c’è un responsabile, ciascuno invia solo le proprie ore e il responsabile descrive il lavoro."
    : regole?.chiCompila === "capo"
    ? "Dove c’è un responsabile gli operai timbrano e il responsabile compila."
    : "Ogni operaio può compilare il proprio rapportino.";
  return <details className="rounded-lg border bg-background text-sm">
    <summary className="cursor-pointer px-3 py-2.5 font-medium">{t("Cosa succede dopo l’invio?")}</summary>
    {!attivo ? <p className="px-3 pb-3">{t("Modello disattivato. L’anteprima è solo una prova.")}</p> :
    <dl className="divide-y px-3 text-xs leading-relaxed">
      {regole && <div className="pb-2"><dt className="font-semibold">{t("Compilazione")}</dt><dd>{t(squadra)}{" "}
        {regole.chiCompila !== "ore_proprie" && t(regole.oreDalle === "timbrature"
          ? "Le ore di squadra partono dalle timbrature e il responsabile le verifica."
          : "Il responsabile inserisce le ore della squadra.")}</dd></div>}
      <div className="py-2"><dt className="font-semibold">{t("Presenze personali")}</dt>
        <dd>{t("Se mancano ore timbrate, valgono le ore individuali inviate o approvate. Bozze, rifiuti e annullamenti sono esclusi.")}</dd></div>
      <div className="py-2"><dt className="font-semibold">{t("Avanzamento")}</dt>
        <dd>{t(!avanzamento ? "Dichiarazione dell’avanzamento disattivata." : fasi
          ? "Dopo l’approvazione contano le lavorazioni dichiarate. Le quantità posate non scaricano materiale."
          : "Si indica l’avanzamento complessivo, senza dettaglio per fase.")}</dd></div>
      <div className="py-2"><dt className="font-semibold">{t("Materiali e magazzino")}</dt>
        <dd>{!materiali ? t("Inserimento materiali disattivato.") : <>
          {fonti.includes("magazzino") && t("Le consegne già scaricate non generano un secondo prelievo.")}{" "}
          {fonti.includes("computo") && t("Le voci del computo indicano il previsto, non il consumo.")}{" "}
          {fonti.includes("libero") && t("L’ufficio verifica i materiali liberi prima di attribuire lo scarico.")}{" "}
          {schema.materiali?.quantita_obbligatoria && t("Quantità obbligatoria.")}
        </>}</dd></div>
      <div className="py-2"><dt className="font-semibold">{t("Costi e rendiconto")}</dt>
        <dd>{t(mezzi ? "Verifica le tariffe di personale e mezzi." : "Verifica le tariffe del personale. La sezione mezzi è disattivata.")}{" "}
          {t("L’ufficio può riprendere le voci nel rendiconto e verificare i prezzi del committente. L’approvazione da sola non emette fatture.")}</dd></div>
      <div className="py-2"><dt className="font-semibold">{t("WhatsApp operativo")}</dt>
        <dd>{t("Se abilitato, usa il modello della commessa.")}{" "}
          {t(materiali && fonti.includes("libero") ? "I materiali restano annotazioni da verificare." : "Non accetta materiali a testo libero.")}{" "}
          {obbligatori.some(c => c.livello !== "rapportino") && t("Per i campi obbligatori di fase o materiale usa Campo.")}</dd></div>
    </dl>}
  </details>;
}
