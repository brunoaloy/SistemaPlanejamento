"""Cria uma cópia validada do SQLite sem interromper o servidor."""
from contextlib import closing
from datetime import datetime
from pathlib import Path
import sqlite3
import zipfile
import sys
import json
import os
import re
from tempfile import NamedTemporaryFile, TemporaryDirectory
import time


DB = Path(__file__).resolve().parents[1] / "dados" / "planejamento.db"
EXTERNAL_CONFIG = DB.parent / "backup_externo.txt"  # uma linha com a pasta que recebe a cópia diária
EXTERNAL_KEEP = 30
SECOND_LATE = 4 * 86400  # a segunda cópia fica em outro computador, que pode passar o fim de semana desligado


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
        # Só cópias manuais criadas com esta versão entram na política de retenção.
        if purpose == 'manual':
            completed.with_suffix('.retencao').write_text('manual-v1', encoding='ascii')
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
            photos = {}
            if "fotos_siga.zip" in archive.namelist():
                archive.extract("fotos_siga.zip", folder)
                with zipfile.ZipFile(Path(folder) / "fotos_siga.zip") as inner:
                    if inner.testzip():
                        raise RuntimeError("Falha ao recuperar as fotos.")
                    photos = {item.filename: item.file_size for item in inner.infolist()}
        with closing(sqlite3.connect(Path(folder) / "planejamento.db")) as restored:
            if restored.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                raise RuntimeError("O banco da cópia externa não passou na verificação.")
            if restored.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='siga_photos'").fetchone():
                for file_id, size in restored.execute("SELECT file_id,size FROM siga_photos"):
                    if photos.get(f"{file_id}.jpg") != size:
                        raise RuntimeError("Foto ausente ou incompleta no arquivo recuperado.")


def export_backup(backup: Path, folder: Path, keep: int = EXTERNAL_KEEP) -> Path:
    """Copia banco, fotos do SIGA e fotos de perfil em um zip; mantém os mais recentes."""
    if not folder.is_dir():
        raise RuntimeError(f"A pasta da cópia externa não está disponível: {folder}")
    final = folder / f"planejamento_{datetime.now():%Y-%m-%d_%H%M%S}.zip"
    if final.exists():
        raise RuntimeError("Já existe uma exportação neste segundo.")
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
    if keep > 0:
        for old in sorted(folder.glob("planejamento_????-??-??_??????.zip"))[:-keep]:
            old.unlink()
    return final


def rotate_automatic(folder: Path, days=30):
    """Só conjuntos automáticos completos desta rotina. Não toca em backups manuais."""
    cutoff = time.time() - days * 86400
    copies = sorted(p for p in folder.glob("planejamento_auto_*.db")
                    if re.fullmatch(r"planejamento_auto_\d{8}_\d{6}_\d{6}\.db", p.name))
    for old in copies[:-7]:
        if not old.is_symlink() and old.stat().st_mtime < cutoff:
            old.unlink()
            old.with_suffix(".fotos.zip").unlink(missing_ok=True)


def rotation_candidates(folder, days=60):
    eligible = sorted(p for p in folder.glob("planejamento_manual_*.db")
                      if re.fullmatch(r"planejamento_manual_\d{8}_\d{6}_\d{6}\.db", p.name)
                      and p.with_suffix('.retencao').is_file() and not p.is_symlink())
    for p in eligible[:-30]:
        if p.stat().st_mtime < time.time() - days * 86400 and p.with_suffix('.retencao').read_text(encoding='ascii') == 'manual-v1':
            yield p


def export_second(source, folder, archive):
    # Não substitui nenhum destino anterior. Copia o mesmo ZIP e valida de novo no destino.
    import shutil
    if not folder.is_absolute() or not folder.is_dir() or folder.resolve().drive.casefold() == source.resolve().drive.casefold():
        raise RuntimeError("A segunda cópia requer outra unidade disponível.")
    target = folder / archive.name
    if target.exists():
        raise RuntimeError("Nome de backup já utilizado.")
    with NamedTemporaryFile(dir=folder, prefix="planejamento-copia-", suffix=".incompleto", delete=False) as tmp:
        path = Path(tmp.name)
    try:
        shutil.copyfile(archive, path)
        verify_export(path)
        path.rename(target)
    finally:
        path.unlink(missing_ok=True)


def rotate_exported(folder, managed):
    """Só apaga ZIPs desta rotina com mais de 30 dias, além dos mais recentes. Tira da lista os que saíram."""
    for name in managed[:-EXTERNAL_KEEP]:
        if not isinstance(name, str) or not re.fullmatch(r"planejamento_\d{4}-\d\d-\d\d_\d{6}\.zip", name):
            continue
        old = folder / name
        if not old.is_symlink() and old.is_file() and old.stat().st_mtime < time.time() - 30 * 86400:
            old.unlink()
        if not old.exists():
            managed.remove(name)


def send_second(source: Path, wait=600):
    """Envia a cópia mais recente ao outro computador. Fica em tarefa separada, com o usuário conectado:
    a tarefa do backup roda sem login, e assim o Windows não dá acesso a pastas da rede."""
    config = source.parent / "backup_segundo_destino.txt"
    if not config.is_file():
        return None
    status = source.parent / "backup_status.json"
    deadline = time.monotonic() + wait
    while True:
        state = json.loads(status.read_text(encoding="utf8"))
        # Espera o backup em andamento; um que parou no meio não segura o envio.
        if state.get("status") != "running" or time.time() - state.get("started", 0) > 900:
            break
        if time.monotonic() > deadline:
            raise RuntimeError("O backup ainda está em andamento.")
        time.sleep(5)
    other = Path(config.read_text(encoding="utf-8-sig").strip())
    first = source.parent / "backup_externo.txt"
    folder = Path(first.read_text(encoding="utf-8-sig").strip()) if first.is_file() else source.parent / "backups"
    if state.get("second_folder") != str(other):
        state.update(second_folder=str(other), second_verified=None, second_managed=[])
    name = state["archive"]
    changes = {}
    try:
        if name not in state["second_managed"] or not (other / name).is_file():
            export_second(source, other, folder / name)
            if name not in state["second_managed"]:
                state["second_managed"].append(name)
        rotate_exported(other, state["second_managed"])
        changes = dict(second_verified=time.time(), second_error=None)
        for old in rotation_candidates(source.parent / "backups"):
            old.unlink()
            old.with_suffix(".fotos.zip").unlink(missing_ok=True)
            old.with_suffix(".retencao").unlink(missing_ok=True)
        return other / name
    except Exception as exc:
        changes.setdefault("second_error", type(exc).__name__)
        raise
    finally:
        # Relê antes de gravar: só mexe nos campos do envio.
        current = json.loads(status.read_text(encoding="utf8"))
        current.update({k: state[k] for k in ("second_folder", "second_verified", "second_managed")}, **changes)
        if current.get("second_verified") and current.get("status") == "error" and current.get("phase") == "segunda_copia" and not changes["second_error"]:
            current.update(status="ok", phase="concluido")
        temp = status.with_suffix(f".{os.getpid()}.tmp")
        temp.write_text(json.dumps(current), encoding="utf8")
        temp.replace(status)


def scheduled(source: Path):
    status = source.parent / "backup_status.json"
    config = source.parent / "backup_externo.txt"
    try:
        previous = json.loads(status.read_text(encoding="utf8"))
        if not isinstance(previous, dict):
            previous = {}
    except (OSError, ValueError):
        previous = {}
    state = {k: previous[k] for k in ("verified", "archive", "local", "destination_id", "managed", "completed", "second_verified", "second_folder", "second_managed", "second_error") if k in previous}
    state.update(started=time.time(), phase="banco", status="running")

    def save():
        temp = status.with_suffix(f".{os.getpid()}.tmp")
        temp.write_text(json.dumps(state), encoding="utf8")
        temp.replace(status)

    save()
    try:
        local = create_backup(source, "auto")
        state.update(local=local.name, phase="destino")
        save()
        folder = (Path(config.read_text(encoding="utf-8-sig").strip()) if config.is_file()
                  else source.parent / "backups")
        if not folder.is_absolute() or not folder.is_dir():
            raise RuntimeError("Destino de backup indisponível.")
        state.update(same_drive=folder.resolve().drive.casefold() == source.resolve().drive.casefold(),
                     phase="exportacao")
        save()
        # O ZIP é publicado só após reabrir banco e fotos em diretório temporário.
        archive = export_backup(local, folder, keep=0)
        state.update(archive=archive.name, verified=time.time(), phase="retencao")
        second = source.parent / "backup_segundo_destino.txt"
        state.update(second_configured=second.is_file())
        save()
        state.update(phase="retencao")
        # Apenas ZIPs registrados pela rotina neste destino. Preserva os anteriores.
        import hashlib
        destination_id = hashlib.sha256(str(folder.resolve()).encode()).hexdigest()
        managed = previous.get("managed", []) if previous.get("destination_id") == destination_id else []
        managed = [name for name in managed if isinstance(name, str)
                   and re.fullmatch(r"planejamento_\d{4}-\d\d-\d\d_\d{6}\.zip", name)]
        managed.append(archive.name)
        state.update(destination_id=destination_id, managed=managed)
        save()
        rotate_automatic(local.parent)
        rotate_exported(folder, managed)
        # O envio é de outra tarefa (send_second). Aqui só se percebe quando ele falha há dias ou nunca funcionou.
        sent = state.get("second_verified")
        late = second.is_file() and (time.time() - sent > SECOND_LATE if sent else bool(state.get("second_error")))
        state.update(status="error" if late else "ok", phase="segunda_copia" if late else "concluido", completed=time.time())
        save()
        return local
    except Exception as exc:
        state.update(status="error", error=type(exc).__name__)
        save()
        raise


if __name__ == "__main__":
    try:
        if sys.argv[1:] == ["--enviar"]:
            result, done = send_second(DB), "Cópia enviada ao outro computador"
        else:
            result, done = scheduled(DB), "Backup automático validado"
        if sys.stdout:
            print(f"{done}: {result.name}" if result else "Sem segundo destino configurado.")
    except Exception as exc:
        if sys.stderr:
            print(f"Falha ao criar backup: {type(exc).__name__}", file=sys.stderr)
        raise SystemExit(1) from None
