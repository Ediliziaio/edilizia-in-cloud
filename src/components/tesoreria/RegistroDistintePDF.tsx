/**
 * Il registro delle distinte come documento (07/12/2026).
 *
 * «Mancano il PDF con la testata societaria, nello stile unico dei documenti,
 * non un CSV che il commercialista deve impaginare; e l'export dell'intero
 * periodo in un file solo.» Questo è il PDF: le distinte del periodo una per
 * riga con il loro addebito, e sotto gli effetti raggruppati per distinta —
 * cioè esattamente quello che un terzo chiede quando domanda «fatemi vedere
 * cosa vi ha ritirato la banca».
 *
 * Numeri e righe arrivano da `distinte_export` e dal registro: qui non si
 * calcola niente oltre ai totali di colonna, o il foglio e la pagina
 * direbbero due cose diverse.
 */
import { Document, Page, Text, View } from "@react-pdf/renderer";
import {
  PiedeDocumento, TestataDocumento, accentoPdf, colore, margineInferioreDocumento, st, tabella,
} from "@/components/documenti/stileDocumentoPdf";
import { formatCurrency } from "@/lib/formatters";
import { nomeStrumento, type ExportPeriodo, type RigaInsoluto } from "@/lib/finance/registroDistinte";

export interface DatiRegistroPdf {
  azienda: string;
  companyId: string | null;
  dal: string;
  al: string;
  periodo: string;
  esportato: ExportPeriodo;
  insoluti: RigaInsoluto[];
}

/* Lo stesso formato della pagina: `formatCurrency` forza il separatore delle
   migliaia, che il CLDR italiano omette sotto le cinque cifre — scritto a mano
   qui, il documento mostrava «8326,50 €» accanto a «45.774,09 €». */
const euro = (n: number) => formatCurrency(Number(n || 0));

const data = (s: string | null | undefined) => {
  if (!s) return "";
  const [a, m, g] = s.slice(0, 10).split("-");
  return g && m && a ? `${g}/${m}/${a}` : s;
};

/* Le larghezze: il fornitore è la colonna che si legge, gli importi non si
   troncano mai. Somma 100. */
const c = {
  data: { width: "11%" },
  fornitore: { width: "31%" },
  fattura: { width: "13%" },
  scadenza: { width: "12%" },
  commessa: { width: "20%" },
  importo: { width: "13%", textAlign: "right" as const },
};

export function RegistroDistintePDF({ dati: d }: { dati: DatiRegistroPdf }) {
  const accento = accentoPdf(d.companyId);
  const righe = d.esportato.righe;
  const distinte = d.esportato.distinte;
  const addebitato = distinte.reduce((s, x) => s + Number(x.importo_banca || 0), 0);
  const nostro = righe.reduce((s, x) => s + Number(x.importo || 0), 0);
  const capitaleInsoluto = d.insoluti.filter((i) => !i.commissione).reduce((s, i) => s + Number(i.importo || 0), 0);
  const commissioniInsoluto = d.insoluti.filter((i) => i.commissione).reduce((s, i) => s + Number(i.importo || 0), 0);

  /* Gli effetti sotto la loro distinta: un foglio ordinato per data in cui ogni
     blocco chiude col suo totale è la forma in cui questo documento si
     controlla, riga per riga, contro l'estratto conto. */
  const perDistinta = distinte.map((x) => ({
    ...x,
    effetti: righe.filter((r) => r.movimento_id === x.movimento_id),
  }));

  return (
    <Document title={`Distinte Ri.Ba. e RID ${d.dal} ${d.al}`} author={d.azienda} producer="Edilizia in Cloud">
      <Page size="A4" style={[st.pagina, { paddingBottom: margineInferioreDocumento(d.companyId, 1) }]}>
        <PiedeDocumento righe={[d.azienda]} companyId={d.companyId} />
        <TestataDocumento
          fixed
          ragioneSociale={d.azienda}
          companyId={d.companyId}
          accento={accento}
          titolo="Distinte Ri.Ba. e RID"
          sotto={[d.periodo, `dal ${data(d.dal)} al ${data(d.al)}`, `${distinte.length} distinte · ${righe.length} effetti`]}
        />

        {/* I tre numeri in testa, gli stessi della pagina. */}
        <View style={{ flexDirection: "row", gap: 8, marginBottom: 10 }}>
          {[
            { e: "Addebitato dalla banca", v: euro(addebitato) },
            { e: "Nelle nostre Ri.Ba.", v: euro(nostro) },
            { e: "Differenza", v: euro(nostro - addebitato) },
          ].map((x) => (
            <View key={x.e} style={[st.riquadro, { flex: 1 }]}>
              <Text style={st.rEtichetta}>{x.e}</Text>
              <Text style={st.rNumero}>{x.v}</Text>
            </View>
          ))}
        </View>

        {/* Gli insoluti prima di tutto: sono soldi tornati indietro, e un
            documento che li mette in fondo li fa leggere a nessuno. */}
        {d.insoluti.length > 0 && (
          <View style={[st.riquadro, { marginBottom: 10 }]} wrap={false}>
            <Text style={st.rEtichetta}>Tornate indietro (insoluti)</Text>
            <Text style={st.rValore}>
              {euro(capitaleInsoluto)}
              {commissioniInsoluto > 0 ? ` · ${euro(commissioniInsoluto)} di spese bancarie` : ""}
            </Text>
            {d.insoluti.map((i) => (
              <Text key={i.movimento_id} style={[st.nota, { marginTop: 2 }]}>
                {data(i.data)} · {euro(i.importo)}
                {i.commissione ? " (spese)" : ""}
                {i.distinta_data ? ` · dalla distinta ${nomeStrumento(i.distinta_strumento ?? "riba")} del ${data(i.distinta_data)}` : ""}
              </Text>
            ))}
          </View>
        )}

        {perDistinta.map((x) => (
          <View key={x.movimento_id} style={{ marginBottom: 8 }}>
            <View style={st.tGruppo} wrap={false} minPresenceAhead={40}>
              <Text style={[st.tGruppoTesto, { flex: 1 }]}>
                {nomeStrumento(x.strumento)} del {data(x.data)} · {x.effetti.length} effetti
              </Text>
              <Text style={[st.tGruppoTesto, { width: "20%", textAlign: "right" }]}>{euro(x.importo_banca)}</Text>
            </View>
            {x.effetti.length === 0 ? (
              <Text style={[st.nota, { paddingVertical: 3, paddingHorizontal: tabella.paddingOrizzontale }]}>
                Nessuna nostra Ri.Ba. corrisponde a questo addebito.
              </Text>
            ) : (
              <>
                <View style={st.tTesta} wrap={false}>
                  <Text style={[st.tTestaTesto, c.data]}>Scadenza</Text>
                  <Text style={[st.tTestaTesto, c.fornitore]}>Fornitore</Text>
                  <Text style={[st.tTestaTesto, c.fattura]}>Fattura</Text>
                  <Text style={[st.tTestaTesto, c.scadenza]}>Data fatt.</Text>
                  <Text style={[st.tTestaTesto, c.commessa]}>Commessa</Text>
                  <Text style={[st.tTestaTesto, c.importo]}>Importo</Text>
                </View>
                {x.effetti.map((r, i) => (
                  <View key={`${r.movimento_id}-${r.numero_fattura ?? ""}-${i}`} style={st.tRiga} wrap={false}>
                    <Text style={[st.tCella, c.data]}>{data(r.scadenza)}</Text>
                    <Text style={[st.tCella, c.fornitore]}>{r.fornitore ?? "—"}</Text>
                    <Text style={[st.tCella, c.fattura]}>
                      {r.numero_fattura ?? "—"}{r.numero_rata ? ` (r. ${r.numero_rata})` : ""}
                    </Text>
                    <Text style={[st.tCella, c.scadenza]}>{data(r.data_fattura)}</Text>
                    <Text style={[st.tCella, c.commessa]}>{r.commessa ?? ""}</Text>
                    <Text style={[st.tCella, c.importo]}>{euro(r.importo)}</Text>
                  </View>
                ))}
                <View style={st.tTotale} wrap={false}>
                  <Text style={[st.tTotaleTesto, { flex: 1 }]}>Totale degli effetti</Text>
                  <Text style={[st.tTotaleTesto, c.importo]}>
                    {euro(x.effetti.reduce((s, r) => s + Number(r.importo || 0), 0))}
                  </Text>
                </View>
              </>
            )}
          </View>
        ))}

        {distinte.length === 0 && (
          <Text style={st.nota}>Nessuna distinta ritirata in questo periodo.</Text>
        )}

        <Text style={[st.nota, { marginTop: 10, color: colore.testoTenue }]}>
          Una Ri.Ba. appartiene alla distinta che la ritira entro sette giorni dalla sua scadenza.
          Gli importi sono quelli registrati in contabilità alla data di stampa.
        </Text>
      </Page>
    </Document>
  );
}
