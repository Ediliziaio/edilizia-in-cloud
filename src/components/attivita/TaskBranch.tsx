import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { Link } from "react-router-dom";
import { actions, mail, type MailRow } from "@/lib/attivita/collaboration";
import { useT } from "@/lib/campo/lingua/LinguaCampo";
import { officeStatus } from "@/lib/orders/officeWorkspace";

type Props = {
  company: string;
  scope: string;
  row?: MailRow;
  children: ReactNode;
  path?: string[];
};
export function TaskBranch({
  company,
  scope,
  row,
  children,
  path = [],
}: Props) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const [page, setPage] = useState(0);
  const id = row?.id;
  const q = useQuery({
    queryKey: ["task-children", "tree", company, scope, id, page],
    enabled: !!id && !!row?.children && open,
    gcTime: 0,
    retry: false,
    queryFn: async () => {
      const links = (await actions(company, id!)).filter(
        (a) => a.kind === "delegate",
      );
      const batch = links.slice(page * 20, page * 20 + 20);
      const visible = await mail(
        company,
        "rows",
        0,
        batch.map((x) => x.id),
      );
      return { rows: visible, more: links.length > (page + 1) * 20 };
    },
  });
  if (!row?.children || path.includes(row.id)) return <>{children}</>;
  const next = [...path, row.id];
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1">
        <button
          type="button"
          className="inline-flex min-h-11 w-8 shrink-0 items-center justify-center rounded-md hover:bg-muted"
          aria-expanded={open}
          aria-label={t("Incarichi") + " · " + row.title}
          onClick={() => setOpen(!open)}
        >
          <ChevronRight
            size={18}
            className={open ? "rotate-90" : "rtl:rotate-180"}
          />
        </button>
        <div className="min-w-0 flex-1">{children}</div>
      </div>
      {open && (
        <div className="my-1 space-y-1 border-s-2 border-primary/25 ps-2 text-sm sm:ps-5">
          {q.isPending ? (
            t("Caricamento…")
          ) : q.isError ? (
            <button type="button" onClick={() => q.refetch()}>
              {t("Riprova")}
            </button>
          ) : (
            <>
              {!q.data.rows.length && <p>{t("Incarico non disponibile")}</p>}
              {q.data.rows.map((c) => (
                <TaskBranch
                  key={c.id}
                  row={c}
                  company={company}
                  scope={scope}
                  path={next}
                >
                  <Link
                    to={"/azienda/attivita?tab=posta&scheda=" + c.id}
                    className="flex min-h-11 flex-wrap items-center justify-between gap-2 rounded-lg bg-muted/40 px-3 py-2 hover:bg-muted"
                  >
                    <span className="min-w-0 break-words font-medium">
                      {c.title}
                    </span>
                    <small>
                      {t(officeStatus(c.status))} ·{" "}
                      {c.due_date
                        ?.slice(0, 10)
                        .split("-")
                        .reverse()
                        .join("/") ?? t("Senza data")}
                    </small>
                  </Link>
                </TaskBranch>
              ))}
            </>
          )}
          {page > 0 && (
            <button
              type="button"
              className="p-2"
              onClick={() => setPage(page - 1)}
            >
              {t("Precedente")}
            </button>
          )}
          {q.data?.more && (
            <button
              type="button"
              className="p-2"
              onClick={() => setPage(page + 1)}
            >
              {t("Successiva")}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
