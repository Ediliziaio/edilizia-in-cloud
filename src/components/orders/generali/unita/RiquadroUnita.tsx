import { Link, useSearchParams } from "react-router-dom";
import { ArrowRight, Building2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { PropsScheda } from "@/components/orders/generali/tipiScheda";
import { STILE_AFFITTO, STILE_STATO, euro } from "@/components/orders/generali/unita/aspetto";
import { useIsMobile } from "@/hooks/use-mobile";
import { useUnitaGenerale } from "@/hooks/useGeneraleUnita";
import { NOMI_STATO, STATI_VENDITA, type StatoVendita } from "@/lib/orders/generali/unita";
import { riepilogoVendite } from "@/lib/orders/generali/unitaConti";
import { cn } from "@/lib/utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

export function RiquadroUnita({ riepilogo }: PropsScheda) {
  const t = useT();
  const [parametri] = useSearchParams();
  const telefono = useIsMobile();
  const { data } = useUnitaGenerale(riepilogo.generale.id);
  const vendite = data ? riepilogoVendite(data) : null;
  const quante = vendite?.unita ?? riepilogo.figlie.filter(f => !f.divisa).length;
  if (!quante) return null;

  const destinazione = (stato?: StatoVendita | "affitto") => {
    const p = new URLSearchParams(parametri);
    p.set("scheda", "unita");
    if (telefono) p.delete("vista-unita");
    else p.set("vista-unita", "tabella");
    if (stato) p.set("stato-vendita", stato);
    else p.delete("stato-vendita");
    return { search: p.toString() };
  };

  const conStato = vendite ? STATI_VENDITA.filter(s => vendite.conteggi[s] > 0) : [];
  const riquadri = vendite ? [
    ...conStato.map(s => ({ id: s as StatoVendita | "affitto", nome: t(NOMI_STATO[s].tante), n: vendite.conteggi[s], stile: STILE_STATO[s], nota: null as string | null })),
    ...(vendite.affittate > 0 ? [{ id: "affitto" as const, nome: t("In affitto"), n: vendite.affittate, stile: STILE_AFFITTO, nota: vendite.canoni ? t("{importo} al mese", { importo: euro(vendite.canoni) }) : null }] : []),
  ] : [];

  return (
    <section aria-labelledby="riquadro-unita-titolo" className="generale-panel generale-tinta generale-tinta--verde">
      <header className="generale-tinta-testa">
        <h2 id="riquadro-unita-titolo" className="flex items-center gap-2 text-sm font-semibold">
          <span className="generale-section-icon"><Building2 aria-hidden="true" /></span>
          {t("Unità e vendite")} <span className="generale-count">{quante}</span>
        </h2>
        <Button asChild variant="ghost" size="sm" className="ml-auto h-8 px-2 text-xs">
          <Link to={destinazione()}>{t("Apri le unità")} <ArrowRight className="size-3.5" aria-hidden="true" /></Link>
        </Button>
      </header>
      {vendite && <div className="space-y-2 px-3 py-2.5 sm:px-4">
        {/* La barra: quanta parte delle unità è in ogni stato, coi colori del tabellone. */}
        <div className="flex h-2.5 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
          {riquadri.map(r => <span key={r.id} className={r.stile.punto} style={{ flexGrow: r.n }} />)}
        </div>
        <ul aria-label={t("Stati di vendita")} className="grid grid-cols-2 gap-2">
          {riquadri.map(r => (
            <li key={r.id}>
              <Link to={destinazione(r.id)} aria-label={`${r.nome} ${r.n}`} className={cn("flex h-full flex-col rounded-lg border px-2.5 py-1.5 transition-colors", r.stile.casella)}>
                <span className="flex items-center gap-1.5 text-xs font-medium"><span className={cn("size-2 rounded-full", r.stile.punto)} aria-hidden="true" />{r.nome}</span>
                <strong className="text-xl font-bold leading-tight tabular-nums">{r.n}</strong>
                {r.nota && <span className="text-[11px] opacity-80">{r.nota}</span>}
              </Link>
            </li>
          ))}
        </ul>
        {vendite.conteggi.libera === quante && <p className="text-xs text-muted-foreground">{t("nessuna ancora venduta")}</p>}
      </div>}
    </section>
  );
}
