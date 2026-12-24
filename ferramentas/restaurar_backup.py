"""Confere um backup por inteiro (banco, fotos do SIGA e fotos de perfil) ou restaura o sistema a partir dele.

python ferramentas/restaurar_backup.py                    confere o backup mais recente, sem mudar nada
python ferramentas/restaurar_backup.py ARQUIVO            confere este backup (.db da pasta dados/backups ou .zip da cópia externa)
python ferramentas/restaurar_backup.py ARQUIVO --aplicar  restaura (só com o servidor pausado; o que existe hoje fica guardado)
"""
import argparse
from contextlib import closing
from datetime import datetime
from pathlib import Path
import shutil
import socket
import sqlite3
import sys
from tempfile import TemporaryDirectory
import zipfile

ROOT = Path(__file__).resolve().parents[1]
TABLES = ("program_services", "services", "extra_demands", "unavailabilities", "app_users")


def unpack(source: Path, folder: Path) -> None:
    """Monta em folder o banco e as fotos do backup, como ficam na pasta dados."""
    photos = folder / "fotos_siga"
    photos.mkdir()
    if source.suffix == ".zip":
        with zipfile.ZipFile(source) as archive:
            if archive.testzip():
                raise RuntimeError("O arquivo do backup está danificado.")
            for name in archive.namelist():
                if name in ("planejamento.db", "fotos_siga.zip") or name.startswith("avatars/"):
                    archive.extract(name, folder)
        inner = folder / "fotos_siga.zip"
    else:
        shutil.copy2(source, folder / "planejamento.db")
        inner = source.with_suffix(".fotos.zip")
    if inner.is_file():
        with zipfile.ZipFile(inner) as archive:
            if archive.testzip():
                raise RuntimeError("O arquivo de fotos do backup está danificado.")
            archive.extractall(photos)
    (folder / "fotos_siga.zip").unlink(missing_ok=True)


def check(folder: Path) -> str:
    """Confere o banco e se cada foto registrada existe com o tamanho certo."""
    with closing(sqlite3.connect(folder / "planejamento.db")) as db:
        if db.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
            raise RuntimeError("O banco do backup não passou na verificação.")
        counts = {name: db.execute(f"SELECT COUNT(*) FROM {name}").fetchone()[0] for name in TABLES}
        has_photos = db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='siga_photos'").fetchone()
        photos = db.execute("SELECT file_id,size FROM siga_photos").fetchall() if has_photos else []
    wrong = [file_id for file_id, size in photos if not (folder / "fotos_siga" / f"{file_id}.jpg").is_file() or (folder / "fotos_siga" / f"{file_id}.jpg").stat().st_size != size]
    if wrong:
        raise RuntimeError(f"Faltam ou estão diferentes {len(wrong)} de {len(photos)} fotos do SIGA.")
    avatars = folder / "avatars"
    extra = f", {len(list(avatars.iterdir()))} foto(s) de perfil" if avatars.is_dir() else ""
    return f"{counts['program_services']} programações, {counts['services']} registros da Base, {counts['extra_demands']} demandas extras, {counts['unavailabilities']} indisponibilidades, {counts['app_users']} contas, {len(photos)} fotos do SIGA{extra}"


def apply(folder: Path, data: Path) -> Path:
    """Troca os dados atuais pelos do backup. O que existia vai para uma pasta ao lado, nada é apagado."""
    kept = data / f"antes_da_restauracao_{datetime.now():%Y%m%d_%H%M%S}"
    kept.mkdir()
    moved = []
    try:
        # O -wal e o -shm pertencem ao banco antigo: se ficassem, estragariam o restaurado.
        for name in ("planejamento.db", "planejamento.db-wal", "planejamento.db-shm", "fotos_siga", *(["avatars"] if (folder / "avatars").is_dir() else [])):
            if (data / name).exists():
                (data / name).rename(kept / name)
                moved.append(name)
        for item in folder.iterdir():
            (shutil.copytree if item.is_dir() else shutil.copy2)(item, data / item.name)
        check(data)
    except BaseException:
        for name in ("planejamento.db", "fotos_siga", "avatars"):
            if name in moved and (data / name).exists():
                (data / name).rename(kept / f"restauracao_incompleta_{name}")
        for name in moved:
            (kept / name).rename(data / name)
        raise
    return kept


def main() -> None:
    options = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    options.add_argument("backup", nargs="?", type=Path)
    options.add_argument("--aplicar", action="store_true")
    options.add_argument("--dados", type=Path, default=ROOT / "dados", help=argparse.SUPPRESS)
    options.add_argument("--porta", type=int, default=8766, help=argparse.SUPPRESS)
    args = options.parse_args()
    source = args.backup or max((args.dados / "backups").glob("planejamento_*.db"), key=lambda item: item.stat().st_mtime, default=None)
    if not source or not source.is_file():
        raise RuntimeError("Backup não encontrado.")
    if args.aplicar:
        if not args.backup:
            raise RuntimeError("Para restaurar, informe qual backup usar.")
        with closing(socket.socket()) as probe:
            probe.settimeout(1)
            if probe.connect_ex(("127.0.0.1", args.porta)) == 0:
                raise RuntimeError("O servidor está no ar. Pause antes de restaurar (opção P do controle).")
    with TemporaryDirectory(prefix="restaurar_planejamento_") as name:
        folder = Path(name)
        unpack(source.resolve(), folder)
        print(f"Backup completo e íntegro: {source.name}\n{check(folder)}.")
        if args.aplicar:
            print(f"Dados restaurados. Os anteriores ficaram em {apply(folder, args.dados)}")


if __name__ == "__main__":
    try:
        main()
    except (OSError, sqlite3.Error, RuntimeError, zipfile.BadZipFile) as error:
        print(f"Falha: {error}", file=sys.stderr)
        raise SystemExit(1) from None
