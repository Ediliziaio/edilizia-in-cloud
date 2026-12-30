"""Esegui con python3 rendiconti_fattura_cumulativa.py /tmp/socket-postgres.
Richiede un database postgres locale vuoto e usa solo dati sintetici."""
from pathlib import Path
import subprocess
import sys

here = Path(__file__).resolve().parent
migrations = here.parent / "migrations"


def funzione(versione, nome, fine):
    sql = next(migrations.glob(versione + "_*.sql")).read_text()
    start = sql.lower().index("create or replace function " + nome + "(")
    return sql[start:sql.index(fine, start)+len(fine)]


if __name__ == "__main__":
    socket = Path(sys.argv[1]).resolve()
    assert socket.is_dir() and (socket / ".s.PGSQL.5432").is_socket()
    corpi = [
        funzione("20291231171000", "public.appalto_sal_stato", "$$;"),
        funzione("20290115150000", "public.appalto_sal_fattura_emessa", "$$;").replace(
            "if new.stato = 'annullata' then", "if new.stato in ('annullata', 'stornata') then"),
        funzione("20281121100000", "public.fn_update_invoice_on_payment", "$function$;"),
        funzione("20290419120000", "private.bank_reverse_imported", "$function$;"),
    ]
    script = Path(__file__).with_suffix(".psql").read_text().replace("-- FUNZIONI STORICHE", "\n".join(corpi))
    subprocess.run(["psql", "-X", "-h", str(socket), "-p", "5432", "-d", "postgres", "-f", "-"],
                   input=script, text=True, cwd=here, check=True)
