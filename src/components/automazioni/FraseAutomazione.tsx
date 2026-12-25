import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { fraseIntera, parolaQuando, type FraseAutomazione as Frase } from "@/lib/automations/fraseAutomazione";

const parola = "font-semibold text-foreground";

/** La frase su una riga (elenco) o che va a capo (schede e modelli): le parole che la reggono sono in evidenza. */
export function FraseInRiga({ frase, className }: { frase: Frase; className?: string }) {
  const t = useT();
  const oppure = ` ${t("oppure")} `;
  return (
    <span className={className} title={fraseIntera(frase, t)}>
      <b className={parola}>{parolaQuando(t)}</b> {frase.quando ? frase.quando.join(oppure) : t("un'altra automazione ci manda qualcuno")}
      {frase.se.length > 0 && <>, <b className={parola}>{t("se")}</b> {frase.se.join(", ")}</>}
      {frase.fai.length > 0 && <>{" "}<b className={parola}>→</b> {frase.fai.join(", ")}</>}
      {frase.altrimenti.length > 0 && <>; <b className={parola}>{t("altrimenti")}</b> {frase.altrimenti.join(", ")}</>}
    </span>
  );
}

/** La stessa frase in tre righe, dove c'è spazio per leggerla con calma. */
export function FraseARighe({ frase, className }: { frase: Frase; className?: string }) {
  const t = useT();
  const righe: [string, string][] = [
    [parolaQuando(t), frase.quando ? frase.quando.join(` ${t("oppure")} `) : t("un'altra automazione ci manda qualcuno")],
    ...(frase.se.length ? [[t("Se"), frase.se.join(", ")] as [string, string]] : []),
    [t("Fai"), frase.fai.join(", ") || t("un'azione da scegliere")],
    ...(frase.altrimenti.length ? [[t("Altrimenti"), frase.altrimenti.join(", ")] as [string, string]] : []),
  ];
  return (
    <dl className={cn("grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-sm", className)}>
      {righe.map(([nome, valore]) => (
        <div key={nome} className="contents">
          <dt className="font-semibold">{nome}</dt>
          <dd className="min-w-0 break-words text-foreground/85">{valore}</dd>
        </div>
      ))}
    </dl>
  );
}
