import { noteGrafico } from "@/lib/portali/lettura";
/** Il report di un cliente: lo stesso sullo schermo, in stampa e nello storico. Riceve i numeri, non li chiede. */
import { FasciaNumeri } from "@/components/shared/FasciaNumeri";
import { Avanzamento } from "@/components/agenzia/Avanzamento";
import { FasiAperte, MotiviPerdita, TabellaVenditori } from "@/components/agenzia/Commerciale";
import { BENE, GRAVE } from "@/components/agenzia/comuni";
import { LeadAlGiorno } from "@/components/piu-aziende/LeadAlGiorno";
import { SpesaControBudget } from "@/components/agenzia/SpesaControBudget";
import type { GiornoSpesa } from "@/lib/agenzia/spesaBudget";
import { Numero } from "@/components/piu-aziende/Numero";
import { avanzamento, confronti, costoLead, nomePeriodo, passiImbuto, type DatiReport, type Marchio } from "@/lib/agenzia/lavoro";
import { pct as pctCommerciale, somma, tassi } from "@/lib/agenzia/commerciale";
import { indici } from "@/lib/agenzia/riepilogo";
import { criticitaReport, STATI_META } from "@/lib/agenzia/segnalazioni";
import type { RigaStorico } from "@/lib/agenzia/storico";
import { formatCount, formatCurrency } from "@/lib/formatters";
import { dataBreve, giornoIso } from "@/lib/periodoReport";
import { cn } from "@/lib/utils";

const euro = (v: number | null) => (v === null || v === 0 ? "—" : formatCurrency(v));
const pct = (q: number) => `${Math.round(q * 100)}%`;

export interface StoricoReport { righe: RigaStorico[]; inCorso: boolean; unita: "mesi" | "settimane" }

/** Il cliente rispetto al suo solito. La spesa non ha un verso buono: si dice e basta. */
function RispettoAlSolito({ storico }: { storico: StoricoReport }) {
  // Euro senza centesimi, tranne il costo per lead: la tabella deve stare in un telefono.
  const valore = (r: RigaStorico, v: number | null) => (v === null ? "—" : !r.euro ? formatCount(Math.round(v)) : r.chiave === "cpl" ? formatCurrency(v) : `${Math.round(v).toLocaleString("it-IT", { useGrouping: "always" } as Intl.NumberFormatOptions)} €`);
  const ultimi = storico.unita === "mesi" ? "degli ultimi 3 mesi" : "delle ultime 3 settimane";
  const solito = storico.inCorso ? `Attesi a oggi, dal ritmo ${ultimi}` : `Media ${ultimi}`;
  return (
    <section aria-labelledby="report-solito" className="break-inside-avoid rounded-xl border bg-card">
      <div className="border-b p-3 sm:p-4"><h2 id="report-solito" className="text-sm font-semibold">Rispetto al solito</h2><p className="text-xs text-muted-foreground">Solito: {solito.charAt(0).toLowerCase()}{solito.slice(1)}</p></div>
      <div className="overflow-x-auto"><table className="w-full text-sm">
        <thead><tr className="border-b text-left text-xs text-muted-foreground"><th scope="col" className="p-1.5 pl-3 sm:p-2 font-medium sm:pl-4">Voce</th><th scope="col" className="p-1.5 text-right sm:p-2 font-medium">Adesso</th><th scope="col" className="p-1.5 text-right sm:p-2 font-medium">Solito</th><th scope="col" className="p-1.5 pr-3 sm:p-2 text-right font-medium sm:pr-4">Scarto</th></tr></thead>
        <tbody className="divide-y">{storico.righe.map((r) => {
          const buono = r.scarto === null || r.chiave === "spesa" || Math.abs(r.scarto) < 0.1 ? null : (r.scarto > 0) !== r.menoEMeglio;
          return <tr key={r.chiave}>
            <th scope="row" className="p-1.5 pl-3 sm:p-2 text-left font-normal sm:pl-4">{r.nome}</th>
            <td className="whitespace-nowrap p-1.5 text-right font-medium tabular-nums sm:p-2">{valore(r, r.adesso)}</td>
            <td className="whitespace-nowrap p-1.5 text-right tabular-nums text-muted-foreground sm:p-2">{valore(r, r.solito)}</td>
            <td className={cn("p-2 pr-3 text-right text-xs tabular-nums sm:pr-4", buono === true && BENE, buono === false && GRAVE, r.scarto === null && "text-muted-foreground")}>
              {r.scarto === null ? r.nota : Math.abs(r.scarto) < 0.005 ? "In linea" : `${r.scarto > 0 ? "+" : "−"}${pct(Math.abs(r.scarto))}`}</td>
          </tr>;
        })}</tbody>
      </table></div>
      <p className="p-3 pt-2 text-xs text-muted-foreground sm:px-4">{storico.inCorso ? "Periodo in corso: il solito è riportato ai giorni già passati, così si confronta alla pari." : "Il costo per lead è calcolato sui totali (spesa ÷ lead), non come media dei costi."} Sotto i 5 casi una percentuale direbbe più di quanto sa: si scrive che la base è poca.</p>
    </section>
  );
}

export function ReportCliente({ dati, dal, al, marchio, commento, storico, spesaGiorni }: { dati: DatiReport; dal: string; al: string; marchio: Marchio | null; commento: string; storico?: StoricoReport | null; /** Solo nel report dal vivo: lo storico salvato non la conserva. */ spesaGiorni?: readonly GiornoSpesa[] | null }) {
  const { cliente } = dati, ix = indici(cliente);
  const canali = [["Facebook e Instagram", cliente.lead_meta], ["Google", cliente.lead_google], ["Sito e moduli", cliente.lead_sito], ["Altro", cliente.lead_altri]] as const;
  const misure = dati.obiettivi ? avanzamento(cliente, dati.obiettivi, dal, al) : [];
  const inizioPrima = new Date(`${dal}T12:00:00`), giorni = Math.round((Date.parse(`${al}T12:00:00Z`) - Date.parse(`${dal}T12:00:00Z`)) / 86_400_000) + 1;
  inizioPrima.setDate(inizioPrima.getDate() - giorni);
  const finePrima = new Date(`${dal}T12:00:00`); finePrima.setDate(finePrima.getDate() - 1);
  const periodoPrima = nomePeriodo(giornoIso(inizioPrima), giornoIso(finePrima));

  const criticita = criticitaReport(cliente);
  const campagne = dati.campagne.map((c) => ({ c, celle: [["Spesa", euro(c.spesa)], ["Lead", formatCount(c.lead)], ["Costo per lead", euro(costoLead(c.spesa, c.lead))], ["Vendite", formatCount(c.vendite)], ["Valore", euro(c.valore)]] as const }));

  return (
    <article className="report-portale space-y-4 print:space-y-3" aria-label={`Report di ${cliente.nome}`}>
      {/* Un div e non <header>: in stampa il CSS dell'app nasconde le testate. */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border bg-card p-3 sm:p-4 print:rounded-none print:border-0 print:border-b print:px-0">
        <div className="flex min-w-0 items-center gap-3">
          {marchio?.logo && <img src={marchio.logo} alt="" className="max-h-12 max-w-40 object-contain" />}
          <div className="min-w-0"><p className="break-words text-sm font-semibold">{marchio?.nome}</p>{marchio?.contatti && <p className="break-words text-xs text-muted-foreground">{marchio.contatti}</p>}</div>
        </div>
        <div className="min-w-0 sm:text-right"><p className="break-words text-lg font-semibold">{cliente.nome}</p><p className="text-xs text-muted-foreground">Report marketing, {nomePeriodo(dal, al)}</p></div>
      </div>

      {commento.trim() && <section aria-label="Commento" className="break-inside-avoid rounded-xl border bg-card p-3 sm:p-4"><h2 className="text-sm font-semibold">In breve</h2><p className="mt-1.5 whitespace-pre-wrap break-words text-sm">{commento}</p></section>}

      <FasciaNumeri>
        <Numero titolo="Lead" valore={formatCount(cliente.lead)} adesso={cliente.lead} prima={cliente.lead_prec} />
        <Numero titolo="Vendite chiuse" valore={formatCount(cliente.vendite)} nota={cliente.valore_vendite > 0 ? formatCurrency(cliente.valore_vendite) : undefined} />
        <Numero titolo="Spesa pubblicitaria" valore={euro(ix.spesa)} nota={ix.cpl !== null ? `${formatCurrency(ix.cpl)} per lead` : ix.spesa > 0 ? undefined : "Nessuna spesa registrata"} />
        <Numero titolo="Ritorno sulla spesa" valore={ix.ritorno === null ? "—" : `${ix.ritorno.toFixed(1).replace(".", ",")}×`} nota="Tutto il venduto diviso spesa" />
      </FasciaNumeri>

      {storico && storico.righe.length > 0 && <RispettoAlSolito storico={storico} />}

      <section aria-labelledby="report-piano" className="break-inside-avoid rounded-xl border bg-card">
        <h2 id="report-piano" className="border-b p-3 text-sm font-semibold sm:p-4">Punti da seguire e piano d&apos;azione</h2>
        {criticita.length === 0 ? <p className="p-3 text-sm text-muted-foreground sm:p-4">Nessuna criticità secondo le regole di controllo: collegamenti attivi, lead che arrivano e ricevono risposta.</p>
          : <ol className="divide-y">{criticita.map((s, i) => (
            <li key={s.id} className="grid gap-x-4 gap-y-1 p-3 text-sm sm:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] sm:p-4 print:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] print:p-2">
              <div className="min-w-0"><p className={cn("font-semibold", s.grave && GRAVE)}>{i + 1}. {s.titolo}</p>
                <p className="text-xs text-muted-foreground">{s.osservato}{s.confronto ? ` · ${s.confronto}` : ""}</p></div>
              <div className="min-w-0 text-[13px]"><p><span className="text-muted-foreground">Cosa facciamo: </span>{s.azione}</p><p><span className="text-muted-foreground">Chi: </span>{s.responsabile}</p></div>
            </li>))}</ol>}
      </section>

      {misure.length > 0 && <section aria-labelledby="report-obiettivi" className="break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
        <h2 id="report-obiettivi" className="text-sm font-semibold">Obiettivi del mese</h2>
        <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 lg:grid-cols-4 print:grid-cols-4">{misure.map((m) => <Avanzamento key={m.chiave} m={m} />)}</div>
      </section>}

      {spesaGiorni && <SpesaControBudget giorni={spesaGiorni} budget={dati.obiettivi?.budget ?? null} dal={dal} al={al} />}

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-3">
        <section aria-labelledby="report-imbuto" className="break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
          <h2 id="report-imbuto" className="text-sm font-semibold">Dal lead alla vendita</h2>
          <ol className="mt-3 space-y-2.5">{passiImbuto(dati.imbuto, dati.imbuto_prima).map((p) => (
            <li key={p.chiave} className="text-sm">
              <div className="flex justify-between gap-2"><span className="min-w-0">{p.titolo}</span><span className="shrink-0 font-medium tabular-nums">{formatCount(p.n)}{p.chiave !== "lead" && <span className="font-normal text-muted-foreground"> · {pct(p.quota)}</span>}</span></div>
              <div aria-hidden="true" className="mt-1 h-2.5 rounded bg-muted [print-color-adjust:exact]"><div className="h-2.5 rounded bg-[#2a78d6] [print-color-adjust:exact]" style={{ width: `${Math.min(100, p.quota * 100)}%` }} /></div>
              {p.chiave !== "lead" && p.quotaPrima !== null && <p className="mt-0.5 text-xs text-muted-foreground">Nel periodo prima {pct(p.quotaPrima)}</p>}
            </li>
          ))}</ol>
          <p className="mt-3 text-xs text-muted-foreground">Segue i lead arrivati in questo periodo, anche se la vendita arriva dopo.{dati.imbuto.persi > 0 ? ` Persi finora: ${formatCount(dati.imbuto.persi)}.` : ""}</p>
        </section>

        <section aria-labelledby="report-confronto" className="break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
          <h2 id="report-confronto" className="text-sm font-semibold">Confronto col periodo prima</h2>
          <div className="relative overflow-x-auto print:overflow-visible" role="region" aria-labelledby="report-confronto" tabIndex={0}><table className="mt-2 w-full text-[13px] sm:text-sm print:text-[11px]"><thead><tr className="border-b text-left text-xs text-muted-foreground"><th scope="col" className="py-1.5 pr-2 font-medium"><span className="sr-only">Misura</span></th><th scope="col" className="py-1.5 pl-2 text-right font-medium">Adesso</th><th scope="col" className="py-1.5 pl-2 text-right font-medium">Prima</th><th scope="col" className="py-1.5 pl-2 text-right font-medium"><span className="sr-only">Variazione</span></th></tr></thead>
            <tbody className="divide-y">{confronti(dati).map((c) => { const v = (n: number | null) => (n === null ? "—" : c.euro ? formatCurrency(n) : formatCount(n)); return (
              <tr key={c.titolo}><th scope="row" className="py-1.5 pr-2 text-left font-normal">{c.titolo}</th><td className="whitespace-nowrap py-1.5 pl-2 text-right font-medium tabular-nums">{v(c.adesso)}</td><td className="whitespace-nowrap py-1.5 pl-2 text-right tabular-nums text-muted-foreground">{v(c.prima)}</td>
                <td className={cn("whitespace-nowrap py-1.5 pl-2 text-right tabular-nums", c.meglio === null ? "text-muted-foreground" : c.meglio ? BENE : GRAVE)}>{c.delta === null ? "" : `${c.delta > 0 ? "+" : ""}${c.delta}%`}</td></tr>); })}</tbody></table></div>
          <p className="mt-2 text-xs text-muted-foreground">Prima: {periodoPrima}, {giorni} giorni come questo.</p>
        </section>
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] print:grid-cols-[minmax(0,2fr)_minmax(0,1fr)] print:gap-3">
        <LeadAlGiorno serie={cliente.lead_giorni} note={noteGrafico(commento)} />
        <section aria-labelledby="report-canali" className="break-inside-avoid rounded-xl border bg-card p-3 sm:p-4">
          <h2 id="report-canali" className="text-sm font-semibold">Da dove arrivano</h2>
          <ul className="mt-3 space-y-3">{canali.map(([nome, n]) => (
            <li key={nome} className="text-sm"><div className="flex justify-between gap-2"><span>{nome}</span><span className="tabular-nums">{formatCount(n)}</span></div>
              <div className="mt-1 h-2 rounded bg-muted [print-color-adjust:exact]"><div className="h-2 rounded bg-[#2a78d6] [print-color-adjust:exact]" style={{ width: `${cliente.lead > 0 ? (n / cliente.lead) * 100 : 0}%` }} /></div></li>
          ))}</ul>
        </section>
      </div>

      {dati.commerciale && dati.commerciale.venditori.length > 0 && <>
        <section aria-labelledby="report-commerciale" className="rounded-xl border bg-card">
          <h2 id="report-commerciale" className="break-after-avoid border-b p-3 text-sm font-semibold sm:p-4">Commerciale</h2>
          <p className="break-after-avoid px-3 pt-3 text-sm sm:px-4">{(() => { const t = tassi(somma(dati.commerciale.venditori)); return `Tasso di conversione ${pctCommerciale(t.conversione)}, tasso di chiusura ${pctCommerciale(t.chiusura)}${t.giorni !== null ? `, in media ${Math.round(t.giorni)} giorni per chiudere` : ""}.`; })()}</p>
          <TabellaVenditori righe={dati.commerciale.venditori} />
        </section>
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 print:grid-cols-2 print:gap-3"><FasiAperte fasi={dati.commerciale.fasi} /><MotiviPerdita motivi={dati.commerciale.motivi} /></div>
      </>}

      <section aria-labelledby="report-campagne" className="rounded-xl border bg-card">
        <h2 id="report-campagne" className="break-after-avoid border-b p-3 text-sm font-semibold sm:p-4">Campagne</h2>
        {dati.campagne.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nessuna campagna collegata ai lead di questo periodo.</p>
          : <>
          <ul className="divide-y sm:hidden print:hidden">{campagne.map(({ c, celle }) => (
            <li key={c.chiave} className="space-y-2 p-3 text-sm"><p className="break-words font-semibold">{c.campagna}</p>
              <dl className="grid grid-cols-3 gap-x-3 gap-y-2">{celle.map(([t, v]) => <div key={t} className="min-w-0"><dt className="text-xs text-muted-foreground">{t}</dt><dd className="break-words font-medium tabular-nums">{v}</dd></div>)}</dl></li>
          ))}</ul>
          <table className="hidden w-full text-sm sm:table print:table print:text-xs">
            <thead><tr className="border-b text-left text-xs text-muted-foreground"><th scope="col" className="p-3 font-medium print:p-2">Campagna</th>{campagne[0].celle.map(([t]) => <th scope="col" key={t} className="p-3 text-right font-medium print:p-2">{t}</th>)}</tr></thead>
            <tbody className="divide-y">{campagne.map(({ c, celle }) => (
              <tr key={c.chiave} className="break-inside-avoid"><th scope="row" className="max-w-72 break-words p-3 text-left font-medium print:p-2">{c.campagna}</th>
                {celle.map(([t, v]) => <td key={t} className="whitespace-nowrap p-3 text-right tabular-nums print:p-2">{v}</td>)}</tr>
            ))}</tbody>
          </table></>}
        <p className="border-t p-3 text-xs text-muted-foreground">Le vendite per campagna sono quelle nate dai lead di questo periodo: possono essere meno delle vendite chiuse in alto, che contano anche i lead arrivati prima. Dati dal {dataBreve(dal)} al {dataBreve(al)}.</p>
      </section>
      <section aria-labelledby="report-fonti" className="break-inside-avoid rounded-xl border bg-card p-3 text-xs text-muted-foreground sm:p-4">
        <h2 id="report-fonti" className="text-sm font-semibold text-foreground">Da dove vengono i numeri</h2>
        <ul className="mt-1.5 list-disc space-y-0.5 pl-4">
          <li>Periodo: dal {dataBreve(dal)} al {dataBreve(al)}, confrontato con {periodoPrima}.</li>
          <li>Lead, appuntamenti, preventivi e vendite: CRM di {cliente.nome}. Ogni persona conta una volta.</li>
          <li>Spesa: piattaforme pubblicitarie collegate, contata una sola volta per campagna.{cliente.meta_stato && cliente.meta_stato !== "connected" ? ` Collegamento Meta ${STATI_META[cliente.meta_stato] ?? cliente.meta_stato}: la spesa può essere incompleta.` : ""}</li>
          <li>Costo per lead: spesa divisa per i lead del CRM, non il dato dichiarato da Meta o Google. Senza spesa si scrive «—», mai zero.</li>
        </ul>
      </section>
    </article>
  );
}
