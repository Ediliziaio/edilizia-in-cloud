import type { ReactNode } from "react";
import { useSearchParams } from "react-router-dom";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { RiepilogoGenerale } from "@/lib/orders/commesseGenerali";
import { CassaScadenze } from "./CassaScadenze";

/** La cassa registrata e le scadenze non dipendono dall'esistenza di una versione del piano. */
export function AccessoCassa({ r, children, indicatori, abilitato = true, telefono = false }: {
  r: RiepilogoGenerale; children: ReactNode; indicatori?: ReactNode; abilitato?: boolean; telefono?: boolean;
}) {
  const t = useT();
  const [params, setParams] = useSearchParams();
  if (!abilitato || !r.permessi.margini || !r.permessi.importi || !r.permessi.costi) return <>{children}</>;
  const cassa = params.get("vista-piano") === "cassa";
  const cambia = (campi: Record<string, string>) => {
    const p = new URLSearchParams(params);
    for (const [k, v] of Object.entries(campi)) p.set(k, v);
    setParams(p);
  };
  return <div className="min-w-0 space-y-3">
    <Button size="sm" variant="outline" onClick={() => cambia({ "vista-piano": cassa ? "voci" : "cassa" })}>
      {cassa ? t("Torna al piano economico") : t("Apri cassa e scadenze")}
    </Button>
    {cassa ? <div className="min-w-0 overflow-x-auto">
      {indicatori}
      <CassaScadenze
        key={[r.generale.id, params.get("cassa-base"), params.get("cassa-periodo")].join(":")}
        riepilogo={r}
        onInvestitori={telefono ? undefined : () => cambia({ scheda: "investitori", "vista-investitori": "fonti" })}
        onPagamenti={() => cambia({ scheda: "cantiere", "vista-cantiere": "pagamenti" })}
        onPriorita={() => cambia({ scheda: "cantiere", "vista-cantiere": "da-seguire", priorita: "cassa", "priorita-pagina": "1" })}
        baseIniziale={params.get("cassa-base") === "attesi" ? "attesi" : "registrati"}
        periodoIniziale={params.get("cassa-periodo") === "futuro" ? "futuro" : "tutto"}
      />
    </div> : children}
  </div>;
}
