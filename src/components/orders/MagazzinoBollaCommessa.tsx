/** Bolla dalla commessa: scaricare il magazzino, collegare un'uscita già fatta, o sapere che non succede niente. */
import { Input } from "@/components/ui/input";
import { UniformSelect } from "@/components/ui/uniform-select";
import type { ArticoloDaScaricare, UscitaDaCollegare } from "@/hooks/warehouse/useMagazzinoBollaCommessa";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import type { SceltaMagazzino } from "@/lib/magazzino/bollaCommessa";

export function MagazzinoBollaCommessa({ scelta, onScelta, articoli, uscite, uscitaId, onUscita, quantita, onQuantita, errori, bloccato, puoScaricare }: {
  scelta: SceltaMagazzino; onScelta: (s: SceltaMagazzino) => void;
  articoli: ArticoloDaScaricare[]; uscite: UscitaDaCollegare[]; uscitaId: string; onUscita: (id: string) => void;
  quantita: Record<string, string>; onQuantita: (id: string, testo: string) => void;
  errori: ReadonlyMap<string, "numero" | "intero" | "disponibile">; bloccato: boolean; puoScaricare: boolean;
}) {
  const t = useT();
  const n = (q: number) => q.toLocaleString(intlCampo(), { maximumFractionDigits: 4 });
  const voci = [
    ...(puoScaricare && articoli.some((a) => !a.aMatricola) ? [{ id: "scarica" as const, nome: t("Scarica ora il magazzino") }] : []),
    ...(puoScaricare && uscite.length ? [{ id: "collega" as const, nome: t("Collega un'uscita già registrata") }] : []),
    { id: "niente" as const, nome: t("Non scaricare") },
  ];
  return (
    <fieldset className="space-y-2" disabled={bloccato}>
      <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-muted-foreground">{t("Magazzino")}</legend>
      {voci.length > 1 && (
        <div className="flex flex-wrap gap-x-4 gap-y-1">
          {voci.map((v) => (
            <label key={v.id} className="flex min-h-8 cursor-pointer items-center gap-2 text-sm">
              <input type="radio" name="magazzino-bolla" className="accent-primary" checked={scelta === v.id} onChange={() => onScelta(v.id)} />{v.nome}
            </label>
          ))}
        </div>
      )}
      {scelta === "collega" && (
        <UniformSelect aria-label={t("Uscita da collegare")} className="h-9 w-full rounded-md border bg-background px-2 text-sm" value={uscitaId} onChange={(e) => onUscita(e.target.value)}>
          {uscite.map((u) => <option key={u.id} value={u.id}>{u.numero} · {new Date(u.data).toLocaleDateString(intlCampo())} · {t(u.articoli === 1 ? "{n} articolo" : "{n} articoli", { n: u.articoli })}</option>)}
        </UniformSelect>
      )}
      {scelta === "scarica" && (
        <ul className="divide-y rounded-lg border text-sm">
          {articoli.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-1.5">
              <div className="min-w-0 flex-1 basis-40">
                <p className="truncate font-medium">{a.nome}</p>
                <p className="text-xs text-muted-foreground">
                  {[a.magazzino, t("{n} disponibili", { n: n(a.disponibile) }), a.uscito > 0 && t("{n} già usciti", { n: n(a.uscito) })].filter(Boolean).join(" · ")}
                </p>
              </div>
              {a.aMatricola ? <span className="text-xs text-orange-800 dark:text-orange-300">{t("Ha le matricole: registra l'uscita dal Magazzino.")}</span> : (
                <span className="flex items-center gap-1.5">
                  <Input className="h-8 w-24 text-right text-sm tabular-nums" inputMode="decimal" placeholder="0" aria-invalid={errori.has(a.id)}
                    aria-label={t("Quantità di {nome}", { nome: a.nome })} value={quantita[a.id] ?? a.proposta} onChange={(e) => onQuantita(a.id, e.target.value)} />
                  <span className="w-12 truncate text-xs text-muted-foreground">{a.unita}</span>
                </span>
              )}
              {errori.has(a.id) && <p role="alert" className="basis-full text-xs text-destructive">
                {errori.get(a.id) === "disponibile" ? t("Disponibili {quantita}.", { quantita: `${n(a.disponibile)} ${a.unita}` })
                  : errori.get(a.id) === "intero" ? t("Questo articolo si conta a pezzi interi.") : t("Inserisci una quantità maggiore di zero.")}
              </p>}
            </li>
          ))}
        </ul>
      )}
      {scelta === "niente" && (
        <p className="rounded-lg border border-orange-200 bg-orange-50 px-3 py-2 text-xs text-orange-800 dark:border-orange-900 dark:bg-orange-950/40 dark:text-orange-200">
          {t("Questa bolla non scarica il magazzino: la giacenza resta com'è. Se la merce parte dal tuo magazzino, registra anche l'uscita.")}
        </p>
      )}
    </fieldset>
  );
}
