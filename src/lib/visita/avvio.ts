import { installaGuardia } from "./rete";
import { visitaInCorso } from "./visita";

const visita = visitaInCorso();
if (visita) installaGuardia(visita, import.meta.env.VITE_SUPABASE_URL, import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY);
