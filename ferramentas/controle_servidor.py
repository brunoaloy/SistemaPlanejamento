"""Controla o Agendador de Tarefas usando o PowerShell que vem com o Windows."""
import argparse
from contextlib import contextmanager
from datetime import datetime
import json
import msvcrt
import os
from pathlib import Path
import shutil
import socket
import sqlite3
import subprocess
import sys
import time
from urllib.error import URLError
from urllib.request import ProxyHandler, build_opener

from backup_sqlite import create_backup


ROOT = Path(__file__).resolve().parents[1]
POWERSHELL = Path(os.environ["SystemRoot"]) / "System32/WindowsPowerShell/v1.0/powershell.exe"
LOCAL_HTTP = build_opener(ProxyHandler({}))
TASK_INFO = r"""
$task=Get-ScheduledTask -TaskName $env:PLANEJAMENTO_TASK
$monitor=Get-ScheduledTask -TaskName $env:PLANEJAMENTO_MONITOR -ErrorAction SilentlyContinue
$addresses=@(Get-NetIPAddress -AddressFamily IPv4 -AddressState Preferred -ErrorAction SilentlyContinue |
    Where-Object {$_.IPAddress -notmatch '^(127\.|169\.254\.)'})
$ethernet=@($addresses | Where-Object InterfaceAlias -eq 'Ethernet')
if($ethernet.Count -gt 0){$addresses=$ethernet}
@{state=[string]$task.State; monitor=[string]$monitor.State; root=$task.Actions.WorkingDirectory;
  addresses=@($addresses | Select-Object InterfaceAlias,IPAddress)} | ConvertTo-Json -Compress
"""

# Inicia na sessão do Windows em uso: numa sessão travada o Python sobe sem conferir senhas.
START_TASK = r"""
if((Get-ScheduledTask -TaskName $env:PLANEJAMENTO_TASK -TaskPath '\').Principal.LogonType -eq 'S4U'){
 Start-ScheduledTask -TaskName $env:PLANEJAMENTO_TASK -TaskPath '\'
 exit
}
try{$s=New-Object -ComObject Schedule.Service;$s.Connect()
$null=$s.GetFolder('\').GetTask($env:PLANEJAMENTO_TASK).RunEx($null,4,(Get-Process -Id $PID).SessionId,$null)}
catch{Start-ScheduledTask -TaskName $env:PLANEJAMENTO_TASK}
"""


def powershell(command, env):
    setup = "$ErrorActionPreference='Stop'; [Console]::OutputEncoding=[System.Text.Encoding]::UTF8;"
    result = subprocess.run(
        [str(POWERSHELL), "-NoProfile", "-NonInteractive", "-Command", setup + command],
        env=env, capture_output=True, encoding="utf-8", errors="replace", timeout=20,
        creationflags=subprocess.CREATE_NO_WINDOW,
    )
    if result.returncode != 0:
        raise RuntimeError((result.stderr or result.stdout).strip() or "Falha no Agendador de Tarefas.")
    return result.stdout.strip()


def server_ready(port):
    try:
        with LOCAL_HTTP.open(f"http://127.0.0.1:{port}/api/health", timeout=2) as response:
            health = json.load(response)
            # Servidor no ar sem conferir senhas não está pronto: ninguém conseguiria entrar.
            return health.get("ok") is True and health.get("login") is not False
    except (OSError, URLError, ValueError, AttributeError):
        return False


def port_open(port):
    try:
        with socket.create_connection(("127.0.0.1", port), timeout=0.5):
            return True
    except OSError:
        return False


def wait_for(condition):
    deadline = time.monotonic() + 16
    while time.monotonic() < deadline:
        if condition():
            return True
        time.sleep(0.4)
    return False


@contextmanager
def control_lock(path):
    with path.open("a+b") as lock:
        lock.seek(0)
        try:
            msvcrt.locking(lock.fileno(), msvcrt.LK_NBLCK, 1)
        except OSError:
            raise RuntimeError("Outro comando do controle está em andamento.") from None
        try:
            yield
        finally:
            lock.seek(0)
            msvcrt.locking(lock.fileno(), msvcrt.LK_UNLCK, 1)


def show_access(admin_flag):
    mode = "somente administradores" if admin_flag.is_file() else "administradores e contas comuns aprovadas"
    print(f"Acesso: {mode}.")


def announce(data, minutes):
    now = time.time()
    notice = data / "aviso_reinicio.json"
    temp = notice.with_suffix(".tmp")
    temp.write_text(json.dumps({"created": now, "at": now + minutes * 60}), encoding="utf-8")
    temp.replace(notice)


def notice_left(port):
    """Segundos do aviso que as pessoas estão vendo, ou None quando ninguém foi avisado."""
    with LOCAL_HTTP.open(f"http://127.0.0.1:{port}/api/version", timeout=3) as response:
        return json.load(response).get("restart_in")


def warn_before_pause(data, port):
    """Nenhuma pausa pega as pessoas de surpresa: sem aviso valendo, avisa e espera 1 minuto."""
    if not server_ready(port):
        return
    try:
        left = notice_left(port)
        if left is None:
            announce(data, 1)
            left = 60
            print("Ninguém tinha sido avisado. Aviso enviado: pausa em 1 minuto. Use --agora só em emergência.", flush=True)
        while left:
            time.sleep(min(left, 5))
            left = notice_left(port)
    except (OSError, URLError, ValueError):
        return  # O servidor parou de responder: não há a quem avisar.
    if left is None:
        raise RuntimeError("O aviso foi cancelado durante a espera. O servidor continua no ar.")


def show_status(info, data, port, pause_flag, admin_flag):
    if pause_flag.is_file():
        description = "pausa registrada, mas a porta ainda esta em uso" if port_open(port) else "em manutencao; use I para retomar"
    else:
        description = "online" if server_ready(port) else f"sem resposta; tarefa do Windows: {info['state']}"
    print(f"Servidor: {description}.")
    show_access(admin_flag)
    monitor = info["monitor"]
    status = "em execucao" if monitor == "Running" else f"parado ({monitor})" if monitor else "tarefa nao localizada"
    print(f"Monitor: {status}")
    for address in info["addresses"]:
        print(f"Endereco da rede ({address['InterfaceAlias']}): http://{address['IPAddress']}:{port}")
    backups = (data / "backups").glob("*.db")
    latest = max(backups, key=lambda path: path.stat().st_mtime, default=None)
    if latest:
        stamp = datetime.fromtimestamp(latest.stat().st_mtime).strftime("%d/%m/%Y %H:%M")
        print(f"Ultimo backup: {stamp} - {latest.name}")
    else:
        print("Ultimo backup: nenhum encontrado.")
    git = shutil.which("git.exe")
    conventional_git = Path(os.environ["ProgramFiles"]) / "Git/cmd/git.exe"
    if not git and conventional_git.is_file():
        git = str(conventional_git)
    if git and (ROOT / ".git").exists():
        result = subprocess.run([git, "-C", str(ROOT), "rev-parse", "--short", "HEAD"],
                                capture_output=True, text=True, timeout=5)
        if result.returncode == 0:
            print(f"Commit da pasta: {result.stdout.strip()}")


def run():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["Status", "Iniciar", "Pausar", "Backup", "Restringir", "Liberar", "Avisar"])
    parser.add_argument("--task", default="Sistema de Planejamento V1.1.44")
    parser.add_argument("--monitor-task", default="Monitor do Sistema de Planejamento")
    parser.add_argument("--minutos", type=int, default=2, help="com Avisar: minutos até o reinício; 0 cancela")
    parser.add_argument("--agora", action="store_true", help="com Pausar: não avisa nem espera; só para emergência")
    parser.add_argument("--port", type=int, default=8766, metavar="PORTA")
    args = parser.parse_args()
    if not 1 <= args.port <= 65535:
        parser.error("Informe uma porta entre 1 e 65535.")
    env = {**os.environ, "PLANEJAMENTO_TASK": args.task, "PLANEJAMENTO_MONITOR": args.monitor_task}
    info = json.loads(powershell(TASK_INFO, env))
    data = ROOT / "dados"
    if Path(info["root"]).resolve() != ROOT or not data.is_dir() or not (ROOT / "backend/server.py").is_file():
        raise RuntimeError("A tarefa do Windows não aponta para a pasta deste servidor.")
    pause_flag = data / "manutencao.flag"
    admin_flag = data / "somente_administradores.flag"
    if args.action == "Status":
        show_status(info, data, args.port, pause_flag, admin_flag)
        return
    # A espera fica fora da trava, para o aviso poder ser cancelado com Avisar --minutos 0.
    if args.action == "Pausar" and not args.agora:
        warn_before_pause(data, args.port)
    with control_lock(data / "controle.lock"):
        if args.action == "Pausar":
            pause_flag.touch(exist_ok=True)
            if info["state"] == "Running":
                powershell("Stop-ScheduledTask -TaskName $env:PLANEJAMENTO_TASK", env)
            if not wait_for(lambda: not port_open(args.port)):
                raise RuntimeError("A pausa foi registrada, mas a porta continua em uso. Confira com V.")
            print("Servidor pausado. A pausa permanece ao entrar novamente no Windows.")
        elif args.action == "Iniciar":
            pause_flag.unlink(missing_ok=True)
            if info["state"] != "Running":
                powershell(START_TASK, env)
            if not wait_for(lambda: server_ready(args.port)):
                raise RuntimeError("O servidor não confirmou a retomada ou o login não funciona. Confira com V.")
            print("Servidor online. A API respondeu.")
            show_access(admin_flag)
        elif args.action == "Avisar":
            if not 0 <= args.minutos <= 60:
                raise RuntimeError("Informe de 0 a 60 minutos.")
            notice = data / "aviso_reinicio.json"
            if args.minutos:
                announce(data, args.minutos)
                print(f"Aviso enviado: reinicio em {args.minutos} min.")
            else:
                notice.unlink(missing_ok=True)
                print("Aviso cancelado.")
        elif args.action == "Backup":
            backup = create_backup(data / "planejamento.db")
            print(f"Backup validado: {backup}")
        else:
            if args.action == "Restringir":
                admin_flag.touch(exist_ok=True)
            else:
                admin_flag.unlink(missing_ok=True)
            show_access(admin_flag)


if __name__ == "__main__":
    try:
        run()
    except (OSError, ValueError, RuntimeError, sqlite3.Error, subprocess.SubprocessError) as error:
        print(f"Falha: {error}", file=sys.stderr)
        raise SystemExit(1) from None
