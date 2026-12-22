// src/components/orders/generali/condominio/RipartoPDF.tsx
// Il foglio per l'amministratore: i lavori sulle parti comuni e quanto tocca a ogni proprietario.
import { Document, Font, Image, Page, StyleSheet, Text, View } from "@react-pdf/renderer";
import { stiliPdf, tavolozzaPdf, type TavolozzaPdf } from "@/components/orders/generali/pdf/tavolozza";
import { formatCurrency } from "@/lib/formatters";
import { millesimiIt, type DatiRipartoPdf } from "@/lib/orders/generali/condominioDocumento";

Font.registerHyphenationCallback((word) => [word]);

const BASE = { gray50: "#f9fafb", gray200: "#e5e7eb", gray500: "#6b7280", gray700: "#374151", gray900: "#111827", white: "#ffffff" };
const creaStili = (C: typeof BASE & TavolozzaPdf) => StyleSheet.create({
  page: { fontFamily: "Helvetica", fontSize: 9, color: C.gray900, padding: 40, paddingBottom: 60 },
  testata: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", paddingBottom: 10, marginBottom: 14, borderBottom: `2pt solid ${C.navy}` },
  sinistra: { flexDirection: "row", gap: 10, flex: 1 },
  logo: { width: 44, height: 44, objectFit: "contain" },
  azienda: { fontSize: 13, fontFamily: "Helvetica-Bold", color: C.navy, marginBottom: 2 },
  meta: { fontSize: 8, color: C.gray700, lineHeight: 1.4 },
  titolo: { fontSize: 14, fontFamily: "Helvetica-Bold", color: C.navy },
  condominio: { fontSize: 13, fontFamily: "Helvetica-Bold", marginBottom: 2 },
  capitolo: { fontSize: 10, fontFamily: "Helvetica-Bold", marginTop: 14, marginBottom: 5 },
  testa: { flexDirection: "row", backgroundColor: C.navy, paddingVertical: 4, paddingHorizontal: 7 },
  th: { fontSize: 7.5, fontFamily: "Helvetica-Bold", color: C.white },
  riga: { flexDirection: "row", borderBottom: `0.25pt solid ${C.gray200}`, paddingVertical: 4, paddingHorizontal: 7 },
  totale: { flexDirection: "row", backgroundColor: C.gray50, paddingVertical: 5, paddingHorizontal: 7, fontFamily: "Helvetica-Bold" },
  largo: { flex: 1, paddingRight: 6 },
  unita: { width: 90, paddingRight: 6 },
  numero: { width: 66, textAlign: "right" },
  soldi: { width: 80, textAlign: "right" },
  nota: { fontSize: 8, color: C.gray500, marginTop: 10, lineHeight: 1.4 },
  piede: { position: "absolute", bottom: 24, left: 40, right: 40, flexDirection: "row", justifyContent: "space-between", borderTop: `0.5pt solid ${C.gray200}`, paddingTop: 6, fontSize: 7, color: C.gray500 },
});
const { stile } = stiliPdf(BASE, creaStili);
const giorno = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(0, 4)}`;

export function RipartoPDF({ d }: { d: DatiRipartoPdf }) {
  const { s } = stile(tavolozzaPdf(d.azienda));
  return (
    <Document title={`Divisione della spesa — ${d.condominio}`} author={d.azienda.nome}>
      <Page size="A4" orientation={d.tabelle.length > 3 ? "landscape" : "portrait"} style={s.page}>
        <View style={s.testata}>
          <View style={s.sinistra}>
            {d.azienda.logo ? <Image src={d.azienda.logo} style={s.logo} /> : null}
            <View style={{ flex: 1 }}>
              <Text style={s.azienda}>{d.azienda.nome}</Text>
              {d.azienda.partitaIva ? <Text style={s.meta}>P.IVA {d.azienda.partitaIva}</Text> : null}
              {d.azienda.indirizzo ? <Text style={s.meta}>{d.azienda.indirizzo}</Text> : null}
              <Text style={s.meta}>{[d.azienda.telefono, d.azienda.email].filter(Boolean).join(" · ")}</Text>
            </View>
          </View>
          <View><Text style={s.titolo}>Divisione della spesa</Text><Text style={[s.meta, { textAlign: "right" }]}>{giorno(d.data)}</Text></View>
        </View>

        <Text style={s.condominio}>{d.condominio}</Text>
        {d.amministratore ? <Text style={s.meta}>Alla cortese attenzione di {d.amministratore}</Text> : null}

        <Text style={s.capitolo}>Lavori sulle parti comuni</Text>
        <View style={s.testa}>
          <Text style={[s.th, s.largo]}>Lavoro</Text><Text style={[s.th, s.unita]}>Tabella</Text>
          <Text style={[s.th, s.soldi]}>Imponibile</Text><Text style={[s.th, s.soldi]}>IVA</Text><Text style={[s.th, s.soldi]}>Totale</Text>
        </View>
        {d.lavori.map((l, i) => (
          <View key={i} style={s.riga} wrap={false}>
            <Text style={s.largo}>{l.nome}</Text><Text style={s.unita}>{l.tabella}</Text>
            <Text style={s.soldi}>{formatCurrency(l.imponibile)}</Text><Text style={s.soldi}>{formatCurrency(l.totale - l.imponibile)}</Text><Text style={s.soldi}>{formatCurrency(l.totale)}</Text>
          </View>
        ))}
        <View style={s.totale} wrap={false}><Text style={s.largo}>Totale lavori</Text><Text style={s.soldi}>{formatCurrency(d.totale)}</Text></View>

        <Text style={s.capitolo}>Quota di ogni proprietario</Text>
        <View style={s.testa} fixed>
          <Text style={[s.th, s.largo]}>Proprietario</Text><Text style={[s.th, s.unita]}>Unità</Text>
          {d.tabelle.map((t, i) => <Text key={i} style={[s.th, s.numero]}>{d.tabelle.length === 1 ? "Millesimi" : t}</Text>)}
          <Text style={[s.th, s.soldi]}>Quota</Text>
        </View>
        {d.righe.map((r, i) => (
          <View key={i} style={s.riga} wrap={false}>
            <Text style={s.largo}>{r.nome}</Text><Text style={s.unita}>{r.unita ?? ""}</Text>
            {r.millesimi.map((m, k) => <Text key={k} style={s.numero}>{millesimiIt(m)}</Text>)}
            <Text style={s.soldi}>{formatCurrency(r.quota)}</Text>
          </View>
        ))}
        <View style={s.totale} wrap={false}>
          <Text style={s.largo}>Totale</Text><Text style={s.unita} />
          {d.totaliMillesimi.map((m, k) => <Text key={k} style={s.numero}>{millesimiIt(m)}</Text>)}
          <Text style={s.soldi}>{formatCurrency(d.totale)}</Text>
        </View>
        {d.avvisi.map((x, i) => <Text key={i} style={s.nota}>{x}</Text>)}
        <Text style={s.nota}>
          Importi IVA compresa. È una proposta calcolata sui millesimi ricevuti: la divisione definitiva la stabilisce il condominio.
        </Text>
        <View style={s.piede} fixed>
          <Text>{d.condominio}</Text><Text render={({ pageNumber, totalPages }) => `Pagina ${pageNumber} di ${totalPages}`} />
        </View>
      </Page>
    </Document>
  );
}
