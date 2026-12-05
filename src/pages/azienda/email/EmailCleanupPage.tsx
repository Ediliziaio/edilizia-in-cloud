import { ArrowLeft } from "lucide-react";
import { Link } from "react-router-dom";
import { BonificaPanel } from "@/components/email-ai/BonificaPanel";
import { usePermissions } from "@/hooks/usePermissions";
import { canEnterEmail } from "@/lib/authorization/emailAccess";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

/** The existing mailbox operation has its own entry, independent of AI rules. */
export default function EmailCleanupPage() {
  const permissions = usePermissions();
  const t = useT();
  return (
    <div className="mx-auto w-full max-w-3xl space-y-4 p-4 sm:p-6">
      <header className="flex items-center gap-3">
        {canEnterEmail(permissions) && (
          <Link
            to="/azienda/email"
            aria-label={t("Torna alla casella")}
            className="inline-flex size-9 items-center justify-center rounded-full border"
          >
            <ArrowLeft className="size-4" />
          </Link>
        )}
        <h1 className="text-xl font-semibold">{t("Bonifica")}</h1>
      </header>
      <BonificaPanel />
    </div>
  );
}
