/**
 * Coefficienti ISTAT di rivalutazione del TFR — UI super-admin.
 *
 * Il controllo di gestione rivaluta il fondo TFR di ogni azienda con questi
 * coefficienti (art. 2120 c.c.: 1,5% fisso + 75% dell'aumento dell'indice
 * FOI da dicembre a dicembre). Dicembre è il coefficiente dell'anno; finché
 * non esce, vale l'ultimo mese pubblicato, con la parte fissa per l'anno
 * intero (stima).
 *
 * Una riga per anno con i suoi mesi: si inserisce e si corregge dalla casella.
 */
import { useState } from "react";
import { CheckCircle2, Percent, Plus } from "lucide-react";
import { AccessDenied } from "@/components/admin/AccessDenied";
import { AdminHeroHeader } from "@/components/admin/AdminHeroHeader";
import { MeseTfr } from "@/components/admin/tfr/MeseTfr";
import { useCoefficientiTfr } from "@/components/admin/tfr/useCoefficientiTfr";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useSuperAdminPermissions } from "@/hooks/useSuperAdminPermissions";
import { anniTfr, coefficienteAnno, formattaPct, MESI, meseMancante, spiegaStima } from "@/lib/controlloGestione/coefficientiTfr";

const euro = new Intl.NumberFormat("it-IT", { style: "currency", currency: "EUR" });

export default function CoefficientiTfr() {
  const { permissions } = useSuperAdminPermissions();
  const { elenco, salva } = useCoefficientiTfr();
  const [oggi] = useState(() => new Date());
  const [aperto, setAperto] = useState<string | null>(null);
  const [dalPrimo, setDalPrimo] = useState<number>();

  if (!permissions.can_manage_companies) return <AccessDenied />;

  const anni = elenco.data ? anniTfr(elenco.data, oggi, dalPrimo) : [];
  // Un anno vecchio aperto con «Mostra il…» è facoltativo: non conta tra quelli da inserire.
  const primoInserito = Math.min(oggi.getFullYear(), ...(elenco.data ?? []).map((r) => r.anno));
  const mancanti = anni.filter((a) => a.anno >= primoInserito).flatMap(({ anno, righe }) => { const mese = meseMancante(anno, righe, oggi); return mese ? [{ anno, mese }] : []; });
  const corrente = anni.find((a) => a.anno === oggi.getFullYear());
  const primo = anni.at(-1)?.anno;
  const prossimo = mancanti[0];
  const nomeProssimo = prossimo && `${MESI[prossimo.mese - 1]}${prossimo.anno === oggi.getFullYear() ? "" : ` ${prossimo.anno}`}`;

  return (
    <div className="space-y-3">
      <AdminHeroHeader icon={Percent} title="Coefficienti TFR" compact
        numeri={corrente ? [
          { nome: `Coefficiente ${corrente.anno}`, valore: formattaPct(coefficienteAnno(corrente.righe).valore), spiega: "Quello che usano adesso i conti delle aziende" },
          { nome: "Mesi da inserire", valore: String(mancanti.length) },
        ] : []}
        actions={prossimo ? (
          <Button type="button" data-tfr-inserisci aria-label={`Inserisci ${nomeProssimo}`} className="h-9 bg-orange-700 text-white hover:bg-orange-800" onClick={() => setAperto(`${prossimo.anno}-${prossimo.mese}`)}>
            <Plus aria-hidden="true" className="mr-1.5 h-4 w-4" /><span className="max-sm:first-letter:uppercase"><span className="max-sm:hidden">Inserisci </span>{nomeProssimo}</span>
          </Button>
        ) : elenco.data ? (
          <Badge variant="outline" className="gap-1 border-emerald-300 bg-emerald-100 text-emerald-950"><CheckCircle2 aria-hidden="true" className="h-3.5 w-3.5" />Aggiornati</Badge>
        ) : undefined} />

      <p className="text-xs text-muted-foreground">
        Rivalutano il fondo TFR di tutte le aziende. L’ISTAT li pubblica verso il 15 del mese dopo: conta l’ultimo inserito, e con dicembre l’anno diventa definitivo.
      </p>

      {/* Se una rilettura fallisce i numeri già letti restano, ma si dice. */}
      {elenco.error && (
        <div role="alert" className="flex flex-wrap items-center gap-2 rounded-lg border p-3 text-sm text-destructive">
          <p>{elenco.data ? "Coefficienti non aggiornati: potrebbero essere vecchi." : "Impossibile caricare i coefficienti."}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void elenco.refetch()}>Riprova</Button>
        </div>
      )}
      {elenco.isLoading && (
        <div aria-busy="true" aria-label="Caricamento coefficienti" className="space-y-2">{[...Array(4)].map((_, i) => <Skeleton key={i} className="h-16 w-full" />)}</div>
      )}
      {elenco.data && (
        <div className="overflow-hidden rounded-lg border bg-card">
          <ul className="divide-y">
            {anni.map(({ anno, righe }) => {
              const usato = coefficienteAnno(righe);
              const manca = meseMancante(anno, righe, oggi);
              return (
                <li key={anno} aria-label={`Anno ${anno}`} className="grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-3 py-2 min-[1400px]:grid-cols-[90px_minmax(0,1fr)_150px]">
                  <div className="flex items-center gap-2 min-[1400px]:flex-col min-[1400px]:items-start min-[1400px]:gap-0.5">
                    <h2 className="text-base font-semibold leading-tight">{anno}</h2>
                    <Badge variant="outline" className={usato.stimato ? "border-amber-300 bg-amber-100 px-2 text-[11px] leading-4 text-amber-950 dark:bg-amber-950 dark:text-amber-100" : "border-emerald-300 bg-emerald-100 px-2 text-[11px] leading-4 text-emerald-950 dark:bg-emerald-950 dark:text-emerald-100"}>
                      {usato.stimato ? "Stimato" : "Definitivo"}
                    </Badge>
                  </div>
                  <div className="text-right leading-tight min-[1400px]:order-last">
                    <p className="text-base font-semibold tabular-nums">{formattaPct(usato.valore)}</p>
                    <p className="text-[11px] text-muted-foreground" title={`${euro.format(usato.valore * 100)} ogni 10.000 € di fondo, prima dell’imposta del 17%`}>
                      {usato.mese === null ? "solo la parte fissa" : spiegaStima(righe) ?? `${euro.format(usato.valore * 100)} su 10.000 €`}
                    </p>
                  </div>
                  <div className="col-span-2 flex flex-wrap gap-1 sm:grid sm:grid-cols-6 xl:grid-cols-12 min-[1400px]:col-span-1">
                    {MESI.map((_, i) => {
                      const mese = i + 1, chiave = `${anno}-${mese}`;
                      return <MeseTfr key={mese} anno={anno} mese={mese} righe={righe} salva={salva} oggi={oggi} manca={manca === mese}
                        aperto={aperto === chiave} onAperto={(si) => setAperto((ora) => si ? chiave : ora === chiave ? null : ora)} />;
                    })}
                  </div>
                </li>
              );
            })}
          </ul>
          {primo !== undefined && primo > 2000 && (
            <div className="border-t px-1 py-0.5">
              <Button type="button" variant="ghost" size="sm" className="h-8 text-xs text-blue-700 max-md:h-10 dark:text-blue-300" onClick={() => setDalPrimo(primo - 1)}>
                <Plus aria-hidden="true" className="mr-1 h-3.5 w-3.5" />Mostra il {primo - 1}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
