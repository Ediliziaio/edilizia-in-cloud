import { verifiedFishCustomer } from "./fishCaseMemory.ts";
import { customerIdentityText } from "./fishCustomerTools.ts";

export const identityPrompt = {
  trovato: false,
  verificato: false,
  risposta:
    "Chiedi al chiamante di dichiarare nome completo e indirizzo del lavoro, senza suggerirli. Se non coincidono, proponi una verifica dell’ufficio senza comunicare dati.",
};
export async function voiceIdentity(
  db: { rpc: unknown },
  company: string,
  phone: string,
  params: Record<string, unknown>,
  turns?: Array<{ role: string; content?: string; text?: string }>,
) {
  const name = customerIdentityText(params.nome),
    address = customerIdentityText(params.indirizzo);
  if (!/^\+[1-9]\d{6,14}$/.test(phone) || !name || !address) return false;
  if (turns) {
    const said = customerIdentityText(
      turns
        .filter((t) => t.role === "user")
        .map((t) => t.content || t.text || "")
        .join(" "),
    );
    if (!said.includes(name) || !said.includes(address)) return false;
  }
  return !!(await verifiedFishCustomer(db, company, phone, params));
}
