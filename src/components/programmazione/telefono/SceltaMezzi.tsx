/** I mezzi: si possono non scegliere. Uno già in uso alla stessa ora si vede con dov'è, e si può prendere lo stesso. */
import { Check, Truck } from "lucide-react";
import type { Giornata, Intervento, MezzoGiorno } from "@/lib/programmazione/giornata";
import { impegniContemporanei } from "@/lib/programmazione/telefono";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { cn } from "@/lib/utils";
import { RIGA, RIGA_SCELTA, TITOLETTO } from "./Schermata";

export function SceltaMezzi({ mezzi, giornate, lavoro, scelti, onCambia }: { mezzi: MezzoGiorno[]; giornate: Giornata[]; lavoro: Intervento; scelti: string[]; onCambia: (ids: string[]) => void }) {
  const t = useT();
  const usabili = mezzi.filter((m) => !m.stato || m.stato === "in_servizio" || scelti.includes(m.id));
  const dove = (m: MezzoGiorno) => [...new Set(giornate.flatMap((g) => impegniContemporanei(g, lavoro, m.id, "mezzi").map((i) => i.titolo)))];
  // Prima quello già destinato a questo cantiere, poi i liberi.
  const peso = (m: MezzoGiorno) => (scelti.includes(m.id) ? 0 : m.orderId && m.orderId === lavoro.orderId ? 1 : dove(m).length ? 3 : 2);
  const gruppi = [{ nome: t("Mezzi"), righe: usabili.filter((m) => !m.attrezzatura) }, { nome: t("Attrezzature"), righe: usabili.filter((m) => m.attrezzatura) }];
  if (!usabili.length) return <p className="text-[15px] text-muted-foreground">{t("Nessun mezzo disponibile.")}</p>;
  return <>{gruppi.filter((g) => g.righe.length).map((g) => <section key={g.nome} aria-label={g.nome}>
    <h2 className={TITOLETTO}>{g.nome}</h2>
    <ul className="space-y-2">{[...g.righe].sort((a, b) => peso(a) - peso(b)).map((m) => {
      const acceso = scelti.includes(m.id), altrove = dove(m);
      return <li key={m.id}><button type="button" aria-pressed={acceso} className={cn(RIGA, acceso && RIGA_SCELTA)} onClick={() => onCambia(acceso ? scelti.filter((x) => x !== m.id) : [...scelti, m.id])}>
        <Truck className="size-5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1"><span className="block truncate text-[15px] font-semibold">{m.nome}</span>
          <span className={cn("block truncate text-[13px]", altrove.length ? "text-orange-800 dark:text-orange-300" : "text-muted-foreground")}>{altrove.length ? t("Serve anche a: {dove}", { dove: altrove.join(", ") }) : [m.targa, t("Libero")].filter(Boolean).join(" · ")}</span></span>
        <span aria-hidden="true" className={cn("flex size-6 shrink-0 items-center justify-center rounded-full border", acceso ? "border-primary bg-primary text-primary-foreground" : "border-input")}>{acceso && <Check className="size-4" />}</span>
      </button></li>;
    })}</ul>
  </section>)}</>;
}
