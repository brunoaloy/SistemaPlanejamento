import importlib.util
import json
import re
import shutil
import sys
import unittest
from calendar import monthrange
from concurrent.futures import ThreadPoolExecutor
from contextlib import closing
from datetime import date, datetime, timedelta, timezone
from pathlib import Path
from tempfile import TemporaryDirectory
from threading import Barrier, Thread
from unittest.mock import patch
from urllib.error import HTTPError
from urllib.parse import quote, urlencode
from urllib.request import Request, urlopen


class GoogleImportTest(unittest.TestCase):
    def setUp(self):
        temp = TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        backend = Path(temp.name) / "backend"
        backend.mkdir()
        source = backend / "server.py"
        shutil.copy2(Path(__file__).resolve().parents[1] / "server.py", source)
        spec = importlib.util.spec_from_file_location("planejamento_test", source)
        self.app = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(self.app)
        self.app.init_db()
        self.app.init_db()
        self.tokens = {}
        self.user_ids = {}
        with closing(self.app.connect()) as db, db:
            for username, role, status in (
                ("admin-a", "admin", "active"),
                ("admin-b", "admin", "active"),
                ("usuario", "user", "active"),
                ("inativo", "user", "inactive"),
            ):
                user_id = db.execute(
                    "INSERT INTO app_users(display_name,username,password_hash,role,status,created_at) "
                    "VALUES(?,?,?,?,?,'2026-01-01')",
                    (username, username, "unused", role, status),
                ).lastrowid
                self.user_ids[username] = user_id
                self.tokens[username] = self.app.create_session(db, user_id)[0]
        self.start_server()

    def test_launch_stale_returns_and_editor_presence(self):
        app=self.app
        team=app.PRIMARY_TEAMS[0]
        with closing(app.connect()) as db,db:
            batch=db.execute("INSERT INTO import_batches(file_name,total_rows,created_at) VALUES('x',1,'x')").lastrowid
            db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(?,1,'{}','804','x')",(batch,))
            sid=db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES('804',?,'2026-01-01','x','x')",(team,)).lastrowid
        def view(actor):
            code,data=self.call('/program-services/selection',actor,dict(ids=[sid],watch=True))
            self.assertEqual(code,200)
            return data
        original=view('admin-a')
        self.assertFalse(original['other'])
        self.assertTrue(view('admin-b')['other'])
        self.assertFalse(app.editing_elsewhere(sid,1,app.time.monotonic()+60))
        with closing(app.connect()) as db,db:
            db.execute("UPDATE program_services SET authorization='nova' WHERE id=?",(sid,))
        attempt=dict(program_service_id=sid,execution_order='804',revision=original['revision'],status='Executado')
        self.assertEqual(self.call('/services/return','admin-a',attempt)[0],409)
        self.assertEqual(self.call('/services/return-bulk','admin-b',dict(items=[attempt]))[0],409)
        with closing(app.connect()) as db:
            self.assertFalse(db.execute("SELECT COUNT(*) FROM service_return_history").fetchone()[0])

    def test_launch_help_uses_only_own_teams_and_financial_scope(self):
        app=self.app
        a,b,d=app.PRIMARY_TEAMS[:3]
        ask=app.help_answer
        with closing(app.connect()) as db,db:
            for code in [a,b]:
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,'2027-01-04','Executado','x','x')",(code,code))
                db.execute("INSERT INTO extra_demands(team_code,execution_order,status,created_by,created_at,updated_at) VALUES(?,?,'Pendente','x','x','x')",(code,code))
            user=dict(profile='supervisor',team_codes=[a,d],can_view_values=False)
            self.assertIn(d,ask(db,user,'Equipes livres 04/01/2027')['text'])
            self.assertNotIn(a,ask(db,user,'Equipes livres 04/01/2027')['text'])
            self.assertNotIn('R$',ask(db,user,'Produção de 04/01/2027')['text'])
            user['can_view_values']=True
            for query in ('Produção de 04/01/2027','Demandas extras pendentes'):
                result=ask(db,user,query)['text']
                self.assertIn(a,result)
                self.assertNotIn(b,result)

    def test_calendar_batch_and_reports_epoch(self):
        app=self.app
        team=app.PRIMARY_TEAMS[0]
        day='2027-01-04'
        with closing(app.connect()) as db,db:
            batch=db.execute("INSERT INTO import_batches(file_name,total_rows,created_at) VALUES('x',30,?)",(day,)).lastrowid
            for i in range(30):
                order=str(i)
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(?,?,'{}',?,?)",(batch,i,order,day))
                for date,status in [(day,''),('2026-12-30','Executado' if i%2 else 'Reprogramar')]:
                    sid=db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,?,?,?)",(order,team,date,status,date,date)).lastrowid
                    if status: db.execute("INSERT INTO service_return_history(execution_order,status,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,'x',?,?,?,?)",(order,status,date,team,date,sid))
            db.execute("INSERT INTO service_base_exclusions(execution_order,excluded_by,excluded_at) VALUES('2','tester',?)",(day,))
            rows=db.execute('SELECT * FROM program_services WHERE scheduled_date=?',(day,)).fetchall()
            calls=[]
            db.set_trace_callback(calls.append)
            expected=app.attach_last_return(db,[app.out(db,r) for r in rows])
            before=len(calls)
            calls.clear()
            actual=app.calendar_rows(db,rows)
            db.set_trace_callback(None)
            self.assertLessEqual(len(calls),10)
            self.assertGreater(before,150)
            print('Calendário, 30 ordens:',before,'->',len(calls),'consultas')
            for item in actual: self.assertEqual(item.pop('completed_elsewhere'),bool(int(item['execution_order'])%2))
            self.assertEqual(expected,actual)
            db.commit()
            first=app.meeting_report(db,day,day,[])
            self.assertIs(first,app.meeting_report(db,day,day,[]))
            db.execute("UPDATE program_services SET status='Executado' WHERE scheduled_date=?",(day,))
            db.commit()
            self.assertEqual(app.meeting_report(db,day,day,[])['totals']['executed'],30)
            self.assertEqual(first['totals']['executed'],0)

    def test_meeting_plan_and_extras(self):
        day, other = "2026-12-28", "2026-12-29"
        team = "RS-OSO-P001M"
        with closing(self.app.connect()) as db, db:
            batch = db.execute("INSERT INTO import_batches(file_name,total_rows,created_at) VALUES('teste',7,?)", (day,)).lastrowid
            for idx, order in enumerate(["10", "10", "20", "30", "40", "50", "60"]):
                payload = {"ORIGEM": "OUTRA" if order == "40" else "Plano de manutenção"}
                if order == "50": payload["Executado"] = "Executado"
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(?,?,?,?,?)",
                           (batch, idx, json.dumps(payload), order, day))
            db.execute("INSERT INTO service_base_exclusions(execution_order,excluded_by,excluded_at) VALUES('60','tester',?)", (day,))
            for order, when, status in [("10",day,"Executado"),("10",other,"Reprogramar"),("20",day,""),("30",day,""),("40",day,"Executado")]:
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,?,?,?)",
                           (order,team,when,status,day,day))
            for order, status, booked, done in [
                ("20","Pendente",day,""), ("21","Executado",day,other), ("22","Reprogramada","",day),
                ("23","N/A",day,day), ("24","Executado",day,""), ("25","Pendente","",""),
                ("26","Executado","",day), ("27","Pendente",other,day)
            ]:
                db.execute("INSERT INTO extra_demands(team_code,execution_order,scheduled_date,completion_date,status,created_by,created_at,updated_at) VALUES(?,?,?,?,?,'tester',?,?)",
                           (team,order,booked,done,status,day,day))
            db.execute("UPDATE extra_demands SET occurrence='EMERGENCIAL 2026-12/ 56878318' WHERE execution_order='25'")
        url = "/reports/weekly?start=2026-12-28&end=2027-01-03"
        self.assertEqual(self.call(url)[0], 401)
        code, report = self.call(url, "admin-a")
        self.assertEqual(code, 200)
        plan = report["plan"]
        self.assertEqual((plan["total"],plan["executed"]), (4,2))
        self.assertEqual((plan["period_total"],plan["period_executed"],plan["period_no_return"]), (2,1,1))
        self.assertEqual(report["totals"]["scheduled"], 5)
        self.assertEqual(report["totals"]["extra"], 5)
        self.assertEqual(report["totals"]["extra_executed"], 2)
        self.assertEqual(report["undated"], {"open":1,"executed":1,"months":{"2026-12":1}})
        self.assertEqual(sum(t["extra"] for t in report["teams"]), 5)
        self.assertEqual(sum(t["extra"] for t in report["days"]), 5)
        code, daily = self.call("/reports/daily?date="+day, "admin-a")
        self.assertEqual(code, 200)
        self.assertEqual({r["order"] for r in daily["extra_items"]}, {"20","22","26"})
        self.assertEqual([r["order"] for r in daily["executed_extras"]], ["26"])
        self.assertEqual((daily["totals"]["extra_pending"],daily["totals"]["extra_other"]), (1,1))
        self.assertEqual(daily["plan"]["executed"], 2)

    def test_meeting_empty_period(self):
        code, report = self.call("/reports/daily?date=2027-01-04", "admin-b")
        self.assertEqual(code, 200)
        self.assertEqual(report["plan"]["total"], 0)
        self.assertEqual(report["plan"]["period_total"], 0)
        self.assertEqual(report["extra_items"], [])
        self.assertEqual(report["totals"]["scheduled"], 0)

    def start_server(self):
        server = self.app.ThreadingHTTPServer(("127.0.0.1", 0), self.app.Handler)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        self.addCleanup(server.server_close)
        self.addCleanup(server.shutdown)
        self.base_url = f"http://127.0.0.1:{server.server_port}/api"

    def preview(self, token, orders=("501",), age_minutes=0):
        self.app._google_previews[token] = {
            "user_id": self.user_ids["admin-a"],
            "created_at": (datetime.now(timezone.utc) - timedelta(minutes=age_minutes)).isoformat(),
            "sheet_title": "Teste",
            "spreadsheet_id": "planilha-teste",
            "items": [
                {"kind": "new", "execution_order": order, "data": {"Pacote_Mês": "Janeiro", "EQUIPE PEP": "PO"}}
                for order in orders
            ],
            "counts": {"same_count": 0, "invalid_count": 0, "duplicate_count": 0, "changed_count": 0},
        }

    def call(self, path, user=None, data=None, method=None):
        headers = {"Content-Type": "application/json"}
        if user:
            headers["Cookie"] = f"sp_session={self.tokens[user]}"
        if isinstance(data, dict):
            data = json.dumps(data).encode()
        try:
            with urlopen(Request(self.base_url + path, data, headers, method=method), timeout=6) as response:
                return response.status, json.load(response)
        except HTTPError as error:
            with error:
                return error.code, json.load(error)

    def commit(self, preview, user="admin-a", approvals=None):
        return self.call("/google-sheets/commit", user, {
            "preview_id": preview, "approved_updates": [] if approvals is None else approvals
        })

    def test_special_profiles_and_team_permissions(self):
        user_id = self.user_ids["usuario"]
        profile = f"/admin/users/{user_id}/role"
        team, other = self.app.PRIMARY_TEAMS[:2]
        self.assertEqual(self.call("/auth/me", "usuario")[1]["user"]["role"], "user")
        self.assertEqual(self.call(profile, "usuario", {"role": "admin"})[0], 403)

        for role in ("viewer", "finance", "supervisor", "planner"):
            status, saved = self.call(profile, "admin-a", {"role": role, "team_codes": [team]})
            self.assertEqual(status, 200)
            self.assertEqual(saved["user"]["profile"], role)
            identity = self.call("/auth/me", "usuario")[1]["user"]
            self.assertEqual(identity["profile"], role)
            self.assertEqual(self.call("/teams", "usuario")[0], 200)
            self.assertEqual(self.call("/admin/users", "usuario")[0], 403)
            self.assertEqual(self.call("/services/export", "usuario")[0], 403)
            self.assertEqual(self.call("/service-prices", "usuario")[0], 200 if role in ("finance", "supervisor") else 403)
            if role not in ("planner", "supervisor"):
                self.assertEqual(self.call("/program-services", "usuario", {})[0], 403)

        unavailable = {"teams": [team], "start_date": "2026-12-10", "end_date": "2026-12-10",
                       "type": "Folga", "description": "Turno Inteiro"}
        self.assertEqual(self.call("/unavailabilities", "usuario", unavailable)[0], 201)
        self.assertEqual(self.call("/unavailabilities", "usuario", dict(unavailable, teams=[team, other]))[0], 403)
        self.assertEqual(self.call("/unavailabilities", "usuario")[1]["items"][0]["team_code"], team)
        self.assertEqual(self.call(profile,"admin-a",{"role":"planner","team_codes":[team],"write_modules":["planning"]})[0],200)
        self.assertEqual(self.call("/unavailabilities","usuario",unavailable)[0],403)

        self.assertEqual(self.call(profile, "admin-a", {"role": "user"})[0], 200)
        self.assertIsNone(self.call("/auth/me", "usuario")[1]["user"]["profile"])

    def test_backup_health_and_overdue(self):
        app = self.app
        now = datetime(2027, 1, 4, 9, 46)
        path = app.DATA_DIR / "backup_status.json"
        self.assertTrue(app.backup_health(now)["warning"])
        local = app.DATA_DIR / "backups" / "planejamento_auto_20270104_073000_000000.db"
        local.parent.mkdir(exist_ok=True)
        local.touch()
        path.write_text(json.dumps(dict(local=local.name, status="ok", verified=now.replace(hour=7, minute=31).timestamp())))
        self.assertFalse(app.backup_health(now.replace(minute=43))["warning"])
        self.assertTrue(app.backup_health(now)["warning"])
        with closing(app.connect()) as db, db:
            db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES('001','A','2020-01-01','Executado','x','x')")
        dashboard = self.call("/admin/operations", "admin-a")[1]
        self.assertEqual(dashboard["metrics"]["overdue"], 0)
        self.assertIn("backup",dashboard["daily"])
        self.assertNotIn("backup_warning", self.call("/my-day","usuario")[1])

    def test_operations_and_authentication_limits(self):
        status, dashboard = self.call("/admin/operations", "admin-a")
        self.assertEqual(status, 200)
        self.assertEqual(dashboard["metrics"]["overdue"], 0)
        self.assertEqual(self.call("/admin/operations", "usuario")[0], 403)
        request = Request(self.base_url + "/feedback", b"{}", {
            "Content-Type": "application/json", "Origin": "https://example.invalid",
            "Cookie": "sp_session=" + self.tokens["usuario"],
        })
        with self.assertRaises(HTTPError) as error:
            urlopen(request, timeout=5)
        self.assertEqual(error.exception.code, 403)
        for _ in range(8):
            self.assertEqual(self.call("/auth/login", data={"username":"missing","password":"invalid"})[0], 401)
        self.assertEqual(self.call("/auth/login", data={"username":"missing","password":"invalid"})[0], 429)
        dashboard=self.call("/admin/operations","admin-a")[1]
        self.assertIn("runtime",dashboard)
        self.assertEqual(sum(event["event"]=="login_falhou" for event in dashboard["security"]["events"]),8)
        self.assertEqual(sum(event["event"]=="login_bloqueado" for event in dashboard["security"]["events"]),1)
        self.assertNotIn("invalid",json.dumps(dashboard["security"]))
        uid=self.user_ids["usuario"]
        self.assertEqual(self.call("/admin/security/revoke","usuario",{"user_id":self.user_ids["admin-a"]})[0],403)
        self.assertEqual(self.call("/admin/security/revoke","admin-a",{"user_id":uid})[1]["ended"],1)
        self.assertEqual(self.call("/auth/me","usuario")[0],401)

    def test_own_profile_for_every_role(self):
        self.assertEqual(self.call("/account/profile")[0], 401)
        for role in ("viewer", "finance", "supervisor", "planner"):
            changed = self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": role, "team_codes": []})
            self.assertEqual(changed[0], 200)
            self.assertEqual(self.call("/account/profile", "usuario"), (200, {"created_at": "2026-01-01", "sessions": 1}))

    def test_feedback_owner_visibility(self):
        message={"kind":"improvement","title":"Example","description":"Details","module":"Calendar"}
        self.assertEqual(self.call("/feedback","usuario",message)[0],201)
        self.assertEqual(len(self.call("/feedback/mine","usuario")[1]["items"]),1)
        self.assertEqual(self.call("/feedback/mine","admin-a")[1]["items"],[])
        self.assertEqual(self.call("/feedback","usuario")[0],403)

    def test_supervisor_view_and_safe_unscheduling(self):
        user_id=self.user_ids["usuario"]
        profile=f"/admin/users/{user_id}/role"
        team,other=self.app.PRIMARY_TEAMS[:2]
        self.assertEqual(self.call(profile,"admin-a",{"role":"supervisor","team_codes":[team]})[0],200)
        for path in ("/services","/services/schema","/elisandro/changes","/service-prices"):
            status,_=self.call(path,"usuario")
            # Some operational queries require additional parameters.
            self.assertNotIn(status,(401,403))
        self.assertEqual(self.call("/admin/users","usuario")[0],403)
        self.preview("safe",orders=("501","502"))
        self.assertEqual(self.commit("safe")[0],200)
        with closing(self.app.connect()) as db,db:
            ids=[]
            for order,team_code in (("501",team),("502",other)):
                ids.append(db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?)",(order,team_code,"2026-12-22","2026-12-20","2026-12-20")).lastrowid)
            revision=db.execute("SELECT revision FROM program_services WHERE id=?",(ids[0],)).fetchone()[0]
        self.assertEqual(self.call("/program-services/unschedule","usuario",{"id":ids[0],"revision":revision})[0],200)
        request=Request(self.base_url+f"/program-services/{ids[1]}",headers={"Cookie":"sp_session="+self.tokens["usuario"]},method="DELETE")
        with self.assertRaises(HTTPError) as error:
            urlopen(request,timeout=5)
        self.assertEqual(error.exception.code,403)
        with closing(self.app.connect()) as db:
            row=db.execute("SELECT team_code,scheduled_date FROM program_services WHERE id=?",(ids[0],)).fetchone()
            self.assertEqual(tuple(row),("",""))
            self.assertEqual(db.execute("SELECT COUNT(*) FROM services WHERE execution_order='501'").fetchone()[0],1)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM schedule_history WHERE program_service_id=? AND change_type='Desprogramação'",(ids[0],)).fetchone()[0],1)

    def test_launch_review_and_safe_bulk_recovery(self):
        team=self.app.PRIMARY_TEAMS[0]
        review='/admin/launch-review?start=2027-01-04'
        undo='/admin/recover-operation'
        self.assertEqual(self.call(review,'usuario')[0],403)
        self.assertEqual(self.call(undo,'usuario',{'id':'x'})[0],403)
        self.assertEqual(self.call('/admin/launch-review?start=wrong','admin-a')[0],400)
        with closing(self.app.connect()) as db,db:
            for order in ('A','B'):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,authorization,created_at,updated_at) VALUES(?,?,'2027-01-04','SI-0','x','x')",(order,team))
            db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES('A',?,'2026-12-12','Executado','x','x')",(team,))
        def edit(si):
            with closing(self.app.connect()) as db:
                targets=[dict(r) for r in db.execute("SELECT id,revision FROM program_services WHERE scheduled_date='2027-01-04'")]
            self.assertEqual(self.call('/program-services/bulk-edit','admin-a',{'items':targets,'authorization':si})[0],200)
            status,data=self.call(review,'admin-a')
            self.assertEqual(status,200)
            self.assertEqual(data['coverage'][0]['total'],2)
            self.assertEqual(data['rows'][0]['order'],'A')
            return {'id':data['recovery'][0]['id']}
        key=edit('SI-1')
        self.assertEqual(self.call(undo,'admin-b',key)[0],200)
        self.assertEqual(self.call(undo,'admin-b',key)[0],409)
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM program_services WHERE authorization='SI-0'").fetchone()[0],2)
        key=edit('SI-2')
        with closing(self.app.connect()) as db,db:
            db.execute("UPDATE program_services SET authorization='SI-3' WHERE execution_order='B'")
        self.assertEqual(self.call(undo,'admin-a',key)[0],409)
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT authorization FROM program_services WHERE execution_order='A' AND scheduled_date='2027-01-04'").fetchone()[0],'SI-2')

    def test_launch_trash(self):
        team=self.app.PRIMARY_TEAMS[0]
        with closing(self.app.connect()) as db,db:
            db.execute("INSERT INTO extra_demands(team_code,occurrence,created_by,created_at,updated_at) VALUES(?,'aviso','teste','x','x')",(team,))
            db.execute("INSERT INTO unavailabilities(group_id,team_code,type,start_date,end_date,created_at,created_by,description) VALUES('aa',?,'Folga','2027-01-04','2027-01-04','x','x','folga')",(team,))
        for path in ('/extra-demands/1','/unavailabilities/aa'):
            self.assertEqual(self.call(path,'admin-a',method='DELETE')[0],200)
            item=self.call('/admin/launch-review?start=2027-01-04','admin-a')[1]['recovery'][0]
            self.assertEqual(self.call('/admin/recover-operation','admin-a',{'id':item['id']})[0],200)
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute('SELECT occurrence FROM extra_demands').fetchone()[0],'aviso')
            self.assertEqual(db.execute('SELECT group_id FROM unavailabilities').fetchone()[0],'aa')

    def test_revert_edit_respects_revision(self):
        team=self.app.PRIMARY_TEAMS[0]
        with closing(self.app.connect()) as db,db:
            sid=db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,authorization,created_at,updated_at) VALUES('TEST01',?,'2027-01-04','SI-0','x','x')",(team,)).lastrowid
        def current():
            with closing(self.app.connect()) as db:
                return db.execute("SELECT revision,authorization FROM program_services WHERE id=?",(sid,)).fetchone()
        def edit(actor,si):
            return self.call("/program-services/bulk-edit", actor, {"items":[{"id":sid,"revision":current()[0]}],"authorization":si})[1]["undo"]
        restore=edit("admin-a","SI-1")
        self.assertEqual(self.call("/program-services/bulk-edit","admin-a",restore)[0],200)
        self.assertEqual(current()[1],"SI-0")
        restore=edit("admin-a","SI-2")
        edit("admin-b","SI-3")
        self.assertEqual(self.call("/program-services/bulk-edit","admin-a",restore)[0],409)
        self.assertEqual(current()[1],"SI-3")
        events=self.call("/services/timeline?os=TEST01","admin-a")[1]["items"]
        self.assertTrue(any(e["event_id"].startswith("batch-") for e in events))

    def test_quick_edit_and_bulk_removal(self):
        team,other,third=self.app.PRIMARY_TEAMS[:3]
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role","admin-a",{"role":"planner","team_codes":[team,other],"write_modules":["planning"]})[0],200)
        monday=datetime.now().date()+timedelta(days=7-datetime.now().weekday())
        day,after=monday.isoformat(),(monday+timedelta(days=1)).isoformat()
        with closing(self.app.connect()) as db,db:
            ids=[db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,authorization,created_at,updated_at) VALUES(?,?,?,?,?,?)",(order,code,date,"SI-0","2026-12-20","2026-12-20")).lastrowid
                 for order,code,date in (("801",team,day),("802",team,after),("803",third,day),("804",team,day))]
            db.execute("INSERT INTO service_return_history(execution_order,status,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES('804','Executado','x','2026-12-20',?,?,?)",(team,day,ids[3]))
        def items(*wanted):
            with closing(self.app.connect()) as db:
                return [{"id":i,"revision":db.execute("SELECT revision FROM program_services WHERE id=?",(i,)).fetchone()[0]} for i in wanted]
        def state(i):
            with closing(self.app.connect()) as db: return tuple(db.execute("SELECT team_code,scheduled_date,authorization FROM program_services WHERE id=?",(i,)).fetchone())
        edit=lambda user,data: self.call("/program-services/bulk-edit",user,data)
        stale=items(ids[0])
        self.assertEqual(edit("usuario",{"items":items(*ids[:2]),"team_code":other,"authorization":"SI-9"})[1].get("updated"),2)
        self.assertEqual([state(i) for i in ids[:2]],[(other,day,"SI-9"),(other,after,"SI-9")])
        self.assertEqual(edit("usuario",{"items":stale,"scheduled_date":after})[1]["code"],"program_version_conflict")
        self.assertEqual(edit("usuario",{"items":items(ids[0]),"team_code":third})[0],403)
        self.assertEqual(edit("usuario",{"items":items(ids[2]),"authorization":"x"})[0],403)
        for bad in ({},{"scheduled_date":""},{"scheduled_date":"0206-12-19"},{"team_code":""},{"team_code":"NADA"},{"authorization":None}):
            self.assertEqual(edit("admin-a",{"items":items(ids[0]),**bad})[0],400,bad)
        self.assertEqual(edit("admin-a",{"items":items(ids[0],ids[3]),"scheduled_date":after})[0],409)
        self.assertEqual(state(ids[0]),(other,day,"SI-9"))
        self.assertEqual(edit("admin-a",{"items":items(ids[3]),"authorization":"SI-4"})[0],200)
        self.assertEqual(edit("admin-a",{"items":items(ids[0]),"authorization":""})[0],200)
        self.assertEqual(state(ids[0]),(other,day,""))
        # Duas datas com aviso: uma única confirmação precisa bastar.
        with closing(self.app.connect()) as db,db: db.execute("INSERT INTO unavailabilities(group_id,start_date,end_date,team_code,type,description,observation,created_by,created_at) VALUES('a1',?,?,?,'Folga','Turno Inteiro','','x','2026-12-20')",(day,after,team))
        move={"items":items(*ids[:2]),"team_code":team}
        status,warning=edit("admin-a",move)
        self.assertEqual((status,len(warning["conflicts"])),(409,2))
        self.assertEqual(edit("admin-a",{**move,"unavailability_ack":warning["acknowledgment"]})[0],200)
        remove=lambda user,*wanted: self.call("/program-services/unschedule",user,{"items":items(*wanted)})
        self.assertEqual(remove("usuario",ids[0],ids[2])[0],403)
        self.assertEqual(remove("admin-a",ids[0],ids[3])[0],409)
        self.assertEqual(state(ids[0])[:2],(team,day))
        self.assertEqual(remove("usuario",*ids[:2])[1].get("updated"),2)
        self.assertEqual([state(i)[:2] for i in ids[:2]],[("","")]*2)
        self.assertEqual(remove("admin-a",*ids[:2])[0],409)
        operations=[batch["operation"] for batch in self.call("/bulk-change-audit","admin-a")[1]["batches"]]
        self.assertIn("Edição de serviços",operations); self.assertIn("Remoção da programação",operations)

    def test_shutdown_teams_calendar_and_daily_notice(self):
        first,second,third,fourth=self.app.PRIMARY_TEAMS[:4]
        profile=f"/admin/users/{self.user_ids['usuario']}/role"
        self.assertEqual(self.call(profile,"admin-a",{"role":"planner","team_codes":[third],"write_modules":["planning"]})[0],200)
        today=datetime.now().date().isoformat(); later=(datetime.now()+timedelta(days=30)).date().isoformat()
        self.preview("outage",orders=("901","902","903","904")); self.assertEqual(self.commit("outage")[0],200)
        def post(path,data,method=None):
            status,result=self.call(path,"admin-a",data)
            if result.get("code")=="schedule_unavailability": return self.call(path,"admin-a",{**data,"unavailability_ack":result["acknowledgment"]})
            return status,result
        notice=lambda user="usuario": self.call("/shutdowns/today",user)[1]["items"]
        self.assertEqual(notice(),[])
        base={"execution_order":"901","team_code":first,"scheduled_date":today,"shutdown_mode":"with_shutdown"}
        self.assertEqual(self.call("/program-services","admin-a",{**base,"support_teams":[first]})[0],400)
        self.assertEqual(self.call("/program-services","admin-a",{**base,"shutdown_mode":"","support_teams":[second]})[0],400)
        status,saved=post("/program-services",{**base,"support_teams":[third]})
        self.assertEqual((status,saved["support_teams"]),(201,third))
        self.assertEqual([(item["orders"],item["teams"]) for item in notice()],[(["901"],[first,third])])
        self.assertEqual(notice("admin-a"),[])
        plan=self.call("/my-day","usuario")[1]["schedule"][0]["days"][0]
        self.assertEqual((plan["total"],plan.get("shutdown")),(0,True))
        self.assertEqual(self.call(f"/calendar?start={today}&end={today}","admin-a")[1]["shutdowns"][0]["teams"],[first,third])
        edit=lambda data:(lambda row: post("/program-services/bulk-edit",{"items":[row],**data}))(dict(zip(("id","revision"),self._row(saved["id"]))))
        before=self._row(saved["id"])[1]
        self.assertEqual(edit({"support_teams":[first,second,fourth]})[1].get("updated"),1)
        self.assertEqual(self._row(saved["id"])[1],before+1)
        self.assertEqual(notice(),[])
        # A equipe que vira principal sai da lista de participantes.
        self.assertEqual(edit({"team_code":second})[1].get("updated"),1)
        with closing(self.app.connect()) as db: self.assertEqual(tuple(db.execute("SELECT team_code,support_teams FROM program_services WHERE id=?",(saved["id"],)).fetchone()),(second,fourth))
        self.assertEqual(edit({"shutdown_mode":"without_shutdown"})[1].get("updated"),1)
        self.assertEqual(self.call(f"/calendar?start={today}&end={today}","admin-a")[1]["shutdowns"],[])
        # Como vem da planilha: mesma ordem ou mesma SI em equipes diferentes é um desligamento só.
        with closing(self.app.connect()) as db,db:
            for order,team,si,note in (("902",first,"DESLIGAMENTO SI 93522 SOBRE AVISO SI 1",""),("902",second,"",""),("903",third,"desligamento  SI 93522 sobre aviso SI 1",""),("904",fourth,"","Desligamento atrasou")):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,authorization,observation,created_at,updated_at) VALUES(?,?,?,?,?,'2026-12-20','2026-12-20')",(order,team,later,si,note))
            planned=self.app.shutdown_groups(db,later,later,True); seen=self.app.shutdown_groups(db,later,later)
        self.assertEqual([(g["orders"],g["teams"]) for g in planned],[(["902","903"],[first,second,third])])
        self.assertEqual(len(seen),2)

    def _row(self,sid):
        with closing(self.app.connect()) as db: return tuple(db.execute("SELECT id,revision FROM program_services WHERE id=?",(sid,)).fetchone())

    def test_unscheduled_map_and_team_overview(self):
        team,other=self.app.PRIMARY_TEAMS[:2]; today=datetime.now().date().isoformat()
        orders=tuple(str(n) for n in range(951,959))
        self.preview("areas",orders=orders)
        for number,item in enumerate(self.app._google_previews["areas"]["items"]):
            item["data"].update({"CONJUNTO":"pinhal " if number%2 else "TRAMANDAI","EQUIPE PEP":"LV","LATITUDE DEFEITO":"" if number==0 else "-29,9","LONGITUDE DEFEITO":"-50,1"})
        self.assertEqual(self.commit("areas")[0],200)
        with closing(self.app.connect()) as db,db:
            for order,code,date,status in (("952",team,"2026-12-01","Reprogramar"),("953",team,"2026-12-01","Não executado"),("954",team,"2026-12-01","Executado"),("955",team,today,""),("956","","",""),("957",team,"2026-12-01","Reprogramar"),("957",team,today,"")):
                sid=db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,?,'2026-12-01','2026-12-01')",(order,code,date,status)).lastrowid
                if status: db.execute("INSERT INTO service_return_history(execution_order,status,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,'x','2026-12-02',?,?,?)",(order,status,code,date,sid))
        data=self.call("/map/unscheduled","admin-a")[1]
        found={p[0]:(data["areas"][p[1]],p[3],p[4] is not None) for p in data["points"]}
        self.assertEqual(found,{"951":("TRAMANDAI",0,False),"952":("PINHAL",1,True),"953":("TRAMANDAI",2,True),"956":("PINHAL",0,True),"958":("PINHAL",0,True)})
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role","admin-a",{"role":"planner","team_codes":[team],"write_modules":["planning"]})[0],200)
        self.assertEqual({p[9] for p in self.call("/map/unscheduled","usuario")[1]["points"]},{None})
        mine=self.call("/my-day","usuario")[1]
        self.assertEqual([(row["team"],row["today"],row["returned"]) for row in mine["rows"]],[(team,2,0)])
        whole=self.call("/my-day","admin-a")[1]
        self.assertEqual((len(whole["rows"]),whole["rows"][0]["today"],whole["value"][0]["unpriced"]),(len(self.app.PRIMARY_TEAMS),2,2))

    def test_planner_split_and_handoffs(self):
        teams={team.split("-")[-1][0]:team for team in reversed(self.app.PRIMARY_TEAMS)}
        kinds={"970":"PO","971":"LV","972":"PO","973":"PV","974":"LV","975":"LM","976":"TT","977":"CAPEX","978":"PO","979":"LV"}
        self.preview("split",orders=tuple(kinds))
        for item in self.app._google_previews["split"]["items"]: item["data"]["EQUIPE PEP"]=kinds[item["execution_order"]]
        self.assertEqual(self.commit("split")[0],200)
        past,today=(datetime.now()-timedelta(days=5)).date().isoformat(),datetime.now().date().isoformat(); ids={}
        with closing(self.app.connect()) as db,db:
            def add(order,team,date,status="",reason=""):
                sid=ids[order]=db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,created_at,updated_at) VALUES(?,?,?,?,?,'2026-12-01','2026-12-01')",(order,team,date,status,reason)).lastrowid
                if status: db.execute("INSERT INTO service_return_history(execution_order,status,reason,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,?,'x','2026-12-02',?,?,?)",(order,status,reason,team,date,sid))
            add("971",teams["V"],past,"Reprogramar","Poste Podre / Poste torto"); add("972",teams["P"],past,"Não executado","SEM ACESSO"); add("973",teams["V"],past,"Reprogramar","CLIMA / TEMPO")
            add("974",teams["P"],past,"Reprogramar","Fio 6"); add("974",teams["V"],today); add("975",teams["O"],past,"Não executado","SEM ACESSO"); add("976","",""); add("977","",""); add("970","","")
            add("978",teams["T"],today); add("979",teams["V"],past,"Não executado","CABO 4 SEM ALMA / MUITA EMENDA")
        def role(user,letters): self.assertEqual(self.call(f"/admin/users/{self.user_ids[user]}/role","admin-a",{"role":"planner","team_codes":[x for x in self.app.PRIMARY_TEAMS if x.split("-")[-1][0] in letters],"write_modules":["planning"]})[0],200)
        role("usuario","VP"); role("admin-b","OT"); live,dead="usuario","admin-b"
        mine=lambda user,scope="mine": sorted({x["execution_order"] for x in self.call("/program-services/page?filters="+quote(json.dumps({"planner":scope})),user)[1]["services"]})
        # PO: dos dois até ser programada; depois, da equipe que recebeu.
        self.assertEqual(mine(live),["970","973","974","977"])
        self.assertEqual(mine(dead),["970","971","972","975","976","977","978","979"])
        self.assertEqual((mine("admin-a","OT"),len(mine("admin-a",""))),(mine(dead),10))
        queue=lambda user: sorted(x["execution_order"] for x in self.call("/program-services?summary=1&pending=1&scope=mine",user)[1]["services"])
        self.assertEqual((queue(live),queue(dead)),(["970","977"],["970","976","977"]))
        for user in (live,dead,"admin-a"):
            self.assertEqual(self.call("/program-services?pending=1&scope=mine&count=1",user)[1],{"total":len(queue(user))})
        page=self.call("/planner-handoffs",dead)[1]
        self.assertEqual({x["order"]:x["pole"] for x in page["waiting"]},{"971":True,"972":False,"979":False})
        self.assertEqual(self.call("/planner-handoffs?count=1",dead)[1],{"waiting":3,"returned":0})
        self.assertEqual((self.call("/my-day",dead)[1]["received"],self.call("/my-day",live)[1]["given_back"]),(3,0))
        back=lambda user,order: self.call("/planner-handoffs/return",user,{"execution_order":order,"note":"Poste trocado"})[0]
        self.assertEqual((back(live,"971"),back(dead,"972")),(400,400))
        # A equipe de linha morta troca o poste; a ordem volta aberta, e não finalizada.
        self.assertEqual(self.call("/program-services",dead,{"execution_order":"971","team_code":teams["O"],"scheduled_date":today})[0],201)
        self.assertEqual(self.call("/program-services",live,{"execution_order":"971","team_code":teams["V"],"scheduled_date":today})[0],409)
        self.assertEqual((back(dead,"971"),back(dead,"971")),(200,400))
        self.assertIn("971",mine(live)); self.assertEqual(self.call("/my-day",live)[1]["given_back"],1)
        returned=self.call("/planner-handoffs",live)[1]["returned"]
        self.assertEqual([(x["order"],x["note"]) for x in returned],[("971","Poste trocado")])
        self.assertEqual(self.call("/planner-handoffs?count=1",live)[1],{"waiting":2,"returned":1})
        self.assertEqual(self.call("/program-services",live,{"execution_order":"971","team_code":teams["V"],"scheduled_date":today})[0],201)
        self.assertEqual(self.call("/planner-handoffs",live)[1]["returned"],[])
        owners={p[0]:p[10] for p in self.call("/map/unscheduled","admin-a")[1]["points"]}
        self.assertEqual((owners["970"],owners["972"],owners["973"],owners["977"]),(2,1,0,2))

    def test_intelligence_planning_and_agent(self):
        user_id=self.user_ids["usuario"]
        profile=f"/admin/users/{user_id}/role"
        team=self.app.PRIMARY_TEAMS[0]
        tomorrow=(datetime.now()+timedelta(days=1)).date().isoformat()
        self.preview("queue",orders=("501","502","503"))
        for item in self.app._google_previews["queue"]["items"]:
            item["data"]["EQUIPE PEP"]={"P":"PO","V":"LV","T":"TT","O":"LM"}[team.split("-")[-1][0]]
        self.assertEqual(self.commit("queue")[0],200)
        with closing(self.app.connect()) as db,db:
            for order in ("501","502","503"):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?)",(order,"","","2026-12-20","2026-12-20"))

        status,report=self.call(f"/intelligence?start={tomorrow}&end={tomorrow}","admin-a")
        self.assertEqual(status,200)
        self.assertIn("totals",report["current"])
        self.assertEqual(self.call("/intelligence?start=2026-01-01&end=2026-12-31","admin-a")[0],400)

        self.assertEqual(self.call(profile,"admin-a",{"role":"viewer","team_codes":[team]})[0],200)
        self.assertEqual(self.call(f"/planning/suggestions?date={tomorrow}&team={team}&limit=2","usuario")[0],403)
        self.assertEqual(self.call(profile,"admin-a",{"role":"planner","team_codes":[team],"write_modules":["planning"]})[0],200)
        # sem GPS não há sugestão, só a contagem
        status,preview=self.call(f"/planning/suggestions?date={tomorrow}&team={team}&limit=2","usuario")
        self.assertEqual((status,preview["counts"]["no_gps"],preview["groups"][0]["items"]),(200,3,[]))

        self.assertEqual(self.call("/admin/agent","usuario")[0],403)
        self.assertEqual(self.call("/admin/agent/run","usuario",{})[0],403)
        self.assertEqual(self.call("/admin/agent","admin-a")[1]["pending"],False)
        self.assertEqual(self.call("/admin/agent/run","admin-a",{})[0],202)
        self.assertTrue(self.call("/admin/agent","admin-a")[1]["pending"])

    def test_planning_suggests_nearby_orders_from_the_base(self):
        team,other="RS-OSO-V002M","RS-OSO-T001M"; when=(datetime.now()+timedelta(days=2)).date().isoformat(); past="2026-12-01"
        self.call(f"/admin/users/{self.user_ids['usuario']}/role","admin-a",{"role":"planner","team_codes":[team],"write_modules":["planning"]})
        # rua A: 5 ordens a cada 100 m; longe dali, uma urgente sozinha
        base={"701":(-29.9000,-50.1),"702":(-29.9010,-50.1),"703":(-29.9020,-50.1),"704":(-29.9030,-50.1),"705":(-29.9040,-50.1),"706":(-29.5,-50.1),
              "707":None,"708":None,"709":(-29.9005,-50.1),"710":(-29.9006,-50.1),"711":(-29.9007,-50.1),"712":(-29.9008,-50.1),"713":(-29.9009,-50.1)}
        self.preview("plan",orders=tuple(base))
        for item in self.app._google_previews["plan"]["items"]:
            order=item["execution_order"]; point=base[order]
            item["data"].update({"EQUIPE PEP":"TT" if order=="709" else "LV","PRIO DEF":"A" if order=="706" else "P2","DESCRIÇÃO DA AÇÃO P/ DEF":{"701":"Substituir pára-raio","702":"Substituir Para-Raio","706":"Substituir pára-raio"}.get(order,"Substituir poste"),"CONJUNTO":"TORRES 1" if order=="706" else "OSORIO 1","GEO ANTIGO":"333333" if order in ("701","707") else order+"000",
                "LATITUDE DEFEITO":str(point[0]).replace(".",",") if point else "","LONGITUDE DEFEITO":str(point[1]).replace(".",",") if point else ""})
        self.assertEqual(self.commit("plan")[0],200)
        with closing(self.app.connect()) as db,db:
            db.execute("PRAGMA foreign_keys=OFF")
            for order,status,reason,date_,code in (("710","Executado","",past,team),("711","Não executado","Cesto duplo",past,team),("712","Reprogramar","Clima / Tempo",past,team),("713","","",when,other)):
                row=db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,created_at,updated_at) VALUES(?,?,?,?,?,?,?)",(order,code,date_,status,reason,past,past)).lastrowid
                if status: db.execute("INSERT INTO service_return_history(execution_order,program_service_id,team_code,scheduled_date,status,reason,observation,changed_by,changed_at) VALUES(?,?,?,?,?,?,'','x',?)",(order,row,code,date_,status,reason,past))
            # 703 já esperava na fila, sem data
            queued=db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES('703','','',?,?)",(past,past)).lastrowid
        ask=lambda extra="",user="usuario",code=team: self.call(f"/planning/suggestions?date={when}&team={code}&{extra}",user)
        orders=lambda reply:[item["order"] for item in reply[1]["groups"][0]["items"]]
        reply=ask("limit=7"); self.assertEqual(reply[0],200)
        # com espaço no dia, segue para outra localidade, sem distância máxima; a mais distante vem marcada
        self.assertEqual({item["order"] for item in ask("limit=20")[1]["groups"][0]["items"] if item.get("far")},{"706"})
        self.assertEqual(set(orders(ask("limit=20")))-set(orders(reply)),{"706"})
        # fica na rua com mais serviço; 707 usa o GPS do mesmo poste; executada, já programada, impedida, sem GPS e de outro tipo ficam fora
        self.assertEqual(set(orders(reply)),{"701","702","703","704","705","707","712"})
        group=reply[1]["groups"][0]
        self.assertTrue(next(item for item in group["items"] if item["order"]=="707")["recovered"])
        self.assertEqual({item["order"]:item["geo"] for item in group["items"] if item["order"] in ("701","702")},{"701":"333333","702":"702000"})
        label=self.app.pole_label
        self.assertEqual([label({"GEO NOVO":" 55 ","GEO ANTIGO":"44"}),label({"GEO NOVO":"55","GEO ANTIGO":""}),label({"GEO ANTIGO":"DEL_44"}),label({})],["55 (antigo 44)","55","DEL_44",""])
        self.assertLess(group["km"],.6); self.assertNotIn("cents",group["items"][0])
        self.assertEqual({key:reply[1]["counts"][key] for key in ("no_gps","blocked","no_team","ready")},{"no_gps":1,"blocked":1,"no_team":1,"ready":8})
        self.assertEqual([(item["order"],item["geo"]) for item in reply[1]["no_gps"]],[("708","708000")])
        # posição do KML: só GEO numérico, no mesmo alimentador; DEL_, REV_ e VET_ têm outra numeração
        with closing(self.app.connect()) as db,db:
            db.execute("INSERT INTO pole_positions VALUES('708000',-29.9002,-50.1,'PIN-7')")
            source=lambda geo,al="PIN-7",new="": {"GEO ANTIGO":geo,"GEO NOVO":new,"AL":al}
            found=self.app.kml_points(db,{"a":source("708000"),"b":source("0708000.1","PIN07"),"c":source("DEL_708000"),"d":source("REV_708000"),"e":source("VET_708000"),"f":source("708000","TOR-6"),"g":source("DEL_1",new="708000"),"h":source("")})
            self.assertEqual(found,dict.fromkeys("abg",(-29.9002,-50.1)))
            feeder=json.loads(db.execute("SELECT source_payload FROM services WHERE execution_order='708' ORDER BY id DESC").fetchone()[0]).get("AL")
            db.execute("UPDATE pole_positions SET feeders=?",(self.app.feeder_key(feeder),))
        located=ask("limit=20")[1]
        self.assertEqual((located["no_gps"],next(item["geo"] for item in located["groups"][0]["items"] if item["order"]=="708")),([],"708000 · KML"))
        self.assertEqual({row[0]:(row[4],row[11]) for row in self.call("/map/unscheduled","admin-a")[1]["points"]}["708"],(-29.9002,"708000 · KML"))
        with closing(self.app.connect()) as db,db: db.execute("DELETE FROM pole_positions")
        near=lambda extra,who="admin-a",code=other,day=when: self.call(f"/map/nearby?team={code}&date={day}&radius={extra}",who)
        status,found=near("1"); self.assertEqual((status,found["stops"],[item["order"] for item in found["items"]]),(200,1,["709"]))
        self.assertTrue(30<found["items"][0]["meters"]<60); self.assertEqual(near("0.02")[1]["items"],[])
        self.assertEqual((near("50")[0],near("1",day=past)[0],near("1","usuario")[0],near("1","usuario",team)[1]["stops"]),(400,400,403,0))
        self.assertIn("711",orders(ask("limit=20&blocked=1")))
        self.assertEqual((orders(ask("limit=1&start=-29.501,-50.1")),len(orders(ask("limit=5&start=-29.501,-50.1")))),(["706"],5))
        self.assertEqual(orders(ask("limit=5&area=TORRES%201")),["706"])
        self.assertEqual(orders(ask("limit=5&avoid=-29.902,-50.1")),["706"])
        self.assertNotIn("701",orders(ask("limit=20&taken=701,702")))
        # o filtro de defeito junta as escritas diferentes do mesmo nome
        self.assertEqual({item["key"]:item["total"] for item in reply[1]["defects"]}["SUBSTITUIR PARA-RAIO"],3)
        self.assertEqual(set(orders(ask("limit=20&area=OSORIO%201&defect=SUBSTITUIR%20PARA-RAIO"))),{"701","702"})
        self.assertEqual(orders(ask("limit=20&defect=NADA")),[])
        # o caminho sai da base: começa pela ponta mais próxima dela (norte)
        self.assertIn(orders(reply)[0],("701","707"))
        first=group["items"][0]; self.assertAlmostEqual(first["base_km"],self.app.route_distance(self.app.TEAM_BASE,(first["lat"],first["lng"])),1)
        for wrong in ("limit=101","start=abc,1","limit=x"): self.assertEqual(ask(wrong)[0],400)
        self.assertEqual(ask(code=other)[0],403)
        self.assertEqual(self.call(f"/planning/suggestions?date={past}&team={team}","usuario")[0],400)
        # sem o OSRM vale a linha reta; com ele, km, minutos e sequência vêm das ruas
        self.assertFalse(first["road"])
        self.assertEqual(self.call("/planning/route?points=-29.9,-50.1;-29.8,-50.2","usuario"),(200,{"available":False}))
        for wrong in ("","-29.9,-50.1","-29.9,x;-29.8,-50.2"): self.assertEqual(self.call(f"/planning/route?points={wrong}","usuario")[0],400)
        self.assertEqual(self.call("/planning/route?points=-29.9,-50.1;-29.8,-50.2","admin-a")[0],200)
        def road(service,points,options):
            size=len(points)
            if service=="table": return {"destinations":[{"distance":900 if point[0]==-29.904 else 5} for point in points],"distances":[[1000*index for index in range(size)]],"durations":[[60*index for index in range(size)]]}
            if service=="trip": return {"trips":[{}],"waypoints":[{"waypoint_index":0},*({"waypoint_index":size-1-index} for index in range(1,size-1)),{"waypoint_index":size-1}]}
            return {"routes":[{"distance":12345,"duration":600,"geometry":{"coordinates":[[-50.1,-29.9],[-50.2,-29.8]]}}],"waypoints":[{"distance":1},{"distance":900}]}
        with patch.object(self.app,"road_call",side_effect=road):
            streets=ask("limit=7")[1]["groups"][0]["items"]
            line=self.call("/planning/route?points=-29.9,-50.1;-29.8,-50.2","usuario")[1]
        self.assertEqual(line,{"available":True,"km":12.3,"minutes":10,"far":1,"line":[[-29.9,-50.1],[-29.8,-50.2]]})
        spots=lambda items: list(dict.fromkeys((item["lat"],item["lng"]) for item in items))
        self.assertEqual(spots(streets),spots(group["items"])[::-1])
        self.assertEqual({item["order"]:item["road"] for item in streets if item["order"] in ("701","705")},{"701":True,"705":False})
        self.app._road["base"].clear()
        # programar grava na ordem do caminho e completa o cadastro que estava na fila
        path=orders(reply)
        status,saved=self.call("/program-services/bulk","usuario",{"team_code":team,"scheduled_date":when,"items":[{"execution_order":order} for order in path]})
        if status==409: status,saved=self.call("/program-services/bulk","usuario",{"team_code":team,"scheduled_date":when,"items":[{"execution_order":order} for order in path],"unavailability_ack":saved["acknowledgment"]})
        self.assertEqual((status,saved["created"]),(201,7))
        with closing(self.app.connect()) as db:
            self.assertEqual([row[0] for row in db.execute("SELECT execution_order FROM program_services WHERE team_code=? AND scheduled_date=? ORDER BY sequence_no",(team,when))],path)
            self.assertEqual([row[0] for row in db.execute("SELECT id FROM program_services WHERE execution_order='703'")],[queued])
        after=ask("limit=10")[1]["groups"][0]
        self.assertEqual((after["load"],len(after["planned"]),[(item["order"],item["far"]) for item in after["items"]]),(7,7,[("706",True)]))
        # de folga: diz o período, o motivo e o primeiro dia livre, contando folgas emendadas
        plus=lambda days:(datetime.fromisoformat(when)+timedelta(days=days)).date().isoformat()
        with closing(self.app.connect()) as db,db:
            for start,end,kind in ((plus(-1),when,"Folga"),(plus(1),plus(2),"Folga"),(plus(3),plus(3),"Sobreaviso")):
                db.execute("INSERT INTO unavailabilities(group_id,start_date,end_date,team_code,type,description,observation,created_by,created_at) VALUES('f',?,?,?,?,'','Folga DSR','x',?)",(start,end,team,kind,past))
        rest=ask("limit=20")[1]["groups"][0]
        self.assertEqual((rest["off"],rest["items"],rest["away"]),("Folga",[],{"type":"Folga","start":plus(-1),"end":when,"note":"Folga DSR","back":plus(3)}))
        with closing(self.app.connect()) as db,db: db.execute("DELETE FROM unavailabilities WHERE group_id='f'")
        # outra região também vale para quem já tem serviço no dia
        self.assertEqual(ask("limit=10&avoid=-29.5,-50.1")[1]["groups"][0]["items"],[])
        self.assertIn("333333",{row[3] for row in after["planned"]})

        with closing(self.app.connect()) as db:
            key=db.execute("SELECT id FROM operation_recovery WHERE action LIKE 'Lançamento em massa%'").fetchone()[0]
        self.assertEqual(self.call('/admin/recover-operation','admin-a',{'id':key})[0],200)
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT count(*) FROM program_services WHERE team_code=? AND scheduled_date=?",(team,when)).fetchone()[0],0)
            self.assertEqual(db.execute("SELECT id FROM program_services WHERE execution_order='703'").fetchone()[0],queued)
            self.assertEqual(db.execute("SELECT count(*) FROM program_services WHERE scheduled_date='' AND execution_order IN (SELECT value FROM json_each(?))",(json.dumps(path),)).fetchone()[0],7)

    def test_same_indexing_replaces_provisional_order(self):
        H=["ORDEM DE EXECUÇÃO","INDEXAÇÃO","BARRAMENTO"]; row=lambda o,x,b="1":dict(zip(H,(o,x,b)))
        def send(rows,approve=()):
            items=self.call("/base/bulk-preview","admin-a",{"headers":H,"rows":rows})[1]["items"]
            chosen=[i["data"] for i in items if i["kind"]=="new" or i["execution_order"] in approve]
            return items,self.call("/base/bulk-save","admin-a",{"items":chosen,"approved_updates":list(approve)})[1] if chosen else None
        send([row("SEM ORDEM 1","INDEX0001"),row("SEM ORDEM 2","INDEX0002"),row("9002","INDEX0003"),row("SEM ORDEM 4","INDEX0004")])
        with closing(self.app.connect()) as db, db:
            db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES('SEM ORDEM 1','T','2026-12-29','x','x')")
        items,_=send([row("9001","INDEX0001")])
        self.assertEqual((items[0]["kind"],items[0]["differences"]["ORDEM DE EXECUÇÃO"]["old"]),("update","SEM ORDEM 1"))
        _,saved=send([row("9001","INDEX0001","7")],["9001"]); self.assertEqual((saved["inserted"],saved["updated"]),(0,1))
        with closing(self.app.connect()) as db:
            self.assertEqual([tuple(r) for r in db.execute("SELECT execution_order,busbar FROM services WHERE indexing='INDEX0001'")],[("9001","7")])
            self.assertEqual(db.execute("SELECT execution_order FROM program_services").fetchone()[0],"9001")
        # A provisória antiga colada de novo não volta; a mesma indexação com outro número só avisa.
        self.assertEqual(send([row("SEM ORDEM 1","INDEX0001")])[0][0]["kind"],"same")
        items=self.call("/base/bulk-preview","admin-a",{"headers":H,"rows":[row("9009","INDEX0003")]})[1]["items"]
        self.assertEqual(items[0]["kind"],"new"); self.assertIn("9002",items[0]["issue"])
        # Número definitivo que já existe: a provisória que sobrou sai da lista.
        with closing(self.app.connect()) as db, db:
            db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,indexing,imported_at) SELECT batch_id,9,replace(source_payload,'SEM ORDEM 2','9022'),'9022',indexing,'x' FROM services WHERE execution_order='SEM ORDEM 2'")
        items,saved=send([row("9022","INDEX0002")],["9022"]); self.assertIn("Linha provisória",items[0]["differences"]); self.assertEqual(saved["updated"],1)
        with closing(self.app.connect()) as db:
            self.assertEqual([r[0] for r in db.execute("SELECT execution_order FROM service_base_exclusions")],["SEM ORDEM 2"])
            google=self.app.build_google_preview(db,[row("9004","INDEX0004"),row("SEM ORDEM 1","INDEX0001")])
            self.assertEqual([(i["kind"],i["replaces"]) for i in google[0]],[("update","SEM ORDEM 4")])
        self.app._google_previews["g"]={"user_id":self.user_ids["admin-a"],"created_at":datetime.now(timezone.utc).isoformat(),"sheet_title":"Base","headers":H,"items":google[0],"counts":google[1],"spreadsheet_id":"x","gid":"0"}
        status,_=self.call("/google-sheets/commit","admin-a",{"preview_id":"g","approved_updates":["9004"]}); self.assertEqual(status,200)
        with closing(self.app.connect()) as db: self.assertEqual([r[0] for r in db.execute("SELECT execution_order FROM services WHERE indexing='INDEX0004'")],["9004"])

    def test_network_from_kml(self):
        import importlib.util,sqlite3,tempfile,zipfile
        path=Path(__file__).resolve().parents[2]/"ferramentas"/"importar_kml.py"
        spec=importlib.util.spec_from_file_location("importar_kml",path); tool=importlib.util.module_from_spec(spec); spec.loader.exec_module(tool)
        mark=lambda name,kind,*points: f"<Placemark><name>{name}</name><{kind}><coordinates>{' '.join(f'{lng},{lat},0' for lat,lng in points)}</coordinates></{kind}></Placemark>"
        folder=lambda name,*items: f"<Folder><name>{name}</name>{''.join(items)}</Folder>"
        a,b,c,d=(-29.9,-50.1),(-29.901,-50.1),(-29.902,-50.1),(-29.901,-50.101)
        pin=folder("REDE TRIFASICA",folder("4#A",mark("4#A","LineString",a,b),mark("4#A","LineString",c,b)))+folder("REDE MONOFASICA",folder("4#S",mark("4#S","LineString",b,d)))+folder("TRANSFORMADOR",mark("123456789 - 45","Point",c))+folder("RELIGADOR",mark("PIN-7","Point",d))+folder("POSTES",mark("111111","Point",a),mark("222222","Point",b),mark("PIN-1","Point",b))
        with tempfile.TemporaryDirectory() as folder_name:
            archive=Path(folder_name)/"rede.zip"
            with zipfile.ZipFile(archive,"w") as pack:
                pack.writestr("x/PIN-7.kml",f"<kml><Document>{pin}</Document></kml>")
                pack.writestr("x/PIN-.kml",f"<kml><Document>{folder('REDE TRIFASICA',folder('TUBO#C',mark('TUBO#C','LineString',a,b)))}{folder('POSTES',mark('222222','Point',(-29.95,-50.1)))}</Document></kml>")
            poles,repeated,feeders,ignored=tool.ler(archive)
        self.assertEqual((poles,repeated,ignored),([("111111",-29.9,-50.1,"PIN-7")],1,{}))
        with closing(self.app.connect()) as db,db: db.executemany("INSERT INTO network_feeders VALUES(?,?,?)",feeders)
        listed=self.call("/map/network","usuario")[1]["feeders"]
        self.assertIn(tuple(listed[1]["label"]),[a,b,c]); self.assertNotIn("label",listed[0]); self.assertEqual(tuple(listed[1]["exit"]),d)  # a saída é o religador com o nome do alimentador
        self.assertEqual([row["name"] for row in listed],["PIN-","PIN-7"]); self.assertEqual((listed[1]["km"],listed[1]["equipment"]),({"tri":.2,"mono":.1},{"trafo":1,"religador":1}))
        network=self.call("/map/network?feeder=PIN-7","usuario")[1]["network"]["PIN-7"]
        line=network["lines"]["tri"]; self.assertEqual((len(line),line[0][0],sorted(map(tuple,line[0][1]))),(1,"4#A",sorted([a,b,c])))
        self.assertEqual(network["equipment"],{"trafo":[["123456789 - 45",*c]],"religador":[["PIN-7",*d]]})
        self.assertEqual(self.call("/map/network?"+"&".join("feeder=X" for _ in range(21)),"usuario")[0],400)

    def test_service_type_matches_team_type(self):
        accepts=self.app.team_accepts_service
        self.assertTrue(accepts("RS-OSO-T001M","TT"))
        self.assertFalse(accepts("RS-OSO-V002M","TT"))
        self.assertFalse(accepts("RS-OSO-P001M","TT"))
        self.assertTrue(accepts("RS-OSO-V003M","LV") and accepts("RS-OSO-P005M","PV"))
        self.assertFalse(accepts("RS-OSO-T002M","LV"))
        self.assertTrue(accepts("RS-OSO-O001M","LM"))
        self.assertFalse(accepts("RS-OSO-P002M","LM"))
        self.assertTrue(accepts("RS-OSO-P002M","PO"))
        self.assertFalse(accepts("RS-OSO-O002M","PO"))
        self.assertFalse(accepts("RS-OSO-P002M","CAPEX"))
        self.assertFalse(accepts("RS-OSO-P002M",""))

    def test_ancillary_sync_preview_and_approval(self):
        team=self.app.PRIMARY_TEAMS[0]
        with closing(self.app.connect()) as db,db:
            self.app.set_app_setting(db,'google_sheets_spreadsheet_id','planilha-teste')
            self.app.set_app_setting(db,'google_sheets_gid','0')
        extra=["Cidade","OC-1","NDS",team,"21/12/2026","6001234567","AL","COMP","GEO","Serviço","1","SI","Motivo","Pendente","dezembro"]
        unav=["21/12/2026","21/12/2026",team,"Folga","Turno inteiro","Observação"]
        def read_sheet(sid,gid):
            if gid==self.app.ANCILLARY_SHEETS['extras']: return 'Demandas Extras',[list(self.app.ANCILLARY_HEADERS['extras']),extra],""
            return 'Indisponibilidades',[list(self.app.ANCILLARY_HEADERS['unavailability']),unav],""
        self.app.read_google_sheet_values=read_sheet
        self.assertEqual(self.call("/google-sheets/ancillary/preview","usuario",{})[0],403)
        status,preview=self.call("/google-sheets/ancillary/preview","admin-a",{})
        self.assertEqual(status,200)
        self.assertEqual(len(preview["changes"]),2)
        self.assertEqual(self.call("/google-sheets/ancillary/commit","admin-a",{"token":preview["token"]})[1]["inserted"],2)
        preview=self.call("/google-sheets/ancillary/preview","admin-a",{})[1]
        self.assertEqual(preview["identical"],2)
        extra[13]="Executado"
        preview=self.call("/google-sheets/ancillary/preview","admin-a",{})[1]
        self.assertEqual(len(preview["changes"]),1)
        self.assertEqual(self.call("/google-sheets/ancillary/commit","admin-a",{"token":preview["token"],"approved_updates":[]})[1]["updated"],0)
        preview=self.call("/google-sheets/ancillary/preview","admin-a",{})[1]
        key=preview["changes"][0]["key"]
        self.assertEqual(self.call("/google-sheets/ancillary/commit","admin-a",{"token":preview["token"],"approved_updates":[key]})[1]["updated"],1)
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT status FROM extra_demands").fetchone()[0],"Executado")
            self.assertEqual(db.execute("SELECT COUNT(*) FROM unavailabilities").fetchone()[0],1)

    def test_ancillary_sync_keeps_system_returns(self):
        team=self.app.PRIMARY_TEAMS[0]
        base={"locality":"Cidade","occurrence":"OC-1","nds":"","team_code":"","completion_date":"","execution_order":"SEM ORDEM","al":"AL","component_no":"C1","busbar":"G1","anomaly_description":"Serviço","defect_qty":"1","si":"SI","reason_observation":"Motivo","status":"Pendente","month":"dezembro"}
        def plan(*rows):
            with closing(self.app.connect()) as db: return self.app.ancillary_plan(db,[("extras",line,row) for line,row in enumerate(rows,2)])
        with closing(self.app.connect()) as db,db:
            self.assertEqual(self.app.ancillary_apply(db,plan(base)[0],set(),"tester"),(1,0))
            db.execute("UPDATE extra_demands SET team_code=?,completion_date='2026-12-20',status='Executado',month='Dezembro'",(team,))
        changes,issues,_=plan(base)
        self.assertEqual((changes,len(issues)),([],1))
        filled={**base,"team_code":team,"completion_date":"2026-12-20"}
        self.assertEqual(plan(filled),([],[],1))
        self.assertEqual([item["action"] for item in plan(filled,base)[0]],["insert"])
        self.assertEqual(plan({**filled,"si":"SI 2"})[0][0]["data"],{"si":"SI 2"})

    def test_pending_route_and_capacity(self):
        team,other=self.app.PRIMARY_TEAMS[:2]
        date=(datetime.now()-timedelta(days=1)).date().isoformat()
        self.preview("route",orders=("601","602","603","604"))
        positions=[(-29.9,-50.1),(-29.7,-50.1),(-29.89,-50.1),(None,None)]
        for item,(lat,lng) in zip(self.app._google_previews["route"]["items"],positions):
            item["data"].update({"LATITUDE DEFEITO":lat,"LONGITUDE DEFEITO":lng})
        self.assertEqual(self.commit("route")[0],200)
        with closing(self.app.connect()) as db,db:
            for index,order in enumerate(("601","602","603","604"),1):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,sequence_no,created_at,updated_at) VALUES(?,?,?,?,?,?)",(order,team,date,index,date,date))
            db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?)",("605",other,date,date,date))
        status,route=self.call(f"/calendar/route-preview?team={team}&date={date}","admin-a")
        self.assertEqual(status,200)
        self.assertEqual((route["located"],route["missing"]),(3,1))
        self.assertLess(route["after_km"],route["before_km"])
        result=self.call("/operations/pending?category=overdue&limit=10","admin-a")[1]
        self.assertEqual(result["total"],5)
        self.assertEqual(self.call("/operations/pending?category=invalid","admin-a")[0],400)
        profile=f"/admin/users/{self.user_ids['usuario']}/role"
        self.assertEqual(self.call(profile,"admin-a",{"role":"planner","team_codes":[team],"write_modules":["planning"]})[0],200)
        self.assertEqual(self.call("/operations/pending?category=overdue&limit=10","usuario")[1]["total"],4)
        self.assertEqual(self.call("/operations/pending?category=unpriced","usuario")[0],403)
        self.assertEqual(self.call(f"/calendar/route-preview?team={other}&date={date}","usuario")[0],403)
        batch={"team_code":team,"scheduled_date":date,"ids":route["ids"],"revisions":route["revisions"]}
        self.assertEqual(self.call("/calendar/reorder","usuario",batch)[0],200)
        with closing(self.app.connect()) as db,db:
            db.execute("UPDATE program_services SET observation='concurrent' WHERE id=?",(route["ids"][0],))
        self.assertEqual(self.call("/calendar/reorder","usuario",batch)[0],409)
        monday=datetime.fromisoformat(date).date()-timedelta(days=datetime.fromisoformat(date).weekday())
        sunday=monday+timedelta(days=6)
        paths=["/operations/pending?category=overdue&limit=10",f"/calendar/route-preview?team={team}&date={date}",f"/reports/weekly?start={monday.isoformat()}&end={sunday.isoformat()}","/program-services/page?limit=10&offset=0"]
        with ThreadPoolExecutor(max_workers=6) as pool:
            statuses=list(pool.map(lambda path:self.call(path,"admin-a")[0],paths*6))
        self.assertEqual(statuses,[200]*len(statuses))

    def test_activity_and_timeline_respect_team_scope(self):
        team, other = self.app.PRIMARY_TEAMS[:2]
        day = "2026-12-22"
        with closing(self.app.connect()) as db, db:
            for order, code in (("601", team), ("602", other)):
                program_id = db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?)", (order, code, day, day, day)).lastrowid
                self.app.add_history(db, program_id, code, day, "", "", "Teste", "Cadastro")
                db.execute("INSERT INTO service_return_history(execution_order,status,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,?,?,?,?,?)", (order, "Executado", "Teste", day, code, day, program_id))
        self.assertEqual(self.call("/activities")[0], 401)
        status, all_events = self.call("/activities", "admin-a")
        self.assertEqual(status, 200)
        self.assertEqual({item["execution_order"] for item in all_events["items"]}, {"601", "602"})
        profile = f"/admin/users/{self.user_ids['usuario']}/role"
        self.assertEqual(self.call(profile, "admin-a", {"role": "planner", "team_codes": [team]})[0], 200)
        status, scoped = self.call("/activities", "usuario")
        self.assertEqual(status, 200)
        self.assertEqual({item["execution_order"] for item in scoped["items"]}, {"601"})
        status, timeline = self.call("/services/timeline?os=601", "usuario")
        self.assertEqual(status, 200)
        self.assertEqual({item["category"] for item in timeline["items"]}, {"planning", "return"})
        self.assertEqual(self.call("/services/timeline?os=602", "usuario")[1]["items"], [])
        self.assertEqual(self.call("/activities?category=invalid", "usuario")[0], 400)

    def test_map_tiles_are_allowed_only_as_images(self):
        with urlopen(self.base_url + "/health", timeout=6) as response:
            policy = response.headers["Content-Security-Policy"]
        directives = {part.strip().split()[0]: part.strip().split()[1:] for part in policy.split(";") if part.strip()}
        self.assertIn("https://*.tile.openstreetmap.org", directives["img-src"])
        self.assertNotIn("https://tile.opentopomap.org", directives["img-src"])
        self.assertEqual(directives["script-src"], ["'self'"])
        self.assertEqual(directives["connect-src"], ["'self'"])

    def test_overview_executed_ups_and_month_calendar(self):
        team = self.app.PRIMARY_TEAMS[0]
        day = "2026-12-22"
        self.preview("ups", orders=("601", "602", "603"))
        self.assertEqual(self.commit("ups")[0], 200)
        with closing(self.app.connect()) as db, db:
            for order, status, ups in (("601", "Executado", "1,25"), ("602", "Executado", "2.5"), ("603", "", "9")):
                db.execute("UPDATE services SET source_payload=? WHERE execution_order=?", (json.dumps({"QTD UPS": ups}), order))
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,?,?,?)", (order, team, day, status, day, day))
        status, result = self.call("/overview?date=" + day, "admin-a")
        self.assertEqual(status, 200)
        daily = result["executed_by_team"][team][day]
        self.assertEqual((daily["count"], daily["scheduled"], daily["ups"]), (2, 3, 3.75))
        self.assertEqual(result["ups_by_team"][team][day], 12.75)
        criteria = quote(json.dumps({"scheduled_date":[day], "team_code":[team]}))
        status, page = self.call("/program-services/page?filters="+criteria, "admin-a")
        self.assertEqual(status, 200)
        self.assertEqual({p["execution_order"]:p["lookup"]["qtd_ups"] for p in page["services"]},
                         {"601":"1.25","602":"2.5","603":"9"})
        status, result = self.call("/calendar?start=2026-12-01&end=2026-12-31", "admin-a")
        self.assertEqual(status, 200)
        self.assertEqual(len(result["services"]), 3)
        status, result = self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "viewer", "team_codes": [team]})
        self.assertEqual(status, 200)
        status, result = self.call("/overview?date=" + day, "usuario")
        self.assertTrue(status == 403 or (status == 200 and "executed_by_team" not in result))

    def test_works_module_unavailable(self):
        for user in ("admin-a","usuario"):
            for path in ("/works","/works/calendar","/works/teams"):
                self.assertEqual(self.call(path,user)[0],404)
            self.assertEqual(self.call("/works/program",user,{})[0],404)
        self.assertEqual(self.call("/teams","usuario")[0],200)

    def test_finance_closing(self):
        team, other = "RS-OSO-P001M", "RS-OSO-O001M"; today = date.today(); day = (today - timedelta(days=3)).isoformat(); old = (today - timedelta(days=90)).isoformat()
        serial = lambda text: (date.fromisoformat(text) - date(1899, 12, 30)).days
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            for name, unit in (("Serviço A", "UN"), ("Serviço M", "METRO")):
                db.execute("INSERT INTO service_price_catalog(description_key,description,amount,unit,status,confidence,codes) VALUES(?,?,'100.50',?,'VALIDADO','ALTA','')", (self.app.service_price_key(name), name, unit))
            orders = {"900001": day, "900002": day, "900003": day, "900004": day, "900005": day, "900007": day}
            for row, order in enumerate(orders, 1):
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(1,?,?,?,?)", (row, json.dumps({"DESCRIÇÃO DA AÇÃO P/ DEF": "Serviço A", "qtd_def": "2"}), order, day))
            ids = {order: db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,?,?,?)", (order, team, when, "Executado", day, day)).lastrowid for order, when in orders.items()}
            ids["900006"] = db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES('900006',?,?,'Reprogramar',?,?)", (team, day, day, day)).lastrowid
        header = ["OPEX/CAPEX", "Data de Execução", "Nº Ordem/PEP", "Vínculo", "Ocorrência - SI ", "Equipe", "Serviços executados", "Mês", "Prog/Emer", "Valor PREVISTO", "Coletado", "Valor Fechado"]
        line = lambda order, value, done="", when=day, who=team: ["OPEX", serial(when), order, "", "", who, "Cobrado", "", "", value, "", done]
        rows = [header, line(900001, 40), line("900001", 10.5), line("900002", ""), line("900003", 70, 65), line("900006", 20), line("S/N", 9.01, who=f"{team}, {other}"), line("900005", 5, when=old), line("900009", 8, when="2024-01-01")]
        goals = [["EQUPE"], [""] * 10 + [3100, team]]; entries = [["EQUIPE", "DATA", "VALOR"]]
        sheet = patch.object(self.app, "measurement_values", side_effect=lambda section: (rows,) if section == "previsto" else (goals, entries))
        sheet.start(); self.addCleanup(sheet.stop)
        query = f"/finance/closing?start={day}&end={day}"
        self.assertEqual(self.call(query)[0], 401)
        self.assertEqual(self.call(query, "usuario")[0], 403)
        role = f"/admin/users/{self.user_ids['usuario']}/role"
        self.assertEqual(self.call(role, "admin-a", {"role": "planner", "team_codes": [team]})[0], 200)
        self.assertEqual(self.call(query, "usuario")[0], 403)
        self.assertEqual(self.call(role, "admin-a", {"role": "finance", "can_view_values": True})[0], 200)
        status, data = self.call(query, "usuario")
        self.assertEqual(status, 200)
        found = {row["order"]: row for row in data["open"]}
        # o previsto vale mais que o catálogo; duas linhas da mesma ordem somam
        self.assertEqual({order: (row["cents"], row["code"]) for order, row in found.items()}, {"900001": (5050, ""), "900002": (None, "blank"), "900004": (None, "missing"), "900005": (None, "other"), "900007": (None, "missing")})
        self.assertEqual((found["900001"]["lines"], found["900004"]["catalog_cents"], found["900005"]["catalog_cents"]), ([2, 3], 20100, None))
        self.assertEqual([(row["line"], row["code"], row["cents"]) for row in data["sheet"]], [(6, "notdone", 2000), (7, "noorder", 901)])
        self.assertEqual([(row["order"], row["cents"], row["sheet"]) for row in data["closed"]], [("900003", 6500, True)])
        amounts = {(row["team"], row["stage"]): row["cents"] for row in data["entries"]}
        self.assertEqual(amounts, {(team, "ready"): 5050 + 2000 + 451, (other, "ready"): 450, (team, "closed"): 7000, (team, "review"): 3 * 20100})
        self.assertEqual(data["goals"][team]["period"], round(310000 / monthrange(date.fromisoformat(day).year, date.fromisoformat(day).month)[1]))
        close = lambda user, *items: self.call("/finance/close", user, {"items": [{"kind": "program", **item} for item in items]})
        one = {"id": ids["900001"], "cents": 5050}
        self.assertEqual(close("usuario", {**one, "cents": 20100})[0], 409)
        # sem previsto só fecha com valor informado; um item inválido não grava nenhum
        self.assertEqual(close("usuario", one, {"id": ids["900004"], "cents": 20100})[0], 409)
        self.assertEqual(close("usuario", one, {"id": ids["900003"], "cents": 7000})[0], 409)
        self.assertEqual(len(self.call(query, "usuario")[1]["closed"]), 1)
        add = {"kind": "program", "id": ids["900004"], "service_id": self.app.service_price_key("Serviço M"), "quantity": "2.5", "cents": 25125}
        self.assertEqual(self.call("/finance/services", "admin-b", {**add, "cents": 1})[0], 409)
        self.assertEqual(self.call("/finance/services", "admin-b", {**add, "quantity": "0"})[0], 400)
        self.assertEqual(self.call("/finance/services", "admin-b", {**add, "service_id": "NADA"})[0], 400)
        self.assertEqual(self.call("/finance/services", "admin-b", {**add, "id": ids["900006"]})[0], 409)
        for _ in range(2): self.assertEqual(self.call("/finance/services", "usuario", add)[0], 200)
        extra = next(row for row in self.call(query, "usuario")[1]["open"] if row["order"] == "900004")["added"]
        self.assertEqual(self.call("/finance/services/remove", "usuario", {"id": extra[0]["id"]})[0], 200)
        self.assertEqual(self.call("/finance/services/remove", "usuario", {"id": extra[0]["id"]})[0], 409)
        self.assertEqual(close("usuario", one, {"id": ids["900004"], "manual": True, "cents": 3000 + 25125})[0], 200)
        self.assertEqual(close("usuario", one)[0], 409)
        self.assertEqual(close("usuario", {"id": ids["900005"], "skip": True, "cents": 0})[0], 400)
        self.assertEqual(close("usuario", {"id": ids["900005"], "skip": True, "cents": 0, "note": "Já paga antes"})[0], 200)
        self.assertEqual(close("usuario", {"id": ids["900006"], "cents": 2000})[0], 409)
        # mudar a planilha depois não altera o que foi fechado
        rows[1][9] = 999
        with closing(self.app.connect()) as db, db: db.execute("UPDATE program_services SET status='Reprogramar' WHERE id=?", (ids["900004"],))
        data = self.call(query, "usuario")[1]
        shut = {row["order"]: row for row in data["closed"]}
        self.assertEqual(({row["order"] for row in data["open"]}, shut["900001"]["cents"], shut["900004"]["cents"]), ({"900002", "900007"}, 5050, 28125))
        self.assertEqual((shut["900001"]["changed"], shut["900004"]["changed"], shut["900005"]["charged"]), (False, True, False))
        self.assertEqual(self.call("/finance/services/remove", "usuario", {"id": extra[1]["id"]})[0], 409)
        reopen = {"id": shut["900001"]["id"], "reason": "Valor errado"}
        self.assertEqual(self.call("/finance/reopen", "usuario", reopen)[0], 403)
        self.assertEqual(self.call("/finance/reopen", "admin-a", {**reopen, "reason": " "})[0], 400)
        self.assertEqual(self.call("/finance/reopen", "admin-a", reopen)[0], 200)
        self.assertEqual(self.call("/finance/reopen", "admin-a", reopen)[0], 409)
        self.assertEqual({row["order"]: row["cents"] for row in self.call(query, "usuario")[1]["open"]}["900001"], 99900 + 1050)
        self.assertEqual(self.call("/finance/closing?start=2026-01-01&end=2026-12-31", "admin-a")[0], 400)
        # planilha fora do ar: avisa e não fecha pelo catálogo
        with patch.object(self.app, "measurement_values", side_effect=ValueError("fora")):
            self.assertEqual((self.call(query, "admin-a")[0], close("admin-a", one)[0]), (502, 502))

    def test_sheet_copy_keeps_screens_open_without_google(self):
        header = ["OPEX/CAPEX", "Data de Execução", "Nº Ordem/PEP", "Vínculo", "Ocorrência - SI", "Equipe", "Serviços executados", "Mês", "Prog/Emer", "Valor PREVISTO", "Coletado", "Valor Fechado"]
        today = date.today().isoformat(); query = f"/finance/closing?start={today}&end={today}"
        reads = {1: [[header]], 2: [[["EQUPE"]], [["EQUIPE", "DATA", "VALOR"]]], 3: [[["TIPO", "SERVIÇOS", "VALORES", "UNIDADE"]]] * 3}
        down = patch.object(self.app, "read_measurement", side_effect=ValueError("fora"))
        close = {"items": [{"kind": "program", "id": 1, "cents": 100, "manual": True}]}
        with down: self.assertEqual(self.call(query, "admin-a")[0], 502)  # nunca houve leitura boa
        with patch.object(self.app, "read_measurement", side_effect=lambda ranges: reads[len(ranges)]):
            self.assertEqual(self.call(query, "admin-a")[1]["saved_at"], "")
            self.assertEqual(self.call("/measurement/budget", "admin-a")[1]["saved_at"], "")
        self.app._measurement_cache.clear()
        with down:
            status, data = self.call(query, "admin-a")
            self.assertEqual((status, data["saved_at"][:10], data["read_at"]), (200, today, data["saved_at"]))
            self.assertTrue(self.call("/measurement/production", "admin-a")[1]["saved_at"])
            self.assertTrue(self.call("/measurement/budget", "admin-a")[1]["saved_at"])
            status, data = self.call("/finance/close", "admin-a", close)
            self.assertEqual((status, "planilha voltar" in data["error"]), (503, True))
        self.app._measurement_cache.clear()
        with patch.object(self.app, "read_measurement", side_effect=lambda ranges: reads[len(ranges)]):
            self.assertEqual(self.call(query, "admin-a")[1]["saved_at"], "")
            self.assertEqual(self.call("/finance/close", "admin-a", close)[0], 409)
        rows = [{"date": today, "team": "X"}]; week = f"/emergency-calendar?start={{0}}&end={{1}}".format(*(str(date.today() - timedelta(days=date.today().weekday() - shift)) for shift in (0, 6)))
        with patch.object(self.app, "read_google_sheet_values", return_value=("Aba", [], "")), patch.object(self.app, "emergency_calendar_rows", return_value=rows):
            self.assertEqual(self.call(week, "admin-a")[1]["saved_at"], "")
        self.app._emergency_calendar_cache = None
        with patch.object(self.app, "read_google_sheet_values", side_effect=ValueError("fora")):
            status, data = self.call(week, "admin-a")
        self.assertEqual((status, data["items"], bool(data["saved_at"])), (200, rows, True))

    def test_extra_map_places_each_demand_by_the_best_source(self):
        app = self.app
        self.assertEqual(app.sheet_point("-29.623833, -49.945333"), [-29.623833, -49.945333])
        self.assertEqual([app.sheet_point(value) for value in ("", "-29.6", "10.5, 20.5")], [None] * 3)
        self.assertEqual(app.occurrence_keys("EMERGENCIAL 2026-11/ 40339"), app.occurrence_keys("2026-11/040339"))
        self.assertEqual(app.occurrence_keys("MISTEC 54090856"), set())
        with closing(app.connect()) as db, db:
            db.executemany("INSERT INTO pole_positions VALUES(?,?,?,?)", [("111111", -29.5, -49.8, "ASA-1"), ("222222", -29.7, -49.9, "ASA-1")])
            db.execute("INSERT INTO network_feeders VALUES('ASA-1',?,?)", (json.dumps({"bounds": [[-29.8, -50], [-29.4, -49.7]]}),
                json.dumps({"lines": {}, "equipment": {"trafo": [["010545044 - 75", -29.6, -49.85]]}})))
            columns = [row[1] for row in db.execute("PRAGMA table_info(extra_demands)") if row[1] != "id"]
            for occurrence, busbar, component in (("2026-11/ 40339", "", ""), ("", "111111", ""), ("", "DEL_9", "IT010545044"), ("2026-11/040339", "222222", ""), ("", "", "")):
                values = {"occurrence": occurrence, "busbar": busbar, "component_no": component, "al": "ASA-01", "status": "Pendente"}
                db.execute(f"INSERT INTO extra_demands({','.join(columns)}) VALUES({','.join('?' * len(columns))})", [values.get(name, "") for name in columns])
        records = [{"occurrence": "2026-11/040339", "gps": [-29.45, -49.75]}]
        with patch.object(app, "emergency_records", return_value=("Aba", records, "")):
            status, data = self.call("/map/extras", "usuario")
        self.assertEqual((status, [item["place"] for item in reversed(data["items"])]), (200, ["sheet", "pole", "near", "check", ""]))
        self.assertEqual([item["lat"] for item in reversed(data["items"])], [-29.45, -29.5, -29.6, -29.45, None])
        with patch.object(app, "emergency_records", side_effect=ValueError("fora")):
            status, data = self.call("/map/extras", "usuario")
        self.assertEqual((status, data["sheet"], [item["place"] for item in reversed(data["items"])]), (200, False, ["", "pole", "near", "pole", ""]))

    def test_production_reads_current_month_and_flags_wrong_dates(self):
        today = date.today(); first = today.replace(day=1); serial = (today - date(1899, 12, 30)).days
        goals = [["EQUPE"], ["RS-OSO-P001M", 0, 1, 2] + [""] * 6 + [3100, "RS-OSO-P001M"]]
        entries = [["EQUIPE", "DATA", "VALOR"], ["RS-OSO-P001M", serial, 100.5], ["RS-OSO-P001M", serial + 0.3333, 50], ["RS-OSO-P001M", serial + 400, 7], ["RS-OSO-P001M", -618483, 9], ["", serial, 1]]
        sheet = [["", "Data de Execução", "", "", "", "Equipe", "", "", "", "Valor PREVISTO", "", "Valor Fechado"]]
        self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "planner", "team_codes": ["RS-OSO-P001M"]})
        with patch.object(self.app, "measurement_values", side_effect=lambda section: (sheet,) if section == "previsto" else (goals, entries)):
            self.assertEqual(self.call("/measurement/production", "usuario")[0], 403)
            status, data = self.call("/measurement/production", "admin-a")
        self.assertEqual((status, data["start"], data["end"], data["last_date"]), (200, first.isoformat(), today.isoformat(), today.isoformat()))
        row = data["teams"][0]
        self.assertEqual((row["produced_cents"], row["entries"], row["last_date"], row["waiting"], row["waiting_cents"]), (15050, 2, today.isoformat(), 0, 0))
        self.assertEqual([(item["line"], item["cents"]) for item in data["wrong_dates"]], [(4, 700), (5, 900)])
        self.assertEqual(data["months"], [{"month": today.isoformat()[:7], "teams": {"RS-OSO-P001M": 15050}}])

    def test_chat_channels_and_commands(self):
        team = "RS-OSO-P001M"; today = date.today().isoformat()
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES('7711',?,?,'','x','x')", (team, today))
        self.assertEqual(self.call("/feedback", "usuario", {"kind": "problem", "title": "Mapa lento", "description": "Demora", "module": "Mapa"})[0], 201)
        say = lambda text, user="admin-a", **extra: self.call("/admin/chat", user, {"text": text, **extra})
        view = lambda user="admin-a": self.call("/admin/chat?after=0", user)[1]
        ticket = view()["messages"][-1]; fid = ticket["feedback_id"]
        self.assertEqual((ticket["channel"], view("admin-b")["unread"]), ("tickets", {"tickets": 1, "talk": 0}))
        self.assertEqual((say("Oi")[0], say(f"#{fid} vou olhar", channel="tickets")[0], say("x", channel="outro")[0]), (200, 200, 400))
        self.assertEqual([(m["channel"], m["feedback_id"]) for m in view()["messages"][-2:]], [("talk", None), ("tickets", fid)])
        # ler um canal não marca o outro
        last = view("admin-b")["messages"][-1]["id"]
        self.assertEqual(self.call("/admin/chat/read", "admin-b", {"last_id": last, "channel": "tickets"})[0], 200)
        self.assertEqual(view("admin-b")["unread"], {"tickets": 0, "talk": 1})
        # comandos respondem só a quem pediu e não mexem na programação
        total = len(view()["messages"])
        reply = lambda text: say(text)[1]["reply"]
        for text, expected in (("/ajuda", "/equipe"), ("/HOJE", "1 serviço"), ("/equipe p1", f"{team} em"), ("/equipe P001M 99/99", "Não entendi"), ("/equipe", "Diga a equipe"), ("/ordem 7711", "sem retorno"),
                               ("/ordem 1", "Não encontrei"), ("/pendentes", "Nenhum retorno"), ("/planilha", "Ainda não"), ("/tempo", "Sem previsão"), ("/status", "Login: funcionando"), ("/chamados", f"#{fid} Mapa lento"),
                               ("/assumir", "Diga o número"), ("/assumir 999", "Não encontrei"), ("/passar %d ninguém" % fid, "Diga para quem"), ("/xyz", "Não conheço")):
            self.assertIn(expected, reply(text), text)
        self.assertEqual(len(view()["messages"]), total)
        self.assertIn("é seu", reply(f"/assumir {fid}")); self.assertIn("resolvido", reply(f"/resolver #{fid} Era a rede"))
        state = view()["messages"][-1]
        self.assertEqual((state["channel"], state["feedback"]["status"]), ("tickets", "resolved"))
        self.assertEqual(self.call("/feedback/mine", "usuario")[1]["items"][0]["resolution"], "Era a rede")
        self.assertIn("reaberto", reply(f"/reabrir {fid}"))
        self.assertEqual(say("/hoje", "usuario")[0], 403)

    def test_appearance_belongs_to_each_account(self):
        look = {"mode": "dark", "accent": "#2f7a45", "side": "color", "tint": "soft", "font": "verdana", "size": "large", "corner": "round", "contrast": False}
        self.assertIsNone(self.call("/account/appearance", "usuario")[1]["appearance"])
        self.assertEqual(self.call("/account/appearance", "usuario", look)[0], 200)
        self.assertEqual(self.call("/account/appearance", "usuario")[1]["appearance"], look)
        self.assertIsNone(self.call("/account/appearance", "admin-a")[1]["appearance"])
        self.assertEqual(self.call("/account/appearance", "admin-a", {**look, "size": "small"})[0], 200)
        for wrong in ({"size": "tiny"}, {"accent": "red;}"}, {"accent": "#2f7a45\n"}, {"font": "outra"}, {"mode": ["dark"]}, {"contrast": "sim"}):
            self.assertEqual(self.call("/account/appearance", "usuario", {**look, **wrong})[0], 400)
        self.assertEqual(self.call("/account/appearance", "usuario", {})[0], 400)
        self.assertEqual(self.call("/account/appearance")[0], 401)
        self.assertEqual(self.call("/account/appearance", "usuario")[1]["appearance"], look)

    def test_tutorial_one_lesson_per_login(self):
        state = lambda user="usuario": self.call("/account/tutorial", user)[1]
        act = lambda action, user="usuario": self.call("/account/tutorial", user, {"action": action})
        def login_again():
            with self.app.database() as db: self.tokens["usuario"] = self.app.create_session(db, self.user_ids["usuario"])[0]
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "planner", "team_codes": ["RS-OSO-P001M"]})[0], 200)
        login_again()
        self.assertEqual(state(), {"done": 0, "total": 5, "show": True})
        self.assertEqual(act("done")[1], {"done": 1, "total": 5, "show": False})
        self.assertEqual(act("done")[1]["done"], 1)
        # adiar não avança; na próxima entrada volta a mesma aula
        login_again(); self.assertTrue(state()["show"]); self.assertEqual(act("later")[1], {"done": 1, "total": 5, "show": False})
        for lesson in range(2, 6):
            login_again(); self.assertEqual(act("done")[1]["done"], lesson)
        login_again(); self.assertEqual(state(), {"done": 5, "total": 5, "show": False})
        self.assertEqual({row["username"]: row["tutorial_done"] for row in self.call("/admin/users", "admin-a")[1]["users"]}["usuario"], 5)
        self.assertTrue(state("admin-b")["show"]); self.assertFalse(act("dismiss", "admin-b")[1]["show"])
        # recomeçar é só com administrador, e vale mesmo para quem pediu para não ver mais
        self.assertEqual(self.call("/admin/tutorial/reset", "usuario", {"user_id": self.user_ids["usuario"]})[0], 403)
        for name in ("usuario", "admin-b"):
            self.assertEqual(self.call("/admin/tutorial/reset", "admin-a", {"user_id": self.user_ids[name]})[0], 200)
            self.assertEqual(state(name), {"done": 0, "total": 5, "show": True})
        self.assertEqual(act("x")[0], 400); self.assertEqual(self.call("/account/tutorial")[0], 401)

    def test_help_chat_respects_profile_and_only_reads(self):
        ask = lambda text, user="usuario", team="": self.call("/help/ask", user, {"text": text, "team": team})
        today = date.today(); iso = today.isoformat(); late = (today - timedelta(days=3)).isoformat()
        with closing(self.app.connect()) as db, db:
            batch = db.execute("INSERT INTO import_batches(file_name,sheet_name,total_rows,created_at) VALUES('a','a',1,'2026-12-01')").lastrowid
            db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(?,1,?,'6001999001','2026-12-01')", (batch, json.dumps({"ORDEM DE EXECUÇÃO": "6001999001"})))
            for order, team, day in (("6001999001", "RS-OSO-P001M", iso), ("6001999002", "RS-OSO-P002M", iso), ("6001999003", "RS-OSO-P001M", late), ("6001999004", "RS-OSO-P002M", late)):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,'','x','x')", (order, team, day))
            before = [tuple(row) for row in db.execute("SELECT * FROM program_services")]
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "planner", "team_codes": ["RS-OSO-P001M"]})[0], 200)
        self.assertIn("RS-OSO-P001M", ask("onde está a 6001999001?")[1]["text"])
        self.assertIn("P001M: 1", ask("serviços de hoje")[1]["text"]); self.assertNotIn("P002M", ask("serviços de hoje")[1]["text"]); self.assertIn("P002M: 1", ask("serviços de hoje", "admin-a")[1]["text"])
        self.assertNotIn("P002M", ask("retornos pendentes")[1]["text"]); self.assertIn("P002M: 1", ask("retornos pendentes", "admin-a")[1]["text"])
        # valor em reais: só da própria equipe para o programador; nenhum para quem não tem acesso
        self.assertIn("R$", ask("P001M hoje")[1]["text"]); self.assertNotIn("R$", ask("P002M hoje")[1]["text"]); self.assertIn("R$", ask("P002M hoje", "admin-a")[1]["text"])
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "viewer", "team_codes": []})[0], 200)
        self.assertNotIn("R$", ask("P001M hoje")[1]["text"])
        # segue a equipe da pergunta anterior; datas sem ano ficam perto de hoje
        self.assertEqual(ask("e amanhã?", team="RS-OSO-P002M")[1]["team"], "RS-OSO-P002M")
        base = date(2026, 12, 30); day = lambda text: self.app.spoken_day(text, base)
        self.assertEqual([day(text) for text in ("05/01", "28/12", "sexta", "depois de amanhã", "dia 03/02/27", "nada")], [date(2027, 1, 5), date(2026, 12, 28), date(2027, 1, 1), date(2027, 1, 1), date(2027, 2, 3), None])
        self.assertIn("Não entendi a data", ask("P001M 31/02")[1]["text"]); self.assertFalse(ask("banana")[1]["understood"]); self.assertEqual(ask("demandas extras pendentes")[1]["section"], "Demandas Extras")
        for wrong in ({"text": ""}, {"text": "a" * 301}, {"text": 3}, {"text": "a", "team": "x"}): self.assertEqual(self.call("/help/ask", "usuario", wrong)[0], 400)
        self.assertEqual(self.call("/help/ask", None, {"text": "hoje"})[0], 401)
        with closing(self.app.connect()) as db: self.assertEqual([tuple(row) for row in db.execute("SELECT * FROM program_services")], before)

    def test_triage_bot_talks_only_with_the_author(self):
        send = lambda title, description, kind="problem", module="Cadastro de serviços", user="usuario", **extra: self.call("/feedback", user, {"kind": kind, "title": title, "description": description, "module": module, **extra})
        last = lambda answer: answer[1]["messages"][-1]["text"]
        with closing(self.app.connect()) as db, db:
            batch = db.execute("INSERT INTO import_batches(file_name,sheet_name,total_rows,created_at) VALUES('a','a',1,'2026-12-01')").lastrowid
            db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(?,1,?,'6001999001','2026-12-01')", (batch, json.dumps({"ORDEM DE EXECUÇÃO": "6001999001"})))
            db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES('6001999001','RS-OSO-P001M','2027-01-05','','x','x')")
            before = [tuple(row) for row in db.execute("SELECT * FROM program_services")]
        # vago: só pede detalhes
        vague = send("teste", "teste"); self.assertEqual(vague[0], 201)
        self.assertEqual(json.loads(vague[1]["triage"])["missing"], ["detail"]); self.assertIn("O que você estava fazendo", last(vague))
        # falta a ordem; a resposta traz onde ela está e não repete a pergunta
        first = send("Remover não funciona", "excluir um serviço e ele continua no dia da equipe"); fid = first[1]["id"]
        self.assertEqual(json.loads(first[1]["triage"])["missing"], ["order", "team"])
        reply = self.call("/feedback/message", "usuario", {"id": fid, "text": "é a 6001999001, da P001M"}); self.assertEqual(reply[0], 201)
        self.assertIn("05/01/2027, RS-OSO-P001M", last(reply)); self.assertNotIn("Qual é", last(reply)); self.assertEqual(json.loads(reply[1]["triage"])["missing"], [])
        again = self.call("/feedback/message", "usuario", {"id": fid, "text": "mais uma coisa da 6001999001"}); self.assertNotIn("05/01/2027", last(again))
        # pedido aberto como problema não vira pergunta sobre ordem; com falha contada, continua problema
        wish = json.loads(send('Botão de chat', 'Criar um botão para consultar informações de ordens')[1]['triage']); self.assertEqual((wish['category'], wish['missing']), ('improvement', []))
        broken = json.loads(send('Remover', 'Preciso tirar um serviço do dia e não vai')[1]['triage']); self.assertEqual((broken['category'], broken['missing']), ('problem', ['order']))
        # urgência, dúvida e aviso no canal dos administradores
        urgent = send("Não consigo salvar", "não consigo salvar a ordem 6001999001 desde cedo"); self.assertTrue(json.loads(urgent[1]["triage"])["urgent"])
        self.assertEqual(json.loads(send("Folga", "Como faço para lançar a folga da equipe P002M?")[1]["triage"])["category"], "question")
        chat = [row["text"] for row in self.call("/admin/chat?after=0", "admin-a")[1]["messages"]]
        self.assertTrue(any("URGENTE" in text for text in chat)); self.assertTrue(any("respondeu no relato" in text and "6001999001" in text for text in chat))
        # caso parecido já respondido, sem o nome de quem recebeu
        self.call(f"/feedback/{fid}", "admin-a", {"status": "resolved", "resolution": "Gilmar, ela já tinha retorno. Use Reprogramar.\n\nEra a 6001999001 da P001M."}, method="PUT")
        similar = send("Remover não funciona de novo", "excluir um serviço e ele continua no dia da equipe")
        self.assertIn("Ela já tinha retorno. Use Reprogramar.", last(similar)); self.assertNotIn("Gilmar", last(similar)); self.assertNotIn("6001999001", last(similar)); self.assertTrue(json.loads(similar[1]["triage"])["help"])
        solved = self.call("/feedback/message", "usuario", {"id": similar[1]["id"], "text": "Isso resolveu.", "solved": True}); self.assertTrue(json.loads(solved[1]["triage"])["solved"])
        items = {row["id"]: row for row in self.call("/feedback", "admin-a")[1]["items"]}
        self.assertEqual(items[similar[1]["id"]]["status"], "open")  # o bot nunca fecha
        # só o autor responde; entrada estranha é recusada
        self.assertEqual(self.call("/feedback/message", "admin-a", {"id": fid, "text": "oi"})[0], 404); self.assertEqual(self.call("/feedback/message", None, {"id": fid, "text": "oi"})[0], 401)
        for wrong in ({"id": "1", "text": "a"}, {"id": fid, "text": " "}, {"id": fid, "text": "a" * 2001}, {"id": fid, "text": "a", "solved": 1}):
            self.assertEqual(self.call("/feedback/message", "usuario", wrong)[0], 400)
        # falha do bot não impede o chamado; desligado, tudo segue como antes
        with patch.object(self.app, "triage_ticket", side_effect=RuntimeError):
            self.assertEqual((send("Mapa", "os postes não aparecem no mapa")[1]["messages"], self.call("/feedback/message", "usuario", {"id": fid, "text": "oi"})[0]), ([], 201))
        self.assertEqual(self.call("/admin/triage", "usuario", {"enabled": False})[0], 403); self.assertEqual(self.call("/admin/triage", "admin-a", {"enabled": False})[0], 200)
        self.assertEqual(send("Mapa", "os postes não aparecem no mapa")[1]["messages"], []); self.assertFalse(self.call("/feedback", "admin-a")[1]["bot"])
        with closing(self.app.connect()) as db:
            self.assertEqual([tuple(row) for row in db.execute("SELECT * FROM program_services")], before)

    def test_feedback_diagnostic(self):
        message = {"kind": "problem", "title": "Calendário não abre programação", "description": "Cliquei no calendário e a programação sumiu", "module": "Calendário"}
        latest = lambda: self.call("/feedback", "admin-a")[1]["items"][0]
        self.assertEqual(self.call("/feedback", "usuario", message)[0], 201)
        first = latest()
        self.assertEqual(self.call(f"/feedback/{first['id']}", "admin-a", {"status": "resolved", "resolution": "Era o filtro"}, method="PUT")[0], 200)
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "planner", "team_codes": ["RS-OSO-P001M"]})[0], 200)
        # uma recusa de permissão e um erro interno da própria pessoa entram no retrato
        self.assertEqual(self.call("/admin/users", "usuario")[0], 403)
        with patch.object(self.app, "my_day", side_effect=KeyError("segredo")):
            self.assertEqual(self.call("/my-day", "usuario")[0], 500)
        client = {"version": "antiga", "width": 390, "height": 800, "browser": "Edge", "errors": [{"at": "x", "text": "Falhou"}, "lixo"]}
        with patch.object(self.app, "WEB_VERSION", "nova"):
            self.assertEqual(self.call("/feedback", "usuario", {**message, "client": client})[0], 201)
        data = json.loads(latest()["diagnostic"])
        self.assertEqual((data["profile"], data["window"], [item["status"] for item in data["failures"]][-2:]), ("Programador", [390, 800], [403, 500]))
        self.assertIn("KeyError", data["failures"][-1]["cause"]); self.assertNotIn("segredo", json.dumps(data))
        self.assertEqual(data["similar"], [{"id": first["id"], "title": first["title"], "resolution": "Era o filtro"}])
        for word in ("erro para esta pessoa", "permissão", "desatualizada", "navegador", "estreita"):
            self.assertTrue(any(word in alert for alert in data["alerts"]), word)
        # banco ocupado: mensagem clara, em vez de erro interno
        with patch.object(self.app, "my_day", side_effect=self.app.sqlite3.OperationalError("database is locked")):
            status, busy = self.call("/my-day", "usuario")
        self.assertEqual((status, "ocupado" in busy["error"]), (503, True))
        # dado estranho não derruba o chamado, e o autor não recebe o diagnóstico
        for strange in ("x", {"width": "a", "errors": 3}, None):
            self.assertEqual(self.call("/feedback", "usuario", {**message, "client": strange})[0], 201)
        with patch.object(self.app, "feedback_diagnostic", side_effect=RuntimeError):
            self.assertEqual(self.call("/feedback", "usuario", message)[0], 201)
        self.assertNotIn("diagnostic", self.call("/feedback/mine", "usuario")[1]["items"][0])

    def test_assistant_tab_only_for_primary_admin(self):
        spec = importlib.util.spec_from_file_location("assistente", Path(__file__).resolve().parents[2] / "ferramentas" / "assistente.py")
        tool = importlib.util.module_from_spec(spec); spec.loader.exec_module(tool)
        with closing(self.app.connect()) as db, db:
            db.execute("UPDATE app_users SET is_primary=(id=?)", (self.user_ids["admin-a"],))
        self.assertEqual([self.call("/assistant", user)[0] for user in ("admin-a", "admin-b", "usuario", None)], [200, 403, 403, 401])
        self.assertEqual(self.call("/assistant", "admin-b", {"enabled": False})[0], 403)
        run = lambda *args: tool.main(list(args), self.app.DB)
        self.assertEqual((run("status"), run("registrar", "--etapa", "analise", "--texto", "Causa encontrada")), (0, 0))
        entry = self.call("/assistant", "admin-a")[1]["entries"][0]
        self.assertEqual((entry["step"], entry["text"]), ("analise", "Causa encontrada"))
        self.assertEqual(self.call("/assistant", "admin-a", {"entry": entry["id"], "note": "Não era isso"})[1]["entries"][0]["note"], "Não era isso")
        # desligado: o registro continua, mas o assistente recebe a ordem de parar
        self.assertFalse(self.call("/assistant", "admin-a", {"enabled": False})[1]["enabled"])
        self.assertEqual((run("status"), run("registrar", "--etapa", "fim", "--texto", "Parei")), (tool.OFF, tool.OFF))
        self.assertTrue(self.call("/assistant", "admin-a", {"enabled": True})[1]["enabled"])
        self.assertEqual([self.call("/assistant", "admin-a", body)[0] for body in ({"enabled": "x"}, {"entry": 999, "note": "x"})], [400, 404])

    def test_open_past_login_health_sheet_check_and_reasons(self):
        team, other = "RS-OSO-P001M", "RS-OSO-V002M"
        today = date.today(); past = (today - timedelta(days=3)).isoformat(); ahead = (today + timedelta(days=(7 - today.weekday()) % 7 or 7)).isoformat()
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            for row, order in enumerate(("9101", "9102", "9103"), 1):
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(1,?,?,?,'2026-12-01')", (700 + row, json.dumps({"EQUIPE PEP": "PV"}), order))
            for order in ("9101", "9102"):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,'','x','x')", (order, team, past))
        def role(name, **extra):
            self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": name, "team_codes": [team, other], **extra})[0], 200)
        def launch(user, **item):
            body = {"items": [{"execution_order": "9101", **item}], "team_code": other, "scheduled_date": ahead}
            status, data = self.call("/program-services/bulk", user, body)
            return self.call("/program-services/bulk", user, {**body, "unavailability_ack": data["acknowledgment"]}) if "acknowledgment" in data else (status, data)
        # aberta em data antiga: mostra onde está e só aceita com o retorno daquele dia
        opened = self.call("/program-services/bulk-preview?orders=9101", "admin-a")[1]["items"][0]["open_past"]
        self.assertEqual((opened["team_code"], opened["scheduled_date"], opened["can_return"]), (team, past, True))
        before = {"program_service_id": opened["id"], "status": "Reprogramar", "reason": "Clima / Tempo"}
        self.assertEqual(launch("admin-a")[0], 409)
        self.assertEqual(launch("admin-a", previous={**before, "reason": ""})[0], 409)
        self.assertEqual(launch("admin-a", previous={**before, "status": "Executado"})[0], 409)
        role("planner")
        self.assertFalse(self.call("/program-services/lookup?os=9101", "usuario")[1]["open_past"]["can_return"])
        self.assertEqual(launch("usuario", previous=before)[0], 409)
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM service_return_history WHERE execution_order='9101'").fetchone()[0], 0)
        role("supervisor")
        self.assertEqual(launch("usuario", previous=before)[0], 201)
        with closing(self.app.connect()) as db:
            self.assertEqual([tuple(row) for row in db.execute("SELECT team_code,scheduled_date,status,reason FROM program_services WHERE execution_order='9101' ORDER BY id")], [(team, past, "Reprogramar", "Clima / Tempo"), (other, ahead, "", "")])
        # previsão do tempo: o pior do que resta do dia, e nada na tela quando não há previsão
        self.assertIsNone(self.call("/my-day", "usuario")[1]["weather"])
        days = {today.isoformat(): {"min": 24, "max": 38, "periods": {"manha": "Poucas nuvens", "tarde": "Nublado com pancadas de chuva e trovoadas isoladas", "noite": "Encoberto com chuvisco"}}}
        with patch.dict(self.app._weather, {"days": days}):
            self.assertEqual([(day["kind"], day["when"]) for day in (self.app.weather_day(today.isoformat(), 8), self.app.weather_day(today.isoformat(), 19))], [("storm", ["tarde"]), ("rain", [])])
            for user in ("usuario", "admin-a"):
                self.assertEqual(self.call("/my-day", user)[1]["weather"]["today"]["max"], 38)
        # sem o componente de senhas o servidor assume a falha, em vez de dizer que a senha está errada
        self.assertTrue(self.call("/health")[1]["login"])
        with patch.object(self.app.hashlib, "pbkdf2_hmac", side_effect=AttributeError):
            self.assertFalse(self.call("/health")[1]["login"])
            self.assertEqual(self.call("/auth/login", None, {"username": "admin-a", "password": "x"})[0], 503)
            self.assertFalse(self.call("/my-day", "admin-a")[1]["login_ready"])
        # conferência com a planilha: só aponta, separando o que falta, o retorno e o que sobra
        blank = dict.fromkeys(self.app.PROGRAM_SHEET_FIELDS, "")
        rows = [(2, ("9103", ahead, team), blank), (3, ("7777", ahead, team), blank), (4, ("9102", past, team), {**blank, "status": "Executado", "reason": "Executado"}), (5, ("9101", past, team), {**blank, "status": "Reprogramar"})]
        absence = {"start_date": ahead, "end_date": ahead, "team_code": other, "type": "Folga", "description": "", "observation": ""}
        with closing(self.app.connect()) as db:
            found = self.app.sheet_check_compare(db, rows, [("unavailability", 2, absence)], today.isoformat())
        self.assertEqual({name: [item["order"] for item in items] for name, items in found.items()}, {"missing": ["7777", "9103"], "returns": ["9102"], "extra": ["9101"], "absences": ["Folga"]})
        self.assertEqual(self.call("/sheet-check", "usuario")[0], 403)
        with patch.object(self.app, "SHEET_CHECK_UNTIL", "2999-01-01"), patch.object(self.app, "read_program_sheet", side_effect=self.app.InvalidRequest("sem acesso")):
            self.assertEqual(self.call("/sheet-check", "admin-a", {})[1]["result"]["error"], "sem acesso")
            self.assertEqual(self.call("/my-day", "admin-a")[1]["sheet_check"]["error"], "sem acesso")
        # motivos do mês: dois motivos contam nos dois e nomes equivalentes se juntam
        with closing(self.app.connect()) as db, db:
            for reason in ("Poste Podre / Poste torto, Clima / Tempo", "Poste podre", ""):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,created_at,updated_at) VALUES('9102',?,'2025-03-10','Reprogramar',?,'x','x')", (other, reason))
        report = self.call("/reports/reasons?month=2025-03", "admin-a")[1]
        self.assertEqual((report["lost"], {item["reason"]: item["total"] for item in report["reasons"]}), (3, {"Poste podre": 2, "Clima / Tempo": 1, "Sem motivo informado": 1}))
        self.assertEqual(self.call("/reports/reasons?month=2025-04", "admin-a")[1]["previous"]["reasons"]["POSTE PODRE"], 2)
        self.assertEqual(self.call("/reports/reasons?month=x", "admin-a")[0], 400)
        self.assertEqual(self.call("/reports/reasons?month=2025-03", "usuario")[0], 200)

    def test_usage_rules_agreed_for_launch(self):
        team = next(code for code in self.app.PRIMARY_TEAMS if "-T" in code)
        today = datetime.now().date()
        monday = today + timedelta(days=14 - today.weekday())
        kinds = {"8001": "TT", "8002": "LM", "8003": "PO", **{str(order): "TT" for order in range(8100, 8140)}}
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            for row, (order, kind) in enumerate(kinds.items(), 1):
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(1,?,?,?,'2026-12-01')", (row, json.dumps({"EQUIPE PEP": kind}), order))
        role = f"/admin/users/{self.user_ids['usuario']}/role"
        self.assertEqual(self.call(role, "admin-a", {"role": "supervisor", "team_codes": [team]})[0], 200)
        save = lambda order, day, **extra: self.call("/program-services", "usuario", {"execution_order": order, "team_code": team, "scheduled_date": day.isoformat(), **extra})

        def confirmed(first, repeat, kind):
            status, data = first
            self.assertEqual((status, data.get("code")), (409, "schedule_unavailability"))
            self.assertIn(kind, " ".join(item["type"] for item in data["conflicts"]))
            status, saved = repeat(data["acknowledgment"])
            self.assertEqual(status, 201)
            return saved

        # incomum: pede confirmação e depois grava
        sunday = monday + timedelta(days=6)
        confirmed(save("8001", sunday), lambda ack: save("8001", sunday, unavailability_ack=ack), "Domingo")
        confirmed(save("8002", monday), lambda ack: save("8002", monday, unavailability_ack=ack), "Ordem do tipo LM")
        yesterday = today - timedelta(days=1)
        confirmed(save("8100", yesterday), lambda ack: save("8100", yesterday, unavailability_ack=ack), "Data que já passou")
        # rotina: PO em equipe T não gera aviso
        self.assertEqual(save("8003", monday)[0], 201)
        crowd = lambda **extra: self.call("/program-services/bulk", "usuario", {"items": [{"execution_order": str(order)} for order in range(8101, 8132)], "team_code": team, "scheduled_date": monday.isoformat(), **extra})
        confirmed(crowd(), lambda ack: crowd(unavailability_ack=ack), "Dia muito cheio")

        # folga: avisa das ordens do dia e não repete
        off = {"teams": [team], "start_date": monday.isoformat(), "end_date": monday.isoformat(), "type": "Folga", "description": "Turno Inteiro"}
        status, data = self.call("/unavailabilities", "usuario", off)
        self.assertEqual((status, data["conflicts"][0]["description"]), (409, "33 ordens"))
        self.assertEqual(self.call("/unavailabilities", "usuario", {**off, "unavailability_ack": data["acknowledgment"]})[0], 201)
        status, data = self.call("/unavailabilities", "usuario", {**off, "unavailability_ack": data["acknowledgment"]})
        self.assertEqual((status, "já lançada" in data["error"]), (409, True))

        # editar: vale para o mesmo lançamento, guarda o autor e só avisa dos dias novos
        saved = self.call("/unavailabilities", "usuario")[1]["items"][0]
        change = f"/unavailabilities/{saved['group_id']}"
        self.assertEqual(self.call(change, "usuario", {**off, "observation": "DSR"}, method="PUT")[0], 200)
        tuesday = (monday + timedelta(days=1)).isoformat()
        self.assertEqual(self.call(change, "usuario", {**off, "start_date": tuesday, "end_date": tuesday, "type": "Férias"}, method="PUT")[0], 200)
        items = self.call("/unavailabilities", "usuario")[1]["items"]
        self.assertEqual([(row["group_id"], row["start_date"], row["type"], row["created_by"]) for row in items], [(saved["group_id"], tuesday, "Férias", saved["created_by"])])
        self.assertTrue(items[0]["updated_by"])
        status, data = self.call(change, "usuario", off, method="PUT")
        self.assertEqual((status, data["code"]), (409, "schedule_unavailability"))
        self.assertEqual(self.call(change, "usuario", {**off, "unavailability_ack": data["acknowledgment"]}, method="PUT")[0], 200)
        self.assertEqual(self.call(change, "usuario", {**off, "end_date": "2020-01-01"}, method="PUT")[0], 400)
        self.assertEqual(self.call("/unavailabilities/abc123", "usuario", off, method="PUT")[0], 404)
        # excluir: só quando todas as equipes do lançamento são da conta
        with closing(self.app.connect()) as db, db:
            for group, codes in (("d1", [team]), ("d2", [team, "RS-OSO-O004M"])):
                for code in codes:
                    db.execute("INSERT INTO unavailabilities(group_id,start_date,end_date,team_code,type,description,observation,created_by,created_at) VALUES(?,'2027-03-01','2027-03-01',?,'Folga','Turno Inteiro','','x','x')", (group, code))
        self.assertEqual([self.call(f"/unavailabilities/{group}", "usuario", method="DELETE")[0] for group in ("d1", "d1", "d2")], [200, 404, 403])
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM unavailabilities WHERE group_id='d2'").fetchone()[0], 2)

        # retornos: só depois do dia, com motivo, e travados depois do fechamento
        with closing(self.app.connect()) as db:
            ids = dict(db.execute("SELECT execution_order,id FROM program_services").fetchall())
        back = lambda user, order, status, reason="": self.call("/services/return", user, {"execution_order": order, "program_service_id": ids[order], "status": status, "reason": reason})
        self.assertIn("mude a data", back("usuario", "8003", "Executado")[1]["error"])
        self.assertIn("motivo", back("usuario", "8100", "Não executado")[1]["error"])
        bulk = {"items": [{"execution_order": "8100", "program_service_id": ids["8100"], "status": "Executado"}, {"execution_order": "8003", "program_service_id": ids["8003"], "status": "Executado"}]}
        self.assertEqual(self.call("/services/return-bulk", "usuario", bulk)[0], 400)
        self.assertEqual(save("8132", monday + timedelta(days=1), status="Executado")[0], 409)
        self.assertEqual(back("usuario", "8100", "Executado")[0], 200)
        sheet = [["", "Data de Execução", "", "", "", "Equipe", "", "", "", "Valor PREVISTO", "", "Valor Fechado"]]
        with patch.object(self.app, "measurement_values", return_value=(sheet,)):
            self.assertEqual(self.call("/finance/close", "admin-a", {"items": [{"kind": "program", "id": ids["8100"], "cents": 5000, "manual": True}]})[0], 200)
        self.assertIn("Financeiro", back("usuario", "8100", "Não executado", "Chuva")[1]["error"])
        self.assertEqual(back("admin-a", "8100", "Não executado", "Chuva")[0], 200)

        self.assertEqual(self.call("/extra-demands", "usuario", {"team_code": team})[0], 400)
        self.assertEqual(self.call("/extra-demands", "usuario", {"team_code": team, "anomaly_description": "Poste"})[0], 201)

    def test_planner_schedules_extra_demands(self):
        mine,other=self.app.PRIMARY_TEAMS[:2]
        role=lambda modules: self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role","admin-a",{"role":"planner","team_codes":[mine],"write_modules":modules})[0],200)
        role(["planning","extra_demands"])
        day=(datetime.now()+timedelta(days=2)).date().isoformat()
        def put(user,sid,**data):
            request=Request(self.base_url+f"/extra-demands/{sid}",json.dumps({"anomaly_description":"Poste","status":"Pendente",**data}).encode(),{"Content-Type":"application/json","Cookie":"sp_session="+self.tokens[user]},method="PUT")
            try:
                with urlopen(request,timeout=5) as response: return response.status
            except HTTPError as error:
                with error: return error.code
        new=lambda **data: self.call("/extra-demands","admin-a",{"anomaly_description":"Poste",**data})[1]["id"]
        self.assertEqual(self.call("/extra-demands","usuario",{"team_code":mine,"scheduled_date":day,"anomaly_description":"Poste"})[0],201)
        self.assertEqual(self.call("/extra-demands","usuario",{"team_code":other,"scheduled_date":day,"anomaly_description":"Poste"})[0],403)
        self.assertEqual(self.call("/extra-demands","usuario",{"team_code":mine,"scheduled_date":"0206-12-29","anomaly_description":"Poste"})[0],400)
        loose,foreign,batch=new(),new(team_code=other),new()
        self.assertEqual([put("usuario",loose,team_code=team,scheduled_date=day) for team in ("",other,mine)],[403,403,200])
        self.assertEqual(put("usuario",foreign,team_code=mine,scheduled_date=day),403)
        bulk=lambda sid,team: self.call("/extra-demands/bulk","usuario",{"items":[{"id":sid,"changes":{"team_code":team,"scheduled_date":day}}]})[0]
        self.assertEqual([bulk(batch,other),bulk(foreign,mine),bulk(batch,mine)],[403,403,200])
        ready={x["id"] for x in self.call("/extra-demands","usuario")[1]["items"] if (x["team_code"],x["scheduled_date"])==(mine,day)}
        self.assertTrue({loose,batch}<=ready)
        # Meu dia: conta as extras do dia; ordem repetida no Cadastro conta uma vez.
        today=datetime.now().date().isoformat()
        new(team_code=mine,scheduled_date=today); new(team_code=mine,completion_date=today,status="Executado",execution_order="700"); new(team_code=other,scheduled_date=today)
        with closing(self.app.connect()) as db,db: db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES('700',?,?,'2026-12-20','2026-12-20')",(mine,today))
        cell=self.call("/my-day","usuario")[1]["schedule"][0]["days"][0]
        self.assertEqual((cell["total"],cell["extra"]),(2,1))
        whole=self.call("/my-day","admin-a")[1]
        self.assertEqual((whole["extra_today"],[(x["team"],x["total"],x["returned"]) for x in whole["teams"]]),(2,[(mine,2,0),(other,1,0)]))
        role(["planning"])
        self.assertEqual(self.call("/extra-demands","usuario",{"team_code":mine,"anomaly_description":"Poste"})[0],403)

    def test_program_sheet_stops_at_launch(self):
        self.app.read_program_sheet = lambda sheet: []
        self.app.program_sheet_rows = lambda values: ([], [])
        today = datetime.now().date()
        self.app.PROGRAM_SHEET_END = today + timedelta(days=1)
        status, preview = self.call("/google-sheets/program-sync/preview", "admin-a", {})
        self.assertEqual(status, 200)
        # uma prévia aberta antes da virada também não pode ser aplicada depois
        self.app.PROGRAM_SHEET_END = today
        for action, body in (("preview", {}), ("commit", {"token": preview["token"]})):
            status, data = self.call("/google-sheets/program-sync/" + action, "admin-a", body)
            self.assertEqual((status, "só no sistema" in data["error"]), (409, True))
        # a Base de Dados continua disponível
        self.preview("base", orders=("7001",))
        self.assertEqual(self.commit("base")[0], 200)

    def test_prepared_second_destination_and_manual_retention(self):
        import os, time
        spec = importlib.util.spec_from_file_location('backup_test', Path(__file__).resolve().parents[2] / 'ferramentas' / 'backup_sqlite.py')
        tool = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(tool)
        root = self.app.DB.parent
        (root / 'backup_segundo_destino.txt').write_text(str(root), encoding='utf8')
        tool.scheduled(self.app.DB)
        with self.assertRaises(RuntimeError):
            tool.send_second(self.app.DB)
        receipt = json.loads((root / 'backup_status.json').read_text())
        self.assertEqual((receipt['status'], receipt['second_error']), ('ok', 'RuntimeError'))
        self.assertIsNone(receipt['second_verified'])
        self.assertTrue((root / 'backups' / receipt['archive']).is_file())
        for i in range(32):
            path = root / 'backups' / f'planejamento_manual_20260101_000000_{i:06}.db'
            path.touch()
            if i:
                path.with_suffix('.retencao').write_text('manual-v1')
            os.utime(path, (time.time()-61*86400,)*2)
        self.assertEqual([f.name[-9:] for f in tool.rotation_candidates(root / 'backups')], ['000001.db'])

    def test_second_copy_tolerates_the_other_computer_off(self):
        import os, time
        spec = importlib.util.spec_from_file_location('backup_test', Path(__file__).resolve().parents[2] / 'ferramentas' / 'backup_sqlite.py')
        tool = importlib.util.module_from_spec(spec); spec.loader.exec_module(tool)
        root = self.app.DB.parent; receipt = root / 'backup_status.json'; read = lambda: json.loads(receipt.read_text())
        (root / 'backup_segundo_destino.txt').write_text(str(root / 'outro'), encoding='utf8')
        def fake(source, folder, archive): folder.mkdir(exist_ok=True); (folder / archive.name).write_bytes(archive.read_bytes())
        tool.scheduled(self.app.DB); self.assertEqual((read()['status'], read().get('second_verified')), ('ok', None))
        with patch.object(tool, 'export_second', fake):
            copy = tool.send_second(self.app.DB); first = read()
            self.assertTrue(copy.is_file()); self.assertEqual((first['status'], first['second_managed'], first['second_error']), ('ok', [first['archive']], None))
            tool.send_second(self.app.DB); self.assertEqual(read()['second_managed'], [first['archive']])  # repetir não duplica
        # desligado: a cópia deste computador vale e a data do último envio continua
        time.sleep(1.1); tool.scheduled(self.app.DB)
        with self.assertRaises(RuntimeError): tool.send_second(self.app.DB)
        off = read(); self.assertEqual((off['status'], off['phase'], off['second_error']), ('ok', 'concluido', 'RuntimeError')); self.assertGreaterEqual(off['second_verified'], first['second_verified'])
        # dias sem conseguir: avisa os administradores; o envio seguinte limpa o aviso
        receipt.write_text(json.dumps({**off, 'second_verified': time.time() - 5 * 86400}))
        time.sleep(1.1); tool.scheduled(self.app.DB); self.assertEqual((read()['status'], read()['phase']), ('error', 'segunda_copia'))
        self.assertIn('Falha no backup', self.app.backup_health()['warning'])
        with patch.object(tool, 'export_second', fake): tool.send_second(self.app.DB)
        self.assertEqual((read()['status'], read()['phase']), ('ok', 'concluido'))
        # backup em andamento: não atropela
        receipt.write_text(json.dumps({**read(), 'status': 'running', 'started': time.time()}))
        with self.assertRaises(RuntimeError): tool.send_second(self.app.DB, wait=0)
        # limpeza: só os da rotina, antigos e além dos 30 mais recentes
        folder = root / 'limpeza'; folder.mkdir(); names = [f'planejamento_2026-01-01_0000{i:02}.zip' for i in range(32)]
        for name in names + ['de-outra-pessoa.zip']: (folder / name).touch(); os.utime(folder / name, (1, 1))
        managed = list(names); tool.rotate_exported(folder, managed)
        self.assertEqual((managed, len(list(folder.iterdir()))), (names[2:], 31))

    def test_automatic_backup_and_failed_export(self):
        import os
        spec = importlib.util.spec_from_file_location("backup_test", Path(__file__).resolve().parents[2] / "ferramentas" / "backup_sqlite.py")
        tool = importlib.util.module_from_spec(spec); spec.loader.exec_module(tool)
        source = self.app.DB
        parent = source.parent
        local = tool.scheduled(source)
        state = lambda: json.loads((parent / "backup_status.json").read_text())
        self.assertEqual(state()["status"], "ok")
        self.assertTrue((local.parent / state()["archive"]).is_file())
        verified = state()["verified"]
        (parent / "backup_externo.txt").write_text(str(parent / "missing"), encoding="utf8")
        with self.assertRaises(RuntimeError):
            tool.scheduled(source)
        self.assertEqual(state()["status"], "error")
        self.assertEqual(state()["verified"], verified)
        manual = local.parent / "planejamento_manual_20200101_000000_000000.db"
        manual.touch()
        for i in range(10):
            old = local.parent / f"planejamento_auto_20200101_000000_00000{i}.db"
            old.touch()
            os.utime(old, (1, 1))
        os.utime(manual, (1, 1))
        tool.rotate_automatic(local.parent)
        self.assertTrue(manual.exists())
        self.assertEqual(len(list(local.parent.glob("planejamento_auto_*.db"))), 7)

    def test_external_backup_is_verified_and_rotated(self):
        spec = importlib.util.spec_from_file_location("backup_test", Path(__file__).resolve().parents[2] / "ferramentas" / "backup_sqlite.py")
        tool = importlib.util.module_from_spec(spec); spec.loader.exec_module(tool)
        with TemporaryDirectory() as name:
            folder = Path(name)
            for day in ("01", "02", "03"):
                (folder / f"planejamento_2026-01-{day}_173000.zip").write_bytes(b"antigo")
            (folder / "outro-arquivo.zip").write_bytes(b"de outra pessoa")
            copy = tool.export_backup(tool.create_backup(self.app.DB), folder, keep=2)
            self.assertEqual(sorted(item.name for item in folder.iterdir()), sorted(["outro-arquivo.zip", "planejamento_2026-01-03_173000.zip", copy.name]))
            tool.verify_export(copy)
            with self.assertRaises(RuntimeError):
                tool.export_backup(copy, folder / "inexistente")

    def test_restore_brings_back_database_and_photos(self):
        import sys
        tools = {}
        for name in ("backup_sqlite", "restaurar_backup"):
            spec = importlib.util.spec_from_file_location(name + "_test", Path(__file__).resolve().parents[2] / "ferramentas" / (name + ".py"))
            tools[name] = importlib.util.module_from_spec(spec); spec.loader.exec_module(tools[name])
        photos = Path(self.app.DB).parent / "fotos_siga"; photos.mkdir(exist_ok=True); (photos / "77.jpg").write_bytes(b"foto")
        with closing(self.app.connect()) as db, db: db.execute("INSERT INTO siga_photos(file_id,aid,size,created_at) VALUES('77','1',4,'x')")
        backup = tools["backup_sqlite"].create_backup(self.app.DB)
        def run(data, *extra):
            with patch.object(sys, "argv", ["restaurar", str(backup), "--dados", str(data), "--porta", "1", *extra]): tools["restaurar_backup"].main()
        with TemporaryDirectory() as name:
            data = Path(name); (data / "planejamento.db").write_bytes(b"estragado"); (data / "planejamento.db-wal").write_bytes(b"velho")
            run(data); self.assertEqual((data / "planejamento.db").read_bytes(), b"estragado")  # só conferir não muda nada
            run(data, "--aplicar")
            self.assertEqual((data / "fotos_siga" / "77.jpg").read_bytes(), b"foto"); self.assertFalse((data / "planejamento.db-wal").exists())
            with closing(__import__("sqlite3").connect(data / "planejamento.db")) as db: self.assertEqual(db.execute("SELECT COUNT(*) FROM siga_photos").fetchone()[0], 1)
            self.assertEqual((next(data.glob("antes_da_restauracao_*")) / "planejamento.db").read_bytes(), b"estragado")
            # foto faltando: recusa e não toca nos dados
            backup.with_suffix(".fotos.zip").unlink()
            with self.assertRaises(RuntimeError): run(data, "--aplicar")
            self.assertEqual(len(list(data.glob("antes_da_restauracao_*"))), 1)

    def test_missing_order_check_uses_index(self):
        with closing(self.app.connect()) as c:
            plan = " ".join(row[3] for row in c.execute("EXPLAIN QUERY PLAN SELECT COUNT(*) FROM program_services p WHERE " + self.app.PENDING_FILTERS["missing_order"]))
        self.assertIn("SEARCH s", plan)

    def test_version_and_restart_notice(self):
        self.app.WEB_VERSION = "v-teste"
        self.assertEqual(self.call("/version"), (200, {"version": "v-teste", "restart_in": None}))
        self.assertEqual(self.call("/admin/restart-notice", "usuario", {"minutes": 2})[0], 403)
        for wrong in (-1, 61, "2", True, None):
            self.assertEqual(self.call("/admin/restart-notice", "admin-a", {"minutes": wrong})[0], 400)
        self.assertEqual(self.call("/admin/restart-notice", "admin-a", {"minutes": 2})[0], 200)
        self.assertTrue(110 <= self.call("/version")[1]["restart_in"] <= 120)
        # depois de reiniciar, o aviso antigo não vale mais
        started, self.app.STARTED = self.app.STARTED, self.app.time.time() + 1
        self.assertIsNone(self.call("/version")[1]["restart_in"])
        self.app.STARTED = started
        self.assertIsNotNone(self.call("/version")[1]["restart_in"])
        self.assertEqual(self.call("/admin/restart-notice", "admin-a", {"minutes": 0})[1], {"restart_in": None})

    def test_my_day_summary_respects_team_scope(self):
        team, other = self.app.PRIMARY_TEAMS[:2]
        today = datetime.now().date()
        following = today + timedelta(days=1)
        while following.weekday() > 4: following += timedelta(days=1)
        late = (today - timedelta(days=3)).isoformat()
        with closing(self.app.connect()) as db, db:
            for order, code, day, state in (("8101", team, today.isoformat(), "Executado"), ("8102", team, today.isoformat(), ""), ("8103", other, today.isoformat(), ""),
                    ("8104", team, late, ""), ("8105", other, late, ""), ("8106", other, following.isoformat(), ""), ("8107", "", "", "")):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,?,?,?)", (order, code, day, state, late, late))
        self.assertEqual(self.call("/my-day")[0], 401)
        status, data = self.call("/my-day", "admin-a")
        self.assertEqual(status, 200)
        self.assertEqual((data["missing_total"], {item["execution_order"] for item in data["missing"]}), (2, {"8104", "8105"}))
        self.assertEqual({row["team"]: (row["total"], row["returned"]) for row in data["teams"]}, {team: (2, 1), other: (1, 0)})
        self.assertEqual((data["next_date"], data["next_total"], data["unscheduled"], data["tickets"]), (following.isoformat(), 1, 1, 0))
        self.assertIn(team, data["next_empty"]); self.assertNotIn(other, data["next_empty"])
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "supervisor", "team_codes": [team]})[0], 200)
        status, scoped = self.call("/my-day", "usuario")
        self.assertEqual(status, 200)
        self.assertEqual([item["execution_order"] for item in scoped["missing"]], ["8104"])
        self.assertEqual([row["team"] for row in scoped["teams"]], [team])
        self.assertEqual((scoped["next_empty"], scoped["next_total"], scoped["tickets"]), ([team], 0, None))
        self.assertIn("avatar_version", self.call("/auth/me", "usuario")[1]["user"])
        # o programador vê a programação por equipe, só das equipes dele, sem retornos
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "planner", "team_codes": [other]})[0], 200)
        status, planner = self.call("/my-day", "usuario")
        self.assertEqual(status, 200)
        self.assertNotIn("missing", planner)
        # o supervisor vê a mesma tabela com o programador de cada equipe
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['admin-b']}/role", "admin-a", {"role": "supervisor", "team_codes": [team, other]})[0], 200)
        plan = self.call("/my-day", "admin-b")[1]["plan"]
        self.assertEqual([(row["team"], row["planner"], row["days"][0]["total"]) for row in plan["schedule"]], [(other, "usuario", 1), (team, "", 2)])
        # valor programado: preço do catálogo, com os serviços sem preço contados à parte
        self.assertEqual([(row["days"][0]["cents"], row["days"][0]["unpriced"]) for row in plan["schedule"]], [(0, 1), (0, 2)])
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            for name, unit in (("Serviço A", "UN"), ("Serviço M", "METRO")):
                db.execute("INSERT INTO service_price_catalog(description_key,description,amount,unit,status,confidence,codes) VALUES(?,?,'100.50',?,'VALIDADO','ALTA','')", (self.app.service_price_key(name), name, unit))
            for row, (order, name) in enumerate((("8101", "Serviço A"), ("8102", "Serviço M"), ("8103", "Serviço A"), ("8106", "Serviço A")), 1):
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(1,?,?,?,?)", (row, json.dumps({"DESCRIÇÃO DA AÇÃO P/ DEF": name}), order, late))
        plan = self.call("/my-day", "admin-b")[1]["plan"]
        self.assertEqual([[(day["cents"], day["unpriced"]) for day in row["days"][:2]] for row in plan["schedule"]], [[(10050, 0), (10050, 0)], [(10050, 1), (0, 0)]])
        # o programador vê valor e meta das equipes dele no Meu dia, sem abrir as telas de valores
        planner = self.call("/my-day", "usuario")[1]
        self.assertEqual([(row["team"], row["cents"], row["goal_cents"]) for row in planner["rows"]], [(other, 10050, self.app.TEAM_DAILY_GOALS[other])])
        self.assertEqual((planner["value"][0], planner["goal"]["teams"]), ({"cents": 10050, "unpriced": 0}, 1))
        self.assertEqual([self.call(path, "usuario")[0] for path in ("/service-prices", "/reports/reasons?month=2026-12", "/overview")], [403, 403, 403])
        # sem permissão para valores, nada de preço sai do servidor
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['admin-b']}/role", "admin-a", {"role": "supervisor", "team_codes": [team, other], "can_view_values": False})[0], 200)
        self.assertNotIn("cents", json.dumps(self.call("/my-day", "admin-b")[1]))
        whole = self.call("/my-day", "admin-a")[1]
        self.assertIsNone(whole["plan"])
        # meta diária: soma das equipes; folga o dia inteiro sem serviço sai da conta
        goals = self.app.TEAM_DAILY_GOALS
        self.assertEqual(whole["goal"], {"cents": sum(goals.values()), "teams": len(goals)})
        self.assertEqual({row["team"]: (row["cents"], row["goal_cents"]) for row in whole["rows"]}[team], (10050, goals[team]))
        idle = next(row["team"] for row in whole["rows"] if not row["today"] and row["goal_cents"])
        with closing(self.app.connect()) as db, db:
            for code in (idle, team):
                db.execute("INSERT INTO unavailabilities(group_id,start_date,end_date,team_code,type,description,observation,created_by,created_at) VALUES('a9',?,?,?,'Folga','Turno Inteiro','','x',?)", (whole["today"], whole["today"], code, late))
        self.assertEqual(self.call("/my-day", "admin-a")[1]["goal"], {"cents": sum(goals.values()) - goals[idle], "teams": len(goals) - 1})
        self.assertEqual([row["team"] for row in planner["schedule"]], [other])
        self.assertEqual((len(planner["days"]), planner["days"][:2]), (5, [today.isoformat(), following.isoformat()]))
        self.assertEqual([day["total"] for day in planner["schedule"][0]["days"]], [1, 1, 0, 0, 0])
        self.assertEqual(planner["unscheduled"], 0)

    def test_efficiency_goal_follows_the_monthly_list(self):
        team = self.app.PRIMARY_TEAMS[0]
        today = datetime.now().date()
        month = (today.replace(day=1) + timedelta(days=32)).replace(day=1)
        inside, before = (month + timedelta(days=4)).isoformat(), (today - timedelta(days=10)).isoformat()
        name = self.app.MONTH_NAMES[month.month - 1].title()
        head = "EFICIENCIA MÊS\tSEAL INSPEÇÃO\tNº COMP INSPEÇÃO\tEQUIPE\tDATA PROGRAMAÇÃO\tSI\tNOVA DATA\tQUANTIA DEFEITOS"
        text = "\n".join((head, f"{name}\tMOS-2\t100\tLM\t\t\t\t1 POSTE MT", f"{name}\tTOR-6\t200\tPO\t{(month + timedelta(days=5)).strftime('%d/%m/%Y')}\t95882\t\t3 PODAS"))
        base = (("901", "MOS-2", "100", "Substituir poste", "1"), ("902", "MOS-2", "100", "Instalar pára-raio", "2"),
                ("911", "TOR-6", "200", "Podar árvore", "1"), ("912", "TOR-6", "200", "Podar árvore", "1"), ("913", "TOR-6", "200", "Podar bambu", "2"), ("914", "TOR-6", "200", "Podar bambu", "3"), ("915", "", "", "", ""))
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            for row, (order, circuit, component, service, item) in enumerate(base, 1):
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(1,?,?,?,?)", (row, json.dumps({"AL": circuit, "Nº COMP INSPEÇÃO": component, "DESCRIÇÃO DA AÇÃO P/ DEF": service, "ORDEM DE INSPEÇÃO": "77" if item else "", "TEXTO ADICIONAL DEFEITO": item, "EQUIPE PEP": "LM"}), order, before))
            add = lambda order, day, state="", reason="": db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,created_at,updated_at) VALUES(?,?,?,?,?,?,?)", (order, team, day, state, reason, before, before))
            add("901", before, "Reprogramar", "Chuva"); add("911", inside); add("914", before, "Executado")
        send = lambda path, body, user="admin-a": self.call("/efficiency/" + path, user, body)
        self.assertEqual(send("import", {"text": text, "year": month.year}, "usuario")[0], 403)
        self.assertEqual([send("import", {"text": bad, "year": month.year})[0] for bad in ("", "a\tb\tc\td\n1\t2\t3\t4", text.replace("3 PODAS", "PODAS"), text + "\n" + text.split("\n")[1])], [400] * 4)
        status, data = send("import", {"text": text, "year": month.year})
        self.assertEqual((status, data["month"]), (200, month.isoformat()[:7]))
        rows = {item["circuit"]: item for item in data["targets"]}
        # só o poste conta no MOS-2; ele voltou e está sem data nova
        self.assertEqual([(item["order"], item["state"], item["reason"]) for item in rows["MOS-2"]["defects"]], [("901", "back", "Chuva")])
        # o defeito 1 tem duas ordens (fases) e só uma programada: continua sem programação. O já executado antes da lista não conta
        self.assertEqual([rows["TOR-6"][key] for key in ("tone", "found", "unscheduled", "planned", "missing", "si")], ["open", 2, 2, 0, 1, "95882"])
        self.assertIn("TOR-6, componente 200: 1", self.call("/admin/chat", "admin-b")[1]["messages"][-1]["text"])
        with closing(self.app.connect()) as db, db:
            for order, day in (("901", inside), ("912", inside), ("913", (month + timedelta(days=40)).isoformat())):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?)", (order, team, day, before, before))
        rows = {item["circuit"]: item for item in self.call("/my-day", "admin-a")[1]["efficiency"]["targets"]}
        self.assertEqual((rows["MOS-2"]["tone"], rows["MOS-2"]["next"]["date"], rows["TOR-6"]["tone"], rows["TOR-6"]["planned"]), ("planned", inside, "outside", 1))
        # ajuste do administrador: tirar uma ordem, ligar outra pelo número e corrigir a quantidade
        target = rows["TOR-6"]["id"]
        self.assertEqual(send("target", {"id": target, "included": ["999"]})[0], 400)
        row = next(item for item in send("target", {"id": target, "quantity": 2, "excluded": ["913"], "included": ["915"]})[1]["targets"] if item["id"] == target)
        self.assertEqual((row["found"], row["missing"], row["tone"], [item["order"] for item in row["removed"]]), (2, 0, "open", ["913"]))
        # a lista colada de novo atualiza sem duplicar nem perder o ajuste
        again = send("import", {"text": text, "year": month.year})[1]["targets"]
        self.assertEqual((len(again), next(item for item in again if item["id"] == target)["included"]), (2, ["915"]))
        with closing(self.app.connect()) as db, db: db.execute("UPDATE program_services SET status='Executado' WHERE execution_order='901' AND scheduled_date=?", (inside,))
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "planner", "team_codes": [team]})[0], 200)
        status, data = self.call("/efficiency?month=" + month.isoformat()[:7], "usuario")
        self.assertEqual((status, next(item["tone"] for item in data["targets"] if item["circuit"] == "MOS-2"), data["totals"]["done"]), (200, "done", 1))
        self.assertEqual(self.call(f"/admin/users/{self.user_ids['usuario']}/role", "admin-a", {"role": "finance"})[0], 200)
        self.assertEqual(self.call("/efficiency", "usuario")[0], 403)
        self.assertEqual([item["circuit"] for item in send("target", {"id": target, "remove": True})[1]["targets"]], ["MOS-2"])

    def test_chat_unread_messages_per_admin(self):
        self.assertEqual(self.call("/admin/chat/unread", "usuario")[0], 403)
        self.assertEqual(self.call("/admin/chat/read", "usuario", {"last_id": 1})[0], 403)
        def unread(user):
            status, data = self.call("/admin/chat/unread", user)
            self.assertEqual(status, 200)
            return data["unread"]
        start = unread("admin-b")
        self.call("/admin/chat", "admin-a", {"text": "Primeira"})
        last = self.call("/admin/chat", "admin-a", {"text": "Segunda"})[1]["id"]
        data = self.call("/admin/chat/unread", "admin-b")[1]
        self.assertEqual((data["unread"], data["latest"]["text"], data["latest"]["author"]), (start + 2, "Segunda", "admin-a"))
        # os avisos trazem as últimas de cada canal, da mais antiga à mais nova, com autor e chamado
        ticket = self.call("/feedback", "usuario", {"module": "Mapa", "kind": "improvement", "title": "Zoom", "description": "Deixar o zoom do mapa maior ao abrir a tela"})[1]["id"]
        items = self.call("/admin/chat/unread", "admin-b")[1]["items"]
        self.assertEqual([(item["channel"], item["text"]) for item in items if item["user_id"]], [("talk", "Primeira"), ("talk", "Segunda")])
        self.assertEqual((items[-1]["channel"], items[-1]["feedback_id"], items[-1]["ticket"], items[-1]["avatar"]), ("tickets", ticket, "Zoom", 0))
        self.assertEqual(set(self.call("/admin/chat", "admin-b")[1]["seen"]), {"tickets", "talk"})
        # cada chamado tem o seu ponto de leitura: ler um não marca os outros nem a conversa
        self.call("/feedback", "usuario", {"module": "Mapa", "kind": "improvement", "title": "Legenda", "description": "Mostrar a legenda do mapa sempre aberta na lateral"})
        before = self.call("/admin/chat/unread", "admin-b")[1]
        self.assertEqual(self.call("/admin/chat/read", "admin-b", {"last_id": 999999, "channel": "tickets", "ticket": ticket})[0], 200)
        after = self.call("/admin/chat/unread", "admin-b")[1]
        self.assertEqual((str(ticket) in before["tickets"], str(ticket) in after["tickets"], before["unread"] - after["unread"], after["channels"]["talk"]), (True, False, before["tickets"][str(ticket)], before["channels"]["talk"]))
        self.assertEqual(self.call("/admin/chat/read", "admin-b", {"last_id": 1, "ticket": True})[0], 400)
        self.assertEqual([person["last_id"] < last for person in self.call("/admin/chat", "admin-a")[1]["read_by"] if person["name"] == "admin-b"], [True])
        start += 1
        start += 1
        self.assertEqual(unread("admin-a"), start)
        self.assertEqual(self.call("/admin/chat/read", "admin-b", {"last_id": 999999})[0], 200)
        self.assertEqual(unread("admin-b"), 0)
        # marcar uma mensagem antiga não volta atrás, e o que chega depois conta
        self.assertEqual(self.call("/admin/chat/read", "admin-b", {"last_id": last - 1})[0], 200)
        self.assertEqual(unread("admin-b"), 0)
        self.call("/admin/chat", "admin-a", {"text": "Terceira"})
        self.assertEqual(unread("admin-b"), 1)
        for wrong in ("1", -1, None, True):
            self.assertEqual(self.call("/admin/chat/read", "admin-b", {"last_id": wrong})[0], 400)

    def test_missing_returns_in_admin_chat(self):
        team = self.app.PRIMARY_TEAMS[0]
        today = datetime.now().date()
        late, older = (today - timedelta(days=2)).isoformat(), (today - timedelta(days=9)).isoformat()
        with closing(self.app.connect()) as db, db:
            def program(order, day, status=""):
                return db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,?,?,?,?)", (order, team, day, status, day, day)).lastrowid
            program("7101", late); program("7102", older); program("7102", today.isoformat())
            program("7103", late, "Reprogramar"); program("7104", "0206-12-19"); program("7105", today.isoformat())
            returned = program("7106", late)
            db.execute("INSERT INTO service_return_history(execution_order,status,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES('7106','Executado','Teste',?,?,?,?)", (late, team, late, returned))
        self.assertEqual(self.call("/admin/chat/returns", "usuario")[0], 403)
        status, data = self.call("/admin/chat/returns", "admin-a")
        self.assertEqual(status, 200)
        items = {item["execution_order"]: item for item in data["items"]}
        self.assertEqual(set(items), {"7101", "7102", "7104"})
        self.assertEqual(items["7101"]["days_late"], 2)
        self.assertEqual(items["7102"]["newer_date"], today.isoformat())
        self.assertFalse(items["7104"]["valid_date"])
        # o aviso do bot sai uma única vez por dia
        real = self.app.datetime
        class Morning(real.datetime):
            @classmethod
            def now(cls, tz=None): return real.datetime.now(tz).replace(hour=9)
        with closing(self.app.connect()) as db, db:
            self.app.ensure_admin_chat(db)
            self.app.datetime = type("Relogio", (), {"datetime": Morning, "date": real.date, "timedelta": real.timedelta, "timezone": real.timezone})
            try:
                self.app.daily_returns_notice(db); self.app.daily_returns_notice(db)
            finally:
                self.app.datetime = real
            notices = [row[0] for row in db.execute("SELECT text FROM admin_chat WHERE text LIKE 'Retornos faltando%'")]
        self.assertEqual(len(notices), 1)
        self.assertIn("Retornos faltando: 2.", notices[0])
        self.assertNotIn("SIGA", notices[0])

    def test_impossible_schedule_dates_are_rejected(self):
        for value, valid in (("2026-12-19", True), ("0206-12-19", False), ("2206-12-19", False), ("2026-02-30", False), ("", False), (None, False)):
            self.assertEqual(self.app.plausible_schedule_date(value), valid, value)
        team = self.app.PRIMARY_TEAMS[0]
        with closing(self.app.connect()) as db, self.assertRaises(self.app.InvalidRequest):
            self.app.scheduling_conflict(db, team, "0206-12-19", None)
        columns = ["Ordem Serviço", "Equipe", "Data Programação", "Origem", "SI", "Status", "Motivo", "Observação"]
        parser = next(getattr(self.app, name) for name in dir(self.app) if name.startswith("program_sheet") and name.endswith("rows"))
        rows, issues = parser([columns, ["7201", team, "19/12/0206", "", "", "", "", ""], ["7202", team, "19/12/2026", "", "", "", "", ""]])
        self.assertEqual([row[1][0] for row in rows], ["7202"])
        self.assertIn("Confira o ano", issues[0]["message"])

    def test_report_images_follow_the_ticket(self):
        import base64
        jpeg=b"\xff\xd8\xff"+b"x"*50; image="data:image/jpeg;base64,"+base64.b64encode(jpeg).decode()
        ticket={"kind":"problem","title":"Tela","description":"Veja o print","module":"Mapa"}
        self.assertEqual(self.call("/feedback","usuario",{**ticket,"images":[image]*4})[0],400)
        self.assertEqual(self.call("/feedback","usuario",{**ticket,"images":["data:image/png;base64,"+base64.b64encode(b"PNG").decode()]})[0],400)
        self.assertEqual(self.call("/feedback/mine","usuario")[1]["items"],[])
        self.assertEqual(self.call("/feedback","usuario",{**ticket,"images":[image,image]})[0],201)
        ids=self.call("/feedback/mine","usuario")[1]["items"][0]["images"]; self.assertEqual(len(ids),2)
        self.assertEqual(self.call("/admin/chat","admin-a")[1]["messages"][-1]["feedback"]["images"],ids)
        self.assertEqual(self.call("/feedback","admin-a")[1]["items"][0]["images"],ids)
        def get(number,user):
            try:
                with urlopen(Request(f"{self.base_url}/report-images/{number}",headers={"Cookie":"sp_session="+self.tokens[user]} if user else {}),timeout=5) as r: return r.status,r.read()
            except HTTPError as error:
                with error: return error.code,None
        self.assertEqual(get(ids[0],"usuario"),(200,jpeg)); self.assertEqual(get(ids[0],"admin-b"),(200,jpeg)); self.assertEqual(get(ids[0],None)[0],401)
        # Imagem do chat: só administradores; comando não leva imagem; limpar a conversa apaga só as dela.
        self.assertEqual(self.call("/admin/chat","admin-a",{"text":"/hoje","images":[image]})[0],400)
        self.assertEqual(self.call("/admin/chat","admin-a",{"text":"","images":[image]})[0],200)
        message=[m for m in self.call("/admin/chat","admin-b")[1]["messages"] if m["user_id"]][-1]; self.assertEqual(message["text"],"(imagem)")
        self.assertEqual(get(message["images"][0],"usuario")[0],404); self.assertEqual(get(message["images"][0],"admin-b")[0],200)
        self.assertEqual(self.call("/admin/chat/clear","admin-a",{})[0],200)
        self.assertEqual(get(message["images"][0],"admin-b")[0],404); self.assertEqual(get(ids[1],"admin-b")[0],200)

    def test_admin_chat_is_admin_only(self):
        self.assertEqual(self.call("/admin/chat","admin-a",{"text":"  Bom dia, equipe  "})[0],200)
        self.assertEqual(self.call("/admin/chat","admin-a",{"text":""})[0],400)
        self.assertEqual(self.call("/admin/chat","admin-a",{"text":"x"*2001})[0],400)
        status,data=self.call("/admin/chat?after=0","admin-a")
        self.assertEqual((status,[m["text"] for m in data["messages"]]),(200,["Bom dia, equipe"]))
        last=data["messages"][-1]["id"]
        self.assertEqual(self.call(f"/admin/chat?after={last}","admin-a")[1]["messages"],[])
        self.assertEqual(self.call("/admin/chat","usuario")[0],403)
        self.assertEqual(self.call("/admin/chat","usuario",{"text":"oi"})[0],403)

        # relato novo aparece no chat para alguém assumir
        self.assertEqual(self.call("/feedback","usuario",{"kind":"problem","title":"Mapa lento","description":"Demora a abrir","module":"Mapa"})[0],201)
        message=self.call(f"/admin/chat?after={last}","admin-a")[1]["messages"][-1]
        self.assertEqual((message["user_id"],message["feedback"]["title"],message["feedback"]["assigned_to"]),(0,"Mapa lento",""))
        self.assertIn("Quem assume?",message["text"])
        self.assertEqual((message["feedback"]["description"],message["feedback"]["module"],message["feedback"]["resolution"]),("Demora a abrir","Mapa",""))
        fid=message["feedback_id"]
        request=Request(f"{self.base_url}/feedback/{fid}",json.dumps({"status":"in_progress","claim":True}).encode(),
            {"Content-Type":"application/json","Cookie":"sp_session="+self.tokens["admin-a"]},method="PUT")
        with urlopen(request,timeout=5) as response: self.assertEqual(response.status,200)
        notice=self.call(f"/admin/chat?after={message['id']}","admin-a")[1]["messages"]
        self.assertEqual(len(notice),1)
        self.assertIn("assumiu o relato #"+str(fid),notice[0]["text"])
        self.assertEqual(notice[0]["feedback"]["status"],"in_progress")
        self.assertTrue(notice[0]["feedback"]["assigned_to"])

        # passar o relato para outro admin e ver quem está online
        status,data=self.call(f"/admin/chat?after={notice[0]['id']}","admin-a")
        others=[a for a in data["admins"] if a["id"]!=data["me"]]
        self.assertTrue(others)
        self.assertIn(data["me"],[p["id"] for p in data["online"]])
        def put(body):
            req=Request(f"{self.base_url}/feedback/{fid}",json.dumps(body).encode(),
                {"Content-Type":"application/json","Cookie":"sp_session="+self.tokens["admin-a"]},method="PUT")
            try:
                with urlopen(req,timeout=5) as response: return response.status
            except HTTPError as error: return error.code
        self.assertEqual(put({"status":"in_progress","assign_to":others[0]["id"]}),200)
        moved=self.call(f"/admin/chat?after={notice[0]['id']}","admin-a")[1]["messages"]
        self.assertIn("passou o relato #"+str(fid)+" para "+others[0]["name"],moved[-1]["text"])
        self.assertEqual(moved[-1]["feedback"]["assigned_to"],others[0]["name"])
        self.assertEqual(put({"status":"in_progress","assign_to":999999}),400)
        self.assertIn("online",self.call("/admin/notifications","admin-a")[1])
        self.assertEqual(moved[-1]["author"],"Bot do Sistema")

        # foto de perfil: só JPG pequeno, aparece no chat e pode ser removida
        import base64
        jpeg="data:image/jpeg;base64,"+base64.b64encode(b"\xff\xd8\xff\xe0"+b"0"*100).decode()
        self.assertEqual(self.call("/account/avatar","admin-a",{"image":"data:image/png;base64,iVBORw0KGgo="})[0],400)
        self.assertEqual(self.call("/account/avatar","admin-a",{"image":jpeg})[0],200)
        me=self.call("/admin/chat?after=0","admin-a")[1]
        self.assertIn(str(me["me"]),{str(k) for k in me["avatars"]})
        req=Request(f"{self.base_url}/avatars/{me['me']}",headers={"Cookie":"sp_session="+self.tokens["usuario"]})
        with urlopen(req,timeout=5) as response: self.assertTrue(response.read().startswith(b"\xff\xd8\xff"))
        self.assertEqual(self.call("/account/avatar","admin-a",{"image":""})[0],200)
        self.assertNotIn(str(me["me"]),{str(k) for k in self.call("/admin/chat?after=0","admin-a")[1]["avatars"]})

        # /limpar apaga tudo, deixa só o aviso do bot e muda a marca do chat
        self.assertEqual(self.call("/admin/chat/clear","usuario",{})[0],403)
        old_epoch=me["epoch"]
        self.assertGreater(self.call("/admin/chat/clear","admin-a",{})[1]["removed"],0)
        after=self.call("/admin/chat?after=0","admin-a")[1]
        # a conversa some; a história dos chamados continua no canal dela
        talk=[m for m in after["messages"] if m["channel"]=="talk"]
        self.assertEqual([m["author"] for m in talk],["Bot do Sistema"])
        self.assertIn("limpou a conversa",talk[0]["text"])
        self.assertEqual({m["feedback_id"] for m in after["messages"] if m["channel"]=="tickets"},{fid})
        self.assertNotEqual(after["epoch"],old_epoch)

        # sair da lista de online ao fechar a página
        self.assertEqual(self.call("/presence/offline","usuario",{})[0],200)
        self.assertNotIn("Usuário",[p["role"] for p in self.call("/admin/notifications","admin-a")[1]["online"]])

    def test_same_reason_with_other_spelling_counts_once(self):
        app = self.app
        listed = re.search(r"RETURN_REASONS=\[(.*?)\]", (Path(__file__).resolve().parents[2] / "src/teamKinds.ts").read_text(encoding="utf-8")).group(1)
        for name in re.findall(r"'([^']+)'", listed): self.assertEqual(list(app.reason_parts(name.upper()).values()), [name])
        self.assertEqual(app.reason_label({}, "Fio 6, Movido Emergencial"), app.reason_label({}, "movido emergencial,FIO 6"))
        team = app.PRIMARY_TEAMS[0]
        reasons = ("Movido Emergencial", "Movido emergencial", "Poste Podre / Poste torto", "POSTE PODRE", "Figueira", "figueira", "")
        with closing(app.connect()) as db, db:
            for index, reason in enumerate(reasons):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,created_at,updated_at) VALUES(?,?,'2026-12-21','Não executado',?,'2026-12-20','2026-12-20')", (str(6001000031 + index), team, reason))
            report = app.weekly_report(db, "2026-12-21", "2026-12-27")
        self.assertEqual({item["label"]: item["count"] for item in report["reasons"]}, {"Movido emergencial": 2, "Poste podre": 2, "Figueira": 2, "Motivo não informado": 1})

    def test_reports_filter_by_package(self):
        team = self.app.PRIMARY_TEAMS[0]
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            for row, (order, pack, status) in enumerate((("9401", "PLANO_A", "Executado"), ("9402", "PLANO_A", "Não executado"), ("9403", "PLANO_B", "Não executado")), 9401):
                source = json.dumps({"Pacote_Mês": pack, "ORIGEM": "PLANO DE MANUTENÇÃO"})
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(1,?,?,?,'2025-05-01')", (row, source, order))
                db.execute("INSERT INTO program_services(execution_order,origin,team_code,scheduled_date,status,reason,created_at,updated_at) VALUES(?,'PLANO DE MANUTENÇÃO',?,'2025-05-06',?,?,'x','x')", (order, team, status, "Fio 6" if status != "Executado" else ""))
        self.assertEqual(self.call("/extra-demands", "admin-a", {"team_code": team, "completion_date": "2025-05-06", "status": "Executado", "anomaly_description": "Poste"})[0], 201)
        def totals(*packs):
            found = []
            for path in ("daily?date=2025-05-06", "weekly?start=2025-05-05&end=2025-05-11"):
                report = self.call("/reports/" + path + "".join("&pack=" + pack for pack in packs), "admin-a")[1]
                self.assertEqual(report["packages"][:2], ["PLANO_A", "PLANO_B"])
                found.append((report["totals"]["scheduled"], report["totals"]["executed"], report["totals"]["extra"], report["plan"]["period_total"]))
            self.assertEqual(found[0], found[1])
            return found[0]
        self.assertEqual([totals(), totals("PLANO_A"), totals("PLANO_B"), totals("PLANO_A", "PLANO_B"), totals("NADA")],
                         [(3, 1, 1, 3), (2, 1, 0, 2), (1, 0, 0, 1), (3, 1, 0, 3), (0, 0, 0, 0)])
        plan = self.call("/reports/daily?date=2025-05-06&pack=PLANO_A", "admin-a")[1]["plan"]
        self.assertEqual((plan["total"], plan["executed"]), (2, 1))
        month = self.call("/reports/reasons?month=2025-05&pack=PLANO_B", "admin-a")[1]
        self.assertEqual((month["scheduled"], month["lost"]), (1, 1))
        items = self.call("/reports/reason-orders?start=2025-05-06&end=2025-05-06&reason=Fio+6&pack=PLANO_B", "admin-a")[1]["items"]
        self.assertEqual([item["order"] for item in items], ["9403"])
        self.assertEqual(self.call("/reports/daily?date=2025-05-06&pack=" + "x" * 90, "admin-a")[0], 400)

    def test_reason_opens_the_orders_counted_in_the_report(self):
        team, other = self.app.PRIMARY_TEAMS[:2]
        source = json.dumps({"DESCRIÇÃO DA AÇÃO P/ DEF": "Substituir poste", "PRIO DEF": "P1", "Pacote_Mês": "PLANO_MARÇO", "AL": "OSO1-12"})
        rows = [("9301", team, "2025-03-03", "Reprogramar", "Sem acesso"), ("9301", team, "2025-03-10", "Não executado", "POSTE PODRE, Fio 6"),
                ("9301", other, "2025-03-10", "Não executado", "Poste podre"), ("9301", team, "2025-04-01", "Executado", ""),
                ("9302", team, "2025-03-11", "Não executado", ""), ("9302", team, "2099-01-05", "", "")]
        with closing(self.app.connect()) as db, db:
            db.execute("PRAGMA foreign_keys=OFF")
            db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(1,9301,?,'9301','2025-03-01')", (source,))
            db.executemany("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,created_at,updated_at) VALUES(?,?,?,?,?,'x','x')", rows)
            weekly = self.app.weekly_report(db, "2025-03-10", "2025-03-16")["reasons"]
        def orders(query, user="admin-a"):
            return self.call("/reports/reason-orders?" + urlencode(query, doseq=True), user)
        week = {"start": "2025-03-10", "end": "2025-03-16"}
        for reason in weekly:
            self.assertEqual(len(orders({**week, "reason": reason["label"]})[1]["items"]), reason["count"], reason)
        month = {"start": "2025-03-01", "end": "2025-03-31", "monthly": 1}
        for reason in self.call("/reports/reasons?month=2025-03", "admin-a")[1]["reasons"]:
            self.assertEqual(len(orders({**month, "reason": reason["reason"]})[1]["items"]), reason["total"], reason)
        self.assertEqual(len(orders({**week, "reason": [reason["label"] for reason in weekly]})[1]["items"]), 3)
        item = orders({**week, "reason": "Poste podre"})[1]["items"][0]
        # Duas equipes no mesmo dia contam uma vez; a data futura não conta como já programada.
        self.assertEqual([item[key] for key in ("order", "defect", "priority", "pack", "times", "done")], ["9301", "Substituir poste", "P1", "PLANO MARÇO", 3, "2025-04-01"])
        item = orders({**week, "reason": "Motivo não informado"})[1]["items"][0]
        self.assertEqual([item[key] for key in ("order", "defect", "times", "next")], ["9302", "", 1, "2099-01-05"])
        self.assertEqual([orders({**week})[0], orders({"start": "x", "end": "", "reason": "Fio 6"})[0]], [400, 400])

    def test_outside_team_in_extra_demand_counts_in_report_only(self):
        self.assertEqual(self.call("/teams", "admin-a", {"code": "rs-poa-o099m"})[0], 200)
        before = self.call("/calendar?start=2026-12-21&end=2026-12-27", "admin-a")[1]["teams"]
        extra = {"team_code": "RS-POA-O099M", "completion_date": "2026-12-22", "status": "Executado", "anomaly_description": "Poste"}
        status, created = self.call("/extra-demands", "admin-a", extra)
        self.assertEqual(status, 201)
        changes = {"items": [{"id": created["id"], "changes": {"si": "77"}}]}
        self.assertEqual(self.call("/extra-demands/bulk", "admin-a", changes)[0], 200)
        with closing(self.app.connect()) as db:
            report = self.app.weekly_report(db, "2026-12-21", "2026-12-27")
        rows = {row["team"]: row for row in report["teams"]}
        self.assertEqual((rows["RS-POA-O099M"]["extra"], rows["RS-POA-O099M"]["extra_executed"]), (1, 1))
        self.assertEqual(self.call("/calendar?start=2026-12-21&end=2026-12-27", "admin-a")[1]["teams"], before)

    def test_rescheduled_order_shows_previous_field_return(self):
        team = self.app.PRIMARY_TEAMS[0]; order = "6001000051"
        with closing(self.app.connect()) as db, db:
            ids = [db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,observation,created_at,updated_at) VALUES(?,?,?,?,?,?,'2026-12-20','2026-12-20')", (order, team, day, *back)).lastrowid
                   for day, back in (("2026-12-21", ("Reprogramar", "Sem acesso", "Portão fechado")), ("2026-12-28", ("", "", "")), ("2026-12-14", ("", "", "")))]
            db.execute("INSERT INTO service_return_history(execution_order,status,reason,observation,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,'Reprogramar','Sem acesso','Portão fechado','tester','2026-12-21',?,'2026-12-21',?)", (order, team, ids[0]))
        expected = {"status": "Reprogramar", "reason": "Sem acesso", "observation": "Portão fechado", "team_code": team, "scheduled_date": "2026-12-21"}
        for url in ("/program-services/page?q=" + order, "/calendar?start=2026-12-14&end=2026-12-28"):
            rows = {row["id"]: row.get("last_return") for row in self.call(url, "admin-a")[1]["services"]}
            # O retorno só aparece depois dele: nem no próprio agendamento, nem em um dia anterior.
            self.assertEqual([rows[i] for i in ids], [None, expected, None])

    def test_ups_by_team_and_day_in_service_list_and_calendar(self):
        team, other = self.app.PRIMARY_TEAMS[:2]; orders = ("6001000021", "6001000022", "6001000023")
        self.preview("ups", orders=orders)
        for item, units in zip(self.app._google_previews["ups"]["items"], ("2,64", "3", "")): item["data"]["QTD UPS"] = units
        self.assertEqual(self.commit("ups")[0], 200)
        with closing(self.app.connect()) as db, db:
            for order, code, status in ((orders[0], team, "Executado"), (orders[1], team, ""), (orders[2], team, ""), (orders[1], other, "")):
                db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,created_at,updated_at) VALUES(?,?,'2026-12-21',?,'2026-12-20','2026-12-20')", (order, code, status))
        page = lambda filters: self.call("/program-services/page?filters=" + quote(json.dumps(filters)), "admin-a")[1]
        self.assertIsNone(page({})["ups_days"])
        days = {row["team"]: row for row in page({"scheduled_date": ["2026-12-21"]})["ups_days"]}
        self.assertEqual({k: days[team][k] for k in ("date", "services", "ups", "executed_ups", "missing")}, {"date": "2026-12-21", "services": 3, "ups": 5.64, "executed_ups": 2.64, "missing": 1})
        self.assertEqual((days[other]["ups"], days[other]["executed_ups"]), (3.0, 0.0))
        services = self.call("/calendar?start=2026-12-21&end=2026-12-21", "admin-a")[1]["services"]
        self.assertEqual({row["lookup"]["qtd_ups"] for row in services}, {"2.64", "3", None})

    def test_bulk_return_selection_brings_recorded_observation(self):
        team = self.app.PRIMARY_TEAMS[0]
        with closing(self.app.connect()) as db, db:
            pid = db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,status,reason,observation,created_at,updated_at) VALUES('6001000009',?,'2026-12-21','Reprogramar','Chuva','Voltar com o caminhão','2026-12-20','2026-12-20')", (team,)).lastrowid
        status, data = self.call("/program-services/selection", "admin-a", {"ids": [pid]})
        row = data["services"][0]
        self.assertEqual((status, row["status"], row["reason"], row["observation"]), (200, "Reprogramar", "Chuva", "Voltar com o caminhão"))

    def test_pause_always_warns_people_first(self):
        tools = str(Path(__file__).resolve().parents[2] / "ferramentas")
        with patch.object(sys, "path", [tools, *sys.path]):
            import controle_servidor as control
        with TemporaryDirectory() as folder:
            data = Path(folder); notice = data / "aviso_reinicio.json"
            for answers, waits, warned, cancelled in (([None, 30, 0], 2, True, False), ([20, 0], 1, False, False), ([0], 0, False, False), ([None, None], 1, True, True)):
                notice.unlink(missing_ok=True); replies = iter(answers)
                with patch.object(control, "server_ready", return_value=True), patch.object(control, "notice_left", side_effect=lambda port: next(replies)), \
                        patch.object(control.time, "sleep") as sleep, patch("builtins.print"):
                    if cancelled: self.assertRaises(RuntimeError, control.warn_before_pause, data, 1)
                    else: control.warn_before_pause(data, 1)
                self.assertEqual((sleep.call_count, notice.is_file()), (waits, warned))

    def test_siga_integration_was_removed_and_kept_history(self):
        team = self.app.PRIMARY_TEAMS[0]
        self.preview("map", orders=("6001000001",))
        self.app._google_previews["map"]["items"][0]["data"].update({"LATITUDE DEFEITO": "-29,9", "LONGITUDE DEFEITO": "-50,1"})
        self.assertEqual(self.commit("map")[0], 200)
        launch = self.call("/program-services/bulk-preview?orders=6001000001%0A999", "admin-a")[1]["items"]
        self.assertEqual(launch[0]["data"]["coordinates"], [-29.9, -50.1])
        self.assertIsNone(launch[1]["data"])
        with closing(self.app.connect()) as db, db:
            db.execute("INSERT INTO program_services(execution_order,team_code,scheduled_date,created_at,updated_at) VALUES(?,?,?,?,?)", ("6001000001", team, "2026-12-21", "2026-12-20", "2026-12-20"))
            db.execute("INSERT INTO siga_activities(aid,execution_order,team_code,activity_date,status,updated_at) VALUES('81','6001000001',?,'2026-12-21','concluído','2026-12-21')", (team,))
        status, data = self.call("/map/services?start=2026-12-21&end=2026-12-21", "admin-a")
        self.assertEqual((status, data["points"][0]["lat"], data["points"][0]["lng"]), (200, -29.9, -50.1))
        self.assertFalse([key for key in (*data, *data["points"][0]) if "siga" in key or key == "photos"])
        body = json.dumps({"activities": [{"aid": "82", "order": "6001000001", "team": team, "date": "2026-12-21", "status": "concluído"}]}).encode()
        with self.assertRaises(HTTPError) as gone:
            urlopen(Request(self.base_url + "/integrations/siga", body, {"Content-Type": "application/json", "X-Integracao-Chave": "x", "Origin": "chrome-extension://teste"}), timeout=5)
        with gone.exception: self.assertIn(gone.exception.code, (401, 403, 404))
        with closing(self.app.connect()) as db:
            self.assertEqual([row[0] for row in db.execute("SELECT aid FROM siga_activities")], ["81"])
        events = self.call("/services/timeline?os=6001000001", "admin-a")[1]["items"]
        self.assertIn("SIGA", [event["actor"] for event in events])

    def test_concurrent_retry_and_persisted_receipt(self):
        self.preview("current")
        barrier = Barrier(2)

        def confirm():
            barrier.wait(timeout=4)
            return self.commit("current")

        with ThreadPoolExecutor(max_workers=2) as pool:
            first, second = (pool.submit(confirm) for _ in range(2))
            responses = [first.result(), second.result()]
        self.assertEqual([status for status, _ in responses], [200, 200])
        self.assertEqual(sum(body.get("replayed", False) for _, body in responses), 1)
        self.assertEqual(responses[0][1]["batch_id"], responses[1][1]["batch_id"])
        self.app._google_previews.clear()
        self.start_server()
        self.assertTrue(self.commit("current")[1]["replayed"])
        self.assertEqual(self.commit("current", "admin-b")[0], 403)
        self.assertEqual(self.commit("current", approvals=["501"])[0], 409)
        with closing(self.app.connect()) as db:
            for table in ("services", "import_batches", "google_import_receipts", "service_plan_links"):
                self.assertEqual(db.execute(f"SELECT COUNT(*) FROM {table}").fetchone()[0], 1)

    def test_stale_and_expired_previews(self):
        self.preview("fresh")
        self.preview("stale", orders=("502", "501"))
        self.preview("expired", age_minutes=46)
        self.assertEqual(self.commit("fresh")[0], 200)
        self.assertEqual(self.commit("stale")[0], 409)
        self.assertEqual(self.commit("expired")[0], 410)
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM services").fetchone()[0], 1)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM google_import_receipts").fetchone()[0], 1)

    def test_authorization_and_invalid_body(self):
        self.preview("current")
        self.assertEqual(self.commit("current", user=None)[0], 401)
        self.assertEqual(self.commit("current", "usuario")[0], 403)
        self.assertEqual(self.commit("current", "inativo")[0], 401)
        self.assertEqual(self.call("/auth/me", "usuario")[0], 200)
        self.app.ADMIN_ONLY_FLAG.touch()
        self.assertEqual(self.call("/auth/me", "usuario")[0], 403)
        self.assertEqual(self.call("/auth/me", "admin-a")[0], 200)
        self.assertEqual(self.call("/google-sheets/commit", "admin-a", b"[]")[0], 400)
        self.assertEqual(self.call("/google-sheets/commit", "admin-a", b"{")[0], 400)
        self.assertEqual(self.commit("current", approvals={})[0], 400)


    def test_failed_confirmation_rolls_back_and_can_retry(self):
        self.preview("current")
        with closing(self.app.connect()) as db, db:
            db.execute(
                "CREATE TRIGGER reject_test_receipt BEFORE INSERT ON google_import_receipts "
                "BEGIN SELECT RAISE(ABORT, 'forced failure'); END"
            )
        with self.assertLogs("planejamento", level="ERROR") as logs:
            code, response = self.commit("current")
        self.assertEqual(code, 500)
        self.assertNotIn("forced failure", response["error"])
        self.assertIn("forced failure", "\n".join(logs.output))
        with closing(self.app.connect()) as db, db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM services").fetchone()[0], 0)
            self.assertEqual(db.execute("SELECT COUNT(*) FROM import_batches").fetchone()[0], 0)
            db.execute("DROP TRIGGER reject_test_receipt")
        self.assertEqual(self.commit("current")[0], 200)

    def test_renamed_plan_is_not_a_difference(self):
        rows = [{"ORDEM DE EXECUÇÃO": order, "Pacote_Mês": pack} for order, pack in (("501", "PLANO_JANEIRO"), ("502", "PLANO_NOVEMBRO"), ("503", "PLANO_NOVEMBRO"), ("504", "PLANO_FEVEREIRO"))]
        with closing(self.app.connect()) as db, db:
            batch = db.execute("INSERT INTO import_batches(file_name,sheet_name,total_rows,created_at) VALUES('a','a',2,'2026-12-01')").lastrowid
            for line, (order, pack) in enumerate((("501", "PLANO_JANEIRO_2027"), ("502", "PLANO_OUTUBRO_2026")), 1):
                db.execute("INSERT INTO services(batch_id,source_row,source_payload,execution_order,imported_at) VALUES(?,?,?,?,'2026-12-01')",
                           (batch, line, json.dumps({"ORDEM DE EXECUÇÃO": order, "Pacote_Mês": pack}), order))
            self.app.set_app_setting(db, "plan_aliases", json.dumps({"PLANO_JANEIRO": "PLANO_JANEIRO_2027", "PLANO_NOVEMBRO": "PLANO_NOVEMBRO_2026", "PLANO_OUTUBRO": "PLANO_OUTUBRO_2026"}))
            def packs(until):
                self.app.PLAN_ALIAS_UNTIL = until
                items, counts = self.app.build_google_preview(db, rows)
                return counts["same_count"], {item["execution_order"]: item["data"]["Pacote_Mês"] for item in items}
            limit = self.app.PLAN_ALIAS_UNTIL
            try:
                self.assertEqual(packs("9999"), (1, {"502": "PLANO_NOVEMBRO_2026", "503": "PLANO_NOVEMBRO_2026", "504": "PLANO_FEVEREIRO"}))
                self.assertEqual(packs("2000"), (1, {"502": "PLANO_NOVEMBRO", "503": "PLANO_NOVEMBRO", "504": "PLANO_FEVEREIRO"}))
            finally:
                self.app.PLAN_ALIAS_UNTIL = limit

    def test_only_approved_updates_are_applied(self):
        self.preview("initial", orders=("501", "503"))
        self.assertEqual(self.commit("initial")[0], 200)
        self.preview("update", orders=("502",))
        preview = self.app._google_previews["update"]
        preview["items"].append({
            "kind": "update", "execution_order": "501",
            "data": {"Pacote_Mês": "Fevereiro"},
            "_old_snapshot": {"Pacote_Mês": "Janeiro"},
        })
        preview["items"].append({
            "kind": "update", "execution_order": "503",
            "data": {"Pacote_Mês": "Março"},
            "_old_snapshot": {"Pacote_Mês": "Janeiro"},
        })
        preview["counts"]["changed_count"] = 2
        code, result = self.commit("update", approvals=["501"])
        self.assertEqual(code, 200)
        self.assertEqual((result["inserted"], result["updated"], result["skipped_updates"]), (1, 1, 1))
        self.assertTrue(self.commit("update", approvals=["501", "501"])[1]["replayed"])
        with closing(self.app.connect()) as db:
            self.assertEqual(db.execute("SELECT COUNT(*) FROM service_edit_history").fetchone()[0], 1)
