import { Image, Text, View } from "@react-pdf/renderer";
import type { SrPercorsoFase } from "@/types/serramenti";
import type { FotoPianoLavoriPdf } from "@/lib/serramenti/fotoPianoLavoriPdf";
import { altezzaTesto } from "@/components/preventivi/pdf/misuraTesto";
import { UTILE_PAGINA } from "./impaginaSerramento";

/** Una riga per fase. Il numero identifica la fase, non le singole attività. */
export function PercorsoVerticalePdf({
  fasi,
  colore,
  foto,
}: {
  fasi: SrPercorsoFase[];
  colore: string;
  foto?: FotoPianoLavoriPdf | null;
}) {
  const compatto = fasi.length > 4 || !!foto?.personalizzata;
  const immagini = !!foto?.fasi.some(Boolean);
  const altezza = compatto ? 69 : 100;
  const corpo = compatto ? 10 : 10.5;
  const spazio = compatto ? 8 : 13;
  return (
    <View>
      {foto?.personalizzata && (
        <Image
          src={foto.personalizzata}
          style={{
            width: "100%",
            height: 112,
            objectFit: "cover",
            marginBottom: 10,
          }}
        />
      )}
      {fasi.map((fase, i) => {
        const src = foto?.fasi[i];
        const larghezza = UTILE_PAGINA - 75 - (src ? 181 : 0);
        const lunga =
          altezzaTesto(fase.nome, larghezza, "Helvetica-Bold", 16, 1.2) +
            fase.step.reduce(
              (h, s) =>
                h +
                altezzaTesto(s, larghezza - 14, "Helvetica", corpo, 1.45) +
                2,
              0,
            ) >
          490;
        return (
          <View
            key={i}
            wrap={lunga}
            style={{
              flexDirection: "row",
              paddingVertical: spazio,
              borderTopWidth: 0.6,
              borderTopColor: "#D3DFDF",
              minHeight: altezza + 2 * spazio,
            }}
          >
            <View style={{ width: 57 }}>
              <Text
                style={{
                  fontFamily: "Times-Italic",
                  fontSize: 26,
                  color: colore,
                }}
              >
                {String(i + 1).padStart(2, "0")}
              </Text>
              {i < fasi.length - 1 && (
                <View
                  style={{
                    width: 1,
                    backgroundColor: colore,
                    marginTop: 8,
                    marginLeft: 12,
                    flexGrow: 1,
                    opacity: 0.35,
                  }}
                />
              )}
            </View>
            <View style={{ flex: 1, paddingRight: 14 }}>
              <Text
                minPresenceAhead={18}
                style={{
                  fontFamily: "Helvetica-Bold",
                  fontSize: compatto ? 13 : 16,
                  lineHeight: 1.2,
                  color: colore,
                  marginBottom: compatto ? 5 : 9,
                }}
              >
                {fase.nome}
              </Text>
              {fase.step.map((s, k) => (
                <Text
                  key={k}
                  style={{
                    fontSize: corpo,
                    color: "#34464D",
                    lineHeight: 1.45,
                    marginBottom: 1.5,
                  }}
                >
                  · {s}
                </Text>
              ))}
            </View>
            {src && (
              <Image
                src={src}
                style={{
                  width: 174,
                  height: altezza,
                  objectFit: "cover",
                  borderRadius: 3,
                }}
              />
            )}
          </View>
        );
      })}
      {(immagini || foto?.personalizzata) && foto?.illustrativa && (
        <Text style={{ fontSize: 8, color: "#58696D", marginTop: 5 }}>
          Fotografie illustrative generate con IA. Prodotti e lavorazioni sono
          quelli indicati nell’offerta.
        </Text>
      )}
    </View>
  );
}
