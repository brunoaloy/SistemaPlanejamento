"""Registra mudanças de disponibilidade sem usar a base operacional."""
import argparse
import json
import sqlite3
import time
from contextlib import closing
from datetime import datetime, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import urlopen


DEFAULT_DB = Path(__file__).resolve().parents[1] / "dados" / "monitor.db"


def probe(url):
    try:
        with urlopen(url, timeout=5) as response:
            data = json.loads(response.read(4096))
        if isinstance(data, dict) and data.get("ok") is True:
            return "disponivel", "API respondeu normalmente."
        return "indisponivel", "A API respondeu sem confirmar disponibilidade."
    except HTTPError as error:
        with error:
            return "indisponivel", f"A API respondeu com HTTP {error.code}."
    except (URLError, OSError):
        return "indisponivel", "A API não respondeu."
    except (ValueError, UnicodeError):
        return "indisponivel", "A API retornou uma resposta inválida."


def record(db, target, state, message):
    checked_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with db:
        db.execute("BEGIN IMMEDIATE")
        previous = db.execute(
            "SELECT state FROM availability_events WHERE target=? ORDER BY id DESC LIMIT 1",
            (target,),
        ).fetchone()
        if previous and previous[0] == state:
            return False
        db.execute(
            "INSERT INTO availability_events(target,state,details,checked_at) VALUES(?,?,?,?)",
            (target, state, message, checked_at),
        )
    print(f"{checked_at} | {state} | {message}", flush=True)
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8766/api/health")
    parser.add_argument("--intervalo", type=int, default=30, help="Intervalo em segundos")
    parser.add_argument("--banco", type=Path, default=DEFAULT_DB)
    parser.add_argument("--uma-vez", action="store_true", help="Verifica e termina")
    args = parser.parse_args()
    target = urlsplit(args.url)
    if (
        target.scheme not in ("http", "https") or not target.hostname
        or target.username is not None or target.query or target.fragment
    ):
        parser.error("Use um endereço HTTP ou HTTPS da API de saúde, sem credenciais ou parâmetros.")
    if args.intervalo < 1:
        parser.error("O intervalo deve ser positivo.")

    args.banco.parent.mkdir(parents=True, exist_ok=True)
    with closing(sqlite3.connect(args.banco)) as db:
        db.execute("""
            CREATE TABLE IF NOT EXISTS availability_events(
                id INTEGER PRIMARY KEY,
                target TEXT NOT NULL,
                state TEXT NOT NULL,
                details TEXT NOT NULL,
                checked_at TEXT NOT NULL
            )
        """)
        db.execute(
            "CREATE INDEX IF NOT EXISTS availability_target "
            "ON availability_events(target, id)"
        )
        try:
            while True:
                state, message = probe(args.url)
                record(db, args.url, state, message)
                if args.uma_vez:
                    return 0 if state == "disponivel" else 1
                time.sleep(args.intervalo)
        except KeyboardInterrupt:
            return 0


if __name__ == "__main__":
    raise SystemExit(main())
