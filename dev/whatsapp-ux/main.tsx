import {useState} from "react";
import {createRoot} from "react-dom/client";
import {QueryClient, QueryClientProvider} from "@tanstack/react-query";
import CompanyWhatsappLocaleInbox from "@/components/whatsapp-locale/CompanyWhatsappLocaleInbox";
import {QuickContactSendDialog} from "@/components/contacts/QuickContactSendDialog";
import {MemoryRouter} from "react-router-dom";
import {Toaster} from "sonner";
import "@/index.css";
const client = new QueryClient();
function App() { const [editor,setEditor]=useState(false); return <main className="mx-auto max-w-[1500px] space-y-4 p-4 md:p-8"><p className="text-xs text-muted-foreground">Collaudo locale · Demo Azienda 2 · Dati e invii simulati</p><header className="flex items-center justify-between"><div><h1 className="text-xl font-semibold">WhatsApp Locale</h1><p className="text-sm text-muted-foreground">Conversazioni del numero aziendale collegato</p></div><button className="rounded-lg border bg-background px-4 py-2 text-sm" onClick={()=>setEditor(!editor)}>{editor ? "Torna alle conversazioni" : "Prova editor Contatta"}</button></header><CompanyWhatsappLocaleInbox companyId="demo" canSend/>{editor && <QuickContactSendDialog open onOpenChange={setEditor} name="Cliente di prova" phone="+390000000002" defaultChannel="whatsapp_locale" companyWhatsappContext={{type:"customer",id:"demo-customer"}} prefill={{waText:"Buongiorno! Il preventivo per la ristrutturazione del bagno è pronto. Quando preferisce fissare il sopralluogo?"}}/>}<Toaster/></main>; }
createRoot(document.getElementById("root")!).render(<QueryClientProvider client={client}><MemoryRouter><App/></MemoryRouter></QueryClientProvider>);
