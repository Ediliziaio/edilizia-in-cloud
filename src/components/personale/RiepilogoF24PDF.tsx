/**
 * RiepilogoF24PDF — l'F24 del consulente in una pagina leggibile.
 * ────────────────────────────────────────────────────────────────────────────
 * Il modello originale (due moduli, caselle e codici) resta il documento che la banca paga; questo
 * è il foglio che serve a capire cosa si sta pagando: quanto, per cosa, se i conti tornano con i
 * cedolini. Stile unico dei documenti (stileDocumentoPdf): logo su bianco, riquadri tenui, tabelle grigie.
 *
 *  1. Testata: titolo, mese di competenza, data di versamento, stato
 *  2. Tre numeri: debiti, crediti compensati, saldo da versare
 *  3. Controlli: righe quadrate coi totali del modello, ritenute = IRPEF dei cedolini
 *  4. Una tabella per sezione (Erario, INPS, Regione, Tributi locali) coi totali
 *  5. Saldo e nota: l'originale del consulente è quello che si paga
 */
import React from "react";
import { Document, Page, Text, View, StyleSheet } from "@react-pdf/renderer";
import { descrizioneRiga, gruppiF24, type RigaF24 } from "@/lib/paghe/riepilogoF24";
import { PiedeDocumento, TestataDocumento, TitoloSezione, accentoPdf, evidenzaPdf, colore, margineInferioreDocumento, pagina, st, tabella } from "@/components/documenti/stileDocumentoPdf";

export interface RiepilogoF24Props {
  azienda: { name: string; logo_url?: string | null; colore?: string | null; coloreSecondario?: string | null };
  societarie?: string[];
  companyId?: string | null;
  titoloMese: string; // «settembre 2026»
  dataVersamento: string; // ISO
  statoPagamento: string | null; // «Da pagare», «Pagato il 16/10/2026»
  pagato: boolean;
  righe: RigaF24[];
  totaleDebiti: number;
  totaleCrediti: number;
  saldo: number;
  quadraLetto: boolean;
  ritenuteF24: number | null;
  ritenuteCedolini: number | null;
  quadraCedolini: boolean | null;
  avvisi?: string[];
}

const styles = StyleSheet.create({
  page: st.pagina,
  numeri: { flexDirection: "row", gap: 8, marginBottom: 8 },
  numero: { ...st.riquadro, flex: 1, padding: 8 },
  numeroEtichetta: { ...st.rEtichetta, marginBottom: 2 },
  controllo: { flexDirection: "row", alignItems: "center", gap: 6, marginBottom: 3 },
  controlloTesto: { fontSize: pagina.corpo - 1, color: colore.inchiostro, lineHeight: 1.35 },
  thead: { ...st.tTesta },
  gruppo: { ...st.tGruppo, paddingHorizontal: tabella.paddingOrizzontale },
  tr: { ...st.tRiga },
  th: { ...st.tTestaTesto, paddingHorizontal: 0 },
  td: { fontSize: tabella.corpo, color: colore.inchiostro },
  cCodice: { width: "13%", paddingLeft: tabella.paddingOrizzontale },
  cDesc: { width: "60%", paddingRight: 4 },
  cDebito: { width: "14%", textAlign: "right" as const },
  cCredito: { width: "13%", textAlign: "right" as const, paddingRight: tabella.paddingOrizzontale },
  totaleSezione: { ...st.tTotale, paddingHorizontal: 0 },
  saldoBox: { ...st.tTotale, marginTop: 6, paddingVertical: 6, flexDirection: "row", justifyContent: "space-between", paddingHorizontal: tabella.paddingOrizzontale },
  notaTesto: { marginTop: 6, fontSize: 7, color: colore.testoTenue, lineHeight: 1.4 },
});

const soldi = (n: number): string =>
  new Intl.NumberFormat("it-IT", { minimumFractionDigits: 2, maximumFractionDigits: 2, useGrouping: "always" as unknown as boolean }).format(Number.isFinite(Number(n)) ? Number(n) : 0) + " €";
const giorno = (iso: string) => { const [a, m, g] = iso.split("-"); return g && m && a ? `${g}/${m}/${a}` : iso; };

function Numero({ etichetta, valore, accento }: { etichetta: string; valore: string; accento?: string }) {
  return (
    <View style={styles.numero}>
      <Text style={styles.numeroEtichetta}>{etichetta}</Text>
      <Text style={[st.rNumero, accento ? { color: accento } : {}]}>{valore}</Text>
    </View>
  );
}

function Controllo({ ok, testo }: { ok: boolean; testo: string }) {
  return (
    <View style={styles.controllo} wrap={false}>
      <Text style={{ fontSize: 9, fontFamily: "Helvetica-Bold", color: ok ? colore.positivo : colore.avviso }}>{ok ? "OK" : "!"}</Text>
      <Text style={styles.controlloTesto}>{testo}</Text>
    </View>
  );
}

export function RiepilogoF24PDF(p: RiepilogoF24Props) {
  const accento = accentoPdf(p.companyId, p.azienda.colore);
  const evidenza = evidenzaPdf(p.companyId, { marchio: p.azienda.colore, secondario: p.azienda.coloreSecondario });
  const righePiede = p.societarie?.length ? p.societarie : [p.azienda.name];
  const margineBasso = margineInferioreDocumento(p.companyId, righePiede.length);
  const gruppi = gruppiF24(p.righe);

  return (
    <Document title={`Riepilogo F24 ${p.titoloMese}`} author={p.azienda.name} subject={`Riepilogo dell'F24 di ${p.titoloMese}`}>
      <Page size="A4" style={[styles.page, { paddingBottom: margineBasso }]} wrap>
        <PiedeDocumento righe={righePiede} companyId={p.companyId} />

        <TestataDocumento logo={p.azienda.logo_url} ragioneSociale={p.azienda.name} companyId={p.companyId} accento={evidenza}
          titolo="Riepilogo F24" sotto={[`Competenza ${p.titoloMese}`, `Versamento del ${giorno(p.dataVersamento)}`]} stato={p.statoPagamento} />

        <View style={styles.numeri}>
          <Numero etichetta="Debiti" valore={soldi(p.totaleDebiti)} />
          <Numero etichetta="Crediti compensati" valore={soldi(p.totaleCrediti)} />
          <Numero etichetta="Saldo da versare" valore={soldi(p.saldo)} accento={evidenza} />
        </View>

        <TitoloSezione accento={accento} primo>Controlli</TitoloSezione>
        <Controllo ok={p.quadraLetto} testo={p.quadraLetto ? "Le righe lette quadrano con i totali del modello del consulente." : "Le righe lette NON quadrano con i totali del modello: confronta con l'originale prima di pagare."} />
        {p.quadraCedolini != null && (
          <Controllo ok={p.quadraCedolini} testo={p.quadraCedolini
            ? `Le ritenute del modello (${soldi(p.ritenuteF24 ?? 0)}) corrispondono alle ritenute dei documenti al caricamento, inclusi eventuali collaboratori. Verificare separatamente i mastrini.`
            : `Le ritenute del modello (${soldi(p.ritenuteF24 ?? 0)}) sono diverse dall'IRPEF dei cedolini (${soldi(p.ritenuteCedolini ?? 0)}).`} />
        )}
        {(p.avvisi ?? []).map((a) => <Controllo key={a} ok={false} testo={a} />)}

        <View style={[styles.thead, { marginTop: 10 }]} wrap={false}>
          <Text style={[styles.th, styles.cCodice]}>Codice</Text>
          <Text style={[styles.th, styles.cDesc]}>Dettaglio</Text>
          <Text style={[styles.th, styles.cDebito]}>A debito</Text>
          <Text style={[styles.th, styles.cCredito]}>A credito</Text>
        </View>
        {gruppi.map((g) => (
          <View key={g.sezione}>
            <View style={styles.gruppo} wrap={false} minPresenceAhead={30}>
              <Text style={{ fontSize: tabella.corpo, fontFamily: "Helvetica-Bold", color: accento }}>{g.nome}</Text>
            </View>
            {g.righe.map((r) => (
              <View key={r.id} style={styles.tr} wrap={false}>
                <Text style={[styles.td, styles.cCodice]}>{r.codice}{r.causale ? ` ${r.causale}` : ""}</Text>
                <Text style={[styles.td, styles.cDesc, { color: colore.testoTenue }]}>{descrizioneRiga(r)}</Text>
                <Text style={[styles.td, styles.cDebito]}>{r.debito ? soldi(r.debito) : ""}</Text>
                <Text style={[styles.td, styles.cCredito]}>{r.credito ? soldi(r.credito) : ""}</Text>
              </View>
            ))}
            {g.righe.length > 1 && <View style={[styles.tr, styles.totaleSezione]} wrap={false}>
              <Text style={[styles.td, styles.cCodice, { fontFamily: "Helvetica-Bold" }]}>Totale</Text>
              <Text style={[styles.td, styles.cDesc]}>{`${g.righe.length} righe`}</Text>
              <Text style={[styles.td, styles.cDebito, { fontFamily: "Helvetica-Bold" }]}>{g.debito ? soldi(g.debito) : ""}</Text>
              <Text style={[styles.td, styles.cCredito, { fontFamily: "Helvetica-Bold" }]}>{g.credito ? soldi(g.credito) : ""}</Text>
            </View>}
          </View>
        ))}

        <View style={styles.saldoBox} wrap={false}>
          <Text style={{ fontSize: tabella.corpo + 1, fontFamily: "Helvetica-Bold", color: colore.inchiostro }}>Saldo da versare (debiti meno crediti compensati)</Text>
          <Text style={{ fontSize: tabella.corpo + 1, fontFamily: "Helvetica-Bold", color: p.pagato ? colore.positivo : colore.inchiostro }}>{soldi(p.saldo)}</Text>
        </View>

        <Text style={styles.notaTesto}>
          Riepilogo di lettura: non sostituisce il modello originale del consulente, quello consegnato alla banca. Se il modello ha più moduli, qui sono sommati. I codici senza descrizione non sono stati interpretati.
        </Text>
      </Page>
    </Document>
  );
}
