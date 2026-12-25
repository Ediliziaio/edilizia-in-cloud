/**
 * La pagina di una dashboard: i suoi blocchi, disposti come li vuole chi la usa (23/12/2026).
 * Vale per le quattro del Cruscotto e per quelle create: numeri e riquadri arrivano dalle aree
 * (`AreeInUso`), ordine e larghezza dai blocchi salvati, le righe della pagina da `disponiPannelli`.
 */
import { LayoutGrid, Lock, Monitor, Wallet } from "lucide-react";
import type { AreePronte } from "@/components/dashboard/AreeInUso";
import { presente } from "@/components/dashboard/areaPronta";
import { NumeroMetrica, RiquadroMetrica } from "@/components/dashboard/BloccoMetrica";
import { NumeroChiave, PaginaVuota, Pannello } from "@/components/dashboard/PezziCruscotti";
import { daMostrare } from "@/components/dashboard/vistaBlocchi";
import { Skeleton } from "@/components/ui/skeleton";
import { useIsMobile } from "@/hooks/use-mobile";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { definizioneNumero, definizioneRiquadro, formaBlocco, type Blocco, type VoceNumero } from "@/lib/cruscotto/blocchi";
import { disponiPannelli, type DefPannello } from "@/lib/cruscotto/pannelli";
import { TINTA_SCHEDA, type Tinta } from "@/lib/cruscotto/tinte";
import { cn } from "@/lib/utils";

const PILA = "flex min-w-0 flex-col gap-3";
/** L'ultimo della colonna più corta arriva in fondo: le due colonne finiscono alla stessa altezza. */
const FINO_IN_FONDO = "[&>*:last-child]:flex [&>*:last-child]:flex-1 [&>*:last-child]:flex-col [&>*:last-child>*]:flex-1";

/** Un numero solo, com'è nella pagina. */
export function NumeroVivo({ voce, aree }: { voce: VoceNumero; aree: AreePronte }) {
  const t = useT();
  if ("widget" in voce) return <NumeroMetrica widget={voce.widget} esito={aree.metriche[voce.id]} />;
  const pronto = aree.pronte[voce.area]?.numeri[voce.numero];
  if (presente(pronto)) return <>{pronto}</>;
  return <NumeroChiave attesa icona={LayoutGrid} tinta={TINTA_SCHEDA[voce.area]} nome={t(definizioneNumero(voce.area, voce.numero)?.nome ?? "")} valore="" />;
}

/** Quante caselle in fila quando il riquadro è largo: mai una riga con un numero solo. */
const COLONNE_LARGHE: Record<number, string> = {
  1: "xl:grid-cols-1", 2: "xl:grid-cols-2", 3: "xl:grid-cols-3", 4: "xl:grid-cols-4", 5: "xl:grid-cols-5",
  6: "xl:grid-cols-3", 7: "xl:grid-cols-4", 8: "xl:grid-cols-4",
};

function RiquadroNumeri({ blocco: b, aree, tinta }: { blocco: Extract<Blocco, { tipo: "numeri" }>; aree: AreePronte; tinta: Tinta }) {
  const t = useT();
  const di = new Set(b.voci.map((v) => ("area" in v ? v.area : null)));
  const [unica] = di;
  const area = di.size === 1 ? unica : null;
  const conIva = b.voci.some((v) => "area" in v && definizioneNumero(v.area, v.numero)?.ivato);
  const quanti = b.voci.length;
  const largo = !!b.largo || quanti > 4;
  return (
    <Pannello
      icona={area === "economico" ? Wallet : LayoutGrid}
      tinta={area ? TINTA_SCHEDA[area] : tinta}
      titolo={t(b.titolo || "In sintesi")}
      nota={conIva ? t("IVA inclusa") : undefined}
    >
      <div
        className={cn(
          "grid flex-1 grid-cols-2 gap-2 [&>*:last-child:nth-child(odd)]:col-span-2",
          largo && COLONNE_LARGHE[Math.min(quanti, 8)],
          largo && (quanti === 7 ? "" : "xl:[&>*:last-child:nth-child(odd)]:col-span-1"),
        )}
      >
        {b.voci.map((v) => <NumeroVivo key={v.id} voce={v} aree={aree} />)}
      </div>
    </Pannello>
  );
}

/** Il posto di un riquadro che sta arrivando: chi usa un lettore di schermo sa già quale. */
function InArrivo({ nome }: { nome: string }) {
  return (
    <section aria-busy="true" aria-label={nome} className="rounded-xl border bg-card p-3">
      <Skeleton className="h-7 w-44" />
      <Skeleton className="mt-3 h-36 w-full rounded-lg" />
    </section>
  );
}

/** Un blocco solo, com'è nella pagina. */
export function BloccoVivo({ blocco: b, aree, tinta = "blu" }: { blocco: Blocco; aree: AreePronte; tinta?: Tinta }) {
  const t = useT();
  if (b.tipo === "titolo") return <h2 className="px-1 pt-1.5 text-base font-bold leading-tight text-foreground">{b.titolo}</h2>;
  if (b.tipo === "numeri") return <RiquadroNumeri blocco={b} aree={aree} tinta={tinta} />;
  if (b.tipo === "widget") return <RiquadroMetrica widget={b.widget} esito={aree.metriche[b.id]} />;
  const pronto = aree.pronte[b.area]?.pannelli[b.riquadro];
  return presente(pronto) ? <>{pronto}</> : <InArrivo nome={t(definizioneRiquadro(b.area, b.riquadro)?.nome ?? "")} />;
}

/** Niente da disegnare: è vuota, non è per chi guarda, o si legge solo da una scrivania. */
function NienteDaVedere({ blocchi, aree, telefono }: { blocchi: readonly Blocco[]; aree: AreePronte; telefono: boolean }) {
  const t = useT();
  if (blocchi.length === 0) {
    return <PaginaVuota icona={LayoutGrid}>{telefono ? t("Questa dashboard è vuota.") : t("Questa dashboard è vuota: aggiungi i riquadri che ti servono da «Modifica».")}</PaginaVuota>;
  }
  if (telefono && daMostrare(blocchi, aree, false).length > 0) return <PaginaVuota icona={Monitor}>{t("Questa dashboard si guarda dal computer.")}</PaginaVuota>;
  // Una lettura non riuscita l'ha già detta il suo avviso: non è un accesso mancante.
  if (Object.values(aree.pronte).some((a) => presente(a?.avviso))) return null;
  return <PaginaVuota icona={Lock}>{t("Non hai accesso ai dati di questa dashboard.")}</PaginaVuota>;
}

export function Blocchi({ blocchi, aree, tinta }: { blocchi: readonly Blocco[]; aree: AreePronte; tinta?: Tinta }) {
  const telefono = useIsMobile();
  const visti = daMostrare(blocchi, aree, telefono);
  if (visti.length === 0) return <NienteDaVedere blocchi={blocchi} aree={aree} telefono={telefono} />;

  const perId = new Map(visti.map((b) => [b.id, b]));
  // Un riquadro che non ha niente da dire si toglie da sé: il suo posto non deve lasciare un vuoto.
  const disegna = (d: DefPannello) => (
    <div key={d.id} data-riquadro={d.id} className="min-w-0 empty:hidden [&:has(>[data-visto]:empty)]:hidden">
      <BloccoVivo blocco={perId.get(d.id)!} aree={aree} tinta={tinta} />
    </div>
  );
  const forme = visti.map((b) => formaBlocco(b));
  if (telefono) return <div className={PILA}>{forme.map(disegna)}</div>;
  return (
    <div className={PILA}>
      {disponiPannelli(forme).map((b) => {
        const chiave = [...b.sinistra, ...b.destra].map((d) => d.id).join("+");
        if (b.destra.length === 0) return b.sinistra.map(disegna);
        // Alla pari: stessa altezza riga per riga. Altrimenti due colonne, ogni riquadro alto quanto serve.
        if (b.tipo === "pari") {
          return <div key={chiave} className="grid gap-3 xl:grid-cols-2 [&>*]:flex [&>*]:flex-col [&>*>*]:flex-1">{disegna(b.sinistra[0])}{disegna(b.destra[0])}</div>;
        }
        return (
          <div key={chiave} className="grid gap-3 xl:grid-cols-2">
            <div className={cn(PILA, FINO_IN_FONDO)}>{b.sinistra.map(disegna)}</div>
            <div className={cn(PILA, FINO_IN_FONDO)}>{b.destra.map(disegna)}</div>
          </div>
        );
      })}
    </div>
  );
}
