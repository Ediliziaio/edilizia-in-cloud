import { ChevronRight } from "lucide-react";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import type { ChatDocument } from "@/lib/preventivi/quoteChatDocument";
import { gruppiPrezziTavole, type SchedaPrezziTavole, type TipoGruppoPrezzi } from "@/lib/preventivi/schedaPrezziTavole";

export type GruppoVoci = { nome: string; ids: string[] };

/** Il risultato si vede, non si racconta: quante voci, cosa resta da fare, e un tocco le mostra in tabella. */
export function QuotePrezziTavoleCard({ document, scheda, onApri }: { document: ChatDocument; scheda: SchedaPrezziTavole; onApri: (gruppo: GruppoVoci) => void }) {
  const t = useT();
  const { totale, gruppi } = gruppiPrezziTavole(document, scheda);
  if (!totale) return null;
  const testi: Record<TipoGruppoPrezzi, { nome: (n: number) => string; aiuto?: string; azione: string }> = {
    progetto: { nome: n => t("{n} col codice del progetto", { n }), aiuto: scheda.edizioneDiversa ? t("Il progetto cita un’altra edizione: controlla quale vale") : undefined, azione: t("Vedi") },
    tuoi: { nome: n => t("{n} col prezzo tuo", { n }), azione: t("Vedi") },
    confermare: { nome: n => t("{n} da confermare", { n }), aiuto: t("Prezzi presi da voci simili: apri la riga e vedi il conto"), azione: t("Rivedi") },
    "senza-prezzo": { nome: n => t("{n} senza prezzo", { n }), aiuto: scheda.fonte ? t("Nel prezzario non c’è una voce sicura") : undefined, azione: t("Scrivi") },
    "senza-quantita": { nome: n => t("{n} senza quantità", { n }), aiuto: t("Sulla tavola non ho trovato la misura"), azione: t("Scrivi") },
  };
  return <section className="quote-esito" aria-label={t("Voci dalle tavole")}>
    <strong className="quote-esito-titolo">{totale === 1 ? t("1 voce preparata") : t("{n} voci preparate", { n: totale })}</strong>
    <p>{scheda.fonte ? t("Prezzi dal «{fonte}»", { fonte: scheda.fonte }) : scheda.nota}</p>
    <div className="quote-esito-barra" aria-hidden="true">{gruppi.filter(g => g.tipo !== "senza-quantita").map(g => <i key={g.tipo} data-tipo={g.tipo} style={{ flexGrow: g.ids.length }} />)}</div>
    <ul>{gruppi.map(({ tipo, ids }) => {
      const { nome, aiuto, azione } = testi[tipo];
      return <li key={tipo}><button type="button" onClick={() => onApri({ nome: nome(ids.length), ids })}>
        <i data-tipo={tipo} aria-hidden="true" />
        <span className="quote-esito-nome"><b>{nome(ids.length)}</b>{aiuto && <small>{aiuto}</small>}</span>
        <span className="quote-esito-azione">{azione}<ChevronRight size={15} aria-hidden="true" /></span>
      </button></li>;
    })}</ul>
    {!!scheda.nonCompresi.length && <details><summary>{t("Da aggiungere a parte ({n})", { n: scheda.nonCompresi.length })}</summary>
      <ul className="quote-esito-parti">{scheda.nonCompresi.map(parte => <li key={parte}>{parte}</li>)}</ul></details>}
  </section>;
}
