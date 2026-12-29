import { Link } from "react-router-dom";
import { Building2, FileSignature } from "lucide-react";
import { Attesa, DatoNonLetto, Pannello } from "@/components/dashboard/PezziCruscotti";
import { useCruscottoGenerali } from "@/hooks/useCruscottoGenerali";
import { formatCurrencyCompact } from "@/lib/formatters";
import { cn } from "@/lib/utils";
import type { RigaAppalto, RigaOperazione, CruscottoGenerali } from "@/lib/orders/generali/cruscottoGenerali";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/**
 * Le commesse generali nel cruscotto: il portafoglio dei contratti (appalti) e
 * le operazioni immobiliari (sviluppo, compravendita), solo quelle in corso.
 * Compare solo alle aziende che le hanno accese. Ogni riga apre la sua generale.
 * Dal 23/12/2026 i totali sono l'ultima riga della tabella: prima stavano anche in
 * sei riquadri sopra, e con una generale sola gli stessi numeri si leggevano due volte.
 * I numeri sono quelli della pagina della generale (vedi cruscottoGenerali.ts).
 */
export function CommesseGeneraliCruscotto() {
  const t = useT();
  const { data, isLoading, error, attiva, refetch } = useCruscottoGenerali();
  if (!attiva) return null;
  if (isLoading) return <Pannello icona={FileSignature} titolo={t("Commesse generali")}><Attesa righe={3} /></Pannello>;
  // Una rilettura fallita può lasciare in cache i numeri precedenti.
  const senzaRighe = !data || (data.appalti.length === 0 && data.operazioni.length === 0);
  if (error || (senzaRighe && data && data.nonLette > 0)) {
    return <Pannello icona={FileSignature} titolo={t("Commesse generali")}><DatoNonLetto testo={t("Le commesse generali non sono state lette.")} onRiprova={() => void refetch()} /></Pannello>;
  }
  if (senzaRighe) return null;
  return (
    <div className="space-y-3">
      {data.appalti.length > 0 && <PortafoglioContratti dati={data} />}
      {data.operazioni.length > 0 && <OperazioniImmobiliari dati={data} />}
      {data.nonLette > 0 && (
        <p className="text-xs text-muted-foreground">
          {data.nonLette === 1
            ? t("Una commessa generale non si è potuta leggere: i suoi numeri mancano dai totali.")
            : t("{nonLette} commesse generali non si sono potute leggere: i suoi numeri mancano dai totali.", { nonLette: data.nonLette })}
        </p>
      )}
    </div>
  );
}

/** Euro in breve; «—» quando il numero non c'è o non è visibile. */
const eur = (v: number | null) => (v === null ? "—" : formatCurrencyCompact(v));

const notaPiano = (tr: ReturnType<typeof useT>, conPiano: number, totale: number) =>
  conPiano === totale ? undefined : tr("{conPiano} su {totale} con il piano", { conPiano, totale });

function PortafoglioContratti({ dati }: { dati: CruscottoGenerali }) {
  const tr = useT();
  const t = dati.totaleAppalti;
  return (
    <Pannello
      icona={FileSignature}
      titolo={tr("Portafoglio contratti")}
      nota={t.appalti === 1 ? tr("{n} appalto in corso", { n: t.appalti }) : tr("{n} appalti in corso", { n: t.appalti })}
    >
      <Elenco
        righe={dati.appalti}
        margini={dati.permessi.margini}
        colonne={["Valore", "Eseguito", "Da eseguire", "Fatturato", "Da incassare"]}
        valori={(a: RigaAppalto) => [eur(a.valore), `${eur(a.eseguito)} · ${Math.round(a.avanzamento)}%`, eur(a.daEseguire), eur(a.fatturato), eur(a.daIncassare)]}
        sotto={(a: RigaAppalto) => a.cliente}
        totali={[eur(t.valore), eur(t.eseguito), eur(t.daEseguire), eur(t.fatturato), eur(t.daIncassare)]}
        margineTotale={t.margineAFinire}
        notaMargine={notaPiano(tr, t.conPiano, t.appalti)}
      />
    </Pannello>
  );
}

function OperazioniImmobiliari({ dati }: { dati: CruscottoGenerali }) {
  const tr = useT();
  const t = dati.totaleOperazioni;
  return (
    <Pannello icona={Building2} titolo={tr("Operazioni immobiliari")} nota={tr("{n} in corso", { n: t.operazioni })}>
      <Elenco
        righe={dati.operazioni}
        margini={dati.permessi.margini}
        colonne={["Unità vendute", "Venduto", "Incassato", ...(dati.permessi.margini ? ["Capitale impegnato"] : [])]}
        valori={(o: RigaOperazione) => [
          tr("{vendute} su {unita}", { vendute: o.vendute, unita: o.unita }), eur(o.venduto), eur(o.incassato),
          ...(dati.permessi.margini ? [eur(o.capitaleImpegnato)] : []),
        ]}
        sotto={(o: RigaOperazione) => (o.modello === "sviluppo" ? tr("Sviluppo immobiliare") : tr("Compra, ristruttura, vendi"))}
        totali={[
          tr("{vendute} su {unita}", { vendute: t.vendute, unita: t.unita }), eur(t.venduto), eur(t.incassato),
          ...(dati.permessi.margini ? [eur(t.capitaleImpegnato)] : []),
        ]}
        margineTotale={t.margineAFinire}
        notaMargine={notaPiano(tr, t.conPiano, t.operazioni)}
      />
    </Pannello>
  );
}

interface RigaBase { id: string; codice: string | null; nome: string; margineAFinire: number | null; piano: boolean }

const ROSSO = "text-red-700 dark:text-red-400";

/** Una riga per generale, che la apre; il totale in fondo, solo quando somma più di una riga. */
function Elenco<T extends RigaBase>({ righe, colonne, valori, sotto, margini, totali, margineTotale, notaMargine }: {
  righe: T[];
  colonne: string[];
  valori: (r: T) => string[];
  sotto: (r: T) => string | null;
  margini: boolean;
  totali: string[];
  margineTotale: number | null;
  notaMargine?: string;
}) {
  const t = useT();
  return (
    <div className="overflow-x-auto">
      <table className="w-full whitespace-nowrap text-sm">
        <thead>
          <tr className="border-b text-left text-xs text-muted-foreground">
            <th className="py-1.5 pr-2 font-semibold">{t("Commessa generale")}</th>
            {colonne.map((c) => <th key={c} className="px-2 py-1.5 text-right font-semibold">{t(c)}</th>)}
            {margini && <th className="px-2 py-1.5 text-right font-semibold">{t("Margine a finire")}</th>}
          </tr>
        </thead>
        <tbody className="divide-y divide-border/60">
          {righe.map((r) => (
            <tr key={r.id} className="hover:bg-muted/50">
              <td className="py-2 pr-2">
                <Link to={`/azienda/ordini/${r.id}`} className="block min-w-0 max-w-[26rem] rounded hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">
                  <span className="block truncate font-semibold text-foreground" title={r.nome}>{r.codice ? `${r.codice} · ` : ""}{r.nome}</span>
                  {sotto(r) && <span className="block truncate text-xs text-muted-foreground">{sotto(r)}</span>}
                </Link>
              </td>
              {valori(r).map((v, i) => <td key={colonne[i]} className="px-2 py-2 text-right tabular-nums">{v}</td>)}
              {margini && (
                <td className={cn("px-2 py-2 text-right tabular-nums", !r.piano && "text-xs text-muted-foreground", r.margineAFinire !== null && r.margineAFinire < 0 && ROSSO)}>
                  {r.piano ? eur(r.margineAFinire) : t("senza piano")}
                </td>
              )}
            </tr>
          ))}
        </tbody>
        {righe.length > 1 && (
          <tfoot>
            <tr className="border-t font-bold text-foreground">
              <td className="py-2 pr-2">{t("Totale")}</td>
              {totali.map((v, i) => <td key={colonne[i]} className="px-2 py-2 text-right tabular-nums">{v}</td>)}
              {margini && (
                <td className={cn("px-2 py-2 text-right tabular-nums", margineTotale !== null && margineTotale < 0 && ROSSO)}>
                  {eur(margineTotale)}
                  {notaMargine && <span className="block text-xs font-normal text-muted-foreground">{notaMargine}</span>}
                </td>
              )}
            </tr>
          </tfoot>
        )}
      </table>
    </div>
  );
}
