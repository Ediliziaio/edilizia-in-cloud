/**
 * La scheda di una persona da stampare: per il consulente o per un controllo in cantiere. Dati, contratto, documenti con
 * le scadenze e che cosa manca. IBAN, costi, ferie e note interne non ci sono: il foglio gira di mano in mano.
 */
import React from "react";
import { Document, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { PiedeDocumento, TestataDocumento, TitoloSezione, accentoPdf, colore, evidenzaPdf, margineInferioreDocumento, st } from "@/components/documenti/stileDocumentoPdf";

export interface SchedaPersonaProps {
  azienda: { name: string; logo_url?: string | null; colore?: string | null; coloreSecondario?: string | null };
  societarie?: string[];
  companyId: string;
  nome: string;
  sotto: string;
  stampata: string;
  sezioni: { titolo: string; voci: [string, string][] }[];
  documenti: { nome: string; tipo: string; scade: string; stato: string; attenzione: boolean }[];
  mancano: string[];
}

const s = StyleSheet.create({
  voci: { flexDirection: "row", flexWrap: "wrap" },
  voce: { width: "50%", paddingRight: 12, marginBottom: 6 },
  cNome: { width: "44%" }, cTipo: { width: "24%" }, cScade: { width: "16%" }, cStato: { width: "16%" },
  manca: { marginTop: 8, color: colore.avviso, fontFamily: "Helvetica-Bold", fontSize: 9 },
});

export function SchedaPersonaPDF(p: SchedaPersonaProps) {
  const accento = accentoPdf(p.companyId, p.azienda.colore);
  const evidenza = evidenzaPdf(p.companyId, { marchio: p.azienda.colore, secondario: p.azienda.coloreSecondario });
  const piede = p.societarie?.length ? p.societarie : [p.azienda.name];
  return (
    <Document title={`Scheda ${p.nome}`} author={p.azienda.name}>
      <Page size="A4" style={[st.pagina, { paddingBottom: margineInferioreDocumento(p.companyId, piede.length, true) }]} wrap>
        <PiedeDocumento righe={piede} companyId={p.companyId} riferimento={`Stampata il ${p.stampata} · contiene dati personali`} />
        <TestataDocumento logo={p.azienda.logo_url} ragioneSociale={p.azienda.name} companyId={p.companyId} accento={evidenza} titolo={p.nome} sotto={[p.sotto]} />
        {p.sezioni.filter((x) => x.voci.length).map((x, i) => (
          <View key={x.titolo}>
            <TitoloSezione accento={accento} primo={i === 0}>{x.titolo}</TitoloSezione>
            <View style={s.voci}>{x.voci.map(([nome, valore]) => (
              <View key={nome} style={s.voce} wrap={false}><Text style={st.rEtichetta}>{nome}</Text><Text style={st.rValore}>{valore}</Text></View>
            ))}</View>
          </View>
        ))}
        <TitoloSezione accento={accento}>Documenti e scadenze</TitoloSezione>
        {p.documenti.length === 0 ? <Text style={st.nota}>Nessun documento registrato.</Text> : <>
          <View style={st.tTesta} wrap={false}>
            <Text style={[st.tTestaTesto, s.cNome]}>Documento</Text><Text style={[st.tTestaTesto, s.cTipo]}>Tipo</Text>
            <Text style={[st.tTestaTesto, s.cScade]}>Scade il</Text><Text style={[st.tTestaTesto, s.cStato]}>Stato</Text>
          </View>
          {p.documenti.map((d, i) => (
            <View key={i} style={st.tRiga} wrap={false}>
              <Text style={[st.tCella, s.cNome]}>{d.nome}</Text><Text style={[st.tCella, s.cTipo]}>{d.tipo}</Text>
              <Text style={[st.tCella, s.cScade]}>{d.scade}</Text>
              <Text style={[st.tCella, s.cStato, d.attenzione ? { color: colore.avviso, fontFamily: "Helvetica-Bold" } : {}]}>{d.stato}</Text>
            </View>
          ))}
        </>}
        {p.mancano.length > 0 && <Text style={s.manca}>Mancano: {p.mancano.join(", ")}</Text>}
      </Page>
    </Document>
  );
}
