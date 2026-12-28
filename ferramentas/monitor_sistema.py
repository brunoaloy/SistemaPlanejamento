"""Registra mudanças de disponibilidade sem usar a base operacional."""
import argparse
import json
import os
import sqlite3
import subprocess
import time
from threading import Thread
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from urllib.error import HTTPError, URLError
from urllib.parse import urlsplit
from urllib.request import ProxyHandler, Request, build_opener, urlopen


DEFAULT_DB = Path(__file__).resolve().parents[1] / "dados" / "monitor.db"


LOGIN_FAILED = "O login parou: o servidor não consegue conferir senhas."
# Reinicia de verdade e na sessão do Windows em uso. Só "iniciar" não faz nada se a tarefa já consta como em execução.
RESTART = r"""
$ErrorActionPreference='Stop'
Stop-ScheduledTask -TaskName $env:PLANEJAMENTO_TASK
Start-Sleep -Seconds 2
try{$s=New-Object -ComObject Schedule.Service;$s.Connect()
$null=$s.GetFolder('\').GetTask($env:PLANEJAMENTO_TASK).RunEx($null,4,(Get-Process -Id $PID).SessionId,$null)}
catch{Start-ScheduledTask -TaskName $env:PLANEJAMENTO_TASK}
"""


def notify(message):
    """Aviso na tela deste computador, que fica até alguém fechar."""
    try:
        subprocess.run(["msg.exe", os.environ.get("USERNAME", "*"), "/TIME:43200", message], timeout=10,
                       capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW)
    except (OSError, subprocess.SubprocessError):
        pass


def probe(url):
    started=time.monotonic()
    try:
        target=urlsplit(url)
        local=target.hostname in ('localhost','127.0.0.1','::1')
        opener=build_opener(ProxyHandler({})).open if local else urlopen
        with opener(url+'?monitor=1' if local else url,timeout=5) as response:
            data=json.loads(response.read(4096))
        if isinstance(data,dict) and data.get("ok") is True and data.get("login") is False:
            return "indisponivel",LOGIN_FAILED,None
        if isinstance(data,dict) and data.get("ok") is True:
            return "disponivel","API respondeu normalmente.",{**(data.get("runtime") or {}),"latency_ms":round((time.monotonic()-started)*1000,1)}
        return "indisponivel","A API respondeu sem confirmar disponibilidade.",None
    except HTTPError as error:
        with error:
            return "indisponivel",f"A API respondeu com HTTP {error.code}.",None
    except (URLError,OSError):
        return "indisponivel","A API não respondeu.",None
    except (ValueError,UnicodeError):
        return "indisponivel","A API retornou uma resposta inválida.",None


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
            WHERE p.scheduled_date<>'' AND p.scheduled_date<? AND TRIM(COALESCE(p.status,''))=''
            AND NOT EXISTS (
                SELECT 1 FROM service_return_history AS h WHERE h.program_service_id=p.id
            )
        """, (today,)),
    )
    with closing(sqlite3.connect(path.resolve().as_uri() + "?mode=ro", uri=True, timeout=4)) as db:
        db.execute("BEGIN")
        counts = {key: db.execute(sql, params).fetchone()[0] for key, sql, params in queries}
        counts["fila_sem_equipe_ou_data"]=db.execute("SELECT COUNT(*) FROM program_services WHERE team_code='' OR scheduled_date=''").fetchone()[0]
        counts["desligamentos_sem_si"]=db.execute("SELECT COUNT(*) FROM program_services WHERE shutdown_mode='with_shutdown' AND scheduled_date>=? AND trim(authorization)=''",(today,)).fetchone()[0]
        counts["demandas_extras_pendentes_vencidas"]=db.execute("SELECT COUNT(*) FROM extra_demands WHERE scheduled_date<>'' AND scheduled_date<? AND status IN ('','Pendente')",(today,)).fetchone()[0]
        counts["programacoes_sem_tipo_compativel"] = db.execute("""
            SELECT COUNT(*) FROM program_services p
            JOIN services s ON s.id=(SELECT MAX(id) FROM services WHERE execution_order=p.execution_order)
            WHERE (p.scheduled_date='' OR p.team_code='')
            AND upper(trim(coalesce(json_extract(s.source_payload,'$."EQUIPE PEP"'),''))) NOT IN ('TT','LM','LV','PV','PO')
        """).fetchone()[0]
        tables = {row[0] for row in db.execute("SELECT name FROM sqlite_master WHERE type='table'")}
        if {"siga_activities", "siga_photos"} <= tables:
            counts["siga_concluidas_sem_retorno"] = db.execute("""
                SELECT COUNT(*) FROM siga_activities a WHERE a.status='concluído'
                AND EXISTS (SELECT 1 FROM program_services p
                    WHERE p.execution_order=a.execution_order AND p.team_code=a.team_code
                    AND p.scheduled_date=a.activity_date AND coalesce(p.status,'')<>'Executado')
            """).fetchone()[0]
            counts["siga_concluidas_sem_foto"] = db.execute("""
                SELECT COUNT(*) FROM siga_activities a WHERE a.status='concluído'
                AND NOT EXISTS (SELECT 1 FROM siga_photos f WHERE f.aid=a.aid)
            """).fetchone()[0]
            counts["siga_ordens_com_varias_atividades"] = db.execute("""
                SELECT COUNT(*) FROM (SELECT 1 FROM siga_activities
                GROUP BY execution_order,activity_date,team_code HAVING COUNT(*)>1)
            """).fetchone()[0]
            counts["siga_fotos_sem_arquivo"] = sum(
                not (path.parent / "fotos_siga" / f"{file_id}.jpg").is_file()
                for (file_id,) in db.execute("SELECT file_id FROM siga_photos")
            )
        if "user_feedback" in tables:
            counts["relatos_recorrentes"] = db.execute("""
                SELECT COUNT(*) FROM (SELECT module,kind FROM user_feedback
                WHERE created_at >= date('now','localtime','-6 days')
                GROUP BY module,kind HAVING COUNT(*)>1)
            """).fetchone()[0]
        return counts


def record_operational_snapshot(db, path):
    checked_at = datetime.now(timezone.utc).isoformat(timespec="seconds")
    try:
        counts = operational_snapshot(path)
        checks = {
            "fila_sem_equipe_ou_data": "Conferir a fila de serviços a programar.",
            "desligamentos_sem_si": "Confirmar a autorização SI antes da execução.",
            "demandas_extras_pendentes_vencidas": "Revisar as demandas extras atrasadas com os responsáveis.",
            "siga_concluidas_sem_retorno": "Conferir retorno de campo antes de alterar o status operacional.",
            "programacoes_sem_tipo_compativel": "Revisar o tipo da ordem antes de programar a equipe.",
            "siga_concluidas_sem_foto": "Conferir a captura das fotos na interface do SIGA.",
            "siga_ordens_com_varias_atividades": "Revisar as atividades da mesma ordem, equipe e dia.",
            "siga_fotos_sem_arquivo": "Conferir os arquivos da pasta de fotografias e o backup.",
            "programacoes_sem_ordem_na_base": "Conferir se as ordens existem na Base de Dados.",
            "programacoes_com_equipe_desconhecida": "Conferir o cadastro da equipe.",
            "grupos_de_programacoes_repetidas": "Verificar se os lançamentos repetidos são intencionais.",
            "programacoes_passadas_sem_retorno": "Revisar as programações passadas com os responsáveis.",
        }
        result = {
            "contagens": counts,
            "revisoes": [{"indicador": key, "ocorrencias": counts[key], "sugestao": message}
                         for key, message in checks.items() if counts.get(key,0)],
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
    return result.get("contagens") if status == "ok" else None


AGENT_INDICATORS = {
    "relatos_recorrentes": ("grupos de relatos do mesmo módulo e tipo nos últimos sete dias", "agrupar as dificuldades e sugerir uma melhoria para o fluxo mais frequente"),
    "fila_sem_equipe_ou_data": ("registros aguardando equipe ou data", "revisar a fila de planejamento"),
    "desligamentos_sem_si": ("programações futuras de desligamento sem SI preenchida", "conferir a autorização com os responsáveis"),
    "demandas_extras_pendentes_vencidas": ("demandas extras pendentes com data passada", "conferir e atualizar o retorno"),
    "siga_concluidas_sem_retorno": ("atividades concluídas no SIGA com programação correspondente sem status executado", "revisar o retorno operacional com a equipe"),
    "programacoes_sem_tipo_compativel": ("registros da fila sem tipo de serviço reconhecido", "revisar o tipo da ordem antes de sugerir equipe"),
    "siga_concluidas_sem_foto": ("atividades concluídas no SIGA sem foto importada", "conferir as fotografias na interface do SIGA"),
    "siga_ordens_com_varias_atividades": ("grupos de atividades SIGA da mesma ordem, equipe e dia", "conferir a correspondência das atividades"),
    "siga_fotos_sem_arquivo": ("fotografias SIGA registradas sem o arquivo local", "conferir o armazenamento e o backup"),

    "programacoes_passadas_sem_retorno": (
        "programações de serviço com data já passada que ainda não têm retorno de campo registrado",
        "cobrar das equipes ou dos planejadores o retorno (executado, não executado ou reprogramar)",
    ),
    "programacoes_sem_ordem_na_base": (
        "programações cuja ordem de execução não existe na Base de dados",
        "conferir o número da ordem ou importar a ordem na Base de dados",
    ),
    "programacoes_com_equipe_desconhecida": (
        "programações vinculadas a uma equipe que não está cadastrada",
        "cadastrar a equipe ou corrigir a equipe da programação",
    ),
    "grupos_de_programacoes_repetidas": (
        "casos em que a mesma ordem foi programada mais de uma vez para a mesma equipe e data",
        "verificar se a repetição é intencional e desprogramar a duplicata se não for",
    ),
}
AGENT_CONTEXT = {
    "usuarios_com_sessao_ativa_15min": "usuários ativos nos últimos 15 minutos",
    "programacoes_cadastradas_hoje": "programações cadastradas hoje",
    "retornos_registrados_hoje": "retornos de campo registrados hoje",
}


def build_agent_prompt(counts):
    """Descreve os indicadores em português para que um modelo pequeno não os interprete mal."""
    problems = [
        f"- {counts[key]} {description}. Ação esperada: {action}."
        for key, (description, action) in AGENT_INDICATORS.items() if counts.get(key)
    ]
    context = "; ".join(f"{counts.get(key, 0)} {label}" for key, label in AGENT_CONTEXT.items())
    return (
        "Você apoia a equipe de planejamento de um sistema interno que programa serviços de equipes de campo "
        "em um calendário e registra o retorno de cada serviço. Responda em português do Brasil.\n"
        f"Uso de hoje: {context}.\n"
        + ("Inconsistências encontradas:\n" + "\n".join(problems) if problems
           else "Nenhuma inconsistência foi encontrada.")
        + "\nEscreva no máximo três recomendações numeradas, com uma ou duas frases cada, em ordem de prioridade, "
        "para os administradores do sistema. Use apenas os números acima, sem inventar causas, nomes ou datas. "
        "As ações são revisões internas feitas pela equipe de planejamento: não sugira contatar clientes, "
        "enviar promoções, apagar registros nem alterar dados automaticamente."
    )


def analyze_with_ollama(path, counts):
    """Executa uma análise curta a partir de indicadores agregados, via loopback."""
    model = "qwen2.5:1.5b"
    stamp = datetime.now(timezone.utc).isoformat(timespec="seconds")
    with closing(sqlite3.connect(path, timeout=10)) as db:
        with db:
            analysis_id = db.execute(
                "INSERT INTO agent_analyses(checked_at,status,model,analysis) VALUES(?,?,?,?)",
                (stamp, "processando", model, ""),
            ).lastrowid
        prompt = build_agent_prompt(counts)
        payload = json.dumps({
            "model": model, "prompt": prompt, "stream": False, "keep_alive": 0,
            "options": {"temperature": 0.2, "num_thread": 2, "num_ctx": 2048, "num_predict": 400},
        }).encode()
        status = "erro"
        analysis = "Não foi possível gerar análise local. Confira o serviço Ollama e o modelo instalado."
        try:
            request = Request("http://127.0.0.1:11434/api/generate", data=payload, headers={"Content-Type": "application/json"})
            with build_opener(ProxyHandler({})).open(request, timeout=120) as response:
                result = json.loads(response.read(65536))
            text = result.get("response")
            if isinstance(text, str) and text.strip():
                status, analysis = "ok", text.strip()[:6000]
        except (OSError, HTTPError, URLError, ValueError):
            pass
        with db:
            db.execute("UPDATE agent_analyses SET checked_at=?,status=?,analysis=? WHERE id=?",
                       (datetime.now(timezone.utc).isoformat(timespec="seconds"), status, analysis, analysis_id))


def request_recovery(db, task):
    try:
        subprocess.run(
            ["powershell.exe", "-NoProfile", "-NonInteractive", "-Command", RESTART],
            env={**os.environ, "PLANEJAMENTO_TASK": task}, check=True, timeout=40, capture_output=True, creationflags=subprocess.CREATE_NO_WINDOW,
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
        if args.base_operacional:
            db.execute("""
                CREATE TABLE IF NOT EXISTS agent_analyses(
                    id INTEGER PRIMARY KEY,
                    checked_at TEXT NOT NULL,
                    status TEXT NOT NULL,
                    model TEXT NOT NULL,
                    analysis TEXT NOT NULL
                )
            """)
            with db:
                db.execute("UPDATE agent_analyses SET status='erro',analysis='Análise interrompida pelo reinício do monitor.' WHERE status='processando'")
        if args.tarefa_reinicio:
            db.execute("""
                CREATE TABLE IF NOT EXISTS recovery_attempts(
                    id INTEGER PRIMARY KEY,
                    checked_at TEXT NOT NULL,
                    status TEXT NOT NULL
                )
            """)
        db.execute("""CREATE TABLE IF NOT EXISTS resource_samples(
            id INTEGER PRIMARY KEY,checked_at TEXT NOT NULL,latency_ms REAL,cpu_percent REAL,working_set_bytes INTEGER,p95_ms REAL)""")
        next_resource=0.0
        next_analysis = 0.0
        morning = None
        next_ai = 0.0
        ai_worker = None
        agent_flag = (args.base_operacional or args.banco).resolve().parent / "agent_request.flag"
        next_recovery = 0.0
        next_notice = 0.0
        consecutive_failures = 0
        try:
            while True:
                if maintenance_flag.is_file():
                    state, message, sample = "manutencao", "Pausa programada para manutenção.", None
                else:
                    state, message, sample = probe(args.url)
                record(db, args.url, state, message)
                if sample and time.monotonic()>=next_resource:
                    with db:
                        db.execute("INSERT INTO resource_samples(checked_at,latency_ms,cpu_percent,working_set_bytes,p95_ms) VALUES(?,?,?,?,?)",
                            (datetime.now(timezone.utc).isoformat(timespec="seconds"),sample.get("latency_ms"),sample.get("cpu_percent"),sample.get("working_set_bytes"),sample.get("p95_ms")))
                    next_resource=time.monotonic()+300
                consecutive_failures = consecutive_failures + 1 if state == "indisponivel" else 0
                if args.tarefa_reinicio and consecutive_failures >= 2 and time.monotonic() >= next_recovery:
                    if not maintenance_flag.is_file():
                        request_recovery(db, args.tarefa_reinicio)
                        next_recovery = time.monotonic() + 180
                # Primeiro tenta resolver sozinho; se continuar, chama alguém.
                if consecutive_failures >= 6 and time.monotonic() >= next_notice:
                    notify(f"Sistema de Planejamento: {message} O reinício automático não resolveu. Reinicie este computador ou avise o administrador.")
                    next_notice = time.monotonic() + 3600
                if state != "manutencao" and args.base_operacional:
                    clock = time.monotonic()
                    local = datetime.now()
                    briefing = local.hour >= 7 and morning != local.date()
                    automatic = clock >= next_analysis or (briefing and clock >= next_ai)
                    manual = agent_flag.exists() and clock >= next_ai
                    if automatic or manual:
                        counts = record_operational_snapshot(db, args.base_operacional)
                        next_analysis = clock + 3600
                        next_ai = max(next_ai, clock + 300) if manual else next_ai
                        if counts is not None and (ai_worker is None or not ai_worker.is_alive()) and not args.uma_vez:
                            agent_flag.unlink(missing_ok=True)
                            ai_worker = Thread(target=analyze_with_ollama, args=(args.banco, counts), daemon=True)
                            ai_worker.start()
                            if briefing:
                                morning = local.date()
                            next_ai = clock + 300
                if args.uma_vez:
                    return 1 if state == "indisponivel" else 0
                time.sleep(args.intervalo)
        except KeyboardInterrupt:
            return 0


if __name__ == "__main__":
    raise SystemExit(main())
