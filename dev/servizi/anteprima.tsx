import { createRoot } from "react-dom/client";
import "@/index.css";

const profili = [
  ["Edil Aurora", 58984],
  ["Super Admin", 58985],
  ["Cantieri Verdi", 58986],
  ["Pratica Rapida", 58988],
  ["Edilizia Legale", 58989],
] as const;

createRoot(document.getElementById("root")!).render(
  <main className="mx-auto max-w-xl space-y-4 p-8">
    <h1 className="text-2xl font-semibold">Servizi per le imprese</h1>
    <p>
      Avvia il laboratorio locale e scegli un profilo di prova. Usa solo dati
      fittizi.
    </p>
    {profili.map(([nome, porta]) => (
      <a
        key={porta}
        className="block rounded-lg border p-4 hover:bg-muted"
        href={`http://127.0.0.1:${porta}/entra`}
        target="_blank"
        rel="noopener noreferrer"
      >
        {nome}
      </a>
    ))}
  </main>,
);
