/** Venditori, fasi e motivi di perdita: gli stessi blocchi nella pagina Commerciale e nel report del cliente. */
import { motiviPerdita, pct, tassi, type Fase, type Motivo, type Venditore } from "@/lib/agenzia/commerciale";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { cn } from "@/lib/utils";

const euro = (v: number | null) => (v === null || v === 0 ? "—" : formatCurrency(v));

export function TabellaVenditori({ righe, conAzienda = false }: { righe: Venditore[]; conAzienda?: boolean }) {
  const voci = righe.map((v) => {
    const t = tassi(v);
    return { v, celle: [
      ["Nuove", formatCount(v.nuove)], ["Appuntamenti", formatCount(v.appuntamenti), v.senza_esito > 0 ? `${formatCount(v.senza_esito)} senza esito` : ""], ["Vinte", formatCount(v.vinte)], ["Perse", formatCount(v.perse)],
      ["Chiusura", pct(t.chiusura)], ["Venduto", euro(v.venduto), t.medio ? `${formatCurrency(t.medio)} in media` : ""], ["Aperte", formatCount(v.aperte), v.ferme > 0 ? `${formatCount(v.ferme)} ferme` : ""], ["In trattativa", euro(v.in_trattativa)],
    ] as [string, string, string?][] };
  });
  const nome = (v: Venditore) => v.nome ?? (v.venditore_id ? "Persona non più presente" : "Senza venditore");
  return <>
    <ul className="divide-y lg:hidden print:hidden">{voci.map(({ v, celle }) => (
      <li key={`${v.company_id}-${v.venditore_id}`} className="p-3">
        <p className={cn("break-words text-sm font-semibold", !v.nome && "italic text-muted-foreground")}>{nome(v)}</p>
        {conAzienda && <p className="break-words text-xs text-muted-foreground">{v.azienda}</p>}
        <dl className="mt-2 grid grid-cols-3 gap-x-3 gap-y-2 text-sm sm:grid-cols-4">{celle.map(([t, n, s]) => <div key={t} className="min-w-0"><dt className="text-xs text-muted-foreground">{t}</dt><dd className="break-words font-medium tabular-nums">{n}{s && <span className="block text-xs font-normal text-muted-foreground">{s}</span>}</dd></div>)}</dl>
      </li>
    ))}</ul>
    <table className="hidden w-full text-sm lg:table print:table print:text-[11px]">
      <thead><tr className="border-b text-left text-xs text-muted-foreground"><th scope="col" className="p-3 font-medium print:p-1.5">Venditore</th>{(voci[0]?.celle ?? []).map(([t]) => <th scope="col" key={t} className="p-3 text-right font-medium print:p-1.5">{t}</th>)}</tr></thead>
      <tbody className="divide-y">{voci.map(({ v, celle }) => (
        <tr key={`${v.company_id}-${v.venditore_id}`} className="break-inside-avoid align-top">
          <th scope="row" className={cn("max-w-52 break-words p-3 text-left font-medium print:p-1.5", !v.nome && "italic text-muted-foreground")}>{nome(v)}{conAzienda && <span className="block text-xs font-normal not-italic text-muted-foreground">{v.azienda}</span>}</th>
          {celle.map(([t, n, s]) => <td key={t} className="p-3 text-right tabular-nums print:p-1.5">{n}{s && <span className="block text-xs text-muted-foreground print:text-[10px]">{s}</span>}</td>)}
        </tr>
      ))}</tbody>
    </table>
  </>;
}

function Barre({ titolo, righe, nota, vuoto }: { titolo: string; righe: { chiave: string; nome: string; n: number; sotto?: string }[]; nota?: string; vuoto: string }) {
  const massimo = Math.max(1, ...righe.map((r) => r.n));
  return (
    <section aria-label={titolo} className="break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
      <h2 className="text-sm font-semibold">{titolo}</h2>
      {righe.length === 0 ? <p className="mt-2 text-sm text-muted-foreground">{vuoto}</p> : <ul className="mt-3 space-y-2.5">{righe.map((r) => (
        <li key={r.chiave} className="text-sm">
          <div className="flex justify-between gap-3"><span className="min-w-0 break-words">{r.nome}</span><span className="shrink-0 font-medium tabular-nums">{formatCount(r.n)}</span></div>
          <div aria-hidden="true" className="mt-1 h-2 rounded bg-muted [print-color-adjust:exact]"><div className="h-2 rounded bg-[#2a78d6] [print-color-adjust:exact]" style={{ width: `${(r.n / massimo) * 100}%` }} /></div>
          {r.sotto && <p className="mt-0.5 text-xs text-muted-foreground">{r.sotto}</p>}
        </li>
      ))}</ul>}
      {nota && <p className="mt-3 text-xs text-muted-foreground">{nota}</p>}
    </section>
  );
}

export function FasiAperte({ fasi }: { fasi: Fase[] }) {
  const piu = new Set(fasi.map((f) => f.pipeline)).size > 1;
  return <Barre titolo="Opportunità aperte per fase" vuoto="Nessuna opportunità aperta." nota="Com’è adesso, non nel periodo scelto."
    righe={fasi.map((f, i) => ({ chiave: String(i), nome: `${piu && f.pipeline ? `${f.pipeline} · ` : ""}${f.fase ?? "Senza fase"}`, n: f.n, sotto: [f.valore > 0 ? formatCurrency(f.valore) : "", f.ferme > 0 ? `${formatCount(f.ferme)} ferme` : ""].filter(Boolean).join(" · ") }))} />;
}
export function MotiviPerdita({ motivi }: { motivi: Motivo[] }) {
  const tutti = motiviPerdita(motivi), primi = tutti.slice(0, 8), altri = tutti.slice(8).reduce((t, m) => t + m.n, 0);
  return <Barre titolo="Perché si perdono" vuoto="Nessuna opportunità persa nel periodo."
    righe={[...primi, ...(altri ? [{ nome: "Altri motivi", n: altri }] : [])].map((m, i) => ({ chiave: `${i}-${m.nome}`, nome: m.nome, n: m.n }))} />;
}
