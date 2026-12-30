"""Robô de ensaio: simula a semana do lançamento em uma cópia descartável do sistema.

Por padrão usa apenas contas e ordens fictícias. A cópia fica em uma pasta temporária,
atende só neste computador, tem o relógio adiantado e é apagada no final.
Resultado: dados/ensaio/relatorio.html (acumula os achados de todas as rodadas).
"""
import argparse
import datetime as real
import html
import http.client
import importlib.util
import json
import logging
import random
import re
import secrets
import shutil
import sqlite3
import sys
import threading
import time
import types
import zlib
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlencode

ROOT = Path(__file__).resolve().parents[1]
OUTPUT = ROOT / "dados" / "ensaio"
FIRST_DAY = real.date(2027, 1, 4)
SLOW_SECONDS = 3
WEEKDAYS = ("segunda", "terça", "quarta", "quinta", "sexta")
REASONS = ("Chuva", "Falta de material", "Acesso impedido")


class Findings:
    """Achados da rodada: 'problema' (corrigir), 'decidir' (regra de uso) e 'seguro' (o sistema segurou o erro)."""

    def __init__(self):
        self.items = {}
        self.lock = threading.Lock()

    def add(self, kind, key, title, detail="", who=""):
        with self.lock:
            entry = self.items.setdefault(f"{kind}:{key}", {"kind": kind, "title": title, "detail": str(detail)[:600], "who": who, "count": 0})
            entry["count"] += 1


class LogCapture(logging.Handler):
    def __init__(self):
        super().__init__(logging.ERROR)
        self.last = ""

    def emit(self, record):
        error = record.exc_info[1] if record.exc_info else None
        self.last = f"{record.getMessage()} | {type(error).__name__}: {error}" if error else record.getMessage()


class Clock:
    """Troca o relógio do servidor da cópia, sem mexer no relógio do computador."""

    def __init__(self):
        self.offset = real.timedelta()
        clock = self

        class FakeDatetime(real.datetime):
            @classmethod
            def now(cls, tz=None):
                return cls.fromtimestamp(real.datetime.now().timestamp() + clock.offset.total_seconds(), tz)

        class FakeDate(real.date):
            @classmethod
            def today(cls):
                return cls.fromordinal((real.datetime.now() + clock.offset).toordinal())

        self.module = types.SimpleNamespace(datetime=FakeDatetime, date=FakeDate, timedelta=real.timedelta, timezone=real.timezone, time=real.time)

    def set(self, day, hour=8):
        self.offset = real.datetime.combine(day, real.time(hour)) - real.datetime.now()


class Person:
    """Uma pessoa usando o sistema por HTTP, com a própria sessão."""

    def __init__(self, robot, row):
        self.robot, self.id, self.login = robot, row["id"], row["username"]
        self.role = row["profile"] or row["role"]
        self.teams = json.loads(row["profile_teams"])
        self.label = {"admin": "Administrador", "planner": "Programador", "supervisor": "Supervisor", "finance": "Financeiro"}.get(self.role, self.role)
        self.cookie = ""

    def call(self, method, path, body=None, **query):
        url = path + ("?" + urlencode(query, doseq=True) if query else "")
        connection = http.client.HTTPConnection("127.0.0.1", self.robot.port, timeout=60)
        headers = {"Content-Type": "application/json", "Cookie": self.cookie}
        started = time.monotonic()
        try:
            connection.request(method, url, json.dumps(body) if body is not None else None, headers)
            response = connection.getresponse()
            raw = response.read()
            if response.getheader("Set-Cookie"):
                self.cookie = response.getheader("Set-Cookie").split(";")[0]
        finally:
            connection.close()
        elapsed = time.monotonic() - started
        route = re.sub(r"/\d+", "/n", path)
        self.robot.measure(route, elapsed)
        if response.status >= 500 and response.status != 503:  # 503: recusa proposital, o Google está fora
            self.robot.findings.add("problema", f"500 {method} {route}", f"Erro interno ao usar {route}", self.robot.log.last, self.label)
        try:
            return response.status, json.loads(raw)
        except ValueError:
            return response.status, {}

    def get(self, path, **query):
        status, data = self.call("GET", path, **query)
        if status != 200 and status < 500:
            self.robot.findings.add("problema", f"tela {self.role} {path}", f"{self.label} não consegue abrir {path}", f"Resposta {status}: {data.get('error', '')}", self.label)
        return data

    def must(self, what, method, path, body, expected=(200, 201)):
        status, data = self.call(method, path, body)
        if status not in expected and status < 500:
            self.robot.findings.add("problema", f"rotina {what} {re.sub(r'[0-9]+', 'n', str(data.get('error')))}", f"Não conseguiu {what}", f"Resposta {status}: {data.get('error', '')}", self.label)
        return data if status in expected else None

    def mistake(self, key, what, method, path, body, confirm=False):
        """Repete um erro comum, que deve ser recusado ou pedir confirmação. confirm=True: confirma, como a pessoa faria."""
        status, data = self.call(method, path, body)
        if status >= 500:
            return None
        if status >= 400:
            reasons = "; ".join(f"{item.get('type', '')} {item.get('description', '')}".strip() for item in data.get("conflicts", [])[:3])
            self.robot.findings.add("seguro", key, what, f"O sistema avisa: {data.get('error', '')} {reasons}".strip(), self.label)
            if confirm and data.get("acknowledgment"):
                return self.must(f"confirmar ({what})", method, path, {**body, "unavailability_ack": data["acknowledgment"]})
        else:
            self.robot.findings.add("problema", key, f"O sistema aceitou: {what}", "Era esperado que recusasse.", self.label)
        return data if status < 400 else None


class Robot:
    def __init__(self, folder, seed, source=None):
        self.folder, self.random = Path(folder), random.Random(seed)
        self.findings, self.log, self.clock = Findings(), LogCapture(), Clock()
        self.times, self.lock = {}, threading.Lock()
        self.ledger = {}  # id da programação -> o que deveria estar gravado
        self.used = set()
        self.suggested = 0
        self.actions = 0
        self._copy_system(source)

    def _fixture(self):
        """Gera no diretório descartável o volume aproximado da base do lançamento."""
        teams = list(self.app.PRIMARY_TEAMS)
        people = [("admin", teams), ("supervisor", teams), ("finance", [])]
        people.extend(("planner", [t for t in teams if t.split("-")[-1][0] in letters]) for letters in ("VP", "OT"))
        with closing(self.app.connect()) as db, db:
            for i, (role, codes) in enumerate(people):
                name = f"ensaio{i}"
                db.execute("""INSERT INTO app_users(display_name,username,password_hash,role,profile,profile_teams,
                    can_view_values,can_export,status,created_at,is_primary) VALUES(?,?,'unused',?,?,?,?,?,'active','2026-01-01',?)""",
                    (name, name, "admin" if i == 0 else "user", None if i == 0 else role, json.dumps(codes),
                     int(role != "planner"), int(role in ("finance", "admin")), int(i == 0)))
            batch = db.execute("INSERT INTO import_batches(file_name,sheet_name,total_rows,created_at,imported_by) VALUES('Ensaio','Base',16500,'2026-12-01','ensaio')").lastrowid
            name = "Substituir para-raio"
            db.execute("INSERT INTO service_price_catalog(description_key,description,amount,unit,status,confidence,codes) VALUES(?,?,'100.50','UN','VALIDADO','ALTA','')", (self.app.service_price_key(name),name))
            types = list(self.app.SERVICE_TYPE_TEAMS)
            def services():
                for i in range(16500):
                    order = str(6000000000+i)
                    data = {"ORDEM DE EXECUÇÃO":order,"EQUIPE PEP":types[i%len(types)],"PRIO DEF":"P2",
                            "DESCRIÇÃO DA AÇÃO P/ DEF":name if i%6 else "Serviço de teste","QTD UPS":"2,5",
                            "GEO ANTIGO":str(i+100000),"CONJUNTO":"TESTE","MUNICÍPIO":"Osório",
                            "LATITUDE DEFEITO":str(-29.9 + (i%50)*0.0001),
                            "LONGITUDE DEFEITO":str(-50.1 + (i%100)*0.0001)}
                    yield batch, i+1, json.dumps(data),order
            db.executemany("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(?,?,?,?,'2026-12-01')",services())
            db.executemany("""INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at)
                VALUES(?,?,'2026-11-30','Executado','2026-11-30','2026-11-30')""",
                ((str(6000000000+i),teams[i%len(teams)]) for i in range(10800)))

    def _copy_system(self, source):
        (self.folder / "backend").mkdir()
        (self.folder / "dados").mkdir()
        shutil.copy2(ROOT / "backend" / "server.py", self.folder / "backend" / "server.py")
        if source is not None:
            if Path(source).resolve() == (ROOT / "dados" / "planejamento.db").resolve():
                raise ValueError("Use somente um banco de homologação.")
            source = Path(source).resolve(strict=True)
            with closing(sqlite3.connect(source.as_uri() + "?mode=ro", uri=True, timeout=10)) as live, closing(sqlite3.connect(self.folder / "dados" / "planejamento.db")) as copy:
                live.backup(copy, pages=512, sleep=0.05)
                if copy.execute("PRAGMA integrity_check").fetchall() != [("ok",)]:
                    raise RuntimeError("O banco restaurado para o ensaio não passou na verificação de integridade.")
        spec = importlib.util.spec_from_file_location("sistema_ensaio", self.folder / "backend" / "server.py")
        self.app = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.app)
        # Trava de segurança: nada aqui pode apontar para o banco real.
        if Path(self.app.DB).resolve() != (self.folder / "dados" / "planejamento.db").resolve() or self.app.GOOGLE_SERVICE_ACCOUNT_FILE.exists():
            raise RuntimeError("A cópia não ficou isolada do sistema real.")
        self.app.datetime = self.clock.module
        self.app.LOGGER.addHandler(self.log)
        self.app.LOGGER.propagate = False
        self.clock.set(FIRST_DAY)
        self.app.init_db()
        if source is None:
            self._fixture()
        self._simulate_sheet()
        password = secrets.token_urlsafe(18)
        with closing(self.app.connect()) as db, db:
            db.execute("DELETE FROM app_sessions")
            db.execute("UPDATE app_users SET password_hash=? WHERE status='active'", (self.app.password_hash(password),))
            rows = db.execute("SELECT * FROM app_users WHERE status='active' ORDER BY id").fetchall()
        self.password = password
        self.people = [Person(self, row) for row in rows]
        self.server = self.app.ThreadingHTTPServer(("127.0.0.1", 0), self.app.Handler)
        self.port = self.server.server_address[1]
        threading.Thread(target=self.server.serve_forever, daemon=True).start()

    def _simulate_sheet(self):
        """Planilha de medição da cópia: a última leitura guardada no banco, mais o previsto que o Financeiro lança na semana."""
        header = ["OPEX/CAPEX", "Data de Execução", "Nº Ordem/PEP", "Vínculo", "Ocorrência - SI", "Equipe", "Serviços executados", "Mês", "Prog/Emer", "Valor PREVISTO", "Coletado", "Valor Fechado"]
        base = {"previsto": [[header]], "production": [[["EQUIPE"]], [["EQUIPE", "DATA", "VALOR"]]], "budget": [[["TIPO", "SERVIÇOS", "VALORES", "UNIDADE"]]] * 3}
        self.sheet_lines = []
        self.sheet_online = True

        def read(ranges):
            if not self.sheet_online:
                raise ValueError("Google fora do ar (ensaio).")
            section = "previsto" if len(ranges) == 1 else "production" if len(ranges) == 2 else "budget"
            values = list(base[section])
            if section == "previsto":
                values[0] = [*values[0], *self.sheet_lines]
            return values

        with closing(self.app.connect()) as db:
            for name, data in db.execute("SELECT name,data FROM sheet_copies").fetchall():
                if name in base:
                    base[name] = json.loads(zlib.decompress(data))
        self.app.read_measurement = read

    def close(self):
        self.server.shutdown()
        self.server.server_close()

    def role(self, name):
        return [person for person in self.people if person.role == name]

    def measure(self, route, elapsed):
        with self.lock:
            self.actions += 1
            self.times.setdefault(route, []).append(elapsed)

    def query(self, sql, *params):
        with closing(sqlite3.connect((self.folder / "dados" / "planejamento.db").as_uri() + "?mode=ro", uri=True)) as db:
            db.row_factory = sqlite3.Row
            return db.execute(sql, params).fetchall()

    def orders_for(self, person, team, amount, other_type=False):
        """Ordens livres do tipo da equipe, conferidas na tela de busca como a pessoa faria."""
        letter = team.split("-")[-1][0]
        chosen = []
        with self.lock:
            pool = [order for kind, orders in self.pool.items() for order in orders if (letter in self.app.SERVICE_TYPE_TEAMS[kind]) != other_type]
            candidates = [order for order in self.random.sample(pool, min(len(pool), 400)) if order not in self.used]
        for order in candidates:
            if len(chosen) == amount:
                break
            if person.get("/api/program-services/lookup", os=order).get("eligible"):
                with self.lock:
                    if order in self.used:
                        continue
                    self.used.add(order)
                chosen.append(order)
        return chosen

    def load_pool(self):
        self.pool = {kind: [] for kind in self.app.SERVICE_TYPE_TEAMS}
        done = {row[0] for row in self.query("SELECT TRIM(execution_order) FROM service_returns WHERE status='Executado'")}
        for row in self.query("SELECT TRIM(execution_order) AS o,source_payload FROM services"):
            kind = str(json.loads(row["source_payload"]).get("EQUIPE PEP") or "").strip().upper()
            if kind in self.pool and row["o"] and row["o"] not in done:
                self.pool[kind].append(row["o"])

    def remember(self, saved, team, day):
        for item in saved or []:
            with self.lock:
                self.ledger[item["id"]] = {"order": item["execution_order"], "team": team, "date": day, "status": ""}

    def revision(self, person, program_id):
        return person.get(f"/api/program-services/{program_id}")

    # ---- rotinas de cada perfil ----

    def login_all(self):
        self.app._auth_attempts.clear()  # no relógio simulado já passaram horas desde a última entrada
        for person in self.people:
            person.cookie = ""
            if person.must("entrar no sistema", "POST", "/api/auth/login", {"username": person.login, "password": self.password}):
                person.get("/api/my-day")
                person.get("/api/teams")
            else:
                raise RuntimeError(f"{person.label} não conseguiu entrar")

    def open_screens(self, day):
        """Todos abrem as telas pesadas ao mesmo tempo, como no começo do expediente."""
        monday = day - real.timedelta(days=day.weekday())
        week = {"start": monday.isoformat(), "end": (monday + real.timedelta(days=6)).isoformat()}
        common = [("/api/calendar", week), ("/api/program-services/page", {"limit": 25}), ("/api/map/services", week), ("/api/operations/pending", {}), ("/api/activities", {}), ("/api/extra-demands", {}), ("/api/unavailabilities", {})]
        screens = {"planner": common, "supervisor": common + [("/api/elisandro", week), ("/api/services/schema", {})],
                   "admin": common + [("/api/overview", {"date": day.isoformat()}), ("/api/reports/weekly", week), ("/api/admin/operations", {}), ("/api/admin/chat", {}), ("/api/intelligence", week)],
                   "finance": [("/api/finance/closing", week), ("/api/service-prices", {}), ("/api/overview", {"date": day.isoformat()}), ("/api/reports/daily", {"date": day.isoformat()})]}
        with ThreadPoolExecutor(6) as executor:
            list(executor.map(lambda person: [person.get(path, **query) for path, query in screens.get(person.role, [])], self.people))

    def plan(self, person, today, target):
        """O programador monta o dia seguinte: uma ordem, uma lista colada e a fila sugerida."""
        day = target.isoformat()
        busy = {row["team_code"] for row in self.query("SELECT team_code FROM unavailabilities WHERE start_date<=? AND end_date>=? AND type<>'Sobreaviso'", day, day)}
        for team in person.teams:
            if team in busy:
                continue
            orders = self.orders_for(person, team, self.random.randint(3, 5))
            if len(orders) < 2:
                self.findings.add("decidir", f"sem ordens {team}", f"Quase não há ordens livres do tipo da equipe {team}. A Base de Dados está completa?", f"Encontradas: {len(orders)}", person.label)
                continue
            first = person.must("programar uma ordem", "POST", "/api/program-services", {"execution_order": orders[0], "team_code": team, "scheduled_date": day})
            if first:
                self.remember([first], team, day)
            preview = person.get("/api/program-services/bulk-preview", orders="\n".join(orders[1:]))
            if preview.get("total") != len(orders) - 1 or not all(item["eligible"] for item in preview.get("items", [])):
                self.findings.add("problema", "prévia do lote", "A prévia da lista colada não bate com a busca da ordem", "", person.label)
            saved = person.must("programar uma lista de ordens", "POST", "/api/program-services/bulk", {"items": [{"execution_order": order} for order in orders[1:]], "team_code": team, "scheduled_date": day})
            self.remember((saved or {}).get("services"), team, day)
        mine = [team for team in person.teams if team not in busy]
        if not mine:
            return
        suggestion = person.get("/api/planning/suggestions", date=day, team=mine, limit=6)
        for group in suggestion.get("groups", []):
            with self.lock:  # outro programador pode estar aceitando a mesma ordem
                items = [item["order"] for item in group["items"] if item["order"] not in self.used][:2]
                self.used.update(items)
            if items:
                saved = person.must("aceitar a sugestão do planejamento", "POST", "/api/program-services/bulk", {"items": [{"execution_order": order} for order in items], "team_code": group["team"], "scheduled_date": day})
                self.remember((saved or {}).get("services"), group["team"], day)
                self.suggested += len(items) if saved else 0
        self.adjust(person, day)

    def adjust(self, person, day):
        """Ajustes do dia a dia: trocar a sequência, mudar a data, trocar de equipe e tirar da programação."""
        mine = [(key, value) for key, value in self.ledger.items() if value["team"] in person.teams and value["date"] == day and not value["status"]]
        if len(mine) < 4:
            return
        team = mine[0][1]["team"]
        rows = self.query("SELECT id FROM program_services WHERE team_code=? AND scheduled_date=? ORDER BY sequence_no,id", team, day)
        ids = [row["id"] for row in rows][::-1]
        if person.must("mudar a sequência do dia", "POST", "/api/calendar/reorder", {"team_code": team, "scheduled_date": day, "ids": ids}):
            saved = [row["id"] for row in self.query("SELECT id FROM program_services WHERE team_code=? AND scheduled_date=? ORDER BY sequence_no,id", team, day)]
            if saved != ids:
                self.findings.add("problema", "sequência", "A nova sequência do dia não foi gravada como pedida", "", person.label)
        moved, other = self.random.sample(mine, 2)
        later = self.app.datetime.date.fromisoformat(day) + real.timedelta(days=7)
        later = later.isoformat()
        current = self.revision(person, moved[0])
        body = {"items": [{"id": moved[0], "revision": current.get("revision")}], "scheduled_date": later}
        status, data = person.call("POST", "/api/program-services/change-dates", body)
        if status == 409 and data.get("acknowledgment"):
            status, data = person.call("POST", "/api/program-services/change-dates", {**body, "unavailability_ack": data["acknowledgment"]})
        if status == 200:
            moved[1]["date"] = later
        elif status < 500:
            self.findings.add("problema", "mudar data", "Não conseguiu mudar a data de uma ordem", data.get("error"), person.label)
        current = self.revision(person, other[0])
        if person.must("tirar uma ordem da programação", "POST", "/api/program-services/unschedule", {"id": other[0], "revision": current.get("revision")}):
            other[1].update(team="", date="")
            person.mistake("tela velha", "salvar uma ordem que outra pessoa já mudou", "PUT", f"/api/program-services/{other[0]}", {"revision": current.get("revision"), "team_code": team, "scheduled_date": day})

    def give_returns(self, person, today):
        day = today.isoformat()
        rows = [(key, value) for key, value in self.ledger.items() if value["date"] == day and not value["status"]]
        self.random.shuffle(rows)
        choices = {}
        for key, value in rows:
            draw = self.random.random()
            choices[key] = "Executado" if draw < .75 else "Não executado" if draw < .9 else "Reprogramar"
        body = [{"execution_order": value["order"], "program_service_id": key, "status": choices[key], "reason": "" if choices[key] == "Executado" else self.random.choice(REASONS), "observation": "Ensaio do robô"} for key, value in rows]
        half = len(body) // 2
        done = []
        if half and person.must("lançar retornos em lote", "POST", "/api/services/return-bulk", {"items": body[:half]}):
            done += body[:half]
        for item in body[half:]:
            if person.must("lançar um retorno", "POST", "/api/services/return", item):
                done.append(item)
        for item in done:
            self.ledger[item["program_service_id"]]["status"] = item["status"]
        # Não executada precisa voltar a ficar disponível para o programador.
        for item in [entry for entry in done if entry["status"] != "Executado"][:3]:
            if not person.get("/api/program-services/lookup", os=item["execution_order"]).get("eligible"):
                self.findings.add("problema", "reprogramar", "Ordem não executada não voltou a ficar disponível para programar", item["status"], person.label)

    def finance_week(self, person):
        week = {"start": FIRST_DAY.isoformat(), "end": (FIRST_DAY + real.timedelta(days=4)).isoformat()}
        person.get("/api/finance/closing", start="2026-12-01", end="2026-12-31")
        self.release_planned(week)
        listed = person.get("/api/finance/closing", **week).get("open", [])
        expected = {key for key, value in self.ledger.items() if value["status"] == "Executado" and week["start"] <= value["date"] <= week["end"]}
        shown = {row["id"] for row in listed if row["kind"] == "program"}
        if expected - shown:
            self.findings.add("problema", "fechamento incompleto", "Ordens executadas não apareceram no Fechamento", f"{len(expected - shown)} de {len(expected)}", person.label)
        ready = [row for row in listed if not row["reasons"]]
        review = [row for row in listed if row["reasons"]]
        self.finance_note = f"{len(ready)} ordens prontas e {len(review)} para conferir"
        items = [{"kind": row["kind"], "id": row["id"], "cents": row["cents"]} for row in ready]
        # Em Conferir, a pessoa informa o valor na mão.
        items += [{"kind": row["kind"], "id": row["id"], "cents": 10000 + sum(service["cents"] for service in row["added"]), "manual": True, "note": "Ensaio"} for row in review]
        if not ready:
            self.findings.add("problema", "nenhuma pronta", "Nenhuma ordem executada ficou pronta para fechar, mesmo com o previsto na planilha", "", person.label)
        self.google_down(person, week, items)
        if not items or not person.must("fechar as ordens da semana", "POST", "/api/finance/close", {"items": items}):
            return
        closed = person.get("/api/finance/closing", **week)
        if sum(row["cents"] for row in closed.get("closed", []) if not row["sheet"]) != sum(item["cents"] for item in items):
            self.findings.add("problema", "total do fechamento", "O total fechado é diferente da soma das ordens", "", person.label)
        person.mistake("fechar duas vezes", "fechar a mesma ordem duas vezes", "POST", "/api/finance/close", {"items": items[:1]})
        supervisors = self.role("supervisor")
        fixed = next((item for item in items if item["kind"] == "program" and item["id"] in self.ledger), None)
        if supervisors and fixed:
            value = self.ledger[fixed["id"]]
            change = {"execution_order": value["order"], "program_service_id": fixed["id"], "status": "Não executado", "reason": "Correção"}
            supervisors[0].mistake("retorno depois de fechar", "trocar o retorno de uma ordem já fechada no Financeiro", "POST", "/api/services/return", change)
            admins = self.role("admin")
            if admins and admins[0].must("corrigir o retorno de uma ordem fechada", "POST", "/api/services/return", change):
                value["status"] = "Não executado"
                if not any(row["changed"] for row in person.get("/api/finance/closing", **week).get("closed", [])):
                    self.findings.add("problema", "aviso de mudança", "O Financeiro não é avisado quando o retorno de uma ordem fechada muda", "", person.label)

    def release_planned(self, week):
        """O Financeiro lança o previsto na planilha para a maior parte das ordens executadas; o resto fica para conferir."""
        for value in self.ledger.values():
            if value["status"] == "Executado" and week["start"] <= value["date"] <= week["end"] and self.random.random() < .75:
                serial = (real.date.fromisoformat(value["date"]) - real.date(1899, 12, 30)).days
                self.sheet_lines.append(["OPEX", serial, value["order"], "", "", value["team"], "Ensaio", "", "", self.random.randint(50, 5000), "", ""])
        self.app._measurement_cache.clear()

    def google_down(self, person, week, items):
        """Sem o Google, as telas continuam abrindo com a última leitura e o fechamento espera a planilha voltar."""
        self.sheet_online = False
        self.app._measurement_cache.clear()
        if not person.get("/api/finance/closing", **week).get("saved_at"):
            self.findings.add("problema", "google fora", "Sem o Google, o Fechamento não avisa que usa uma leitura guardada", "", person.label)
        status, data = person.call("POST", "/api/finance/close", {"items": items[:1]})
        if items and status != 503:
            self.findings.add("problema", "fechar sem google", "Sem o Google, o Fechamento gravou um valor que pode estar velho", f"Resposta {status}", person.label)
        else:
            self.findings.add("seguro", "google fora", "o Google sair do ar durante o fechamento", f"O sistema avisa: {data.get('error', '')}", person.label)
        self.sheet_online = True
        self.app._measurement_cache.clear()

    def common_mistakes(self, today, target):
        """Erros e dúvidas típicos de quem está aprendendo a usar."""
        planners, supervisors = self.role("planner"), self.role("supervisor")
        if not planners or not supervisors:
            return
        person, day = planners[0], target.isoformat()
        busy = {row["team_code"] for row in self.query("SELECT team_code FROM unavailabilities WHERE start_date<=? AND end_date>=?", (today - real.timedelta(days=4)).isoformat(), (target + real.timedelta(days=40)).isoformat())}
        team = next((code for code in person.teams if code not in busy), person.teams[0])
        orders = self.orders_for(person, team, 12)
        if len(orders) < 12:
            return
        post = lambda order, **extra: {"execution_order": order, "team_code": team, "scheduled_date": day, **extra}
        path = "/api/program-services"
        person.mistake("ordem inexistente", "programar uma ordem que não está na Base de Dados", "POST", path, post("9999999999"))
        person.mistake("sem ordem", "salvar sem informar a ordem", "POST", path, post(""))
        person.mistake("ano errado", "digitar o ano errado (0206)", "POST", path, post(orders[0], scheduled_date="0206-12-19"))
        saved = person.must("programar uma ordem", "POST", path, post(orders[0]))
        self.remember([saved] if saved else [], team, day)
        person.mistake("ordem repetida", "programar a mesma ordem duas vezes", "POST", path, post(orders[0]))
        person.mistake("lote com repetida", "colar uma lista que tem uma ordem já programada", "POST", path + "/bulk", {"items": [{"execution_order": orders[1]}, {"execution_order": orders[0]}], "team_code": team, "scheduled_date": day})
        if not person.get(path + "/lookup", os=orders[1]).get("eligible"):
            self.findings.add("problema", "lote parcial", "Um lote recusado gravou parte das ordens", "", person.label)
        if len(planners) > 1:
            person.mistake("equipe do colega", "programar para a equipe de outro programador", "POST", path, post(orders[1], team_code=planners[1].teams[0]))
        yesterday, sunday = (today - real.timedelta(days=3)).isoformat(), (target + real.timedelta(days=6 - target.weekday())).isoformat()
        accepted = [
            (person.mistake("data passada", "programar em uma data que já passou", "POST", path, post(orders[2], scheduled_date=yesterday), True), yesterday, team),
            (person.mistake("domingo", "programar no domingo", "POST", path, post(orders[3], scheduled_date=sunday), True), sunday, team),
            (person.must("deixar uma ordem na fila, sem data", "POST", path, post(orders[5], scheduled_date="")), "", team)]
        person.mistake("sem equipe", "salvar uma ordem com data e sem equipe", "POST", path, post(orders[4], team_code=""))
        wrong = self.orders_for(person, team, 1, other_type=True)
        if wrong:
            accepted.append((person.mistake("tipo de equipe", "programar uma ordem para uma equipe de outro tipo", "POST", path, post(wrong[0]), True), day, team))
        for data, when, code in accepted:
            self.remember([data] if data else [], code, when)
        # Dia lotado: 31 ordens para a mesma equipe.
        crowd = self.orders_for(person, team, 31)
        full = (target + real.timedelta(days=21)).isoformat()
        data = person.mistake("dia lotado", "colocar mais de 30 ordens no mesmo dia para uma equipe", "POST", path + "/bulk", {"items": [{"execution_order": order} for order in crowd], "team_code": team, "scheduled_date": full}, True)
        self.remember((data or {}).get("services"), team, full)
        # Folga em dia que já tem programação, e programação em dia de folga.
        off = {"start_date": full, "end_date": full, "teams": [team], "type": "Folga", "description": "Turno Inteiro", "observation": "Ensaio"}
        person.mistake("folga com programação", "lançar folga em um dia que já tem ordens", "POST", "/api/unavailabilities", off, True)
        person.mistake("folga repetida", "lançar a mesma folga duas vezes", "POST", "/api/unavailabilities", off)
        person.mistake("programar na folga", "programar em dia de folga da equipe", "POST", path, post(orders[6], scheduled_date=full))
        person.mistake("período invertido", "lançar folga com a data final antes da inicial", "POST", "/api/unavailabilities", {**off, "end_date": day})
        person.mistake("demanda vazia", "salvar uma demanda extra sem descrição", "POST", "/api/extra-demands", {"team_code": team})
        # Retornos.
        boss = supervisors[0]
        person.mistake("retorno pelo programador", "programador tentar lançar retorno", "POST", "/api/services/return", {"execution_order": orders[0], "program_service_id": (saved or {}).get("id"), "status": "Executado"})
        future = person.must("programar uma ordem", "POST", path, post(orders[7], scheduled_date=(target + real.timedelta(days=14)).isoformat()))
        if future:
            later = (target + real.timedelta(days=14)).isoformat()
            self.remember([future], team, later)
            boss.mistake("retorno antecipado", "marcar como Executada uma ordem de um dia que ainda não chegou", "POST", "/api/services/return", {"execution_order": orders[7], "program_service_id": future["id"], "status": "Executado"})
        done = person.must("programar uma ordem", "POST", path, post(orders[10], scheduled_date=today.isoformat()))
        if done:
            self.remember([done], team, today.isoformat())
            if boss.must("lançar um retorno", "POST", "/api/services/return", {"execution_order": orders[10], "program_service_id": done["id"], "status": "Executado"}):
                self.ledger[done["id"]]["status"] = "Executado"
                fresh = self.revision(person, done["id"])
                person.mistake("mover executada", "mudar a data de uma ordem já executada", "PUT", f"{path}/{done['id']}", {"revision": fresh.get("revision"), "team_code": team, "scheduled_date": day})
                person.mistake("tirar executada", "tirar da programação uma ordem com retorno", "POST", path + "/unschedule", {"id": done["id"], "revision": fresh.get("revision")})
        if saved:
            boss.mistake("sem motivo", "lançar Não executado sem informar o motivo", "POST", "/api/services/return", {"execution_order": orders[0], "program_service_id": saved["id"], "status": "Não executado"})
        boss.mistake("retorno sem status", "lançar retorno sem escolher o status", "POST", "/api/services/return", {"execution_order": orders[0], "program_service_id": (saved or {}).get("id"), "status": ""})
        # Duas pessoas programam a mesma ordem no mesmo instante.
        with ThreadPoolExecutor(2) as executor:
            results = list(executor.map(lambda who: who.call("POST", path, post(orders[8])), (person, boss)))
        winners = [data for status, data in results if status == 201]
        self.remember(winners[:1], team, day)
        if len(winners) != 1:
            self.findings.add("problema", "ao mesmo tempo", "Duas pessoas programando a mesma ordem ao mesmo tempo", f"Gravações aceitas: {len(winners)} (o certo é 1)")
        else:
            self.findings.add("seguro", "ao mesmo tempo", "duas pessoas programarem a mesma ordem no mesmo instante", "Só a primeira é gravada.")
        # Permissões entre perfis.
        for finance in self.role("finance"):
            finance.mistake("financeiro programa", "o Financeiro tentar programar uma ordem", "POST", path, post(orders[9]))
        status, _ = person.call("GET", "/api/finance/closing", start=day, end=day)
        if status == 200:
            self.findings.add("problema", "valores expostos", "O programador consegue ver o Fechamento", "", person.label)
        admins = self.role("admin")
        if admins:
            admins[0].mistake("planilha depois do lançamento", "sincronizar a programação pela planilha depois de 04/01", "POST", "/api/google-sheets/program-sync/preview", {})

    # ---- conferência ----

    def check(self, day):
        saved = {row["id"]: row for row in self.query("SELECT id,execution_order,team_code,scheduled_date,status FROM program_services")}
        for key, value in self.ledger.items():
            row = saved.get(key)
            if not row or (row["execution_order"], row["team_code"], row["scheduled_date"], row["status"]) != (value["order"], value["team"], value["date"], value["status"]):
                self.findings.add("problema", "gravação diferente", "O que ficou gravado é diferente do que foi lançado", f"Esperado {value}; gravado {dict(row) if row else 'nada'}")
        if self.query("SELECT 1 FROM program_services WHERE id IN (SELECT value FROM json_each(?)) AND id NOT IN (SELECT program_service_id FROM schedule_history WHERE program_service_id IS NOT NULL) AND scheduled_date<>'' AND team_code<>''", json.dumps(list(self.ledger))):
            self.findings.add("problema", "sem histórico", "Há programação sem registro de quem fez", "")
        for person in self.role("planner"):
            plan = person.get("/api/my-day")
            for entry in plan.get("schedule", []):
                for index, date in enumerate(plan["days"]):
                    total = self.query("SELECT COUNT(*) FROM program_services WHERE team_code=? AND scheduled_date=?", entry["team"], date)[0][0]
                    if total != entry["days"][index]["total"]:
                        self.findings.add("problema", "meu dia", "A tela Meu dia mostra uma quantidade diferente da programada", f"{entry['team']} em {date}", person.label)
        for person in self.role("supervisor"):
            shown = {row["id"] for row in person.get("/api/calendar", start=day.isoformat(), end=day.isoformat()).get("services", [])}
            if {key for key, value in self.ledger.items() if value["date"] == day.isoformat() and value["team"]} - shown:
                self.findings.add("problema", "calendário", "O Calendário do supervisor não mostra tudo o que foi programado", day.isoformat(), person.label)

    def run(self):
        self.load_pool()
        self.finance_note = ""
        for index in range(5):
            today = FIRST_DAY + real.timedelta(days=index)
            target = today + real.timedelta(days=3 if index == 4 else 1)
            self.clock.set(today)
            self.login_all()
            self.open_screens(today)
            jobs = [(self.plan, person, today, when) for person in self.role("planner") for when in ((today, target) if index == 0 else (target,))]
            # Os programadores trabalham ao mesmo tempo; cada um faz as próprias tarefas em ordem.
            def work(person):
                for function, owner, *dates in jobs:
                    if owner is person:
                        function(person, *dates)
            with ThreadPoolExecutor(4) as executor:
                for future in [executor.submit(work, person) for person in self.role("planner")]:
                    future.result()
            if index == 1:
                self.common_mistakes(today, target)
            self.clock.set(today, 17)
            self.login_all()  # a sessão vence depois de 30 minutos sem uso
            for person in self.role("supervisor")[:1]:
                self.give_returns(person, today)
            self.check(today)
        for person in self.role("finance")[:1]:
            self.finance_week(person)
        if not self.suggested:
            self.findings.add("problema", "sem sugestão", "O Planejamento inteligente não sugeriu nenhuma ordem na semana", "", "Programador")
        if [row[0] for row in self.query("PRAGMA integrity_check")] != ["ok"]:
            self.findings.add("problema", "integridade", "O banco da cópia ficou danificado depois da semana simulada", "")
        for route, values in self.times.items():
            slow = sorted(values)[len(values) // 2]  # tempo típico: um travamento isolado do computador não conta
            if slow > SLOW_SECONDS:
                self.findings.add("problema", f"lento {route}", f"Tela ou ação lenta: {route}", f"Normalmente {slow:.1f} segundos com todos usando ao mesmo tempo")


def save_report(robot, seed, seconds, failure):
    OUTPUT.mkdir(parents=True, exist_ok=True)
    history_file = OUTPUT / "achados.json"
    try:
        history = json.loads(history_file.read_text(encoding="utf-8"))
    except (OSError, ValueError):
        history = {"runs": [], "items": {}}
    now = real.datetime.now().strftime("%d/%m/%Y %H:%M:%S")
    if failure:
        robot_items = {"problema:robô parou": {"kind": "problema", "title": "O robô parou antes do fim", "detail": failure, "who": "", "count": 1}}
    else:
        robot_items = {}
    if robot:
        robot_items.update(robot.findings.items)
    for key, item in robot_items.items():
        old = history["items"].get(key, {"first": now, "rounds": 0})
        history["items"][key] = {**item, "first": old["first"], "last": now, "rounds": old["rounds"] + 1}
    history["runs"].append({"when": now, "seed": seed, "seconds": round(seconds), "actions": robot.actions if robot else 0, "orders": len(robot.ledger) if robot else 0,
                            "problems": sum(item["kind"] == "problema" for item in robot_items.values()), "finance": getattr(robot, "finance_note", "")})
    temporary = history_file.with_suffix(".tmp")
    temporary.write_text(json.dumps(history, ensure_ascii=False, indent=1), encoding="utf-8")
    temporary.replace(history_file)
    last = history["runs"][-1]
    text = html.escape

    def section(kind, heading, empty, current):
        rows = [item for item in history["items"].values() if item["kind"] == kind and (item["last"] == now) == current]
        if not rows:
            return f"<h2>{heading}</h2><p>{empty}</p>" if empty else ""
        body = "".join(f"<tr><td><b>{text(item['title'][:1].upper() + item['title'][1:])}</b><br><small>{text(item['detail'])}</small></td><td>{text(item['who'])}</td><td>{item['rounds']}</td><td>{item['last']}</td></tr>" for item in rows)
        return f"<h2>{heading} ({len(rows)})</h2><table><tr><th>O que aconteceu</th><th>Perfil</th><th>Rodadas</th><th>Última vez</th></tr>{body}</table>"

    page = f"""<!DOCTYPE html><html lang="pt-BR"><meta charset="utf-8"><title>Ensaio do lançamento</title>
<style>body{{font:15px/1.5 Segoe UI,sans-serif;max-width:1000px;margin:32px auto;padding:0 16px;color:#1d2b3a}}h1{{margin-bottom:4px}}h2{{margin-top:32px;font-size:19px}}
table{{border-collapse:collapse;width:100%}}th,td{{border-bottom:1px solid #dde3ea;padding:8px;text-align:left;vertical-align:top}}small{{color:#526273}}</style>
<h1>Ensaio do lançamento</h1><p>Última rodada: {last['when']} · {last['actions']} ações · {last['orders']} ordens programadas · {len(history['runs'])} rodada(s) até agora.<br>
O robô usa uma cópia do sistema. Nada disto foi gravado nos dados reais.</p>
{section('problema', 'Problemas para corrigir', 'Nenhum problema na última rodada.', True)}
{section('decidir', 'Regras para você decidir', 'Nada para decidir.', True)}
{section('seguro', 'Erros comuns que o sistema já segura', 'Nenhum.', True)}
{section('problema', 'Problemas que não apareceram mais', '', False)}
{section('decidir', 'Regras que já mudaram', '', False)}
<h2>Rodadas</h2><table><tr><th>Quando</th><th>Ações</th><th>Problemas</th><th>Duração</th><th>Financeiro</th></tr>{''.join(f"<tr><td>{run['when']}</td><td>{run['actions']}</td><td>{run['problems']}</td><td>{run['seconds']} s</td><td>{text(run['finance'])}</td></tr>" for run in reversed(history['runs'][-40:]))}</table></html>"""
    (OUTPUT / "relatorio.html").write_text(page, encoding="utf-8")
    return last


def main():
    options = argparse.ArgumentParser(description="Simula a semana do lançamento em uma cópia do sistema.")
    options.add_argument("--semente", type=int, default=None, help="repete exatamente uma rodada anterior")
    options.add_argument("--banco", type=Path, help="usa uma base de homologação em vez das ordens fictícias")
    args = options.parse_args()
    seed = args.semente
    seed = secrets.randbelow(10**6) if seed is None else seed
    started, robot, failure = time.monotonic(), None, ""
    with TemporaryDirectory(prefix="ensaio_planejamento_", ignore_cleanup_errors=True) as folder:
        try:
            robot = Robot(folder, seed, args.banco)
            robot.run()
        except Exception as error:
            import traceback
            failure = f"{type(error).__name__}: {error} | " + traceback.format_exc()[-400:]
        finally:
            if robot and hasattr(robot, "server"):
                robot.close()
        last = save_report(robot, seed, time.monotonic() - started, failure)
    if sys.stdout:
        print(f"Rodada {seed}: {last['actions']} ações, {last['orders']} ordens, {last['problems']} problema(s), {last['seconds']} s.")
    return 1 if failure or last["problems"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
