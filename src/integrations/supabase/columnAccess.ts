// Schemi con permessi per colonna espongono quotes.has_signature_token
// (booleano generato) al posto del link privato. I permessi restano sul server.
export const restrictedColumns = import.meta.env.VITE_SUPABASE_RESTRICTED_COLUMNS === "true";
