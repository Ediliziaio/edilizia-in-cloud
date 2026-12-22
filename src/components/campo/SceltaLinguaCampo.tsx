/**
 * Scelta della lingua dell'app (area operai): un menu a tendina nella scheda «Lingua» del profilo
 * (richiesta del founder, 23/11/2026). Ogni lingua scritta come la legge chi la parla, con il nome italiano
 * sotto la tendina: l'ufficio o un collega può aiutare a trovarla. Sul telefono si apre la ruota del sistema.
 */
import { Languages } from "lucide-react";
import { LINGUE, linguaDa } from "@/lib/campo/lingua/lingue";
import { useLinguaCampo } from "@/lib/campo/lingua/LinguaCampo";

export function SceltaLinguaCampo({ nota }: { nota?: string } = {}) {
  const { lingua, scegli, t } = useLinguaCampo();
  return (
    <section id="lingua" aria-labelledby="titolo-lingua" className="rounded-lg border bg-card p-5 shadow-sm max-sm:p-4">
      <label id="titolo-lingua" htmlFor="scelta-lingua" className="flex items-center gap-2 text-base font-semibold">
        <Languages className="size-4" aria-hidden="true" />{t("Lingua dell'app")}
      </label>
      <select id="scelta-lingua" value={lingua.codice}
        onChange={e => { const scelta = linguaDa(e.target.value); if (scelta) scegli(scelta.codice); }}
        className="mt-3 h-12 w-full max-w-sm rounded-md border bg-background px-3 text-base">
        {LINGUE.map(l => (
          <option key={l.codice} value={l.codice}>
            {l.nome}
          </option>
        ))}
      </select>
      {/* Il nome italiano sotto, non nella tendina: a 390 px «Español (Argentina) — Spagnolo argentino» veniva tagliato. */}
      {lingua.codice !== "it" && <p className="mt-1 text-xs text-muted-foreground" lang="it" dir="ltr">{lingua.nomeItaliano}</p>}
      {nota && <p className="mt-3 max-w-prose text-sm text-muted-foreground">{nota}</p>}
    </section>
  );
}
