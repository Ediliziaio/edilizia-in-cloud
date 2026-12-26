/**
 * Le letture del QR di un attrezzo: chi l'ha visto, quando, e cosa ha fatto
 * (preso in carico, lasciato in cantiere, riportato in magazzino, contato in
 * inventario). È la risposta a «dov'è finito il demolitore?».
 */
import { Loader2, ScanLine } from "lucide-react";
import { useMezzoScansioni } from "@/hooks/useMezzi";
import { AZIONI_SCANSIONE, formatData, formatQuantita, giornoItaliano } from "@/types/mezzi";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const ORA = new Intl.DateTimeFormat(intlCampo(), { timeZone: "Europe/Rome", hour: "2-digit", minute: "2-digit" });

export function MezzoScansioniSection({ mezzoId, unita }: { mezzoId: string; unita?: string | null }) {
  const t = useT();
  const { data: righe = [], isLoading, error, refetch } = useMezzoScansioni(mezzoId);

  if (isLoading) return <div className="flex justify-center py-6"><Loader2 className="h-5 w-5 animate-spin text-muted-foreground" /></div>;
  if (error) {
    return (
      <div className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-800">
        {t("Non riesco a caricare le letture del QR.")}{" "}
        <button type="button" className="font-semibold underline" onClick={() => refetch()}>{t("Riprova")}</button>
      </div>
    );
  }
  if (!righe.length) {
    return (
      <p className="rounded-xl border border-dashed px-3 py-6 text-center text-sm text-muted-foreground">
        {t("Nessuna lettura del QR ancora. Stampa l'etichetta e attaccala: ogni volta che qualcuno la inquadra, qui si vede chi e dove.")}
      </p>
    );
  }
  // Chi inquadra dieci volte lo stesso attrezzo in un giorno è una notizia sola: una riga, con quante volte.
  const gruppi: { riga: (typeof righe)[number]; volte: number }[] = [];
  for (const r of righe) {
    const u = gruppi[gruppi.length - 1]?.riga;
    if (u && u.azione === "vista" && r.azione === "vista" && u.chi === r.chi && u.cantiere === r.cantiere && !u.nota && !r.nota && giornoItaliano(u.created_at) === giornoItaliano(r.created_at)) gruppi[gruppi.length - 1].volte++;
    else gruppi.push({ riga: r, volte: 1 });
  }
  return (
    <ul className="divide-y rounded-xl border bg-card">
      {gruppi.map(({ riga: r, volte }) => (
        <li key={r.id} className="flex min-h-10 items-center gap-2.5 px-3 py-1.5 text-sm">
          <ScanLine className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden="true" />
          <div className="flex min-w-0 flex-1 flex-wrap items-baseline justify-between gap-x-3">
            <p className="min-w-0">
              <span className="font-medium">{AZIONI_SCANSIONE[r.azione] ? t(AZIONI_SCANSIONE[r.azione]) : r.azione}</span>
              {volte > 1 && <span className="text-muted-foreground"> {t("{n} volte", { n: volte })}</span>}
              {r.quantita != null && <> · {formatQuantita(r.quantita, unita)}</>}
              {r.cantiere && <span className="text-muted-foreground"> · {r.cantiere}</span>}
            </p>
            <p className="text-xs tabular-nums text-muted-foreground">
              {r.chi ?? t("Qualcuno dell'azienda")} · {formatData(giornoItaliano(r.created_at))} {t("alle")} {ORA.format(new Date(r.created_at))}
            </p>
            {r.nota && <p className="w-full text-xs text-muted-foreground">{r.nota}</p>}
          </div>
        </li>
      ))}
    </ul>
  );
}
