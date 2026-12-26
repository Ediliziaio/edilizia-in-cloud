/** Nella scheda del furgone: pedaggi e carburante degli ultimi tre mesi, presi dai file caricati. */
import { Link } from "react-router-dom";
import { usePedaggi } from "@/hooks/usePedaggi";
import { usePermissions } from "@/hooks/usePermissions";
import { intlCampo, useT } from "@/lib/campo/lingua/LinguaCampo";
import { formatCurrency } from "@/lib/formatters";
import { costoPerMese, ultimiTreMesi } from "@/lib/mezzi/consumi";
import { oggiIso } from "@/types/mezzi";

export function PedaggiCarburanteMezzo({ mezzoId }: { mezzoId: string }) {
  const t = useT();
  const perms = usePermissions();
  const vede = perms.isAdmin || (perms.canViewMezzi && perms.canViewOrders && perms.canViewCosts);
  const oggi = oggiIso(), mesi = ultimiTreMesi(oggi);
  const pedaggi = usePedaggi(`${mesi[0]}-01`, oggi, vede).data;
  const carburante = usePedaggi(`${mesi[0]}-01`, oggi, vede, "carburante").data;
  const righe = [
    { nome: t("Pedaggi"), link: "", valori: costoPerMese(pedaggi?.movimenti ?? [], mezzoId, mesi) },
    { nome: t("Carburante"), link: "&tipo=carburante", valori: costoPerMese(carburante?.movimenti ?? [], mezzoId, mesi) },
  ].filter((r) => r.valori.some((v) => v !== 0));
  if (!righe.length) return null;
  return (
    <div className="overflow-x-auto rounded-xl border bg-card">
      <table className="w-full text-sm">
        <caption className="px-3 py-1.5 text-left text-xs text-muted-foreground">{t("Dai file caricati. Sono già dentro le fatture: non si sommano.")}</caption>
        <thead className="border-y bg-muted/50 text-xs text-muted-foreground">
          <tr><th className="px-3 py-1 text-left font-medium">{t("Pedaggi e carburante")}</th>
            {mesi.map((m) => <th key={m} className="px-3 py-1 text-right font-medium first-letter:uppercase">{new Date(`${m}-15T12:00:00Z`).toLocaleDateString(intlCampo(), { month: "long" })}</th>)}</tr>
        </thead>
        <tbody className="divide-y">
          {righe.map((r) => (
            <tr key={r.nome}><th scope="row" className="px-3 py-1.5 text-left font-medium">{r.nome}</th>
              {r.valori.map((v, i) => <td key={mesi[i]} className="px-3 py-1.5 text-right tabular-nums">
                {v === 0 ? "—" : <Link className="hover:underline" to={`/azienda/mezzi/pedaggi?mese=${mesi[i]}${r.link}`}>{formatCurrency(v)}</Link>}</td>)}</tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
