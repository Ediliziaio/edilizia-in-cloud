import { graficoRisultato, type ValoriRisultato } from "@/lib/orders/graficoRisultato";
import "./graficoRisultato.css";

interface Props {
  valori: ValoriRisultato;
  limite?: boolean;
  euro: (valore: number) => string;
  traduci?: (nome: string) => string;
  apri?: (key: keyof ValoriRisultato) => void;
}

export function GraficoRisultato({ valori, limite, euro, apri, traduci = (s) => s }: Props) {
  return (
    <div className="ce-grafico" role="group" aria-label={traduci("Dal ricavo al risultato")}>
      {graficoRisultato(valori, limite).map((r) => {
        const nome = traduci(r.nome);
        const importo = (r.valore < 0 ? "−" : "") + euro(Math.abs(r.valore));
        const contenuto = (
          <>
            <span>{nome}</span>
            <span className="ce-traccia" aria-hidden="true">
              <i style={{ left: r.sinistra + "%", width: r.larghezza + "%", background: r.colore }} />
              {r.zero > 0 && r.zero < 100 && <i className="ce-zero" style={{ left: r.zero + "%" }} />}
            </span>
            <strong style={r.key.startsWith("margine") ? { color: r.colore } : undefined}>{importo}</strong>
          </>
        );
        return apri ? (
          <button
            className="ce-barra"
            key={r.key}
            type="button"
            aria-label={traduci("Apri dettaglio") + " · " + nome + " · " + importo}
            onClick={() => apri(r.key)}
          >
            {contenuto}
          </button>
        ) : (
          <div key={r.key} className="ce-barra">
            {contenuto}
          </div>
        );
      })}
    </div>
  );
}
