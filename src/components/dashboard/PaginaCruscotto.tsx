/** Una delle quattro pagine del Cruscotto: i blocchi salvati della sua scheda, con i dati che il suo motore ha già letto. */
import { useSearchParams } from "react-router-dom";
import { AreeInUso } from "@/components/dashboard/AreeInUso";
import { presente, type AreaPronta } from "@/components/dashboard/areaPronta";
import { Blocchi } from "@/components/dashboard/Blocchi";
import { Modifica } from "@/components/dashboard/Modifica";
import { FiltriCruscotto } from "@/components/dashboard/PostoFiltri";
import { useIsMobile } from "@/hooks/use-mobile";
import { useBlocchiSalvati, useSalvaScheda } from "@/hooks/useBlocchiSalvati";
import { usePermissions } from "@/hooks/usePermissions";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { IdScheda } from "@/lib/cruscotto/pannelli";
import { SCHEDE } from "@/lib/cruscotto/schede";
import { TINTA_SCHEDA } from "@/lib/cruscotto/tinte";

function ModificaScheda({ scheda, area, chiudi }: { scheda: IdScheda; area: AreaPronta; chiudi: () => void }) {
  const t = useT();
  const blocchi = useBlocchiSalvati(scheda);
  const { salva, ripristina, riga } = useSalvaScheda(scheda);
  const { isAdmin } = usePermissions();
  return (
    <Modifica
      nome={t(SCHEDE.find((s) => s.id === scheda)!.label)} blocchi={blocchi} ambito={isAdmin && riga?.azienda && !riga.personale ? "company" : "personal"}
      tinta={TINTA_SCHEDA[scheda]} proprie={{ [scheda]: area }}
      salva={({ blocchi: nuovi, ambito }) => salva.mutateAsync({ blocchi: nuovi, ambito })}
      ripristina={riga?.personale || (isAdmin && riga?.azienda) ? (ambito) => ripristina.mutateAsync(ambito) : undefined}
      chiudi={chiudi}
    />
  );
}

export function PaginaCruscotto({ scheda, area }: { scheda: IdScheda; area: AreaPronta }) {
  const blocchi = useBlocchiSalvati(scheda);
  const telefono = useIsMobile();
  const { solaLettura } = usePermissions();
  const [indirizzo, setIndirizzo] = useSearchParams();
  if (area.sostituto !== undefined) return <>{area.sostituto}</>;
  if (indirizzo.get("modifica") === "1" && !telefono && !solaLettura) {
    return <ModificaScheda scheda={scheda} area={area} chiudi={() => setIndirizzo((x) => { x.delete("modifica"); return x; }, { replace: true })} />;
  }
  return (
    <div className="space-y-3">
      {presente(area.filtri) && <FiltriCruscotto>{area.filtri}</FiltriCruscotto>}
      {area.sopra}
      <AreeInUso blocchi={blocchi} proprie={{ [scheda]: area }}>
        {(aree) => <Blocchi blocchi={blocchi} aree={aree} tinta={TINTA_SCHEDA[scheda]} />}
      </AreeInUso>
    </div>
  );
}
