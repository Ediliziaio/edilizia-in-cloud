// src/components/orders/generali/unita/TabelloneUnita.tsx
// Il tabellone disponibilità: una casella per unità, colorata per stato, come la facciata
// (per edificio, piani dall'alto in basso). Una casella si tocca per aprire l'unità.
//
// 07/12/2026: senza edifici né piani le unità si raggruppano per tipo — prima le unità
// abitative e commerciali, poi box e posti auto, posti moto, cantine — con quante sono e
// quanto valgono a listino. Prima erano in ordine di creazione e i posti auto venivano per primi.
import { inAffitto, nomeStatoUnita } from "@/lib/orders/generali/affitti";
import { prezzoConVarianti, prezzoCorrente, raggruppaPerTipo, raggruppaTabellone, type UnitaGenerale } from "@/lib/orders/generali/unita";
import { formattaNumero, pagamentiUnita } from "@/lib/orders/generali/unitaConti";
import { euro, euroBreve, stileUnita } from "@/components/orders/generali/unita/aspetto";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

interface Props {
  unita: UnitaGenerale[];
  vedeImporti: boolean;
  onApri: (orderId: string) => void;
  /** Da telefono: caselle in griglia da tre, etichetta del piano sopra e non a lato. */
  telefono: boolean;
}

export function TabelloneUnita({ unita, vedeImporti, onApri, telefono }: Props) {
  const t = useT();
  const edifici = raggruppaTabellone(unita);
  const conEdifici = edifici.some((e) => e.edificio !== null);
  const conPiani = edifici.some((e) => e.piani.length > 1 || e.piani[0]?.piano !== null);
  const griglia = cn(telefono ? "grid grid-cols-3 gap-1.5" : "grid min-w-0 flex-1 gap-2");
  // Quante card stanno sul piano più pieno: la riga si riempie fino al bordo, fra due e cinque colonne; oltre, si va a capo.
  const perRiga = Math.min(5, Math.max(2, ...edifici.flatMap((e) => e.piani.map((p) => p.unita.length))));
  const colonne = telefono ? undefined : { gridTemplateColumns: `repeat(auto-fill, minmax(max(11.5rem, calc((100% - ${(perRiga - 1) * 0.5}rem) / ${perRiga})), 1fr))` };

  // Niente edifici né piani: la facciata non dice niente, si raggruppa per tipo.
  if (!conEdifici && !conPiani) {
    const gruppi = raggruppaPerTipo(edifici.flatMap((e) => e.piani.flatMap((p) => p.unita)));
    return (
      <div className="space-y-4">
        {gruppi.map((g) => {
          const listino = g.unita.reduce((s, u) => s + (inAffitto(u) ? 0 : prezzoCorrente(u) ?? 0), 0);
          return (
            <section key={g.categoria} aria-label={t(g.nome)} className="space-y-2">
              {gruppi.length > 1 && (
                <h3 className="flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
                  {t(g.nome)}
                  <span className="text-xs font-normal text-muted-foreground tabular-nums">
                    {g.unita.length}{vedeImporti && listino > 0 ? ` · ${euro(listino)}` : ""}
                  </span>
                </h3>
              )}
              <ul className={griglia} style={colonne}>
                {g.unita.map((u) => (
                  <li key={u.orderId}><Casella u={u} vedeImporti={vedeImporti} telefono={telefono} onApri={onApri} /></li>
                ))}
              </ul>
            </section>
          );
        })}
      </div>
    );
  }

  return (
    <div className="space-y-4">
      {edifici.map((e) => {
        // Un solo piano non indicato: niente etichetta del piano, solo le caselle.
        const pianiEdificio = e.piani.length > 1 || e.piani[0]?.piano !== null;
        return (
          <section key={e.edificio ?? "-"} aria-label={e.edificio ? t("Edificio {nome}", { nome: e.edificio }) : t("Unità")} className="space-y-2">
            {conEdifici && <h3 className="text-sm font-semibold" dir="auto">{e.edificio ?? t("Senza edificio")}</h3>}
            <div className={cn(telefono ? "space-y-2" : "space-y-1.5")}>
              {e.piani.map((p) => (
                <div key={p.piano ?? "-"} className={cn(!telefono && "flex items-start gap-3")}>
                  {pianiEdificio && (
                    <p className={cn("text-[11px] text-muted-foreground", telefono ? "mb-1" : "w-16 shrink-0 self-center text-right font-semibold")}>{p.etichetta}</p>
                  )}
                  <ul className={griglia} style={colonne}>
                    {p.unita.map((u) => (
                      <li key={u.orderId}>
                        <Casella u={u} vedeImporti={vedeImporti} telefono={telefono} onApri={onApri} />
                      </li>
                    ))}
                  </ul>
                </div>
              ))}
            </div>
          </section>
        );
      })}
    </div>
  );
}

/**
 * Una card per unità (25/12/2026): la fascia in alto ha il colore pieno dello stato, sotto tipo e m²,
 * prezzo e acquirente; se è venduta, quanto è già entrato. Da telefono restano sigla e prezzo.
 */
function Casella({ u, vedeImporti, telefono, onApri }: { u: UnitaGenerale; vedeImporti: boolean; telefono: boolean; onApri: (id: string) => void }) {
  const t = useT();
  const affittata = inAffitto(u);
  const prezzo = vedeImporti && !affittata ? prezzoCorrente(u) : null;
  const tipoNelNome = !!u.tipologia && u.sigla.toLowerCase().includes(u.tipologia.toLowerCase());
  const dettagli = [tipoNelNome ? null : u.tipologia, u.mq !== null ? `${formattaNumero(u.mq)} m²` : null].filter(Boolean).join(" · ");
  const canone = affittata && vedeImporti && u.affitto?.canone != null ? t("{importo} al mese", { importo: euro(u.affitto.canone) }) : null;
  const persona = affittata ? u.affitto?.inquilino : u.stato !== "libera" ? u.acquirente : null;
  const pagato = prezzo && u.stato !== "libera" ? pagamentiUnita(u).incassato : null;
  const totale = prezzoConVarianti(u) || prezzo;
  const stile = stileUnita(u);
  return (
    <button
      type="button"
      onClick={() => onApri(u.orderId)}
      aria-label={`${u.sigla}, ${t(nomeStatoUnita(u))}${u.acquirente ? `, ${u.acquirente}` : ""}`}
      className={cn(
        "tap-compact flex h-full w-full flex-col overflow-hidden rounded-lg border text-left shadow-sm transition hover:shadow-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        stile.casella,
      )}
    >
      <span className={cn("flex w-full items-center gap-2 px-2.5 py-1", stile.testa)}>
        <span className="min-w-0 flex-1 truncate text-sm font-bold leading-tight">{u.sigla}</span>
        {!telefono && <span className="shrink-0 text-[11px] font-semibold leading-tight">{t(nomeStatoUnita(u))}</span>}
      </span>
      {telefono ? (
        <span className="min-h-[1.5rem] w-full truncate px-2 py-1 text-[11px] tabular-nums">{affittata ? canone ?? persona ?? "" : euroBreve(prezzo)}</span>
      ) : (
        <span className="flex min-h-[4.25rem] w-full flex-1 flex-col gap-0.5 px-2.5 py-1.5">
          {dettagli && <span className="truncate text-[11px] leading-tight opacity-80">{dettagli}</span>}
          {(canone !== null || prezzo !== null) && <strong className="truncate text-[15px] font-bold leading-tight tabular-nums">{canone ?? euro(prezzo)}</strong>}
          {persona && <span className="truncate text-[11px] font-medium leading-tight" dir="auto">{persona}</span>}
          {pagato !== null && !!totale && (
            <span className="mt-auto block w-full pt-1">
              <span className="block h-1.5 w-full overflow-hidden rounded-full bg-black/10 dark:bg-white/15" aria-hidden="true">
                <span className={cn("block h-full rounded-full", stile.punto)} style={{ width: `${Math.max(0, Math.min(100, (pagato / totale) * 100))}%` }} />
              </span>
              <span className="mt-0.5 block truncate text-[11px] leading-tight tabular-nums opacity-80">{t("incassato {importo}", { importo: euro(pagato) })}</span>
            </span>
          )}
        </span>
      )}
    </button>
  );
}
