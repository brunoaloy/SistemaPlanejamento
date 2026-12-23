"""Ponte entre o assistente de chamados e a aba "Assistente de IA" do sistema.

O assistente registra aqui cada passo e consulta se está ligado. Ele nunca liga nem desliga a si mesmo.
Saída 3: desligado pelo administrador principal; o assistente deve parar.
"""
import argparse
import sqlite3
import sys
from contextlib import closing
from datetime import datetime
from pathlib import Path

DB = Path(__file__).resolve().parents[1] / "dados" / "planejamento.db"
STEPS = ("inicio", "analise", "aguardando", "fazendo", "testes", "publicado", "erro", "fim")
OFF = 3


def enabled(db):
    row = db.execute("SELECT value FROM app_settings WHERE key='assistant_enabled'").fetchone()
    return not row or row[0] != "0"


def main(argv=None, path=DB):
    parser = argparse.ArgumentParser(description=__doc__)
    actions = parser.add_subparsers(dest="action", required=True)
    actions.add_parser("status", help="diz se está ligado e mostra as observações do administrador")
    entry = actions.add_parser("registrar", help="registra um passo")
    entry.add_argument("--etapa", choices=STEPS, required=True)
    entry.add_argument("--texto", required=True)
    entry.add_argument("--chamado", type=int)
    entry.add_argument("--commit", default="")
    args = parser.parse_args(argv)
    with closing(sqlite3.connect(path, timeout=15)) as db:
        active = enabled(db)
        if args.action == "status":
            print("LIGADO" if active else "DESLIGADO")
            for step, text, note in db.execute("SELECT step,text,note FROM assistant_log WHERE note<>'' ORDER BY id DESC LIMIT 10"):
                print(f"Observação do administrador sobre [{step}] {text[:80]!r}: {note}")
        else:
            with db:
                db.execute("INSERT INTO assistant_log(step,feedback_id,text,commit_id,created_at) VALUES(?,?,?,?,?)",
                           (args.etapa, args.chamado, args.texto.strip()[:4000], args.commit.strip()[:40], datetime.now().isoformat(timespec="seconds")))
            print("Registrado." if active else "Registrado. DESLIGADO: pare agora.")
    return 0 if active else OFF


if __name__ == "__main__":
    for stream in (sys.stdout, sys.stderr):
        stream.reconfigure(encoding="utf-8")
    raise SystemExit(main())
