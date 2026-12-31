import {
  Mail,
  FileText,
  Scale,
  Landmark,
  Megaphone,
  MessagesSquare,
  Target,
  type LucideIcon,
} from "lucide-react";
export const proposte: Record<string, [LucideIcon, string, string]> = {
  Sollecito: [
    Mail,
    "Chiedi come ricordare al cliente la scadenza già superata.",
    "",
  ],
  Diffida: [
    FileText,
    "Valuta con il legale una richiesta formale di pagamento.",
    "",
  ],
  "Recupero stragiudiziale": [
    Scale,
    "Esplora un accordo, anche con pagamenti a rate.",
    "",
  ],
  "Decreto ingiuntivo": [
    Landmark,
    "Fai esaminare i documenti prima di valutare il ricorso.",
    "",
  ],
  "Campagne pubblicitarie": [
    Megaphone,
    "Raggiungi chi cerca un intervento nella tua zona.",
    "Vorrei ricevere più richieste per ristrutturazioni complete.",
  ],
  "Gestione social": [
    MessagesSquare,
    "Mostra il prima e il dopo dei tuoi cantieri con foto e video.",
    "Vorrei mostrare il prima e dopo dei nostri cantieri su Instagram.",
  ],
  "Strategia commerciale": [
    Target,
    "Segui i contatti dal primo messaggio al preventivo.",
    "Vorrei trasformare più sopralluoghi in contratti firmati.",
  ],
};
