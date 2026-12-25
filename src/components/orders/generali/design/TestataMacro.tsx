// src/components/orders/generali/design/TestataMacro.tsx
// La testata da computer delle commesse generali con una pagina propria (condominio, manutenzioni):
// uguale a quella di appalto e sviluppo, così si riconoscono tutte allo stesso modo.
import type { ReactNode } from "react";
import { Link } from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import { Badge } from "@/components/ui/badge";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import "./commessa-generale.css";

export function TestataMacro({ tipo, codice, dettagli, nome, azioni }: {
  tipo: string; codice?: string | null; dettagli?: ReactNode; nome: string; azioni?: ReactNode;
}) {
  const t = useT();
  return (
    <header className="generale-page-heading commessa-page-heading">
      <Link to="/azienda/ordini" className="generale-back-link inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground">
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" /> {t("Commesse")}
      </Link>
      <div className="generale-title-row">
        <div className="generale-title-copy">
          <div className="flex flex-wrap items-center gap-2">
            <Badge variant="outline" className="generale-type-badge font-normal">{t("Commessa generale · {tipo}", { tipo })}</Badge>
            {codice && <span className="text-xs text-muted-foreground">{codice}</span>}
            {dettagli && <span className="generale-title-meta">{dettagli}</span>}
          </div>
          <h1 className="generale-page-title" dir="auto">{nome}</h1>
        </div>
        {azioni && <div className="generale-page-actions commessa-page-actions">{azioni}</div>}
      </div>
    </header>
  );
}
