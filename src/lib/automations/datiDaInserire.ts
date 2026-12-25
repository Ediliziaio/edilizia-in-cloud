/** I dati che si possono inserire in un testo: il codice salvato nel passo e il nome che si legge a schermo. */
type Dato = { key: string; label: string };

export const CONTACT_VARIABLES: Dato[] = [
  { key: "contatto.full_name", label: "Nome completo" },
  { key: "contact.first_name", label: "Nome contatto" },
  { key: "contact.last_name", label: "Cognome contatto" },
  { key: "contact.email", label: "Email contatto" },
  { key: "contact.phone", label: "Telefono contatto" },
  { key: "contact.city", label: "Città" },
  { key: "contact.province", label: "Provincia" },
  { key: "contact.region", label: "Regione" },
  { key: "contact.address", label: "Indirizzo" },
  { key: "contact.postal_code", label: "CAP" },
  { key: "contact.company_name", label: "Azienda contatto" },
  { key: "contact.source", label: "Fonte contatto" },
];

export const OTHER_VARIABLES: Dato[] = [
  { key: "opportunity.name", label: "Nome opportunità" },
  { key: "opportunity.value", label: "Valore opportunità" },
  { key: "appointment.date", label: "Data appuntamento" },
  { key: "appointment.time", label: "Ora appuntamento" },
  { key: "system.today", label: "Data odierna" },
  { key: "system.company_name", label: "Nome azienda" },
];
