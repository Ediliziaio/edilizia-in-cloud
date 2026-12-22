// src/components/orders/generali/unita/TabelloneUnita.tsx
// Il tabellone disponibilità: una casella per unità, colorata per stato, come la facciata
// (per edificio, piani dall'alto in basso). Una casella si tocca per aprire l'unità.
//
// 07/12/2026: senza edifici né piani le unità si raggruppano per tipo — prima le unità
// abitative e commerciali, poi box e posti auto, posti moto, cantine — con quante sono e
// quanto valgono a listino. Prima erano in ordine di creazione e i posti auto venivano per primi.
import { inAffitto, nomeStatoUnita } from "@/lib/orders/generali/affitti";
import { prezzoCorrente, raggruppaPerTipo, raggruppaTabellone, type UnitaGenerale } from "@/lib/orders/generali/unita";
import { formattaNumero } from "@/lib/orders/generali/unitaConti";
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
  const griglia = cn(telefono ? "grid grid-cols-3 gap-1.5" : "flex flex-1 flex-wrap gap-1.5");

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
              <ul className={griglia}>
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
                    <p className={cn("text-[11px] text-muted-foreground", telefono ? "mb-1" : "w-24 shrink-0 pt-2 text-right")}>{p.etichetta}</p>
                  )}
                  <ul className={griglia}>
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
 * Una casella uguale per tutte (07/12/2026): sigla, poi lo stato sempre nello stesso punto,
 * poi tipo e m² se aggiungono qualcosa, in fondo prezzo o acquirente. Prima lo stato si leggeva
 * solo dove mancava la tipologia, e «Posto auto 1 / Posto auto» ripeteva il nome.
 */
function Casella({ u, vedeImporti, telefono, onApri }: { u: UnitaGenerale; vedeImporti: boolean; telefono: boolean; onApri: (id: string) => void }) {
  const t = useT();
  const affittata = inAffitto(u);
  const prezzo = vedeImporti && !affittata ? prezzoCorrente(u) : null;
  const tipoNelNome = !!u.tipologia && u.sigla.toLowerCase().includes(u.tipologia.toLowerCase());
  const dettagli = [tipoNelNome ? null : u.tipologia, u.mq !== null ? `${formattaNumero(u.mq)} m²` : null].filter(Boolean).join(" · ");
  return (
    <button
      type="button"
      onClick={() => onApri(u.orderId)}
      aria-label={`${u.sigla}, ${t(nomeStatoUnita(u))}${u.acquirente ? `, ${u.acquirente}` : ""}`}
      className={cn(
        "tap-compact flex w-full flex-col items-start rounded-md border text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring",
        stileUnita(u).casella,
        telefono ? "min-h-[3rem] px-2 py-1.5" : "h-[4.25rem] w-40 px-2.5 py-1.5",
      )}
    >
      <span className="w-full truncate text-sm font-semibold leading-tight">{u.sigla}</span>
      {!telefono && (
        <span className="flex w-full items-center gap-1 truncate text-[11px] leading-tight">
          <span className={cn("size-1.5 shrink-0 rounded-full", stileUnita(u).punto)} aria-hidden="true" />
          <span className="font-medium">{t(nomeStatoUnita(u))}</span>
          {dettagli && <span className="truncate opacity-75">· {dettagli}</span>}
        </span>
      )}
      <span className="mt-auto w-full truncate text-[11px] leading-tight tabular-nums opacity-90">
        {affittata ? (vedeImporti && u.affitto?.canone != null ? t("{importo} al mese", { importo: euro(u.affitto.canone) }) : u.affitto?.inquilino ?? "") : telefono ? euroBreve(prezzo) : u.stato !== "libera" && u.acquirente ? u.acquirente : euroBreve(prezzo)}
      </span>
    </button>
  );
}
