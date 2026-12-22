import { useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight } from "lucide-react";
import { SubtaskList } from "./SubtaskList";
import { actions, mail, type MailRow } from "@/lib/attivita/collaboration";
import { useT } from "@/lib/campo/lingua/LinguaCampo";

type Props = {
  company: string;
  scope: string;
  row?: MailRow;
  children: ReactNode | ((toggle: ReactNode) => ReactNode);
  columns?: number;
  path?: string[];
};
export function TaskBranch({
  company,
  scope,
  row,
  children,
  columns,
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
      const locks = new Set(
        batch.filter((link) => link.blocking).map((link) => link.id),
      );
      return {
        rows: visible.map((task) => ({ task, blocking: locks.has(task.id) })),
        more: links.length > (page + 1) * 20,
      };
    },
  });
  const render = (toggle: ReactNode) =>
    typeof children === "function" ? children(toggle) : children;
  if (!row?.children || path.includes(row.id)) return <>{render(null)}</>;
  const next = [...path, row.id];
  const toggle = (
    <button
      type="button"
      className="inline-flex min-h-9 min-w-8 gap-0.5 shrink-0 items-center justify-center rounded-md hover:bg-muted"
      aria-expanded={open}
      aria-label={t("Incarichi") + " · " + row.title}
      onClick={(e) => {
        e.stopPropagation();
        setOpen(!open);
      }}
    >
      <ChevronRight
        size={18}
        className={open ? "rotate-90" : "rtl:rotate-180"}
      />
      {columns && <span className="text-xs tabular-nums">{row.children}</span>}
    </button>
  );
  const nested = open && (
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
          <SubtaskList
            company={company}
            rows={q.data.rows}
            wrap={(child, content) => (
              <TaskBranch
                row={child}
                company={company}
                scope={scope}
                path={next}
              >
                {content}
              </TaskBranch>
            )}
          />
        </>
      )}
      {page > 0 && (
        <button type="button" className="p-2" onClick={() => setPage(page - 1)}>
          {t("Precedente")}
        </button>
      )}
      {q.data?.more && (
        <button type="button" className="p-2" onClick={() => setPage(page + 1)}>
          {t("Successiva")}
        </button>
      )}
    </div>
  );
  if (columns)
    return (
      <>
        {render(toggle)}
        {open && (
          <tr className="bg-muted/25">
            <td colSpan={columns} className="px-4 py-1">
              {nested}
            </td>
          </tr>
        )}
      </>
    );
  return (
    <div className="min-w-0">
      <div className="flex items-center gap-1">
        {toggle}
        <div className="min-w-0 flex-1">{render(null)}</div>
      </div>
      {nested}
    </div>
  );
}
