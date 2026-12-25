import { Link } from "react-router-dom";
import { formatCurrency, formatDateIt } from "@/lib/formatters";
import { numeroOperativo, type ControlloPagamento } from "@/lib/operazioni/operazioni";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const MOTIVI: Record<string, string> = {
  articolo: "Verifica l’articolo e l’unità di misura",
  ordine: "Verifica il riferimento all’ordine d’acquisto",
  righe: "Verifica le righe del documento originale",
  divisa: "Verifica la valuta del documento",
  rettifica: "La fattura è da rettificare",
  ddt_su_piu_fatture: "La stessa bolla è citata in più fatture. Verifica le quantità attribuite",
  ordine_su_piu_fatture: "Più fatture citano lo stesso ordine. Verifica a quale fattura si riferisce la consegna",
};

export function DettagliVerificaPagamento({ esito }: { esito: ControlloPagamento }) {
  const t = useT();
  const bolle = esito.ddt ?? [];
  const problemi = esito.problemi ?? [];
  if (!bolle.length && !problemi.length) return null;
  const bolla = (r: (typeof bolle)[number]): string => {
    const nome = r.numero ? t("Bolla") + " " + r.numero : t("Riferimento bolla incompleto");
    return r.data ? t("{bolla} del {data}", { bolla: nome, data: formatDateIt(r.data) }) : nome;
  };
  // Più bolle possibili è una scelta da fare: resta in vista. Le bolle solo da collegare, oltre 3,
  // diventano una riga che si apre (23/11/2026: 41 righe uguali coprivano il resto del riepilogo).
  const riga = (p: (typeof problemi)[number]) => <>
    {p.riga != null && <span className="text-muted-foreground">{t("Riga {n}", { n: p.riga })}{p.descrizione ? " · " + p.descrizione : ""} · </span>}
    {p.tipo === "quantita" && p.fatturata != null && p.ricevuta != null && p.mancante != null
      ? <>{t("{fatturata} in fattura, {ricevuta} ricevuti, {mancante} da verificare {unita}", { fatturata: String(numeroOperativo(p.fatturata) ?? ""), ricevuta: String(numeroOperativo(p.ricevuta) ?? ""), mancante: [numeroOperativo(p.mancante), p.unita].filter(Boolean).join(" "), unita: "" }).trim()}</>
      : p.tipo === "prezzo" && p.prezzo_fattura != null && p.prezzo_ordine != null
        ? <>{t("{prezzo_fattura} in fattura · {prezzo_ordine} da ordine", { prezzo_fattura: formatCurrency(p.prezzo_fattura), prezzo_ordine: formatCurrency(p.prezzo_ordine) })}</>
        : <>{MOTIVI[p.tipo] ? t(MOTIVI[p.tipo]) : t("Controlla i riferimenti del documento")}{p.motivo && " · " + p.motivo}</>}
    {p.ddt_id && <Link to={"/azienda/ddt/" + p.ddt_id} className="ml-2 text-xs text-primary underline-offset-2 hover:underline">{t("Apri bolla")}</Link>}
    {p.ordine_id && <Link to={"/azienda/ordini-acquisto/" + p.ordine_id} className="ml-2 text-xs text-primary underline-offset-2 hover:underline">{t("Apri ordine")}</Link>}
  </>;
  // 11/12/2026: righe uguali (stessa descrizione, stessa unità, solo quantità) diventano una voce che si apre,
  // e l'elenco lungo scorre dentro il riquadro: «Conferma verifica» resta in vista.
  type Problema = (typeof problemi)[number];
  type Somma = { fatturata: number; ricevuta: number; mancante: number };
  const voci: Array<{ problema?: Problema; gruppo?: Problema[]; somma: Somma }> = [];
  const zero: Somma = { fatturata: 0, ricevuta: 0, mancante: 0 };
  const perChiave = new Map<string, Problema[]>();
  for (const p of problemi) {
    const idoneo = p.tipo === "quantita" && p.descrizione && p.fatturata != null && p.ricevuta != null && p.mancante != null;
    if (idoneo) {
      const k = `${p.descrizione}|${p.unita ?? ""}`;
      const g = perChiave.get(k);
      if (g) { g.push(p); continue; }
      const nuovo = [p];
      perChiave.set(k, nuovo);
      voci.push({ gruppo: nuovo, somma: zero });
    } else voci.push({ problema: p, somma: zero });
  }
  for (const v of voci) if (v.gruppo) {
    v.somma = v.gruppo.reduce((a, p) => ({ fatturata: a.fatturata + Number(p.fatturata), ricevuta: a.ricevuta + Number(p.ricevuta), mancante: a.mancante + Number(p.mancante) }), { fatturata: 0, ricevuta: 0, mancante: 0 });
  }
  // Un gruppo di una riga sola resta una riga normale.
  for (let i = 0; i < voci.length; i++) { const v = voci[i]; if (v.gruppo && v.gruppo.length === 1) voci[i] = { problema: v.gruppo[0], somma: zero }; }
  const ambigue = bolle.filter((r) => r.candidati > 1);
  const daCollegare = bolle.filter((r) => !(r.candidati > 1));
  return (
    <ul className={`list-disc space-y-1 pl-4 text-sm${voci.length > 6 ? " max-h-64 overflow-y-auto overscroll-contain pr-2" : ""}`}>
      {ambigue.map((r, i) => <li key={`a${i}`}>{t("{r} · più bolle possibili", { r: bolla(r) })}</li>)}
      {daCollegare.length > 3 ? (
        <li>
          <details>
            <summary className="cursor-pointer">{t("{n} bolle citate in fattura ancora da caricare o collegare", { n: daCollegare.length })}</summary>
            <ul className="mt-1 space-y-0.5 text-xs text-muted-foreground">
              {daCollegare.map((r, i) => <li key={i}>{bolla(r)}</li>)}
            </ul>
          </details>
        </li>
      ) : daCollegare.map((r, i) => <li key={`c${i}`}>{t(r.candidati === 0 ? "{r} · da reperire" : "{r} · da collegare", { r: bolla(r) })}</li>)}
      {voci.map((v, i) => v.gruppo ? <li key={`g${i}`}>
        <details>
          <summary className="cursor-pointer">
            <span className="text-muted-foreground">{v.gruppo[0].descrizione} ×{v.gruppo.length} · </span>
            {t("{fatturata} in fattura, {ricevuta} ricevuti, {mancante} da verificare {unita}", { fatturata: String(numeroOperativo(v.somma.fatturata) ?? ""), ricevuta: String(numeroOperativo(v.somma.ricevuta) ?? ""), mancante: [numeroOperativo(v.somma.mancante), v.gruppo[0].unita].filter(Boolean).join(" "), unita: "" }).trim()}
          </summary>
          <ul className="mt-1 list-disc space-y-1 pl-4">{v.gruppo.map((p, j) => <li key={j}>{riga(p)}</li>)}</ul>
        </details>
      </li> : <li key={i}>{riga(v.problema!)}</li>)}
    </ul>
  );
}

