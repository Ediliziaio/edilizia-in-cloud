/**
 * Come si apre l'assistenza di Edilizia in Cloud. La finestra vive nel guscio (`CompanyLayout`) perché resta aperta
 * cambiando pagina; da telefono il suo pulsante sta nelle Impostazioni, non più in testata (Florin, 25/12/2026).
 * Vuoto: questa persona non ha l'assistenza.
 */
import { createContext } from "react";

export const AssistenzaApp = createContext<{ apri: () => void; daLeggere: number } | null>(null);
