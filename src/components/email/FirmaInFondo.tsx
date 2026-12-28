import { Link } from "react-router-dom";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { AnteprimaFirma } from "./AnteprimaFirma";
import { anteprimaFirma, type FirmaCasella } from "@/lib/email/firma";

/** Cosa finirà in fondo all'email: si vede prima di inviare, si toglie per questa volta o si corregge nel profilo. */
export function FirmaInFondo({ firma, attiva, onAttiva, compatta = false, onVaiAlProfilo }: {
  firma: FirmaCasella | null | undefined; attiva: boolean; onAttiva: (attiva: boolean) => void;
  compatta?: boolean; onVaiAlProfilo?: () => void;
}) {
  const t = useT();
  const anteprima = anteprimaFirma(firma);
  const base = window.location.pathname.startsWith("/admin") ? "/admin" : "/azienda";
  return (
    <div className="min-w-0 text-xs text-muted-foreground" aria-label={t("Firma email")} role="group">
      {anteprima && attiva && (
        <AnteprimaFirma html={anteprima.html} className={compatta ? "max-h-14" : "max-h-40"} />
      )}
      <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
        {!anteprima && <span>{t("Nessuna firma")}</span>}
        <Link to={`${base}/impostazioni/mio-profilo?tab=email`} onClick={onVaiAlProfilo} className="text-blue-700 hover:underline">
          {anteprima ? t("Modifica firma") : t("Scrivi la firma")}
        </Link>
        {anteprima && <button type="button" className="hover:underline" onClick={() => onAttiva(!attiva)}>{attiva ? t("Togli firma") : t("Aggiungi firma")}</button>}
      </div>
    </div>
  );
}
