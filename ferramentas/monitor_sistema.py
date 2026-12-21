"""Registra mudanças de disponibilidade sem usar a base operacional."""
import argparse
import json
import sqlite3
import subprocess
import time
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, build_opener, urlopen


DEFAULT_DB = Path(__file__).resolve().parents[1] / "dados" / "monitor.db"


def probe(url):
    try:
        target = urlsplit(url)
        opener = build_opener(ProxyHandler({})).open if target.hostname in ('localhost', '127.0.0.1', '::1') else urlopen
        with opener(url, timeout=5) as response:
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


def operational_snapshot(path):
    today = date.today().isoformat()
    now = datetime.now(timezone.utc)
    cutoff = (now - timedelta(minutes=15)).isoformat(timespec="seconds")
    queries = (
        ("usuarios_com_sessao_ativa_15min", """
            SELECT COUNT(DISTINCT u.id) FROM app_sessions AS s
            JOIN app_users AS u ON s.user_id=u.id
            WHERE u.status='active' AND s.last_seen_at>=? AND s.expires_at>=?
        """, (cutoff, now.isoformat(timespec="seconds"))),
        ("programacoes_cadastradas_hoje", """
            SELECT COUNT(*) FROM schedule_history
            WHERE change_type='Cadastro' AND substr(created_at,1,10)=?
        """, (today,)),
        ("retornos_registrados_hoje", """
            SELECT COUNT(*) FROM service_return_history
            WHERE substr(changed_at,1,10)=? AND changed_by NOT LIKE 'Migração%'
        """, (today,)),
        ("programacoes_sem_ordem_na_base", """
            SELECT COUNT(*) FROM program_services AS p
            WHERE NOT EXISTS (
                SELECT 1 FROM services AS s WHERE trim(s.execution_order)=p.execution_order
            )
        """, ()),
        ("programacoes_com_equipe_desconhecida", """
            SELECT COUNT(*) FROM program_services AS p WHERE p.team_code<>''
            AND NOT EXISTS (SELECT 1 FROM teams AS t WHERE t.code=p.team_code)
        """, ()),
        ("grupos_de_programacoes_repetidas", """
            SELECT COUNT(*) FROM (
                SELECT 1 FROM program_services WHERE scheduled_date<>''
                GROUP BY execution_order, team_code, scheduled_date HAVING COUNT(*)>1
            )
        """, ()),
        ("programacoes_passadas_sem_retorno", """
            SELECT COUNT(*) FROM program_services AS p
            WHERE p.scheduled_date<>'' AND p.scheduled_date<?
            AND NOT EXISTS (
                SELECT 1 FROM service_return_history AS h WHERE h.program_service_id=p.id
            )
        """, (today,)),
    )
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=4)) as db:
        db.execute("BEGIN")
        return {key: db.execute(sql, params).fetchone()[0] for key, sql, params in queries}


def record_operational_snapshot(db, path):
    checked_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        counts = operational_snapshot(path)
        checks = {
            "programacoes_sem_ordem_na_base": "Conferir se as ordens existem na Base de Dados.",
            "programacoes_com_equipe_desconhecida": "Conferir o cadastro da equipe.",
            "grupos_de_programacoes_repetidas": "Verificar se os lançamentos repetidos são intencionais.",
            "programacoes_passadas_sem_retorno": "Revisar as programações passadas com os responsáveis.",
        }
        result = {
            "contagens": counts,
            "revisoes": [{"indicador": key, "ocorrencias": counts[key], "sugestao": message}
                         for key, message in checks.items() if counts[key]],
        }
        status = "ok"
    except sqlite3.Error as error:
        result = {"erro": getattr(error, "sqlite_errorname", type(error).__name__)}
        status = "erro"
    with db:
        db.execute(
            "INSERT INTO operational_snapshots(checked_at,status,summary) VALUES(?,?,?)",
            (checked_at, status, json.dumps(result, ensure_ascii=False)),
        )


def request_recovery(db, task):
    try:
        subprocess.run(
            ["schtasks.exe", "/Run", "/TN", task],
            check=True, timeout=10, capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW,
        )
        status = "solicitado"
    except (OSError, subprocess.SubprocessError):
        status = "falhou"
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with db:
        db.execute(
            "INSERT INTO recovery_attempts(checked_at,status) VALUES(?,?)",
            (stamp, status),
        )


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--url", default="http://127.0.0.1:8766/api/health")
    parser.add_argument("--intervalo", type=int, default=30, help="Intervalo em segundos")
    parser.add_argument("--banco", type=Path, default=DEFAULT_DB)
    parser.add_argument("--base-operacional", type=Path, help="Banco do sistema a consultar em modo somente leitura")
    parser.add_argument("--tarefa-reinicio", help="Tarefa do Windows a iniciar se a API ficar indisponível")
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

    if args.base_operacional and args.base_operacional.resolve() == args.banco.resolve():
        parser.error("O banco do monitor deve ser separado da base operacional.")

    maintenance_flag=(args.base_operacional or args.banco).resolve().parent / "manutencao.flag"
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
        if args.base_operacional:
            db.execute("""
                CREATE TABLE IF NOT EXISTS operational_snapshots(
                    id INTEGER PRIMARY KEY,
                    checked_at TEXT NOT NULL,
                    status TEXT NOT NULL,
                    summary TEXT NOT NULL
                )
            """)
        if args.tarefa_reinicio:
            db.execute("""
                CREATE TABLE IF NOT EXISTS recovery_attempts(
                    id INTEGER PRIMARY KEY,
                    checked_at TEXT NOT NULL,
                    status TEXT NOT NULL
                )
            """)
        next_analysis = 0.0
        next_recovery = 0.0
        consecutive_failures = 0
        try:
            while True:
                if maintenance_flag.is_file():
                    state, message = "manutencao", "Pausa programada para manutenção."
                else:
                    state, message = probe(args.url)
                record(db, args.url, state, message)
                consecutive_failures = consecutive_failures + 1 if state == "indisponivel" else 0
                if args.tarefa_reinicio and consecutive_failures >= 2 and time.monotonic() >= next_recovery:
                    if not maintenance_flag.is_file():
                        request_recovery(db, args.tarefa_reinicio)
                        next_recovery = time.monotonic() + 180
                if state != "manutencao" and args.base_operacional and time.monotonic() >= next_analysis:
                    record_operational_snapshot(db, args.base_operacional)
                    next_analysis = time.monotonic() + 3600
                if args.uma_vez:
                    return 1 if state == "indisponivel" else 0
                time.sleep(args.intervalo)
        except KeyboardInterrupt:
            return 0


if __name__ == "__main__":
    raise SystemExit(main())
