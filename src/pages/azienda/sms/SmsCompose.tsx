/**
 * @file SmsCompose.tsx
 * @description Form composizione e invio SMS manuale transazionale.
 * @date 2026-04-07
 */

import { useState } from "react";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { Send, Info } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { TestoCheCresce } from "@/components/ui/testo-che-cresce";
import { Label } from "@/components/ui/label";
import { useSendSms } from "@/hooks/useSendSms";
import { calcolaPartiSms } from "@/lib/sms-utils";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

const schema = z.object({
  to_number: z
    .string()
    .min(1, "Numero obbligatorio")
    .regex(/^(\+39)?[0-9]{9,10}$/, "Inserisci un numero italiano valido (es. +393331234567)"),
  body: z
    .string()
    .min(1, "Il messaggio non può essere vuoto")
    .max(1600, "Messaggio troppo lungo"),
});

type FormValues = z.infer<typeof schema>;

export function SmsCompose() {
  const t = useT();
  const { sendSms, isPending, canSend } = useSendSms();
  const [charCount, setCharCount] = useState(0);

  const {
    register,
    handleSubmit,
    reset,
    watch,
    formState: { errors },
  } = useForm<FormValues>({
    resolver: zodResolver(schema),
    defaultValues: { to_number: "", body: "" },
  });

  const bodyValue = watch("body");
  const partiSms = calcolaPartiSms(bodyValue ?? "");

  const onSubmit = (values: FormValues) => {
    sendSms(
      { to_number: values.to_number, body: values.body },
      { onSuccess: () => { reset(); setCharCount(0); } }
    );
  };

  return (
    <Card>
      <CardHeader className="max-md:p-3 max-md:pb-2">
        <CardTitle className="flex items-center gap-2 text-lg max-md:text-sm">
          <Send className="h-5 w-5 text-eic-navy max-md:hidden" />
          {t("Nuovo SMS")}
        </CardTitle>
      </CardHeader>
      <CardContent className="max-md:p-3 max-md:pt-0">
        <form onSubmit={handleSubmit(onSubmit)} className="space-y-5 max-md:space-y-3">
          {/* Destinatario */}
          <div className="space-y-1.5">
            <Label htmlFor="to_number">{t("Numero destinatario")}</Label>
            <Input
              id="to_number"
              type="tel"
              inputMode="tel"
              autoComplete="tel"
              placeholder="+39 333 123 4567"
              {...register("to_number")}
              className={errors.to_number ? "border-red-400" : ""}
            />
            {errors.to_number && (
              <p className="text-xs text-red-600">{t(errors.to_number.message ?? "")}</p>
            )}
          </div>

          {/* Messaggio */}
          <div className="space-y-1.5">
            <Label htmlFor="body">{t("Messaggio")}</Label>
            <TestoCheCresce
              id="body"
              placeholder={t("Scrivi il testo del messaggio SMS...")}
              minRighe={4} maxAltezza={320}
              value={bodyValue ?? ""}
              {...register("body", {
                onChange: (e) => setCharCount(e.target.value.length),
              })}
              className={errors.body ? "border-red-400" : ""}
            />
            {errors.body && (
              <p className="text-xs text-red-600">{t(errors.body.message ?? "")}</p>
            )}

            {/* Contatore caratteri */}
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              {/* Il risultato si chiama tipoCharset: con «charset» (che non esiste) la
                  scheda «Invia ora» andava in errore appena aperta. Telefono: il
                  dettaglio tecnico non serve, resta il conteggio. */}
              <span className="flex items-center gap-1 max-md:hidden">
                <Info className="h-3 w-3" />
                {t("Charset:")} {partiSms.tipoCharset.toUpperCase()}
              </span>
              <span>
                {t("{n} car. · {parti} SMS", { n: charCount, parti: partiSms.parti })}
                {partiSms.parti > 1 ? ` ${t("(messaggio multiplo)")}` : ""}
              </span>
            </div>
          </div>

          <Button
            type="submit"
            disabled={!canSend || isPending}
            className="w-full"
          >
            <Send className="h-4 w-4 mr-2" />
            {isPending ? t("Invio in corso…") : t("Invia SMS")}
          </Button>
        </form>
      </CardContent>
    </Card>
  );
}
