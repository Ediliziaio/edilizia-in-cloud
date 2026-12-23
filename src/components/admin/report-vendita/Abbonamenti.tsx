import { Link } from "react-router-dom";
import { ElencoSalute, Vuoto } from "@/components/admin/platform-health/Pezzi";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { nelPeriodo, type Periodo } from "@/components/admin/report-lead/dati";
import { canoneDi, euro, gruppiAziende, gruppoAzienda, maiEntrata, personePerAzienda, raggruppaRighe, situazioni, usataDaPoco, type Abbonamento, type DatiReport, type GruppoAziende } from "./dati";
import { useElenchi } from "./useElenchi";

export function Abbonamenti({ dati: { lead, vendita }, periodo, per, filtri, salvato }: {
  dati: DatiReport; periodo: Periodo; per: GruppoAziende; filtri: React.ReactNode; salvato: () => void;
}) {
  const { cella, finestra } = useElenchi(vendita, salvato);
  const righe = nelPeriodo(vendita.aziende, (a) => a.creata, periodo, vendita.al);
  const fonti = personePerAzienda(lead.persone);
  const conCanone = canoneDi(vendita.aziende) !== null;
  const celle = (nome: string, elenco: Abbonamento[]) => {
    const in_ = (s: Abbonamento["situazione"]) => cella(nome + " · " + situazioni[s].toLowerCase(), "aziende", elenco.filter((a) => a.situazione === s));
    return [nome, cella(nome + " · registrate", "aziende", elenco), cella(nome + " · mai entrate", "aziende", elenco.filter(maiEntrata)), cella(nome + " · usate negli ultimi 7 giorni", "aziende", elenco.filter(usataDaPoco(vendita.al))),
      in_("prova"), in_("scaduta"), in_("senza_canone"), in_("pagante"), ...(conCanone ? [euro(canoneDi(elenco) ?? 0)] : [])];
  };

  return (
    <>
      <ElencoSalute title="Prove e abbonamenti" description="Che fine hanno fatto le aziende registrate nel periodo. Premi un numero per vedere quali." toolbar={filtri}>
        {righe.length ? <Tabella titolo="Prove e abbonamenti"
          colonne={[{ titolo: gruppiAziende[per] }, { titolo: "Registrate", largo: 90, numero: true }, { titolo: "Mai entrate", largo: 100, da: 560, numero: true }, { titolo: "Usate di recente", largo: 125, da: 680, numero: true },
            { titolo: "In prova", largo: 75, da: 420, numero: true }, { titolo: "Scadute", largo: 75, da: 480, numero: true }, { titolo: "Senza canone", largo: 115, da: 800, numero: true }, { titolo: "Paganti", largo: 75, da: 330, numero: true },
            ...(conCanone ? [{ titolo: "Canone al mese", largo: 125, da: 920, numero: true }] : [])]}
          righe={raggruppaRighe(righe, (a) => gruppoAzienda(a, per, fonti), per === "mese" ? "recente" : "numero").map((g) => ({ chiave: per + g.chiave, nome: g.nome, celle: celle(g.nome, g.righe) }))}
          totale={celle("Totale", righe)} /> : <Vuoto>Nessuna azienda registrata in questo periodo.</Vuoto>}
      </ElencoSalute>
      <details className="px-1 text-xs text-muted-foreground">
        <summary className="cursor-pointer rounded font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring">Come leggere i numeri</summary>
        <ul className="mt-1 list-disc space-y-1 pl-4">
          <li>Usate di recente: almeno un accesso negli ultimi 7 giorni.</li>
          <li>Senza canone: attive ma in omaggio, gratuite o pagate fuori da Stripe. Sospese e con pagamento fallito sono solo nel totale delle registrate.</li>
          <li>Paganti e canone: abbonamenti attivi pagati con carta (Stripe), al prezzo mensile del piano.</li>
          <li>Accessi e canoni si aggiornano ogni quarto d’ora.{conCanone && <> L’andamento dei ricavi è nel <Link to="/admin/fatturato" className="rounded font-medium text-primary underline underline-offset-2">Fatturato</Link>.</>}</li>
        </ul>
      </details>
      {finestra}
    </>
  );
}
