import marketing from "./marketing.webp";
import base from "./aree.webp";
import extra from "./servizi.webp";
import type { Scheda } from "./modello";
export function Foto({ s }: { s: Pick<Scheda, "foto" | "copertina"> }) {
  const i = s.foto ?? 20,
    j = i < 6 ? i : i - 6,
    colonne = i < 6 ? 2 : 4,
    righe = i < 6 ? 3 : 4;
  const copertina = s.copertina || (i === 4 ? marketing : undefined);
  return (
    <div
      aria-hidden
      className="relative overflow-hidden bg-muted"
      style={{ aspectRatio: "3.15" }}
    >
      {copertina ? (
        <img alt="" className="h-full w-full object-cover" src={copertina} />
      ) : (
        <img
          alt=""
          src={i < 6 ? base : extra}
          className="absolute max-w-none"
          style={{
            width: colonne * 102 + "%",
            left: -(j % colonne) * 102 - 1 + "%",
            top: "50%",
            transform:
              "translateY(-" +
              ((Math.floor(j / colonne) + 0.5) * 100) / righe +
              "%)",
          }}
        />
      )}
    </div>
  );
}
