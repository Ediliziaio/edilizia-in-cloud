import { ElencoSalute } from "@/components/admin/platform-health/Pezzi";
import { Tabella } from "@/components/admin/platform-health/Tabella";
import { confrontabile, misure, nelPeriodo, numero, periodi, quota, type Periodo, type Persona } from "@/components/admin/report-lead/dati";
import { BarraElenco } from "@/components/orders/BarraElenco";
import { ferma, GIORNI_FERMA, GIORNI_SCADENZA, inScadenza, maiEntrata, misureVideo, settimane, type DatiReport } from "./dati";
import { useElenchi } from "./useElenchi";

export function Riepilogo({ dati: { lead, vendita }, periodo, dentro, filtri, salvato }: {
  dati: DatiReport; periodo: Periodo; dentro: (percorso: string | null) => boolean; filtri: React.ReactNode; salvato: () => void;
}) {
  const { cella, finestra } = useElenchi(vendita, salvato);
  const persone = lead.persone.filter((p) => dentro(p.pipeline));
  const video = vendita.videochiamate.filter((v) => dentro(v.percorso));
  const trattative = vendita.trattative.filter((t) => dentro(t.percorso));
  const primi = new Set(vendita.passi.filter((p) => !vendita.passi.some((q) => q.percorso === p.percorso && q.posizione < p.posizione)).map((p) => p.id));
  const ferme = trattative.filter(ferma(vendita.al));
  const daFare = [
    { nome: "Demo senza esito", cosa: "Segna se sono state fatte: serve per calcolare la presenza", cella: cella("Demo senza esito", "video", video.filter(misureVideo.esito.filtro)) },
    { nome: "Videochiamate in arrivo", cosa: "Già fissate nei prossimi giorni", cella: cella("Videochiamate in arrivo", "video", video.filter((v) => v.esito === "futura").reverse()) },
    { nome: "Trattative ferme al primo passo", cosa: "Lì da oltre " + GIORNI_FERMA + " giorni: da chiamare o da chiudere", cella: cella("Trattative ferme al primo passo", "trattative", ferme.filter((t) => !!t.passo && primi.has(t.passo))) },
    { nome: "Trattative ferme più avanti", cosa: "Avviate e poi lasciate lì da oltre " + GIORNI_FERMA + " giorni", cella: cella("Trattative ferme più avanti", "trattative", ferme.filter((t) => !t.passo || !primi.has(t.passo))) },
    { nome: "Prove che stanno per finire", cosa: "Scadono entro " + GIORNI_SCADENZA + " giorni: è il momento di proporre l’abbonamento", cella: cella("Prove che stanno per finire", "aziende", vendita.aziende.filter(inScadenza(vendita.al))) },
    { nome: "In prova e mai entrate", cosa: "Si sono registrate, ma nessuno ha aperto il programma", cella: cella("In prova e mai entrate", "aziende", vendita.aziende.filter((a) => a.situazione === "prova" && maiEntrata(a))) },
    { nome: "Pagamenti falliti", cosa: "Clienti da sentire prima che si sospenda l’abbonamento", cella: cella("Pagamenti falliti", "aziende", vendita.aziende.filter((a) => a.situazione === "insoluto")) },
  ];

  const nel = nelPeriodo(persone, (p) => p.arrivo, periodo, lead.al);
  const prima = nelPeriodo(persone, (p) => p.arrivo, periodo, lead.al, 1);
  const confronto = confrontabile(lead.persone, periodo, lead.al);
  const passi: { nome: string; filtro: (p: Persona) => boolean }[] = [
    { nome: "Persone arrivate", filtro: () => true },
    { nome: "Con demo fissata", filtro: misure.demo.filtro },
    { nome: "Demo fatta", filtro: (p) => p.esito_demo === "fatta" },
    { nome: "Azienda registrata", filtro: misure.prove.filtro },
    { nome: "Cliente pagante", filtro: misure.clienti.filtro },
  ];
  const righeSettimane = settimane(persone, video, vendita.aziende, vendita.al);

  return (
    <>
      <BarraElenco label="Filtri del riepilogo">{filtri}</BarraElenco>
      <ElencoSalute title="Da fare adesso" description="Quello che sta aspettando qualcuno. Premi un numero per vedere chi.">
        <Tabella titolo="Da fare adesso" colonne={[{ titolo: "Cosa" }, { titolo: "Quante", largo: 75, numero: true }, { titolo: "Perché", largo: 470, da: 760 }]}
          righe={daFare.map((r) => ({ chiave: r.nome, nome: r.nome, celle: [r.nome, r.cella, <span key="c" className="text-muted-foreground">{r.cosa}</span>] }))} />
      </ElencoSalute>
      <ElencoSalute title="Il percorso di vendita" description={"Fin dove sono arrivate le persone del periodo. " + periodi[periodo] + "."}>
        <Tabella titolo="Il percorso di vendita"
          colonne={[{ titolo: "Passo" }, { titolo: "Persone", largo: 80, numero: true }, { titolo: "Su 100 arrivate", largo: 125, da: 330, numero: true }, ...(confronto ? [{ titolo: "Periodo prima", largo: 115, da: 520, numero: true }] : [])]}
          righe={passi.map((p) => ({ chiave: p.nome, nome: p.nome, celle: [p.nome, cella(p.nome, "persone", nel.filter(p.filtro)), quota(nel.filter(p.filtro).length, nel.length), ...(confronto ? [numero(prima.filter(p.filtro).length)] : [])] }))} />
      </ElencoSalute>
      <ElencoSalute title="Settimana per settimana" description="Quello che è successo in ogni settimana, nel giorno in cui è successo.">
        <Tabella titolo="Settimana per settimana"
          colonne={[{ titolo: "Settimana" }, { titolo: "Persone", largo: 80, numero: true }, { titolo: "Demo prenotate", largo: 125, da: 560, numero: true }, { titolo: "Demo fatte", largo: 95, da: 640, numero: true },
            { titolo: "Non presentate", largo: 120, da: 760, numero: true }, { titolo: "Senza esito", largo: 100, da: 860, numero: true }, { titolo: "Registrate", largo: 90, da: 330, numero: true }, { titolo: "Primi pagamenti", largo: 125, da: 960, numero: true }]}
          righe={righeSettimane.map((s) => {
            const di = (cosa: string) => cosa + ", " + s.nome.replace(/^Questa, /, "");
            return { chiave: s.chiave, nome: s.nome, celle: [s.nome, cella(di("Persone arrivate"), "persone", s.persone), cella(di("Demo prenotate"), "video", s.prenotate), cella(di("Demo fatte"), "video", s.fatte),
              cella(di("Non presentate"), "video", s.assenti), cella(di("Senza esito"), "video", s.esito), cella(di("Aziende registrate"), "aziende", s.registrate), cella(di("Primi pagamenti"), "aziende", s.pagamenti)] };
          })} />
      </ElencoSalute>
      <p className="px-1 text-xs text-muted-foreground">Nel percorso contano solo le aziende riconosciute da un contatto; nelle settimane contano tutte. Prove, abbonamenti e pagamenti riguardano tutte le aziende, qualunque percorso sia scelto.</p>
      {finestra}
    </>
  );
}
