"""Cria uma cópia validada do SQLite sem interromper o servidor."""
from contextlib import closing
from datetime import datetime
from pathlib import Path
import sqlite3
import sys
from tempfile import NamedTemporaryFile
import time


DB = Path(__file__).resolve().parents[1] / "dados" / "planejamento.db"


def create_backup(source: Path, purpose: str = "manual") -> Path:
    source = source.resolve()
    destination = source.parent / "backups"
    destination.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    completed = destination / f"planejamento_{purpose}_{stamp}.db"
    with NamedTemporaryFile(dir=destination, prefix="backup-incompleto-", suffix=".tmp", delete=False) as temporary:
        intermediate = Path(temporary.name)

    deadline = time.monotonic() + 90

    def check_progress(_status, _remaining, _total):
        if time.monotonic() > deadline:
            raise TimeoutError("O banco não ficou disponível para completar o backup.")

    try:
        with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True, timeout=5)) as active:
            with closing(sqlite3.connect(intermediate)) as snapshot:
                active.backup(snapshot, pages=256, progress=check_progress, sleep=0.15)
                result = snapshot.execute("PRAGMA integrity_check").fetchall()
                if result != [("ok",)]:
                    raise RuntimeError("A cópia não passou na verificação de integridade.")
        intermediate.rename(completed)
    finally:
        intermediate.unlink(missing_ok=True)
    return completed


if __name__ == "__main__":
    try:
        backup = create_backup(DB)
        print(f"Backup validado: {backup}")
    except (OSError, sqlite3.Error, RuntimeError) as error:
        print(f"Falha ao criar backup: {error}", file=sys.stderr)
        raise SystemExit(1) from None
