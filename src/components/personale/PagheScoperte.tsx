import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { usePagheAltrove, usePagheScoperte } from "@/hooks/usePagheScoperte";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const periodo = (anno: number, mese: number) => `${String(mese).padStart(2, "0")}/${anno}`;

export function PagheScoperte({ companyId, anno }: { companyId: string; anno: number }) {
  const t = useT();
  const dati = usePagheScoperte(companyId, anno).data;
  const altrove = usePagheAltrove(companyId, anno);
  const [scelti, setScelti] = useState<number[] | null>(null);
  const [motivo, setMotivo] = useState("");
  if (!dati || (!dati.scoperti.length && !dati.altrove.length)) return null;
  const mesi = dati.scoperti.map((s) => s.mese);
  const daSegnare = (scelti ?? mesi).filter((m) => mesi.includes(m));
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
              <form className="ml-auto flex items-center gap-2" onSubmit={(e) => {
                e.preventDefault();
                altrove.mutate({ mesi: daSegnare, motivo: motivo.trim() }, { onSuccess: () => { setMotivo(""); setScelti(null); } });
              }}>
                <Input value={motivo} onChange={(e) => setMotivo(e.target.value)} maxLength={500} className="h-8 w-64"
                  aria-label={t("Dove è registrato il costo del personale")} placeholder={t("Es. registrato dal commercialista")} />
                <Button type="submit" size="sm" variant="outline" disabled={altrove.isPending || !daSegnare.length || motivo.trim().length < 5}>
                  {t("Segna {n} mesi", { n: daSegnare.length })}
                </Button>
              </form>
            )}
          </div>
        </>
      )}
      {dati.altrove.map((a) => (
        <p key={a.mese} className="flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
          <span className="tabular-nums">{periodo(anno, a.mese)}</span>
          <span>{t("Costo registrato altrove: {motivo}", { motivo: a.motivo })}</span>
          {dati.puoScrivere && (
            <button type="button" className="text-primary underline-offset-2 hover:underline" disabled={altrove.isPending}
              onClick={() => altrove.mutate({ mesi: [a.mese] })}>{t("Togli il segno")}</button>
          )}
        </p>
      ))}
    </div>
  );
}
