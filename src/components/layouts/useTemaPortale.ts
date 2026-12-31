import { useLayoutEffect } from "react";
import "@/styles/area-azienda.css";
import "@/styles/cornice-azienda.css";
import "@/styles/telefono-azienda.css";
import "@/styles/area-azienda-scuro.css";
import "@/styles/area-studio.css";

/** Anche i dialoghi e i menu fuori da main ereditano il tema del gestionale. */
export function useTemaPortale(area: "eic-studio" | "eic-agenzia") {
  useLayoutEffect(() => {
    const classi = document.body.classList;
    const aggiunte = ["eic-azienda", area].filter(c => !classi.contains(c));
    classi.add(...aggiunte);
    return () => classi.remove(...aggiunte);
  }, [area]);
}
