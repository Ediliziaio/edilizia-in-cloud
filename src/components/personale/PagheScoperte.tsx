import { useState } from "react";
import { CostoAltrove } from "./CostoAltrove";
import { useDoveCosto, usePagheAltrove, usePagheScoperte } from "@/hooks/usePagheScoperte";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const periodo = (anno: number, mese: number) => `${String(mese).padStart(2, "0")}/${anno}`;

export function PagheScoperte({ companyId, anno }: { companyId: string; anno: number }) {
  const t = useT();
  const dati = usePagheScoperte(companyId, anno).data;
  const altrove = usePagheAltrove(companyId, anno);
  const nome = useDoveCosto();
  // Nessun mese già scelto: segnarne uno per sbaglio cambia i costi dell'anno.
  const [scelti, setScelti] = useState<number[]>([]);
  if (!dati || (!dati.scoperti.length && !dati.altrove.length)) return null;
  const mesi = dati.scoperti.map((s) => s.mese);
  const daSegnare = scelti.filter((m) => mesi.includes(m));
  return (
    <div className="space-y-2 rounded-lg border px-3 py-2 text-sm">
      {mesi.length > 0 && (
        <>
          <p>{t("Cedolini senza prima nota paghe: l'esercizio non si chiude finché mancano. Registrali da Gestione del Personale → Cedolini, oppure segna i mesi il cui costo è già scritto altrove.")}</p>
          <div className="flex flex-wrap items-center gap-1.5">
            {mesi.map((m) => {
              const scelto = daSegnare.includes(m);
              return (
                <button key={m} type="button" aria-pressed={scelto} disabled={!dati.puoScrivere}
                  onClick={() => setScelti(scelto ? daSegnare.filter((x) => x !== m) : [...daSegnare, m])}
                  className={`rounded-md border px-2 py-0.5 text-xs tabular-nums ${scelto ? "border-primary bg-primary/10" : "text-muted-foreground"}`}>
                  {periodo(anno, m)}
                </button>
              );
            })}
            {dati.puoScrivere && (
              <CostoAltrove bottone={t("Salva")} disabled={altrove.isPending || !daSegnare.length}
                onSalva={(scelta, fatto) => altrove.mutate({ mesi: daSegnare, ...scelta }, { onSuccess: () => { fatto(); setScelti([]); } })} />
            )}
          </div>
        </>
      )}
      {dati.altrove.map((a) => (
        <p key={a.mese} className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{periodo(anno, a.mese)}</span>
          <span>{t("Costo registrato altrove: {motivo}", { motivo: a.motivo })} · {nome(a.dove)}</span>
          {dati.puoScrivere && (
            <button type="button" className="text-primary underline-offset-2 hover:underline" disabled={altrove.isPending}
              onClick={() => altrove.mutate({ mesi: [a.mese] })}>{t("Togli il segno")}</button>
          )}
        </p>
      ))}
    </div>
  );
}
