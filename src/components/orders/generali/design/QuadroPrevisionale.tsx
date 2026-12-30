/**
 * Previsionale sopra, reale sotto (16/11/2026), come «La commessa in numeri» di una commessa
 * singola. Tre colonne — vendita, costi, margine — e sotto ogni importo il suo €/m².
 *
 *                 Vendita                 Costi                      Margine
 *   Previsionale  ricavi previsti         budget del piano           differenza
 *                 2.496 €/m²              1.938 €/m²                 22,4%
 *   Reale         venduto · incassato     speso                      differenza
 *                 600 €/m²                739 €/m² · 38% del budget
 *
 * I conti stanno in lib/orders/generali/numeriOperazione.ts: qui si disegna soltanto.
 */
import { cn } from "@/lib/utils";
import { Link } from "react-router-dom";
import { noteSuperficie, type NumeriOperazione } from "@/lib/orders/generali/numeriOperazione";
import { SuperficieAMano } from "@/components/orders/generali/design/SuperficieAMano";
import { useT, intlCampo } from "@/lib/campo/lingua/LinguaCampo";

const euro = (v: number | null) =>
  v === null ? "—" : v.toLocaleString(intlCampo(), { style: "currency", currency: "EUR", maximumFractionDigits: 0 });

const euroMq = (v: number | null) =>
  v === null ? null : `${v.toLocaleString(intlCampo(), { maximumFractionDigits: 0 })} €/m²`;

const pct = (v: number | null) => (v === null ? null : `${v.toLocaleString(intlCampo(), { maximumFractionDigits: 1 })}%`);

function Cella({ valore, nota, tono, href, nome }: { valore: string; nota?: string | null; tono?: "verde" | "rosso"; href?: string; nome?: string }) {
  // Senza numero (07/12/2026): niente trattino grande in una casella piena, che sembrava un dato
  // mancante. La casella si alleggerisce e dice solo perché è vuota.
  if (valore === "—" && nota) {
    return (
      <div className="quadro-prev-cella quadro-prev-cella-vuota">
        <p className="quadro-prev-nota">{href ? <Link to={href} aria-label={nome} className="rounded hover:underline underline-offset-4 focus-visible:outline focus-visible:outline-2">{nota}</Link> : nota}</p>
      </div>
    );
  }
  return (
    <div className="quadro-prev-cella">
      <p className={cn("quadro-prev-valore tabular-nums", tono === "verde" && "generale-positive", tono === "rosso" && "generale-negative")}>
        {href ? <Link to={href} aria-label={nome} className="rounded hover:underline underline-offset-4 focus-visible:outline focus-visible:outline-2">{valore}</Link> : valore}
      </p>
      {nota && <p className="quadro-prev-nota">{nota}</p>}
    </div>
  );
}

interface Props {
  n: NumeriOperazione;
  sintetica?: boolean;
  stima?: boolean;
  suiCosti?: boolean;
  ivaVendite?: { netto: number; lordo?: number; simulazione?: number | null; errore: boolean; parziale?: boolean };
  /** «Venduto» per un'operazione immobiliare, «Fatturato» per un appalto. */
  etichettaVendita: string;
  origineVendita?: string;
  /** Incassato davvero, scritto sotto il venduto. */
  incassato: number | null;
  /** Il piano non ha ancora tutte le stime: il budget è parziale e va detto. */
  budgetParziale?: boolean;
  budgetInBozza?: boolean;
  /** Nessun costo previsto nel piano: si dice cosa manca invece di lasciare un trattino muto. */
  notaCostiPrevisti?: string | null;
  /** Con questo la superficie si scrive da qui, senza passare dalla scheda Dati. */
  superficieAMano?: { generaleId: string; area: Record<string, string | number | boolean | null> | undefined };
  sviluppo?: boolean;
  appalto?: boolean;
  /** La percentuale spesa sta già nella barra sotto: qui non si ripete (07/12/2026). */
  spesoInBarra?: boolean;
  /** Quanto dei costi registrati è già pagato: sotto «Costi sostenuti», se il piano lo sa. */
  pagatiCosti?: number | null;
  linkVendite?: string;
  linkCosti?: string;
  linkPiano?: string;
}

export function QuadroPrevisionale({ sviluppo, n, sintetica, stima, suiCosti, ivaVendite, origineVendita, etichettaVendita, incassato, budgetParziale, budgetInBozza, notaCostiPrevisti, superficieAMano, appalto = false, spesoInBarra = false, pagatiCosti = null, linkVendite, linkCosti, linkPiano }: Props) {
  const t = useT();
  const { previsionale: p, reale: r } = n;
  const vendita = ivaVendite && ivaVendite.netto === p.vendita ? ivaVendite : null;
  // Nessuna aliquota indicata: «+ IVA 0 €» sembrerebbe un conto fatto.
  const senzaAliquota = !!vendita?.parziale && vendita.lordo === vendita.netto;
  const notaIva = senzaAliquota ? t("Imponibile · scegli l'aliquota IVA delle vendite")
    : vendita?.lordo != null
    ? euro(vendita.netto) + " + IVA " + (vendita.simulazione != null ? vendita.simulazione + "% simulata · " : "") +
      euro(vendita.lordo - vendita.netto) + (vendita.parziale ? " · IVA incompleta" : "")
    : ivaVendite ? (vendita && !vendita.errore ? "Imponibile · IVA in caricamento" : ivaVendite.errore ? "Imponibile · IVA non disponibile" : t("Imponibile · nel piano le vendite sono {importo}", { importo: euro(ivaVendite.netto) })) : null;
  const rendimento = (riga: typeof p) => suiCosti
    ? riga.margine != null && riga.costi != null && riga.costi > 0 ? pct(100 * riga.margine / riga.costi) + " sui costi" : null
    : pct(riga.marginePct);
  const mq = n.superficie;
  const tonoMargine = (m: number | null) => (m === null ? undefined : m < 0 ? "rosso" : "verde");
  // Spendere meno del previsto è un bene, spendere di più no: il colore segue il senso, non il segno.
  const tonoScarto = n.scartoCosti === null ? undefined : n.scartoCosti > 0 ? "rosso" : "verde";

  return (
    <div className="quadro-prev">
      {!sintetica && <div className="quadro-prev-testata">
        <span className="quadro-prev-titolo">{t("Previsionale e reale")}</span>
        {mq ? (
          <span className="quadro-prev-mq">
            {mq.mq.toLocaleString(intlCampo(), { maximumFractionDigits: 0 })} m²
            <span className="quadro-prev-mq-fonte"> · {noteSuperficie(mq)}</span>
            {!!mq.unitaSenzaMq && <span> · Superficie parziale, valori al m² sospesi</span>}
            {superficieAMano && (mq.fonte !== "unita" || !!mq.unitaSenzaMq) && (
              <SuperficieAMano {...superficieAMano} etichetta={t("correggi")} />
            )}
          </span>
        ) : !appalto && (
          <span className="quadro-prev-mq-fonte">
            {t("Per i €/m² serve la superficie vendibile:")}{" "}
            {superficieAMano
              ? <SuperficieAMano {...superficieAMano} />
              : t("scrivila nella scheda Dati, o metti i metri quadri delle unità")}
          </span>
        )}
      </div>}

      <div role="table" aria-label={t("Previsionale e reale")} className="quadro-prev-griglia">
        <div role="row" className="contents">
          <span role="columnheader" className="quadro-prev-angolo" />
          <span role="columnheader" className="quadro-prev-intestazione">{sviluppo ? t("Ricavi senza IVA") : appalto ? etichettaVendita : t("Vendite")}</span>
          <span role="columnheader" className="quadro-prev-intestazione">{ivaVendite ? t("Costi senza IVA") : t("Costi")}</span>
          <span role="columnheader" className="quadro-prev-intestazione">{ivaVendite ? t("Margine senza IVA") : t("Margine")}</span>
        </div>

        <div role="row" className="contents">
          <span role="rowheader" className="quadro-prev-riga-nome">
            {stima ? t("Stima finale") : !appalto && p.costi !== null ? t("Budget") : t("Previsionale")}<span className="quadro-prev-riga-sotto">{p.costi === null && origineVendita ? origineVendita : budgetInBozza ? t("piano in bozza") : t("dal piano")}</span>
          </span>
          <Cella valore={euro(sviluppo ? p.vendita : vendita?.lordo ?? p.vendita)} nota={[sviluppo && vendita?.lordo != null ? "Con IVA " + euro(vendita.lordo) + (vendita.parziale ? " · IVA incompleta" : vendita.simulazione != null ? " · simulata" : "") : notaIva, euroMq(p.venditaMq)].filter(Boolean).join(" · ") || (!appalto ? t("Imponibile") : null)} href={linkVendite} nome={t("Unità e vendite")} />
          <Cella
            valore={euro(p.costi)}
            href={linkPiano} nome={t("Piano economico")}
            nota={[(ivaVendite || suiCosti) && p.costi !== null && (stima ? "Costi finali stimati" : "Costi totali previsti"), euroMq(p.costiMq) ?? (p.costi === null ? notaCostiPrevisti : null) ?? (budgetParziale ? t("stime da completare") : null)].filter(Boolean).join(" · ")}
          />
          <Cella valore={euro(p.margine)} nota={sviluppo && p.margine === null ? t("Completa il piano") : rendimento(p)} tono={tonoMargine(p.margine)} />
        </div>

        <div role="row" className="contents">
          <span role="rowheader" className="quadro-prev-riga-nome">
            {t("Reale")}<span className="quadro-prev-riga-sotto">{t("a oggi")}</span>
          </span>
          <Cella
            valore={r.vendita === null ? "—" : euro(r.vendita)}
            href={linkVendite} nome={t("Unità e vendite")}
            nota={r.vendita === null
              ? (appalto ? t("nessuna fattura emessa finora") : sviluppo && r.vendita === null && etichettaVendita ? t("Vendite confermate assenti o da verificare") : t("niente venduto finora"))
              : [sviluppo && etichettaVendita, euroMq(r.venditaMq), incassato !== null ? t("incassato {importo}", { importo: euro(incassato) }) : null].filter(Boolean).join(" · ")}
          />
          <Cella
            valore={euro(r.costi)}
            href={linkCosti} nome={t("Fatture e costi")}
            nota={[!appalto && t("Costi sostenuti"), pagatiCosti !== null && pagatiCosti > 0 ? t("di cui pagati {importo}", { importo: euro(pagatiCosti) }) : null, euroMq(r.costiMq), !stima && n.spesoPct !== null && !spesoInBarra ? (budgetInBozza ? t("{perc} dei costi in bozza", { perc: pct(n.spesoPct) }) : t("{perc} del budget", { perc: pct(n.spesoPct) })) : null].filter(Boolean).join(" · ") || null}
          />
          <Cella
            valore={r.margine === null ? "—" : euro(r.margine)}
            nota={sviluppo ? t("Il margine si valuta a fine operazione") : r.margine === null && r.vendita !== null ? t("costi da verificare") : r.margine === null ? (appalto ? t("si calcola con ricavi e costi registrati") : t("si calcola quando si vende")) : rendimento(r)}
            tono={tonoMargine(r.margine)}
          />
        </div>
      </div>

      {!sviluppo && !sintetica && !stima && !budgetInBozza && r.costi !== 0 && (n.scartoCosti !== null || n.scartoCostoMq !== null) && (
        <p className="quadro-prev-scarto">
          {n.scartoCosti !== null && (
            <span className={cn(tonoScarto === "rosso" && "generale-negative", tonoScarto === "verde" && "generale-positive")}>
              {n.scartoCosti > 0
                ? t("Oltre il budget di {importo}", { importo: euro(n.scartoCosti) })
                : t("Restano {importo} di budget", { importo: euro(-n.scartoCosti) })}
            </span>
          )}
          {n.scartoCostoMq !== null && (
            <span>
              {" · "}
              {n.scartoCostoMq > 0
                ? t("{valore} in più al metro quadro", { valore: euroMq(n.scartoCostoMq) })
                : t("{valore} al metro quadro sotto il previsto", { valore: euroMq(-n.scartoCostoMq) })}
            </span>
          )}
        </p>
      )}
    </div>
  );
}
