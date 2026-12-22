"""Cria uma cópia validada do SQLite sem interromper o servidor."""
from contextlib import closing
from datetime import datetime
from pathlib import Path
import sqlite3
import zipfile
import sys
from tempfile import NamedTemporaryFile, TemporaryDirectory
import time


DB = Path(__file__).resolve().parents[1] / "dados" / "planejamento.db"
EXTERNAL_CONFIG = DB.parent / "backup_externo.txt"  # uma linha com a pasta que recebe a cópia diária
EXTERNAL_KEEP = 30


def create_backup(source: Path, purpose: str = "manual") -> Path:
    source = source.resolve()
    destination = source.parent / "backups"
    destination.mkdir(exist_ok=True)
    stamp = datetime.now().strftime("%Y%m%d_%H%M%S_%f")
    completed = destination / f"planejamento_{purpose}_{stamp}.db"
    with NamedTemporaryFile(dir=destination, prefix="backup-incompleto-", suffix=".tmp", delete=False) as temporary:
        intermediate = Path(temporary.name)

    photo_archive = completed.with_suffix(".fotos.zip")
    photo_tmp = intermediate.with_suffix(".zip.tmp")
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
                has_photos = snapshot.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='siga_photos'").fetchone()
                photos = snapshot.execute("SELECT file_id FROM siga_photos").fetchall() if has_photos else []
        if photos:
            photo_dir = source.parent / "fotos_siga"
            with zipfile.ZipFile(photo_tmp, "w", compression=zipfile.ZIP_STORED) as archive:
                for (file_id,) in photos:
                    if not str(file_id).isdigit():
                        raise RuntimeError("Identificador de fotografia inválido.")
                    original = photo_dir / f"{file_id}.jpg"
                    archive.write(original, original.name)
                    mini = photo_dir / f"{file_id}_mini.jpg"
                    if mini.is_file():
                        archive.write(mini, mini.name)
            with zipfile.ZipFile(photo_tmp) as archive:
                if archive.testzip():
                    raise RuntimeError("O backup de fotografias não passou na verificação.")
            photo_tmp.rename(photo_archive)
        intermediate.rename(completed)
    finally:
        intermediate.unlink(missing_ok=True)
        photo_tmp.unlink(missing_ok=True)
        if not completed.exists():
            photo_archive.unlink(missing_ok=True)
    return completed


def verify_export(archive_path: Path) -> None:
    """Restaura a cópia em uma pasta temporária e confere o banco."""
    with TemporaryDirectory() as folder:
        with zipfile.ZipFile(archive_path) as archive:
            if archive.testzip():
                raise RuntimeError("A cópia externa não passou na verificação.")
            archive.extract("planejamento.db", folder)
        with closing(sqlite3.connect(Path(folder) / "planejamento.db")) as restored:
            if restored.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise RuntimeError("O banco da cópia externa não passou na verificação.")


def export_backup(backup: Path, folder: Path, keep: int = EXTERNAL_KEEP) -> Path:
    """Copia banco, fotos do SIGA e fotos de perfil em um zip; mantém os mais recentes."""
    if not folder.is_dir():
        raise RuntimeError(f"A pasta da cópia externa não está disponível: {folder}")
    final = folder / f"planejamento_{datetime.now():%Y-%m-%d_%H%M%S}.zip"
    temporary = final.with_suffix(".incompleto")
    photos = backup.with_suffix(".fotos.zip")
    try:
        with zipfile.ZipFile(temporary, "w", compression=zipfile.ZIP_DEFLATED, compresslevel=6) as archive:
            archive.write(backup, "planejamento.db")
            if photos.is_file():
                archive.write(photos, "fotos_siga.zip", compress_type=zipfile.ZIP_STORED)
            for avatar in sorted((backup.parents[1] / "avatars").glob("*")):
                if avatar.is_file():
                    archive.write(avatar, f"avatars/{avatar.name}")
        verify_export(temporary)
        temporary.replace(final)
    finally:
        temporary.unlink(missing_ok=True)
    for old in sorted(folder.glob("planejamento_????-??-??_??????.zip"))[:-keep]:
        old.unlink()
    return final


if __name__ == "__main__":
    try:
        backup = create_backup(DB)
        print(f"Backup validado: {backup}")
        if EXTERNAL_CONFIG.is_file():
            print(f"Cópia externa verificada: {export_backup(backup, Path(EXTERNAL_CONFIG.read_text(encoding='utf-8-sig').strip()))}")
    except (OSError, sqlite3.Error, RuntimeError, zipfile.BadZipFile) as error:
        print(f"Falha ao criar backup: {error}", file=sys.stderr)
        raise SystemExit(1) from None
