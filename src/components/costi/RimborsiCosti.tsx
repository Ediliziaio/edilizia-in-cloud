import { Link } from "react-router-dom";
import { euro } from "@/lib/campo/spese";
import { riepilogoAnticipi, type Anticipo } from "@/lib/costi/controlliSpese";

export function RimborsiCosti({
  righe,
  tesoreria,
  apri,
  visibili,
}: {
  visibili: string[];
  righe: (Anticipo & { persona: string; esito: string })[];
  tesoreria: boolean;
  apri: (id: string) => void;
}) {
  const gruppi = riepilogoAnticipi(righe);
  return (
    <section className="sr-scheda">
      <div className="sr-testa">
        <h3>Anticipi del mese</h3>
        {tesoreria && (
          <Link className="sr-btn" to="/azienda/tesoreria?tab=note-spese">
            Tesoreria · Note spese ↗
          </Link>
        )}
      </div>
      {!gruppi.length && <p>Nessun anticipo personale nel periodo.</p>}
      {gruppi.map((g) => (
        <details className="sr-anticipo" key={g.righe[0].user_id}>
          <summary>
            <strong>{g.nome}</strong>
            <span>
              In verifica <b>{euro(g.attesa / 100)}</b>
            </span>
            <span>
              Rimborsati <b>{euro(g.pagato / 100)}</b>
            </span>
            <span>
              Da rimborsare <b>{euro(g.aperto / 100)}</b>
            </span>
            {g.incerto > 0 && <span>Da controllare {euro(g.incerto / 100)}</span>}
          </summary>
          {g.righe.map((r) => (
            <div key={r.id}>
              <span>
                {r.giorno.split("-").reverse().join("/")} · {r.descrizione}
              </span>
              <span>
                {r.esito} · {euro(r.importo)}
              </span>
              {r.company_cost_id && visibili.includes(r.company_cost_id) && (
                <button className="underline" onClick={() => apri(r.company_cost_id!)}>
                  Vedi spesa
                </button>
              )}
            </div>
          ))}
        </details>
      ))}
    </section>
  );
}
