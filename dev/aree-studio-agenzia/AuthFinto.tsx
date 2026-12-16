import { createContext } from "react";
const auth = {
  user: { id: "demo", email: "demo@esempio.it" }, profile: { first_name: "Giulia", last_name: "Esempio", avatar_url: null as string | null }, role: "accountant", isLoading: false, 
  multiCompanyAccesses: ["Edil Nord Esempio Srl", "Serramenti Prova Snc", "Impianti Demo Srl", "Coperture Campione Srl", "Bagni Modello"].map((name, i) => ({ company_id: `az-${i}`, access_role: "company_staff", company: { id: `az-${i}`, name } })) as unknown[],
  signOut: async () => {},
  switchMultiCompany: async (id: string) => { sessionStorage.setItem("multi_company_selected", id); },
};
export const AuthContext = createContext(auth);
export const useAuth = () => auth;
export const useAuthSelector = <T,>(s: (a: typeof auth) => T) => s(auth);
export const useAuthUser = () => auth;
