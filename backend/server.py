from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, parse_qs, unquote, quote
import logging
from logging.handlers import RotatingFileHandler
import functools, mimetypes, os, secrets, hashlib, hmac, threading
from contextlib import closing, contextmanager
from collections import deque
from calendar import monthrange
from http.cookies import SimpleCookie
from pathlib import Path
from decimal import Decimal, ROUND_HALF_UP
from io import BytesIO
import gzip, zlib
from xml.sax.saxutils import escape
from zipfile import ZipFile, ZIP_DEFLATED
import subprocess
import sqlite3, json, datetime, re, sys, time, unicodedata, uuid, base64, math, heapq

BASE=Path(__file__).resolve().parent
DATA_DIR=BASE.parent/'dados'; DATA_DIR.mkdir(exist_ok=True)
ADMIN_ONLY_FLAG=DATA_DIR/'somente_administradores.flag'
MAINTENANCE_FLAG=DATA_DIR/'manutencao.flag'
ADMIN_ONLY_MESSAGE='Acesso temporariamente restrito aos administradores.'
DB=DATA_DIR/'planejamento.db'; HOST,PORT=os.environ.get('PLANEJAMENTO_BIND_HOST','0.0.0.0'),8766
SECURE_COOKIES=os.environ.get('PLANEJAMENTO_SECURE_COOKIES','0')=='1'
WEB_DIR=BASE/'dist'
mimetypes.add_type('application/manifest+json','.webmanifest')
STARTED=time.time()
RESTART_NOTICE=DATA_DIR/'aviso_reinicio.json'
def built_version():
 # Lida uma vez, na partida: as páginas só trocam de versão depois que o servidor também trocou.
 try: return str(json.loads((WEB_DIR/'version.json').read_text(encoding='utf-8'))['version'])
 except (OSError,ValueError,KeyError,TypeError): return ''
WEB_VERSION=built_version()

def restart_in():
 """Segundos até o reinício avisado, ou None. O aviso deixa de valer quando o servidor reinicia."""
 try: notice=json.loads(RESTART_NOTICE.read_text(encoding='utf-8')); created,moment=float(notice['created']),float(notice['at'])
 except (OSError,ValueError,KeyError,TypeError): return None
 now=time.time()
 return max(0,math.ceil(moment-now)) if created>STARTED and now<moment+300 else None

def announce_restart(minutes):
 if not minutes: RESTART_NOTICE.unlink(missing_ok=True); return
 now=time.time(); temp=RESTART_NOTICE.with_suffix('.tmp')
 temp.write_text(json.dumps({'created':now,'at':now+minutes*60}),encoding='utf-8'); temp.replace(RESTART_NOTICE)
GOOGLE_SERVICE_ACCOUNT_FILE=BASE.parent/'secrets'/'google_sheets_service_account.json'
DEFAULT_GOOGLE_SHEET_ID=''  # Configure a planilha pelo painel administrativo
DEFAULT_GOOGLE_SHEET_GID='0'
# Mapeamento oficial por posição fixa da planilha (A:Z). A coluna L, chamada
# SITE na origem, é apresentada no sistema como DESCRIÇÃO DA AÇÃO P/ DEF.
# GEO NOVO é um campo interno editável; S e Y são ignoradas.
GOOGLE_SHEET_COLUMN_MAP=(
 (0,'Pacote_Mês'),                 # A - PACOTE/MÊS
 (1,'INDEXAÇÃO'),                 # B
 (2,'ORDEM DE EXECUÇÃO'),         # C
 (3,'ORDEM DE INSPEÇÃO'),         # D
 (4,'NOTA DA ORDEM'),             # E
 (5,'DATA INSPEÇÃO'),             # F
 (6,'PRIO DEF'),                  # G
 (7,'CLASSE DO ALVO'),            # H
 (8,'AL'),                        # I
 (9,'Nº COMP INSPEÇÃO'),          # J
 (10,'TEXTO ADICIONAL DEFEITO'),   # K
 (11,'DESCRIÇÃO DA AÇÃO P/ DEF'), # L - SITE, passa a ser descrição da ação
 (12,'GEO ANTIGO'),                # M - GPS
 (13,'qtd_def'),                  # N - QTD_DEF (compatibilidade interna)
 (14,'EQUIPE APONTAMENTO INSPETOR'), # O
 (15,'EQUIPE PEP'),               # P
 (16,'ROTA'),                     # Q
 (17,'QTD UPS'),                  # R - substitui STATUS EXECUÇÃO
 (19,'OBSERVAÇÕES'),              # T
 (20,'LATITUDE DEFEITO'),         # U
 (21,'LONGITUDE DEFEITO'),        # V
 (22,'BARRAMENTO'),               # W
 (23,'CONJUNTO'),                 # X
 (25,'ORIGEM'),                   # Z
)
GOOGLE_SHEET_PUBLIC_HEADERS=[field for _,field in GOOGLE_SHEET_COLUMN_MAP]
# Campo interno editável no sistema; não vem da planilha de origem.
GOOGLE_SHEET_PUBLIC_HEADERS.insert(GOOGLE_SHEET_PUBLIC_HEADERS.index('GEO ANTIGO')+1,'GEO NOVO')
GOOGLE_PREVIEW_TTL=datetime.timedelta(minutes=45)
LOGGER=logging.getLogger("planejamento")
_google_previews={}
_google_previews_lock=threading.Lock()
_emergency_calendar_lock=threading.Lock()
_emergency_calendar_cache=None
EMERGENCY_SPREADSHEET_ID='1QWdVWbsQAYShuAL-Tb9uwNS_IuTprG9MXKMrS-ktQsI'
EMERGENCY_SHEET_GID=2029186526
MEASUREMENT_SPREADSHEET_ID='1-mBFlT5jZnY3h8LQEElifVUobAXemD-utJ6tGXltbCI'
MEASUREMENT_PRODUCTION_GID=1548040447
_measurement_lock=threading.Lock()
_planning_lock=threading.Lock()
_measurement_cache={}
_sheet_saved={}  # planilha -> hora da leitura guardada, enquanto o Google não responde
_program_sync_previews={}
# Lançamento oficial: a partir desta data a programação é feita só no sistema (ver src/launch.ts).
PROGRAM_SHEET_END=datetime.date(2027,1,4)
# SQLite prepara o conjunto dos executados uma vez, usando o índice por status.
EXECUTED_ORDER_PREDICATE="""COALESCE(TRIM(s.execution_order) IN (
 SELECT TRIM(execution_order) FROM service_returns WHERE status='Executado'
),0)"""
SESSION_HOURS=12
SESSION_IDLE_MINUTES=30
AUTH_WINDOW_SECONDS=300
_auth_attempts={}
_auth_attempts_lock=threading.Lock()
PASSWORD_ITERATIONS=310000
_request_context=threading.local()
# Quem usou o sistema por último (memória do servidor): id do usuário -> horário.
# Online = ativo no último minuto; a página confirma a presença a cada 20 s e avisa ao fechar.
LAST_SEEN={}
ONLINE_SECONDS=60
def online_users(c):
 limit=time.time()-ONLINE_SECONDS
 ids=[uid for uid,seen in list(LAST_SEEN.items()) if seen>=limit]
 if not ids: return []
 rows=c.execute(f"SELECT id,display_name,role,is_primary FROM app_users WHERE status='active' AND id IN ({','.join('?'*len(ids))}) ORDER BY is_primary DESC,role,display_name",ids)
 return [{'id':r['id'],'name':r['display_name'],'role':'Administrador principal' if r['is_primary'] else 'Administrador' if r['role']=='admin' else 'Usuário'} for r in rows]
PRIMARY_TEAMS=['RS-OSO-P001M','RS-OSO-P002M','RS-OSO-P005M','RS-OSO-P006M','RS-OSO-V002M','RS-OSO-V003M','RS-OSO-T001M','RS-OSO-T002M','RS-OSO-T003M','RS-OSO-O001M','RS-OSO-O002M','RS-OSO-O003M','RS-OSO-O004M']
# Metas diárias de referência, em centavos, para evitar arredondamento na comparação.
TEAM_GOAL_WORKDAYS=22
TEAM_DAILY_GOALS={
 'RS-OSO-O001M':478476,'RS-OSO-O002M':478476,'RS-OSO-O003M':478476,'RS-OSO-O004M':478476,
 'RS-OSO-V002M':395732,'RS-OSO-V003M':395732,
 'RS-OSO-P001M':341768,'RS-OSO-P002M':341768,'RS-OSO-P005M':341768,'RS-OSO-P006M':341768,
 'RS-OSO-T001M':129512,'RS-OSO-T002M':129512,'RS-OSO-T003M':129512,
}
CALENDAR_TEAMS=tuple(dict.fromkeys([*PRIMARY_TEAMS,*TEAM_DAILY_GOALS]))
SPECIAL_TEAMS=['Viabilizador','Emergencial']

def connect():
 # Espera a vez de gravar em vez de falhar quando outra pessoa está importando ou lançando muitas ordens.
 c=sqlite3.connect(DB,timeout=25)
 c.row_factory=sqlite3.Row
 c.execute('PRAGMA foreign_keys=ON')
 return c

@contextmanager
def database():
 with closing(connect()) as c, c:
  yield c


SPECIAL_PROFILES=('planner','supervisor','viewer','finance')
WRITE_MODULES=('planning','returns','unavailability','extra_demands')
PROFILE_READ={
 '/api/auth/me','/api/account/profile','/api/account/tutorial','/api/account/appearance','/api/feedback/mine','/api/settings','/api/teams','/api/calendar','/api/unavailabilities',
 '/api/program-services/page','/api/program-services','/api/program-services/lookup','/api/program-services/points',
 '/api/program-services/bulk-preview','/api/extra-demands','/api/extra-demands/cities','/api/map/extras',
 '/api/my-day','/api/emergency-calendar','/api/services/return-history','/api/services/timeline','/api/activities','/api/map/services','/api/map/nearby','/api/map/network','/api/operations/pending','/api/calendar/route-preview','/api/shutdowns/today','/api/map/unscheduled','/api/planner-handoffs'
}
PROFILE_SUPERVISOR_READ={'/api/services','/api/services/schema','/api/services/filter-options','/api/services/data','/api/elisandro','/api/elisandro/changes','/api/bulk-change-audit'}
PROFILE_FINANCE_READ={'/api/service-prices','/api/reports/reasons','/api/reports/reason-orders','/api/reports/daily','/api/reports/weekly',
 '/api/overview','/api/measurement/production','/api/measurement/budget','/api/intelligence'}
PROFILE_PLANNING_WRITE={
 '/api/program-services','/api/program-services/bulk','/api/program-services/change-dates','/api/program-services/bulk-edit',
 '/api/program-services/schedule-pending','/api/program-services/unschedule','/api/calendar/reorder','/api/unavailabilities',
 '/api/extra-demands','/api/extra-demands/cities','/api/extra-demands/bulk','/api/planner-handoffs/return'
}

def auth_attempt(key,limit):
 now=time.monotonic()
 with _auth_attempts_lock:
  for old,(_,expiry) in list(_auth_attempts.items()):
   if expiry<=now: _auth_attempts.pop(old,None)
  if key not in _auth_attempts and len(_auth_attempts)>=10000: return False
  count,expiry=_auth_attempts.get(key,(0,now+AUTH_WINDOW_SECONDS))
  if count>=limit: return False
  _auth_attempts[key]=(count+1,expiry)
  return True

def account_profile(row):
 return {'id':row['id'],'display_name':row['display_name'],'username':row['username'],
  'role':row['role'],'profile':row['profile'],'team_codes':json.loads(row['profile_teams']),
  'can_view_values':bool(row['can_view_values']),'can_export':bool(row['can_export']),
  'write_modules':json.loads(row['write_modules']),'is_primary':bool(row['is_primary']) if 'is_primary' in row.keys() else False}

def account_profile_options(c,p,profile):
 codes=p.get('team_codes',[])
 active={r['code'] for r in c.execute('SELECT code FROM teams WHERE active=1')}
 if not isinstance(codes,list) or any(not isinstance(code,str) or code not in active for code in codes):
  raise InvalidRequest('Selecione equipes ativas.')
 if profile not in ('planner','supervisor'): codes=[]
 for name in ('can_view_values','can_export'):
  if name in p and type(p[name]) is not bool: raise InvalidRequest('Permissão inválida.')
 modules=p.get('write_modules',list(WRITE_MODULES))
 if not isinstance(modules,list) or any(not isinstance(module,str) or module not in WRITE_MODULES for module in modules):
  raise InvalidRequest('Módulos inválidos.')
 return json.dumps(sorted(set(codes))),int(p.get('can_view_values',profile in ('finance','supervisor'))),int(p.get('can_export',False)),json.dumps(sorted(set(modules)))

_runtime_started=time.monotonic()
_runtime_lock=threading.Lock()
_runtime_samples=deque(maxlen=500)
_feature_samples={key:deque(maxlen=120) for key in ('calendar','reports','services','program-services','my-day','extra-demands','unavailabilities','dashboard')}
_runtime_totals={'requests':0,'errors':0}
_recent_failures=deque(maxlen=80)  # recusas e erros recentes, para o diagnóstico dos chamados
_runtime_cpu=(time.monotonic(),time.process_time())

def runtime_metrics():
 global _runtime_cpu
 with _runtime_lock:
  now=time.monotonic(); cpu=time.process_time()
  previous_time,previous_cpu=_runtime_cpu
  cpu_percent=round(100*(cpu-previous_cpu)/max(0.01,now-previous_time),1)
  _runtime_cpu=(now,cpu)
  samples=sorted(_runtime_samples)
  features={key:{'count':len(q),'p95':round(sorted(q)[math.ceil(.95*len(q))-1],1)} for key,q in _feature_samples.items() if q}
  result={**_runtime_totals,'features':features,'uptime_seconds':int(now-_runtime_started),'cpu_percent':cpu_percent,
   'p95_ms':round(samples[max(0,math.ceil(len(samples)*.95)-1)],1) if samples else None}
 result['working_set_bytes']=None
 if os.name=='nt':
  try:
   import ctypes
   from ctypes import wintypes
   class Counters(ctypes.Structure):
    _fields_=[('cb',wintypes.DWORD),('PageFaultCount',wintypes.DWORD)]+[(name,ctypes.c_size_t) for name in ('PeakWorkingSetSize','WorkingSetSize','QuotaPeakPagedPoolUsage','QuotaPagedPoolUsage','QuotaPeakNonPagedPoolUsage','QuotaNonPagedPoolUsage','PagefileUsage','PeakPagefileUsage')]
   counters=Counters(); counters.cb=ctypes.sizeof(counters)
   handle=ctypes.windll.kernel32.GetCurrentProcess()
   if ctypes.windll.psapi.GetProcessMemoryInfo(wintypes.HANDLE(handle),ctypes.byref(counters),counters.cb):
    result['working_set_bytes']=counters.WorkingSetSize
  except (ImportError,AttributeError,OSError): pass
 return result

def security_event(c,event,ip,user_id=None):
 c.execute('INSERT INTO security_events(event,ip,user_id,created_at) VALUES(?,?,?,?)',
  (event,ip,user_id,datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')))

def security_overview(c):
 now=datetime.datetime.now(datetime.timezone.utc)
 sessions=[dict(row) for row in c.execute('''SELECT u.id,u.display_name,u.username,COUNT(*) sessions,MAX(s.last_seen_at) last_seen
  FROM app_sessions s JOIN app_users u ON u.id=s.user_id
  WHERE s.expires_at>=? AND s.last_seen_at>=? AND u.status='active' GROUP BY u.id ORDER BY last_seen DESC''',
  (now.isoformat(timespec='seconds'),(now-datetime.timedelta(minutes=SESSION_IDLE_MINUTES)).isoformat(timespec='seconds')))]
 events=[dict(row) for row in c.execute('''SELECT e.event,e.ip,e.created_at,u.username FROM security_events e
  LEFT JOIN app_users u ON u.id=e.user_id ORDER BY e.id DESC LIMIT 50''')]
 return {'sessions':sessions,'events':events}

def backup_health(now=None):
 """Confere o recibo local sem aguardar a rede na thread da interface."""
 now=now or datetime.datetime.now()
 try:
  state=json.loads((DATA_DIR/'backup_status.json').read_text(encoding='utf8'))
  if not isinstance(state,dict): raise ValueError()
  stamp=float(state.get('verified',0))
  checked=datetime.datetime.fromtimestamp(stamp) if stamp else None
  started=datetime.datetime.fromtimestamp(float(state.get('started',0)))
  # Aguarda 15 minutos após cada horário, inclusive a primeira cópia da manhã.
  cutoff=now-datetime.timedelta(minutes=15)
  due=max(cutoff.replace(hour=h,minute=30,second=0,microsecond=0)-datetime.timedelta(days=(cutoff.hour,cutoff.minute)<(h,30)) for h in range(7,18,2))
  message=''
  if state.get('status')=='error': message='Falha no backup automático. Confira a etapa e o destino.'
  elif state.get('status')=='running' and (now-started).total_seconds()>600: message='Backup interrompido ou em execução há mais de 10 minutos.'
  elif not checked or checked<due: message='Backup automático atrasado. Confira o Agendador.'
  elif not re.fullmatch(r'planejamento_auto_[0-9_]+[.]db',str(state.get('local',''))) or not (DATA_DIR/'backups'/state['local']).is_file(): message='Cópia local não encontrada.'
  second=state.get('second_verified')
  return {'verified':checked.isoformat() if checked else None,'warning':message,'same_drive':state.get('same_drive'),
          'second_verified':datetime.datetime.fromtimestamp(second).isoformat() if second else None,
          'phase':state.get('phase'),'running':state.get('status')=='running'}
 except (OSError,ValueError,TypeError,OverflowError):
  return {'warning':'Sem confirmação válida do backup automático.'}

def daily_health(c):
 day=datetime.date.today()
 since=(day-datetime.timedelta(days=6)).isoformat()
 repeated=[dict(r) for r in c.execute("""SELECT module,kind,COUNT(*) AS total FROM user_feedback
  WHERE created_at>=? GROUP BY module,kind HAVING COUNT(*)>1 ORDER BY total DESC,module LIMIT 6""",(since,))]
 return {'date':day.isoformat(),'backup':backup_health(),'recurring':repeated,
         'base':c.execute('SELECT MAX(applied_at) FROM google_import_receipts').fetchone()[0],
         'login':login_ready()}

def operational_dashboard(c):
 today=datetime.date.today().isoformat()
 metrics={}
 queries={
  'overdue':("SELECT COUNT(*) FROM program_services p WHERE scheduled_date<>'' AND scheduled_date<? AND TRIM(COALESCE(p.status,''))='' AND NOT EXISTS (SELECT 1 FROM service_return_history h WHERE h.program_service_id=p.id)",(today,)),
  'unassigned':("SELECT COUNT(*) FROM program_services WHERE TRIM(team_code)='' OR TRIM(scheduled_date)=''",()),
  'unknown_team':("SELECT COUNT(*) FROM program_services p WHERE team_code<>'' AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.code=p.team_code)",()),
  'missing_order':("SELECT COUNT(*) FROM program_services p WHERE NOT EXISTS (SELECT 1 FROM services s WHERE TRIM(s.execution_order)=+p.execution_order)",()),
  'duplicates':("SELECT COUNT(*) FROM (SELECT 1 FROM program_services WHERE scheduled_date<>'' GROUP BY execution_order,team_code,scheduled_date HAVING COUNT(*)>1)",()),
  'unassigned_accounts':("SELECT COUNT(*) FROM app_users WHERE status='active' AND profile IN ('planner','supervisor') AND profile_teams='[]'",()),
  'feedback':("SELECT COUNT(*) FROM user_feedback WHERE status<>'resolved'",())
 }
 for key,(sql,params) in queries.items(): metrics[key]=c.execute(sql,params).fetchone()[0]
 pending=[dict(row) for row in c.execute("SELECT id,execution_order,team_code,scheduled_date FROM program_services p WHERE scheduled_date<>'' AND scheduled_date<? AND TRIM(COALESCE(p.status,''))='' AND NOT EXISTS (SELECT 1 FROM service_return_history h WHERE h.program_service_id=p.id) ORDER BY scheduled_date DESC,id LIMIT 50",(today,))]
 audit=[dict(row) for row in c.execute('SELECT account,actor,changed_at,before_json,after_json FROM permission_audit ORDER BY id DESC LIMIT 20')]
 backups=sorted((DATA_DIR/'backups').glob('*.db'),key=lambda p:p.stat().st_mtime,reverse=True)
 backup=None
 if backups:
  stat=backups[0].stat()
  backup={'name':backups[0].name,'modified':datetime.datetime.fromtimestamp(stat.st_mtime,datetime.timezone.utc).isoformat(),'bytes':stat.st_size}
 monitor={'snapshot':None,'events':[],'recovery':[],'resource':None}
 monitor_path=DATA_DIR/'monitor.db'
 if monitor_path.is_file():
  try:
   with closing(sqlite3.connect(monitor_path.resolve().as_uri()+'?mode=ro',uri=True,timeout=1)) as m:
    m.row_factory=sqlite3.Row
    tables={r[0] for r in m.execute("SELECT name FROM sqlite_master WHERE type='table'")}
    if 'operational_snapshots' in tables:
     row=m.execute('SELECT checked_at,status FROM operational_snapshots ORDER BY id DESC LIMIT 1').fetchone()
     monitor['snapshot']=dict(row) if row else None
    if 'agent_analyses' in tables:
     row=m.execute('SELECT checked_at,status,analysis FROM agent_analyses ORDER BY id DESC LIMIT 1').fetchone()
     if row: monitor['agent']=dict(row)
    if 'resource_samples' in tables:
     row=m.execute('SELECT checked_at,latency_ms,cpu_percent,working_set_bytes,p95_ms FROM resource_samples ORDER BY id DESC LIMIT 1').fetchone()
     if row: monitor['resource']=dict(row)
    if 'availability_events' in tables:
     monitor['events']=[dict(r) for r in m.execute('SELECT state,checked_at FROM availability_events ORDER BY id DESC LIMIT 10')]
    if 'recovery_attempts' in tables:
     monitor['recovery']=[dict(r) for r in m.execute('SELECT status,checked_at FROM recovery_attempts ORDER BY id DESC LIMIT 10')]
  except sqlite3.Error: monitor['unavailable']=True
 return {'daily':daily_health(c),'metrics':metrics,'pending':pending,'audit':audit,'backup':backup,'monitor':monitor,'database_bytes':DB.stat().st_size,'runtime':runtime_metrics(),'security':security_overview(c)}

PENDING_FILTERS={
 'overdue':"p.scheduled_date<>'' AND p.scheduled_date<? AND TRIM(COALESCE(p.status,''))='' AND NOT EXISTS (SELECT 1 FROM service_return_history h WHERE h.program_service_id=p.id)",
 'unassigned':"(TRIM(p.team_code)='' OR TRIM(p.scheduled_date)='')",
 'missing_order':"NOT EXISTS (SELECT 1 FROM services s WHERE TRIM(s.execution_order)=+p.execution_order)",
 'duplicates':"p.scheduled_date<>'' AND EXISTS (SELECT 1 FROM program_services other WHERE other.execution_order=p.execution_order AND other.team_code=p.team_code AND other.scheduled_date=p.scheduled_date AND other.id<>p.id)",
 'unknown_team':"p.team_code<>'' AND NOT EXISTS (SELECT 1 FROM teams t WHERE t.code=p.team_code)",
}

def pending_page(c,user,category,team,search,limit,offset):
 if category not in (*PENDING_FILTERS,'unpriced') or limit not in (10,25,50,100) or not 0<=offset<=100000:
  raise InvalidRequest('Filtro ou paginação inválida.')
 if category=='unpriced' and user.get('profile') and not user['can_view_values']:
  raise PermissionError('Seu perfil não pode visualizar a precificação.')
 clauses=[]; params=[]
 if user.get('profile') in ('planner','supervisor'):
  clauses.append("(p.team_code='' OR p.team_code IN (SELECT value FROM json_each(?)))")
  params.append(json.dumps(user['team_codes']))
 if team:
  clauses.append('p.team_code=?'); params.append(team)
 if search:
  clauses.append("instr(lower(p.execution_order || ' ' || p.team_code),lower(?))>0"); params.append(search[:100])
 if category=='unpriced':
  clauses.append("(p.scheduled_date='' OR p.scheduled_date>=?)")
  params.append((datetime.date.today()-datetime.timedelta(days=30)).isoformat())
 else:
  clauses.append(PENDING_FILTERS[category])
  if category=='overdue': params.append(datetime.date.today().isoformat())
 where=' AND '.join(clauses)
 base=' FROM program_services p WHERE '+where
 columns='SELECT p.id,p.execution_order,p.team_code,p.scheduled_date,p.status,p.revision'
 order=' ORDER BY p.scheduled_date DESC,p.id DESC'
 if category=='unpriced':
  rows=c.execute(columns+base+order,params).fetchall()
  sources=latest_service_payloads(c,(row['execution_order'] for row in rows))
  prices=service_prices(c)
  rows=[row for row in rows if (price_for(prices,(sources.get(row['execution_order']) or {}).get('DESCRIÇÃO DA AÇÃO P/ DEF')) or {}).get('program_cents') is None]
  total=len(rows); rows=rows[offset:offset+limit]
 else:
  total=c.execute('SELECT COUNT(*)'+base,params).fetchone()[0]
  rows=c.execute(columns+base+order+' LIMIT ? OFFSET ?',(*params,limit,offset)).fetchall()
  sources=latest_service_payloads(c,(row['execution_order'] for row in rows))
 return {'total':total,'items':[{**dict(row),'description':(sources.get(row['execution_order']) or {}).get('DESCRIÇÃO DA AÇÃO P/ DEF') or ''} for row in rows]}

def pending_counts(c,user,team,search):
 """Total de cada aba, pela mesma conta da lista e com o mesmo escopo de acesso."""
 seen=[*PENDING_FILTERS]+([] if user.get('profile') and not user['can_view_values'] else ['unpriced'])
 return {category:pending_page(c,user,category,team,search,10,0)['total'] for category in seen}

def coordinates(source):
 lat=parse_coordinate(source.get('LATITUDE DEFEITO'),90); lng=parse_coordinate(source.get('LONGITUDE DEFEITO'),180)
 return (lat,lng) if lat is not None and lng is not None else None

def feeder_key(value):
 """PIN7, PIN-07 e PIN-7 são o mesmo alimentador."""
 text=re.sub(r'\s','',str(value or '')).upper(); match=re.fullmatch(r'([A-Z]+)-?0*(\d+)',text)
 return f'{match[1]}-{match[2]}' if match else text

def kml_points(c,sources):
 """{ordem: posição} pelos postes do KML da rede (ferramentas/importar_kml.py), para as fontes recebidas.
 Só com GEO de número puro e no mesmo alimentador: DEL_, REV_ e VET_ seguem outra numeração e apontariam outro poste."""
 wanted={}
 for order,source in sources.items():
  match=re.fullmatch(r'0*(\d{5,})(?:\.\d+)?',str(source.get('GEO NOVO') or source.get('GEO ANTIGO') or '').strip())
  if match: wanted[order]=match[1]
 if not wanted: return {}
 poles={row['geo']:row for row in c.execute('SELECT geo,lat,lng,feeders FROM pole_positions WHERE geo IN (SELECT value FROM json_each(?))',(json.dumps(sorted(set(wanted.values()))),))}
 return {order:(poles[geo]['lat'],poles[geo]['lng']) for order,geo in wanted.items() if geo in poles and feeder_key(sources[order].get('AL')) in poles[geo]['feeders'].split(',')}

def activity_page(c,user,order='',category='',team='',start='',end='',limit=25,offset=0):
 # Os eventos são derivados do histórico operacional existente, com escopo de equipe.
 if limit not in (25,50,100) or not 0<=offset<=100000:
  raise InvalidRequest('Paginação inválida.')
 if category not in ('','planning','return','extra','unavailability','base'):
  raise InvalidRequest('Tipo de atividade inválido.')
 for value in (start,end):
  if value and program_sheet_date(value)!=value: raise InvalidRequest('Informe datas válidas.')
 if start and end and start>end: raise InvalidRequest('O início deve ser anterior ao fim.')
 scoped=user.get('profile') in ('planner','supervisor')
 params=[]; clauses=[]
 if scoped:
  clauses.append('team_code IN (SELECT value FROM json_each(?))');params.append(json.dumps(user['team_codes']))
 if order:
  clauses.append('execution_order=?');params.append(order_text(order))
 if category:
  clauses.append('category=?');params.append(category)
 if team:
  clauses.append('team_code=?');params.append(team[:100])
 if start:
  clauses.append('occurred_at>=?');params.append(start)
 if end:
  clauses.append('occurred_at<?');params.append((datetime.date.fromisoformat(end)+datetime.timedelta(days=1)).isoformat())
 where=' WHERE '+' AND '.join(clauses) if clauses else ''
 sources=["""SELECT 'schedule-'||h.id AS event_id,'planning' AS category,h.created_at AS occurred_at,
   p.execution_order,h.team_code,h.scheduled_date,h.changed_by AS actor,h.change_type AS title,
   h.status AS detail,p.id AS program_id
   FROM schedule_history h JOIN program_services p ON p.id=h.program_service_id
   WHERE h.change_type NOT IN ('Retorno de campo','Retorno de campo em massa')""",
  """SELECT 'return-'||h.id,'return',h.changed_at,h.execution_order,h.team_code,h.scheduled_date,
   h.changed_by,'Retorno de campo',h.status,h.program_service_id FROM service_return_history h""",
  """SELECT 'created-'||p.id,'planning',p.created_at,p.execution_order,p.team_code,p.scheduled_date,
   'Registro anterior','Cadastro do serviço','',p.id FROM program_services p
   WHERE NOT EXISTS(SELECT 1 FROM schedule_history h WHERE h.program_service_id=p.id)""",
  """SELECT 'extra-'||e.id,'extra',COALESCE(NULLIF(e.updated_at,''),e.created_at),e.execution_order,e.team_code,
   COALESCE(NULLIF(e.scheduled_date,''),e.completion_date),COALESCE(NULLIF(e.updated_by,''),e.created_by),
   'Demanda extra',e.status,NULL FROM extra_demands e""",
  """SELECT 'unavailable-'||u.id,'unavailability',u.created_at,'',u.team_code,u.start_date,u.created_by,
   'Indisponibilidade',u.type,NULL FROM unavailabilities u"""]
 if order:
  # Não mostra alterações anteriores de outra equipe a perfis com escopo limitado.
  if not scoped and user.get('role')=='admin':
   sources.append("""SELECT 'batch-'||a.id,'planning',a.changed_at,a.execution_order,a.team_after,'',a.actor,
     a.operation, CASE WHEN a.team_before<>a.team_after THEN a.team_before||' → '||a.team_after
     ELSE 'Edição registrada' END,NULL FROM bulk_change_audit a""")
  if c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='siga_activities'").fetchone():
   sources.append("""SELECT 'siga-'||aid,'planning',updated_at,execution_order,team_code,activity_date,
     'SIGA','Atividade de campo',status,NULL FROM siga_activities""")
 if not scoped and user.get('role')=='admin':
  sources.append("""SELECT 'base-'||e.id,'base',e.changed_at,e.execution_order,'','',e.changed_by,
   'Alteração na base',e.change_type,NULL FROM service_edit_history e""")
 query='WITH activity AS ('+' UNION ALL '.join(sources)+') SELECT * FROM activity'+where+ ' ORDER BY occurred_at DESC,event_id DESC LIMIT ? OFFSET ?'
 rows=[dict(row) for row in c.execute(query,(*params,limit+1,offset))]
 return {'items':rows[:limit],'has_more':len(rows)>limit,'offset':offset,'limit':limit}


def route_distance(first,second):
 lat1,lon1=map(math.radians,first); lat2,lon2=map(math.radians,second)
 a=math.sin((lat2-lat1)/2)**2+math.cos(lat1)*math.cos(lat2)*math.sin((lon2-lon1)/2)**2
 return 6371*2*math.asin(math.sqrt(min(1,a)))

def service_points(c,ids):
 """{id da programação: [lat, lng]} pelo GPS do defeito ou pelo poste do KML, como no Mapa."""
 if not re.fullmatch(r'[0-9]{1,18}(,[0-9]{1,18}){0,199}',ids): raise InvalidRequest('Informe de 1 a 200 programações.')
 rows=c.execute('SELECT id,execution_order FROM program_services WHERE id IN (SELECT value FROM json_each(?))',('['+ids+']',)).fetchall()
 sources=latest_service_payloads(c,(row['execution_order'] for row in rows))
 lost=kml_points(c,{order:source for order,source in sources.items() if not coordinates(source)})
 points={row['id']:coordinates(sources.get(row['execution_order']) or {}) or lost.get(row['execution_order']) for row in rows}
 return {key:point for key,point in points.items() if point}

def route_preview(c,team,date):
 if not team or program_sheet_date(date)!=date: raise InvalidRequest('Informe equipe e data válidas.')
 rows=c.execute('SELECT id,execution_order,revision FROM program_services WHERE team_code=? AND scheduled_date=? ORDER BY CASE WHEN sequence_no=0 THEN 999999 ELSE sequence_no END,id',(team,date)).fetchall()
 if len(rows)>300: raise InvalidRequest('A rota tem mais de 300 serviços. Organize-a em etapas.')
 sources=latest_service_payloads(c,(row['execution_order'] for row in rows))
 lost=kml_points(c,{order:source for order,source in sources.items() if not coordinates(source)})
 points={row['id']:coordinates(sources.get(row['execution_order']) or {}) or lost.get(row['execution_order']) for row in rows}
 original=[row['id'] for row in rows]; located=[key for key in original if points[key]]
 def length(ids):
  return sum(route_distance(points[a],points[b]) for a,b in zip(ids,ids[1:]))
 optimized=located[:1]; remaining=set(located[1:])
 while remaining:
  nearest=min(remaining,key=lambda key:(route_distance(points[optimized[-1]],points[key]),key))
  optimized.append(nearest); remaining.remove(nearest)
 before=length(located); after=length(optimized)
 if after>=before: optimized=located; after=before
 iterator=iter(optimized)
 ids=[next(iterator) if points[key] else key for key in original]
 return {'ids':ids,'revisions':{str(row['id']):row['revision'] for row in rows},'located':len(located),'missing':len(original)-len(located),
  'before_km':round(before,2),'after_km':round(after,2)}

def init_db():
 with database() as c:
  c.execute('PRAGMA journal_mode=WAL')
  ensure_siga_tables(c)
  c.executescript('''
  CREATE TABLE IF NOT EXISTS pole_positions(geo TEXT PRIMARY KEY,lat REAL NOT NULL,lng REAL NOT NULL,feeders TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS sheet_copies(name TEXT PRIMARY KEY,saved_at TEXT NOT NULL,data BLOB NOT NULL);
  CREATE TABLE IF NOT EXISTS network_feeders(feeder TEXT PRIMARY KEY,summary TEXT NOT NULL,data TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS security_events(id INTEGER PRIMARY KEY,event TEXT NOT NULL,ip TEXT NOT NULL,user_id INTEGER,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_security_events_created ON security_events(created_at);
  CREATE TABLE IF NOT EXISTS permission_audit(id INTEGER PRIMARY KEY, user_id INTEGER NOT NULL, account TEXT NOT NULL, actor TEXT NOT NULL, changed_at TEXT NOT NULL, before_json TEXT NOT NULL, after_json TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS account_tutorial(user_id INTEGER PRIMARY KEY,done INTEGER NOT NULL DEFAULT 0,dismissed INTEGER NOT NULL DEFAULT 0,last_session TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS account_appearance(user_id INTEGER PRIMARY KEY REFERENCES app_users(id) ON DELETE CASCADE,data TEXT NOT NULL,updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS assistant_log(id INTEGER PRIMARY KEY AUTOINCREMENT,step TEXT NOT NULL,feedback_id INTEGER,text TEXT NOT NULL,commit_id TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',noted_at TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS report_images(id INTEGER PRIMARY KEY AUTOINCREMENT,feedback_id INTEGER,message_id INTEGER,user_id INTEGER NOT NULL,created_at TEXT NOT NULL,data BLOB NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_report_images_feedback ON report_images(feedback_id);
  CREATE TABLE IF NOT EXISTS feedback_messages(id INTEGER PRIMARY KEY AUTOINCREMENT,feedback_id INTEGER NOT NULL,user_id INTEGER NOT NULL,author TEXT NOT NULL,text TEXT NOT NULL,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_feedback_messages_feedback ON feedback_messages(feedback_id);
  CREATE INDEX IF NOT EXISTS idx_report_images_message ON report_images(message_id);
  CREATE TABLE IF NOT EXISTS user_feedback(
   id INTEGER PRIMARY KEY, author TEXT NOT NULL, module TEXT NOT NULL,
   kind TEXT NOT NULL CHECK(kind IN ('problem','improvement')), title TEXT NOT NULL,
   description TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open'
    CHECK(status IN ('open','in_progress','resolved')),
   created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS service_price_catalog(
   description_key TEXT PRIMARY KEY,description TEXT NOT NULL,amount TEXT NOT NULL,unit TEXT NOT NULL,
   status TEXT NOT NULL,confidence TEXT NOT NULL,codes TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS program_sheet_snapshot(
   spreadsheet_id TEXT NOT NULL,execution_order TEXT NOT NULL,scheduled_date TEXT NOT NULL,
   team_code TEXT NOT NULL,snapshot_json TEXT NOT NULL,
   PRIMARY KEY(spreadsheet_id,execution_order,scheduled_date,team_code));
  CREATE TABLE IF NOT EXISTS import_batches(id INTEGER PRIMARY KEY AUTOINCREMENT,file_name TEXT NOT NULL,sheet_name TEXT,total_rows INTEGER NOT NULL,created_at TEXT NOT NULL,imported_by TEXT NOT NULL DEFAULT 'Registro anterior');
  CREATE TABLE IF NOT EXISTS service_plan_links(id INTEGER PRIMARY KEY AUTOINCREMENT,execution_order TEXT NOT NULL,package_month TEXT NOT NULL,created_at TEXT NOT NULL,UNIQUE(execution_order,package_month));
  CREATE TABLE IF NOT EXISTS service_edit_history(id INTEGER PRIMARY KEY AUTOINCREMENT,execution_order TEXT NOT NULL,old_payload TEXT NOT NULL,new_payload TEXT NOT NULL,changed_by TEXT NOT NULL,changed_at TEXT NOT NULL,change_type TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS services(id INTEGER PRIMARY KEY AUTOINCREMENT,batch_id INTEGER NOT NULL REFERENCES import_batches(id),source_row INTEGER NOT NULL,source_payload TEXT NOT NULL,execution_order TEXT,inspection_order TEXT,indexing TEXT,inspection_date TEXT,busbar TEXT,district TEXT,execution_status TEXT,executed_status TEXT,imported_at TEXT NOT NULL,UNIQUE(batch_id,source_row));
  CREATE INDEX IF NOT EXISTS idx_services_execution ON services(execution_order);
  CREATE TABLE IF NOT EXISTS teams(id INTEGER PRIMARY KEY AUTOINCREMENT,code TEXT NOT NULL UNIQUE,name TEXT NOT NULL,category TEXT NOT NULL DEFAULT 'retorno',active INTEGER NOT NULL DEFAULT 1,created_by TEXT NOT NULL DEFAULT 'Registro anterior',updated_by TEXT NOT NULL DEFAULT 'Registro anterior');
  CREATE TABLE IF NOT EXISTS program_services(id INTEGER PRIMARY KEY AUTOINCREMENT,execution_order TEXT NOT NULL,origin TEXT NOT NULL DEFAULT 'PLANO DE MANUTENÇÃO',team_code TEXT NOT NULL DEFAULT '',scheduled_date TEXT NOT NULL DEFAULT '',authorization TEXT NOT NULL DEFAULT '',status TEXT NOT NULL DEFAULT '',reason TEXT NOT NULL DEFAULT '',observation TEXT NOT NULL DEFAULT '',created_at TEXT NOT NULL,updated_at TEXT NOT NULL,sequence_no INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS schedule_history(id INTEGER PRIMARY KEY AUTOINCREMENT,program_service_id INTEGER NOT NULL REFERENCES program_services(id),team_code TEXT NOT NULL,scheduled_date TEXT NOT NULL,created_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS service_returns(id INTEGER PRIMARY KEY AUTOINCREMENT,execution_order TEXT NOT NULL UNIQUE,status TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',observation TEXT NOT NULL DEFAULT '',changed_by TEXT NOT NULL,changed_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_service_returns_status ON service_returns(status,execution_order);
  CREATE TABLE IF NOT EXISTS service_return_history(id INTEGER PRIMARY KEY AUTOINCREMENT,execution_order TEXT NOT NULL,status TEXT NOT NULL,reason TEXT NOT NULL DEFAULT '',observation TEXT NOT NULL DEFAULT '',changed_by TEXT NOT NULL,changed_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS service_base_exclusions(id INTEGER PRIMARY KEY AUTOINCREMENT,execution_order TEXT NOT NULL UNIQUE,excluded_by TEXT NOT NULL,excluded_at TEXT NOT NULL,reason TEXT NOT NULL DEFAULT 'Exclusão administrativa da Base de Dados');
  CREATE INDEX IF NOT EXISTS idx_service_base_exclusions_order ON service_base_exclusions(execution_order);
  CREATE TABLE IF NOT EXISTS unavailabilities(id INTEGER PRIMARY KEY AUTOINCREMENT,group_id TEXT NOT NULL,start_date TEXT NOT NULL,end_date TEXT NOT NULL,team_code TEXT NOT NULL,type TEXT NOT NULL,description TEXT NOT NULL,observation TEXT NOT NULL DEFAULT '',created_by TEXT NOT NULL,created_at TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_return_order ON service_return_history(execution_order);
  CREATE TABLE IF NOT EXISTS extra_demand_cities(id INTEGER PRIMARY KEY AUTOINCREMENT,name TEXT NOT NULL UNIQUE);
  CREATE TABLE IF NOT EXISTS extra_demands(
   id INTEGER PRIMARY KEY AUTOINCREMENT, locality TEXT NOT NULL DEFAULT '', occurrence TEXT NOT NULL DEFAULT '',
   nds TEXT NOT NULL DEFAULT '', team_code TEXT NOT NULL DEFAULT '', scheduled_date TEXT NOT NULL DEFAULT '', completion_date TEXT NOT NULL DEFAULT '',
   execution_order TEXT NOT NULL DEFAULT '', al TEXT NOT NULL DEFAULT '', component_no TEXT NOT NULL DEFAULT '',
   busbar TEXT NOT NULL DEFAULT '', anomaly_description TEXT NOT NULL DEFAULT '', defect_qty TEXT NOT NULL DEFAULT '',
   si TEXT NOT NULL DEFAULT '', reason_observation TEXT NOT NULL DEFAULT 'ACIONAMENTO EMERGENCIAL',
   status TEXT NOT NULL DEFAULT 'Pendente', month TEXT NOT NULL DEFAULT '',
   created_by TEXT NOT NULL, created_at TEXT NOT NULL, updated_by TEXT NOT NULL DEFAULT '', updated_at TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS report_epoch(id INTEGER PRIMARY KEY CHECK(id=1),version INTEGER NOT NULL DEFAULT 0);
  INSERT OR IGNORE INTO report_epoch(id) VALUES(1);
  CREATE TABLE IF NOT EXISTS operation_recovery(
   id TEXT PRIMARY KEY,kind TEXT NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,stamp TEXT NOT NULL,
   previous TEXT NOT NULL,current TEXT NOT NULL,restored_at TEXT NOT NULL DEFAULT '',restored_by TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS bulk_change_audit(
   id INTEGER PRIMARY KEY AUTOINCREMENT,batch_id TEXT NOT NULL,operation TEXT NOT NULL,actor TEXT NOT NULL,
   changed_at TEXT NOT NULL,record_id INTEGER NOT NULL,execution_order TEXT NOT NULL,occurrence TEXT NOT NULL DEFAULT '',
   team_before TEXT NOT NULL,team_after TEXT NOT NULL,before_json TEXT NOT NULL,after_json TEXT NOT NULL);
  CREATE INDEX IF NOT EXISTS idx_bulk_audit_batch ON bulk_change_audit(batch_id,id);
  CREATE INDEX IF NOT EXISTS idx_bulk_audit_date ON bulk_change_audit(changed_at);
  CREATE INDEX IF NOT EXISTS idx_extra_demand_calendar ON extra_demands(team_code,completion_date,status);
  ''')
  # Migração segura: remover unicidade da OS para permitir novos lançamentos, preservando IDs/histórico.
  table_sql=c.execute("SELECT sql FROM sqlite_master WHERE type='table' AND name='program_services'").fetchone()
  if table_sql and 'execution_order TEXT NOT NULL UNIQUE' in (table_sql['sql'] or ''):
   c.execute('PRAGMA foreign_keys=OFF')
   c.execute('''CREATE TABLE program_services_new(
    id INTEGER PRIMARY KEY AUTOINCREMENT, execution_order TEXT NOT NULL,
    origin TEXT NOT NULL DEFAULT 'PLANO DE MANUTENÇÃO', team_code TEXT NOT NULL DEFAULT '',
    scheduled_date TEXT NOT NULL DEFAULT '', authorization TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL DEFAULT '', reason TEXT NOT NULL DEFAULT '', observation TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL, sequence_no INTEGER NOT NULL DEFAULT 0)''')
   c.execute('''INSERT INTO program_services_new(id,execution_order,origin,team_code,scheduled_date,authorization,status,reason,observation,created_at,updated_at,sequence_no)
    SELECT id,execution_order,origin,team_code,scheduled_date,authorization,status,reason,observation,created_at,updated_at,sequence_no FROM program_services''')
   c.execute('DROP TABLE program_services')
   c.execute('ALTER TABLE program_services_new RENAME TO program_services')
   c.execute('CREATE INDEX IF NOT EXISTS idx_program_execution ON program_services(execution_order)')
   c.execute('PRAGMA foreign_keys=ON')
  # Novos campos de autoria: valores legados são marcados como registros anteriores.
  import_cols={r['name'] for r in c.execute('PRAGMA table_info(import_batches)').fetchall()}
  if 'imported_by' not in import_cols: c.execute("ALTER TABLE import_batches ADD COLUMN imported_by TEXT NOT NULL DEFAULT 'Registro anterior'")
  team_cols={r['name'] for r in c.execute('PRAGMA table_info(teams)').fetchall()}
  if 'created_by' not in team_cols: c.execute("ALTER TABLE teams ADD COLUMN created_by TEXT NOT NULL DEFAULT 'Registro anterior'")
  if 'updated_by' not in team_cols: c.execute("ALTER TABLE teams ADD COLUMN updated_by TEXT NOT NULL DEFAULT 'Registro anterior'")
  c.execute('CREATE TABLE IF NOT EXISTS app_settings(key TEXT PRIMARY KEY,value TEXT NOT NULL)')
  extra_cols={r['name'] for r in c.execute('PRAGMA table_info(extra_demands)').fetchall()}
  if 'scheduled_date' not in extra_cols: c.execute("ALTER TABLE extra_demands ADD COLUMN scheduled_date TEXT NOT NULL DEFAULT ''")
  if 'updated_by' not in extra_cols: c.execute("ALTER TABLE extra_demands ADD COLUMN updated_by TEXT NOT NULL DEFAULT 'Registro anterior'")
  c.executescript('''
   CREATE TABLE IF NOT EXISTS app_users(
    id INTEGER PRIMARY KEY AUTOINCREMENT, display_name TEXT NOT NULL, username TEXT NOT NULL UNIQUE COLLATE NOCASE,
    password_hash TEXT NOT NULL, role TEXT CHECK(role IN ('admin','user')),
    status TEXT NOT NULL CHECK(status IN ('pending','active','rejected','inactive')),
    created_at TEXT NOT NULL, approved_at TEXT, approved_by INTEGER REFERENCES app_users(id),
    is_primary INTEGER NOT NULL DEFAULT 0 CHECK(is_primary IN (0,1))
   );
   CREATE INDEX IF NOT EXISTS idx_app_users_status_role ON app_users(status,role);
   CREATE TABLE IF NOT EXISTS app_sessions(
    token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES app_users(id) ON DELETE CASCADE,
    created_at TEXT NOT NULL, expires_at TEXT NOT NULL, last_seen_at TEXT NOT NULL
   );
   CREATE INDEX IF NOT EXISTS idx_app_sessions_user ON app_sessions(user_id);
  ''')
  feedback_cols={r['name'] for r in c.execute('PRAGMA table_info(user_feedback)')}
  for col,decl in [('triage',"TEXT NOT NULL DEFAULT ''"),('author_user_id','INTEGER'),('assigned_to',"TEXT NOT NULL DEFAULT ''"),('resolution',"TEXT NOT NULL DEFAULT ''"),('updated_at',"TEXT NOT NULL DEFAULT ''"),('diagnostic',"TEXT NOT NULL DEFAULT ''")]:
   if col not in feedback_cols: c.execute(f'ALTER TABLE user_feedback ADD COLUMN {col} {decl}')
  ensure_efficiency(c)
  ensure_admin_chat(c)  # na partida: separa os canais antes de chegar o próximo chamado
  user_cols={r['name'] for r in c.execute('PRAGMA table_info(app_users)').fetchall()}
  if 'profile' not in user_cols:
   c.execute("ALTER TABLE app_users ADD COLUMN profile TEXT CHECK(profile IN ('planner','supervisor','viewer','finance'))")
  if 'updated_by' not in {r[1] for r in c.execute('PRAGMA table_info(unavailabilities)')}:
   c.execute("ALTER TABLE unavailabilities ADD COLUMN updated_by TEXT NOT NULL DEFAULT ''"); c.execute("ALTER TABLE unavailabilities ADD COLUMN updated_at TEXT NOT NULL DEFAULT ''")
  if 'write_modules' not in user_cols:
   c.execute("ALTER TABLE app_users ADD COLUMN write_modules TEXT NOT NULL DEFAULT '[\"planning\",\"returns\",\"unavailability\",\"extra_demands\"]'")
  if 'profile_teams' not in user_cols:
   c.execute("ALTER TABLE app_users ADD COLUMN profile_teams TEXT NOT NULL DEFAULT '[]'")
  if 'can_view_values' not in user_cols:
   c.execute('ALTER TABLE app_users ADD COLUMN can_view_values INTEGER NOT NULL DEFAULT 0')
  if 'can_export' not in user_cols:
   c.execute('ALTER TABLE app_users ADD COLUMN can_export INTEGER NOT NULL DEFAULT 0')
  if 'is_primary' not in user_cols:
   c.execute('ALTER TABLE app_users ADD COLUMN is_primary INTEGER NOT NULL DEFAULT 0')
  # Em bancos já inicializados na V1.1.44, preserva o primeiro administrador criado.
  if c.execute('SELECT COUNT(*) n FROM app_users WHERE is_primary=1').fetchone()['n']==0:
   primary=c.execute("SELECT id FROM app_users WHERE role='admin' ORDER BY id LIMIT 1").fetchone()
   if primary: c.execute('UPDATE app_users SET is_primary=1 WHERE id=?',(primary['id'],))
  c.execute('''CREATE TRIGGER IF NOT EXISTS protect_primary_admin_delete
   BEFORE DELETE ON app_users WHEN OLD.is_primary=1
   BEGIN SELECT RAISE(ABORT,'A conta principal do sistema não pode ser excluída.'); END''')
  hcols={r['name'] for r in c.execute('PRAGMA table_info(schedule_history)').fetchall()}
  for col,decl in [('status',"TEXT NOT NULL DEFAULT ''"),('reason',"TEXT NOT NULL DEFAULT ''"),('changed_by',"TEXT NOT NULL DEFAULT 'Registro anterior'"),('change_type',"TEXT NOT NULL DEFAULT 'Programação'")]:
   if col not in hcols: c.execute(f'ALTER TABLE schedule_history ADD COLUMN {col} {decl}')
  pscols={r['name'] for r in c.execute('PRAGMA table_info(program_services)').fetchall()}
  if 'sequence_no' not in pscols: c.execute('ALTER TABLE program_services ADD COLUMN sequence_no INTEGER NOT NULL DEFAULT 0')
  if 'revision' not in pscols: c.execute('ALTER TABLE program_services ADD COLUMN revision INTEGER NOT NULL DEFAULT 1')
  if 'support_teams' not in pscols:
   c.execute("ALTER TABLE program_services ADD COLUMN support_teams TEXT NOT NULL DEFAULT ''")
  if 'shutdown_mode' not in pscols:
   c.execute("ALTER TABLE program_services ADD COLUMN shutdown_mode TEXT NOT NULL DEFAULT '' CHECK (shutdown_mode IN ('','with_shutdown','without_shutdown'))")
   c.execute('DROP TRIGGER IF EXISTS program_services_revision')
  trigger=c.execute("SELECT sql FROM sqlite_master WHERE type='trigger' AND name='program_services_revision'").fetchone()
  if trigger and 'support_teams' not in trigger['sql']: c.execute('DROP TRIGGER program_services_revision')
  c.execute('''CREATE TRIGGER IF NOT EXISTS program_services_revision
   AFTER UPDATE OF team_code,scheduled_date,sequence_no,authorization,status,reason,observation,shutdown_mode,support_teams ON program_services
   WHEN NEW.team_code IS NOT OLD.team_code OR NEW.scheduled_date IS NOT OLD.scheduled_date
    OR NEW.sequence_no IS NOT OLD.sequence_no OR NEW.authorization IS NOT OLD.authorization
    OR NEW.status IS NOT OLD.status OR NEW.reason IS NOT OLD.reason OR NEW.observation IS NOT OLD.observation
    OR NEW.shutdown_mode IS NOT OLD.shutdown_mode OR NEW.support_teams IS NOT OLD.support_teams
   BEGIN
    UPDATE program_services SET revision=OLD.revision+1 WHERE id=NEW.id;
   END''')
  rhcols={r['name'] for r in c.execute('PRAGMA table_info(service_return_history)').fetchall()}
  for col,decl in [('team_code',"TEXT NOT NULL DEFAULT ''"),('scheduled_date',"TEXT NOT NULL DEFAULT ''"),('program_service_id',"INTEGER"),('changed_at',"TEXT NOT NULL DEFAULT ''"),('changed_by',"TEXT NOT NULL DEFAULT 'Registro anterior'")]:
   if col not in rhcols: c.execute(f'ALTER TABLE service_return_history ADD COLUMN {col} {decl}')
  # Recupera equipe/data antigos pareando retornos e eventos de programação
  # pela ordem em que foram registrados, dentro de cada OS/status/motivo.
  c.execute("""WITH rh_ranked AS (
    SELECT id,execution_order,status,reason,
     ROW_NUMBER() OVER(PARTITION BY execution_order,status,reason ORDER BY id) AS rn
    FROM service_return_history
   ), sh_ranked AS (
    SELECT sh.team_code,sh.scheduled_date,ps.execution_order,sh.status,sh.reason,
     ROW_NUMBER() OVER(PARTITION BY ps.execution_order,sh.status,sh.reason ORDER BY sh.id) AS rn
    FROM schedule_history sh JOIN program_services ps ON ps.id=sh.program_service_id
    WHERE sh.change_type='Retorno de campo'
   )
   UPDATE service_return_history SET
    team_code=COALESCE(NULLIF(team_code,''),(SELECT sh.team_code FROM rh_ranked rh
     JOIN sh_ranked sh ON sh.execution_order=rh.execution_order AND sh.status=rh.status
      AND COALESCE(sh.reason,'')=COALESCE(rh.reason,'') AND sh.rn=rh.rn
     WHERE rh.id=service_return_history.id),team_code),
    scheduled_date=COALESCE(NULLIF(scheduled_date,''),(SELECT sh.scheduled_date FROM rh_ranked rh
     JOIN sh_ranked sh ON sh.execution_order=rh.execution_order AND sh.status=rh.status
      AND COALESCE(sh.reason,'')=COALESCE(rh.reason,'') AND sh.rn=rh.rn
     WHERE rh.id=service_return_history.id),scheduled_date)
   WHERE scheduled_date='' OR team_code=''""")
  # Vincula cada retorno ao agendamento correspondente somente quando equipe e data coincidem.
  c.execute('CREATE INDEX IF NOT EXISTS idx_return_program ON service_return_history(program_service_id)')
  c.execute('CREATE INDEX IF NOT EXISTS idx_schedule_program_activity ON schedule_history(program_service_id,created_at)')
  c.execute('CREATE INDEX IF NOT EXISTS idx_schedule_activity_date ON schedule_history(created_at)')
  c.execute('CREATE INDEX IF NOT EXISTS idx_return_activity_date ON service_return_history(changed_at)')
  c.execute("""UPDATE service_return_history AS rh SET program_service_id=(
   SELECT ps.id FROM program_services ps
   WHERE ps.execution_order=rh.execution_order AND ps.team_code=rh.team_code
    AND ps.scheduled_date=rh.scheduled_date
   ORDER BY ps.id DESC LIMIT 1)
   WHERE rh.program_service_id IS NULL AND rh.team_code<>'' AND rh.scheduled_date<>''""")
  # Preenche status individual dos agendamentos antigos a partir do último retorno vinculado.
  c.execute("""UPDATE program_services AS ps SET
   status=COALESCE((SELECT rh.status FROM service_return_history rh WHERE rh.program_service_id=ps.id ORDER BY rh.id DESC LIMIT 1),ps.status),
   reason=COALESCE((SELECT rh.reason FROM service_return_history rh WHERE rh.program_service_id=ps.id ORDER BY rh.id DESC LIMIT 1),ps.reason),
   observation=COALESCE((SELECT rh.observation FROM service_return_history rh WHERE rh.program_service_id=ps.id ORDER BY rh.id DESC LIMIT 1),ps.observation)
   WHERE EXISTS(SELECT 1 FROM service_return_history rh WHERE rh.program_service_id=ps.id)""")


  for city in ['TRAMANDAI','OSÓRIO','CAPÃO DA CANOA','TAVARES','CIDREIRA','TORRES','IMBÉ','CARAA','SANTO ANTONIO','ATLANTIDA SUL','ITATI','PALMARES DO SUL','MOSTARDAS','ARROIO DO SAL','XANGRI-LÁ','SÃO LOURENÇO DO SUL','MAGISTÉRIO','MORRINHOS DO SUL','MAQUINÉ','BALNEÁRIO PINHAL','TRÊS CACHOEIRAS','ALVORADA','CAPIVARI DO SUL']:
   c.execute('INSERT OR IGNORE INTO extra_demand_cities(name) VALUES(?)',(city,))
  cols={r['name'] for r in c.execute('PRAGMA table_info(teams)').fetchall()}
  if 'category' not in cols: c.execute("ALTER TABLE teams ADD COLUMN category TEXT NOT NULL DEFAULT 'retorno'")
  for t in PRIMARY_TEAMS: c.execute("INSERT OR IGNORE INTO teams(code,name,category) VALUES(?,?, 'primaria')",(t,t))
  for t in SPECIAL_TEAMS: c.execute("INSERT OR IGNORE INTO teams(code,name,category) VALUES(?,?, 'especial')",(t,t))

  # Identificadores internos fixos. A revisão acompanha o commit/rollback da gravação.
  for table in ('program_services','services','extra_demands','service_price_catalog','unavailabilities','service_returns','service_plan_links','service_base_exclusions','teams'):
   for action in ('INSERT','UPDATE','DELETE'):
    c.execute(f'CREATE TRIGGER IF NOT EXISTS epoch_{table}_{action} AFTER {action} ON {table} BEGIN UPDATE report_epoch SET version=version+1 WHERE id=1; END')
 migrate_db()


def migrate_db():
 with database() as c:
  c.execute('BEGIN IMMEDIATE')
  c.execute('CREATE TABLE IF NOT EXISTS schema_migrations(version INTEGER PRIMARY KEY)')
  if not c.execute('SELECT 1 FROM schema_migrations WHERE version=1').fetchone():
   c.execute("""CREATE TABLE google_import_receipts(
    preview_id TEXT PRIMARY KEY, user_id INTEGER NOT NULL,
    batch_id INTEGER NOT NULL UNIQUE REFERENCES import_batches(id) ON DELETE CASCADE,
    approved_orders TEXT NOT NULL, applied_by TEXT NOT NULL, applied_at TEXT NOT NULL,
    summary TEXT NOT NULL
   )""")
   c.execute('INSERT INTO schema_migrations(version) VALUES (1)')

  if not c.execute('SELECT 1 FROM schema_migrations WHERE version=2').fetchone():
   c.execute('CREATE INDEX IF NOT EXISTS idx_services_trimmed_execution ON services(TRIM(execution_order))')
   c.execute('CREATE INDEX IF NOT EXISTS idx_program_execution ON program_services(execution_order)')
   c.execute('CREATE INDEX IF NOT EXISTS idx_program_calendar ON program_services(scheduled_date,team_code)')
   c.execute('CREATE INDEX IF NOT EXISTS idx_service_edit_order_type ON service_edit_history(execution_order,change_type)')
   c.execute('INSERT INTO schema_migrations(version) VALUES (2)')
  c.execute('CREATE INDEX IF NOT EXISTS idx_program_order_team_date ON program_services(execution_order,team_code,scheduled_date)')


def payload(row):
 if not row or not row['source_payload']:
  return {}
 raw=json.loads(row['source_payload'])
 if not isinstance(raw,dict):
  return {}
 # Compatibilidade com registros gravados antes do novo layout da Base de Dados.
 # O layout antigo tinha LOCALIZAÇÃO e GPS; nessa versão a descrição correta
 # passa a vir de LOCALIZAÇÃO/SITE, enquanto o antigo K vira TEXTO ADICIONAL.
 # Depois que o payload já foi normalizado, DESCRIÇÃO DA AÇÃO P/ DEF deve
 # permanecer como está e não pode ser renomeado novamente.
 legacy_layout=('LOCALIZAÇÃO' in raw) or ('GPS' in raw and 'GEO ANTIGO' not in raw)
 result={}
 explicit_geo_novo=raw.get('GEO NOVO')
 for key,value in raw.items():
  if legacy_layout and key=='DESCRIÇÃO DA AÇÃO P/ DEF':
   target='TEXTO ADICIONAL DEFEITO'
  elif key=='LOCALIZAÇÃO':
   target='DESCRIÇÃO DA AÇÃO P/ DEF'
  elif key=='GPS':
   target='GEO ANTIGO'
  else:
   target=key
  if target=='GEO NOVO':
   explicit_geo_novo=value
  else:
   result[target]=value
 # GEO NOVO é independente de BARRAMENTO e editável pela interface.
 rebuilt={}
 for key,value in result.items():
  rebuilt[key]=value
  if key=='GEO ANTIGO':
   rebuilt['GEO NOVO']=explicit_geo_novo if explicit_geo_novo is not None else ''
 if 'GEO ANTIGO' not in rebuilt:
  rebuilt['GEO ANTIGO']=''
  rebuilt['GEO NOVO']=explicit_geo_novo if explicit_geo_novo is not None else ''
 elif 'GEO NOVO' not in rebuilt:
  rebuilt['GEO NOVO']=explicit_geo_novo if explicit_geo_novo is not None else ''
 return rebuilt
def normalize_return_status(value):
 s=str(value or '').strip()
 if s in ('Reprogramar (Azul)','Reprogramar - Azul','Reprogramar · Azul'): return 'Reprogramar'
 if s in ('Reprogramar (Vermelho)','Reprogramar - Vermelho','Reprogramar · Vermelho'): return 'Não executado'
 return s

def order_text(value):
 s=str(value or '').strip()
 if re.fullmatch(r'\d+\.0+',s): s=s.split('.')[0]
 return s
def current_program_return(c, os):
 # Primeiro considera todos os agendamentos ainda existentes da ordem.
 # Em cada agendamento, vale seu retorno/correção mais recente.
 # Executado em qualquer agendamento ativo tem prioridade absoluta.
 # Sem Executado, prevalece o agendamento com a data mais recente,
 # independentemente da ordem em que os registros foram inseridos.
 # Se esse agendamento ainda não tem retorno, a ordem volta a Programado.
 # Histórico de agendamentos excluídos permanece auditável, mas não afeta a situação atual.
 rows=c.execute('''SELECT ps.id AS program_service_id, ps.team_code AS team_code,
   ps.scheduled_date AS scheduled_date, ps.created_at AS program_created_at,
   rh.id AS history_id, rh.status, rh.reason, rh.observation, rh.changed_by, rh.changed_at
  FROM program_services ps
  LEFT JOIN service_return_history rh ON rh.id=(
   SELECT MAX(r2.id) FROM service_return_history r2
   WHERE r2.program_service_id=ps.id AND r2.execution_order=ps.execution_order)
  WHERE ps.execution_order=?''',(os,)).fetchall()
 if not rows: return None
 programs=[dict(row) for row in rows]
 returned=[]
 for item in programs:
  if item.get('history_id') is not None:
   item['status']=normalize_return_status(item.get('status'))
   returned.append(item)
 executed=[x for x in returned if x['status']=='Executado']
 if executed:
  return max(executed,key=lambda x:(str(x.get('scheduled_date') or ''),str(x.get('changed_at') or ''),int(x.get('history_id') or 0)))
 latest=max(programs,key=lambda x:(str(x.get('scheduled_date') or ''),str(x.get('program_created_at') or ''),int(x.get('program_service_id') or 0)))
 return latest if latest.get('history_id') is not None else None

def current_program_state_maps(c, execution_orders,by_date=False):
 # Resolve o status de várias ordens em consultas agrupadas, evitando uma
 # consulta SQL por registro quando a Base de Dados carrega milhares de linhas.
 orders=list(dict.fromkeys(str(x or '').strip() for x in execution_orders if str(x or '').strip()))
 returns={}; latest_programs={}
 for start in range(0,len(orders),500):
  chunk=orders[start:start+500]
  placeholders=','.join('?' for _ in chunk)
  rows=c.execute(f'''SELECT ps.id AS program_service_id, ps.execution_order,
    ps.team_code, ps.scheduled_date, ps.created_at AS program_created_at,
    rh.id AS history_id, rh.status, rh.reason, rh.observation,
    rh.changed_by, rh.changed_at
   FROM program_services ps
   LEFT JOIN service_return_history rh ON rh.id=(
    SELECT MAX(r2.id) FROM service_return_history r2
    WHERE r2.program_service_id=ps.id AND r2.execution_order=ps.execution_order)
   WHERE ps.execution_order IN ({placeholders})''',chunk).fetchall()
  grouped={}
  for row in rows:
   item=dict(row); grouped.setdefault(item['execution_order'],[]).append(item)
  for os in chunk:
   programs=grouped.get(os,[])
   if not programs:
    latest_programs[os]=None; returns[os]=None; continue
   latest_programs[os]=max(programs,key=lambda x:int(x.get('program_service_id') or 0))
   returned=[]
   for item in programs:
    if item.get('history_id') is not None:
     item['status']=normalize_return_status(item.get('status'))
     returned.append(item)
   executed=[x for x in returned if x.get('status')=='Executado']
   if executed:
    returns[os]=max(executed,key=lambda x:(str(x.get('scheduled_date') or ''),str(x.get('changed_at') or ''),int(x.get('history_id') or 0)))
   else:
    latest=max(programs,key=lambda x:(str(x.get("scheduled_date") or ""),str(x.get("program_created_at") or ""),int(x.get("program_service_id") or 0))) if by_date else latest_programs[os]
    returns[os]=latest if latest and latest.get('history_id') is not None else None
 return returns,latest_programs

def refresh_current_return(c, os):
 # Mantém a tabela-resumo sincronizada com o último agendamento ainda existente.
 ret=current_program_return(c,os)
 if ret:
  c.execute('''INSERT INTO service_returns(execution_order,status,reason,observation,changed_by,changed_at)
   VALUES(?,?,?,?,?,?) ON CONFLICT(execution_order) DO UPDATE SET
   status=excluded.status,reason=excluded.reason,observation=excluded.observation,
   changed_by=excluded.changed_by,changed_at=excluded.changed_at''',
   (os,ret['status'],ret.get('reason',''),ret.get('observation',''),ret.get('changed_by',''),ret.get('changed_at','')))
 else:
  c.execute('DELETE FROM service_returns WHERE execution_order=?',(os,))


def backfill_current_return_summaries():
 # Uma única migração preenche a tabela-resumo a partir do histórico antigo.
 # A listagem usa service_returns para separar rapidamente pendentes/executados,
 # sem calcular o status individualmente para milhares de ordens a cada carga.
 with database() as c:
  marker=c.execute("SELECT value FROM app_settings WHERE key='return_summary_backfill_v1'").fetchone()
  if marker and marker['value']=='1':
   return
  orders=[r['execution_order'] for r in c.execute("SELECT DISTINCT execution_order FROM service_return_history WHERE TRIM(execution_order)<>''").fetchall()]
  for execution_order in orders:
   refresh_current_return(c,execution_order)
  c.execute("INSERT INTO app_settings(key,value) VALUES('return_summary_backfill_v1','1') ON CONFLICT(key) DO UPDATE SET value='1'")

def executed_order_set(c):
 return {order_text(r['execution_order']) for r in c.execute("SELECT execution_order FROM service_returns WHERE status='Executado'").fetchall() if order_text(r['execution_order'])}

def programming_state(c, os):
 # Executado tem prioridade absoluta, tanto no retorno do sistema quanto
 # no campo de execução importado da Base de Dados.
 source=c.execute('SELECT source_payload FROM services WHERE TRIM(execution_order)=? ORDER BY id DESC LIMIT 1',(os,)).fetchone()
 if source:
  try: source_status=str(json.loads(source['source_payload']).get('Executado') or '').strip()
  except (TypeError,ValueError): source_status=''
  if normalize_return_status(source_status)=='Executado': return 'Já finalizada'
 ret=current_program_return(c,os)
 if ret and normalize_return_status(ret.get('status'))=='Executado':
  return 'Já finalizada'
 if ret and normalize_return_status(ret.get('status')) in ('Não executado','Reprogramar'):
  return 'Encontrada e disponível'
 latest=c.execute("SELECT team_code,scheduled_date FROM program_services WHERE execution_order=? ORDER BY scheduled_date DESC,created_at DESC,id DESC LIMIT 1",(os,)).fetchone()
 if latest and str(latest['team_code'] or '').strip() and str(latest['scheduled_date'] or '').strip():
  return 'Já programada'
 return 'Encontrada e disponível'

def open_past(c,user,os):
 """Programação que passou do dia sem retorno e por isso trava a ordem, ou None."""
 row=c.execute('SELECT id,team_code,scheduled_date,status FROM program_services WHERE execution_order=? ORDER BY scheduled_date DESC,created_at DESC,id DESC LIMIT 1',(os,)).fetchone()
 if not row or str(row['status'] or '').strip() or not row['team_code'] or not plausible_schedule_date(row['scheduled_date']) or row['scheduled_date']>=datetime.date.today().isoformat(): return None
 return {'id':row['id'],'team_code':row['team_code'],'scheduled_date':row['scheduled_date'],'can_return':can_return_for(user,row['team_code'])}

def can_return_for(user,team):
 if not user.get('profile'): return True
 return user['profile']=='supervisor' and 'returns' in user['write_modules'] and team in user['team_codes']

def close_open_past(c,user,os,previous,actor,now):
 """Registra o que houve na data antiga, para a ordem poder ser programada de novo na mesma gravação."""
 opened=open_past(c,user,os)
 if not isinstance(previous,dict) or not opened or previous.get('program_service_id')!=opened['id']: raise ValueError(f'Ordem {os}: a programação anterior mudou. Consulte as ordens de novo.')
 if not opened['can_return']: raise ValueError(f'Ordem {os}: sua conta não registra retorno dessa equipe. Peça ao supervisor.')
 status=normalize_return_status(str(previous.get('status',''))); reason=str(previous.get('reason','')).strip(); observation=str(previous.get('observation','')).strip()
 if status not in ('Reprogramar','Não executado') or not reason: raise ValueError(f'Ordem {os}: informe o que houve na data anterior e o motivo.')
 refusal=return_refusal(c,user,opened['id'],opened['scheduled_date'],status,reason)
 if refusal: raise ValueError(f'A ordem {os} {refusal}')
 c.execute('INSERT INTO service_return_history(execution_order,status,reason,observation,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,?,?,?,?,?,?,?)',(os,status,reason,observation,actor,now,opened['team_code'],opened['scheduled_date'],opened['id']))
 c.execute('UPDATE program_services SET status=?,reason=?,observation=?,updated_at=? WHERE id=?',(status,reason,observation,now,opened['id']))
 add_history(c,opened['id'],opened['team_code'],opened['scheduled_date'],status,reason,actor,'Retorno de campo')
 refresh_current_return(c,os)

def service_price_key(description):
 text=unicodedata.normalize('NFKD',str(description or ''))
 return ' '.join(''.join(char for char in text if not unicodedata.combining(char)).upper().split())

def service_price_cents(amount):
 return int(Decimal(amount).quantize(Decimal('0.01'),rounding=ROUND_HALF_UP)*100)

def service_prices(c):
 prices={}
 for row in c.execute('SELECT * FROM service_price_catalog'):
  cents=service_price_cents(row['amount'])
  prices[row['description_key']]={'amount':row['amount'],'unit':row['unit'],'status':row['status'],
   'confidence':row['confidence'],'codes':row['codes'],
   'program_cents':None if 'METRO' in row['unit'].upper() else cents}
 return prices

def price_for(prices,description):
 return prices.get(service_price_key(description))

def latest_service_payloads(c,orders):
 orders=list(dict.fromkeys(orders))
 result={}
 for start in range(0,len(orders),500):
  batch=orders[start:start+500]
  slots=','.join('?' for _ in batch)
  rows=c.execute(f"""SELECT latest.order_key,service.source_payload
   FROM (SELECT TRIM(execution_order) AS order_key,MAX(id) AS latest_id
    FROM services WHERE TRIM(execution_order) IN ({slots}) GROUP BY TRIM(execution_order)) AS latest
   JOIN services AS service ON service.id=latest.latest_id""",batch)
  result.update((row['order_key'],payload(row)) for row in rows)
 return result

PROGRAM_LIST_ORDER="p.scheduled_date,p.team_code,CASE WHEN p.sequence_no=0 THEN 999999 ELSE p.sequence_no END,p.updated_at DESC,p.id"
PROGRAM_PENDING="(TRIM(p.scheduled_date)='' OR TRIM(p.team_code)='')"

def source_ups(source):
 """UPS da ordem, como na Visão Geral. Ordem sem UPS informadas não equivale a zero."""
 raw=str(source.get('QTD UPS') or '').strip()
 return raw.replace(',','.') if re.fullmatch(r'[0-9]+(?:[.,][0-9]+)?',raw) else None

def ups_by_day(c,ids):
 """UPS programadas e executadas de cada equipe em cada dia, só dos serviços pedidos."""
 rows=c.execute('SELECT p.execution_order,p.team_code,p.scheduled_date,p.status FROM json_each(?) selected JOIN program_services p ON p.id=selected.value',(json.dumps(ids),)).fetchall()
 sources=latest_service_payloads(c,(row['execution_order'] for row in rows)); days={}
 for row in rows:
  units=source_ups(sources.get(row['execution_order']) or {})
  item=days.setdefault((row['scheduled_date'],row['team_code']),{'services':0,'ups':Decimal(0),'executed_ups':Decimal(0),'missing':0})
  item['services']+=1
  if units is None: item['missing']+=1; continue
  item['ups']+=Decimal(units)
  if normalize_return_status(row['status'])=='Executado': item['executed_ups']+=Decimal(units)
 return [{'date':date,'team':team,**item,'ups':float(item['ups']),'executed_ups':float(item['executed_ups'])} for (date,team),item in sorted(days.items())]

def attach_last_return(c,services):
 """Quem reprograma vê o que o campo informou: agendamento sem retorno leva o retorno anterior da mesma ordem."""
 waiting=[item for item in services if not str(item.get('status') or '').strip()]
 if not waiting: return services
 found={}
 for row in c.execute("""SELECT execution_order,program_service_id,status,reason,observation,team_code,scheduled_date FROM service_return_history
   WHERE execution_order IN (SELECT value FROM json_each(?)) AND TRIM(status)<>'' ORDER BY scheduled_date,id""",(json.dumps(sorted({item['execution_order'] for item in waiting})),)):
  found.setdefault(row['execution_order'],[]).append(dict(row))
 for item in waiting:
  past=[row for row in found.get(item['execution_order'],()) if row['program_service_id']!=item['id'] and (not item['scheduled_date'] or row['scheduled_date']<=item['scheduled_date'])]
  if past: item['last_return']={key:past[-1][key] for key in ('status','reason','observation','team_code','scheduled_date')}
 return services

def program_summaries(c,rows,*,with_details=False):
 sources=latest_service_payloads(c,(row['execution_order'] for row in rows))
 prices=service_prices(c)
 result=[]
 for row in rows:
  source=sources.get(row['execution_order'])
  lookup=program_lookup_fields(source) if source is not None else None
  if with_details and lookup is not None:
   lookup['municipio']=str(source.get('MUNICÍPIO') or source.get('MUNICIPIO') or '').strip()
  result.append({**dict(row),'lookup':lookup,'summary':True,
   'service_price':price_for(prices,lookup.get('descricao')) if lookup else None})
 return attach_last_return(c,result) if with_details else result

def page_bounds(q,default=100):
 try: return max(10,min(250,int(q.get('limit',[default])[0]))),max(0,int(q.get('offset',[0])[0]))
 except ValueError: return default,0

# Divisão do Cadastro: um programador cuida das ordens de linha viva e poda, o outro das de linha morta e TAT.
PLANNER_GROUPS={'VP':{'types':('LV','PV','PO'),'letters':'VP'},'OT':{'types':('LM','TT'),'letters':'OT'}}
HANDOFF_REASON=re.compile(r'SEM ACESSO|POSTE PODRE|POSTE TORTO|\bFIO 6\b|\bCABOM? 4 SEM ALMA')
POLE_REASON=re.compile(r'POSTE PODRE|POSTE TORTO')
_order_types={'key':None,'types':{}}
_order_types_lock=threading.Lock()

def order_types(c):
 """Tipo (EQUIPE PEP) da versão mais recente de cada ordem. Só relê a base quando entra registro novo."""
 key=tuple(c.execute('SELECT COALESCE(MAX(id),0),COUNT(*) FROM services').fetchone())+(str(DB),)
 with _order_types_lock:
  if _order_types['key']!=key:
   _order_types['types']={row[0].strip():str(payload({'source_payload':row[1]}).get('EQUIPE PEP') or '').strip().upper() for row in c.execute('SELECT execution_order,source_payload FROM services ORDER BY id')}
   _order_types['key']=key
  return _order_types['types']

def team_letter(team):
 match=re.fullmatch(r'RS-OSO-([A-Z])\d+M',str(team or '').strip()); return match[1] if match else ''

def planner_group(user):
 """Grupo do programador pelas equipes dele; vazio para quem cuida dos dois lados ou não programa."""
 if user.get('profile')!='planner': return ''
 letters={team_letter(team) for team in user['team_codes']}
 groups=[name for name,group in PLANNER_GROUPS.items() if letters&set(group['letters'])]
 return groups[0] if len(groups)==1 else ''

def planner_names(c):
 names={}
 for row in c.execute("SELECT display_name,profile_teams FROM app_users WHERE profile='planner' AND status='active' ORDER BY id"):
  group=planner_group({'profile':'planner','team_codes':json.loads(row['profile_teams'] or '[]')})
  if group: names.setdefault(group,[]).append(row['display_name'].split()[0].capitalize())
 return {group:' e '.join(names.get(group,[])) or fallback for group,fallback in (('VP','Linha viva e poda'),('OT','Linha morta e TAT'))}

def ensure_handoffs(c):
 c.execute("""CREATE TABLE IF NOT EXISTS planner_handoffs(id INTEGER PRIMARY KEY AUTOINCREMENT,execution_order TEXT NOT NULL,
  return_history_id INTEGER NOT NULL UNIQUE,reason TEXT NOT NULL,note TEXT NOT NULL DEFAULT '',resolved_by TEXT NOT NULL,resolved_at TEXT NOT NULL)""")

def planner_handoffs(c):
 """Ordens de LV, PV ou PO que voltaram das equipes V e P por um motivo que passa para o outro programador.
 Vale o último serviço da ordem em equipe V ou P: se ela já foi reprogramada lá, saiu daqui."""
 types=order_types(c); last={}
 has_table=c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='planner_handoffs'").fetchone()
 back={row['return_history_id']:dict(row) for row in c.execute('SELECT * FROM planner_handoffs')} if has_table else {}
 for row in c.execute("""SELECT p.id,p.execution_order,p.team_code,p.scheduled_date,h.id AS history_id,h.status,h.reason,h.observation,h.changed_at FROM program_services p
  LEFT JOIN (SELECT program_service_id,MAX(id) AS last_id FROM service_return_history GROUP BY program_service_id) l ON l.program_service_id=p.id
  LEFT JOIN service_return_history h ON h.id=l.last_id ORDER BY p.scheduled_date,p.id"""):
  entry=last.setdefault(row['execution_order'],{'executed':False,'field':None,'other':None})
  if normalize_return_status(row['status'])=='Executado': entry['executed']=True
  letter=team_letter(row['team_code'])
  if letter in ('V','P'): entry['field']=row; entry['other']=None
  elif letter in ('O','T'): entry['other']=row
 waiting={}; returned={}
 for order,entry in last.items():
  row=entry['field']
  if entry['executed'] or not row or types.get(order.strip()) not in PLANNER_GROUPS['VP']['types'] or normalize_return_status(row['status']) not in ('Reprogramar','Não executado'): continue
  if not HANDOFF_REASON.search(service_price_key(row['reason'])): continue
  item={'order':order,'type':types[order.strip()],'program_id':row['id'],'history_id':row['history_id'],'team':row['team_code'],'date':row['scheduled_date'],'status':normalize_return_status(row['status']),'reason':row['reason'],'observation':row['observation'] or '',
   'pole':bool(POLE_REASON.search(service_price_key(row['reason']))),'next':None}
  other=entry['other']
  if other: item['next']={'id':other['id'],'team':other['team_code'],'date':other['scheduled_date'],'status':normalize_return_status(other['status'])}
  if row['history_id'] in back: returned[order]={**item,'note':back[row['history_id']]['note'],'resolved_by':back[row['history_id']]['resolved_by'].split(' [')[0],'resolved_at':back[row['history_id']]['resolved_at']}
  else: waiting[order]=item
 return waiting,returned

def shared_sides(c,types):
 """PO é feita pelos dois lados: depois de programada, fica com o programador da última equipe."""
 sides={}
 for order,team in c.execute("SELECT execution_order,team_code FROM program_services WHERE team_code<>'' AND scheduled_date<>'' ORDER BY scheduled_date,id"):
  side=next((name for name,group in PLANNER_GROUPS.items() if team_letter(team) and team_letter(team) in group['letters']),'')
  if side and types.get(order.strip())=='PO': sides[order.strip()]=side
 return sides

def order_group(types,waiting,order,sides):
 """De quem é a ordem agora: do motivo do retorno, quando passou adiante; senão, do tipo. Vazio: dos dois."""
 if order in waiting: return 'OT'
 if types.get(order.strip())=='PO': return sides.get(order.strip(),'')
 return next((name for name,group in PLANNER_GROUPS.items() if types.get(order.strip()) in group['types']),'')

def group_filter(c,group,teams=()):
 """Função que diz se um cadastro pertence ao grupo. Serviço já programado em equipe do programador nunca some para ele."""
 types=order_types(c); waiting,_=planner_handoffs(c); sides=shared_sides(c,types); letters=PLANNER_GROUPS[group]['letters']
 def belongs(order,team):
  owner=order_group(types,waiting,order,sides)
  if order in waiting: return owner==group
  return owner in (group,'') or bool(team_letter(team)) and team_letter(team) in letters
 return belongs

def handoff_page(c,user):
 waiting,returned=planner_handoffs(c); group=planner_group(user)
 sources=latest_service_payloads(c,[*waiting,*returned])
 def rows(items): return [{**item,'description':(sources.get(item['order']) or {}).get('DESCRIÇÃO DA AÇÃO P/ DEF') or '','area':' '.join(str((sources.get(item['order']) or {}).get('CONJUNTO') or '').split())} for item in sorted(items.values(),key=lambda item:(item['date'],item['order']),reverse=True)]
 return {'group':group,'names':planner_names(c),'waiting':rows(waiting),'returned':rows(returned)}

def give_back(c,user,order,note):
 """Devolve a ordem com a parte resolvida, sem encerrá-la: ela volta a ficar disponível para programar."""
 ensure_handoffs(c)
 item=planner_handoffs(c)[0].get(order)
 if not item: raise InvalidRequest('Esta ordem já foi devolvida ou reprogramada. Atualize a lista.')
 if user.get('profile')=='planner':
  if planner_group(user)!='OT': raise InvalidRequest('Só o programador que recebeu a ordem pode devolvê-la.')
  if not item['pole']: raise InvalidRequest('Só ordens de poste podre podem ser devolvidas.')
 actor=require_operator(c); now=datetime.datetime.now().isoformat(timespec='seconds'); today=datetime.date.today().isoformat()
 step=item['next']
 if step and step['date'] and step['team'] and not step['status']:
  if step['date']>today: raise InvalidRequest('A ordem está programada para '+'/'.join(reversed(step['date'].split('-')))+' na '+step['team']+'. Devolva depois do serviço ou remova a programação.')
  # O serviço da equipe foi só uma parte: fica como Reprogramar, para a ordem não ser dada como finalizada.
  text='PARTE RESOLVIDA'
  c.execute('INSERT INTO service_return_history(execution_order,status,reason,observation,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,?,?,?,?,?,?,?)',(order,'Reprogramar',text,note,actor,now,step['team'],step['date'],step['id']))
  c.execute('UPDATE program_services SET status=?,reason=?,observation=?,updated_at=? WHERE id=?',('Reprogramar',text,note,now,step['id']))
  add_history(c,step['id'],step['team'],step['date'],'Reprogramar',text,actor,'Parte resolvida')
  refresh_current_return(c,order)
 c.execute('INSERT INTO planner_handoffs(execution_order,return_history_id,reason,note,resolved_by,resolved_at) VALUES(?,?,?,?,?,?)',(order,item['history_id'],item['reason'],note,actor,now))
 add_history(c,item['program_id'],item['team'],item['date'],item['status'],item['reason'],actor,'Devolvida com a parte resolvida')

def program_list_page(c,q,user=None):
 limit,offset=page_bounds(q,25)
 term=q.get('q',[''])[0].lower()
 filters=json.loads(q.get('filters',['{}'])[0])
 if not isinstance(filters,dict): raise ValueError()
 clauses=[]; params=[]
 for column in ('team_code','scheduled_date','status','origin'):
  values=filters.get(column,[])
  if not isinstance(values,list) or any(not isinstance(x,str) for x in values): raise ValueError()
  if values:
   clauses.append(f'p.{column} IN (SELECT value FROM json_each(?))')
   params.append(json.dumps(['' if v=='__blank__' and column in ('scheduled_date','status') else v for v in values]))
 joins=''
 if term:
  def matches(execution_order,team,source_payload):
   lead=' '.join((execution_order,team)).lower()
   if term in lead: return True
   source=payload({'source_payload':source_payload})
   return term in ' '.join((lead,str(source.get('DESCRIÇÃO DA AÇÃO P/ DEF') or ''),str(source.get('GEO NOVO') or ''))).lower()
  c.create_function('matches_program_search',3,matches)
  # O + remove a afinidade do valor externo, para o SQLite usar o índice de TRIM.
  joins='LEFT JOIN services s ON s.id=(SELECT MAX(s2.id) FROM services s2 WHERE TRIM(s2.execution_order)=+p.execution_order)'
  clauses.append('matches_program_search(p.execution_order,p.team_code,s.source_payload)')
 where=' WHERE '+' AND '.join(clauses) if clauses else ''
 group=filters.get('planner') or ''
 if group=='mine': group=planner_group(user or {})
 if group and group not in PLANNER_GROUPS: raise ValueError()
 found=c.execute(f'SELECT p.id,p.execution_order,p.team_code FROM program_services p {joins}{where} ORDER BY {PROGRAM_LIST_ORDER}',params).fetchall()
 belongs=group_filter(c,group) if group else None
 ids=[row[0] for row in found if not belongs or belongs(row[1],row[2])]
 offset=min(offset,((max(1,len(ids))-1)//limit)*limit)
 rows=c.execute('''SELECT p.*, EXISTS(SELECT 1 FROM service_return_history rh
  WHERE rh.program_service_id=p.id AND rh.execution_order=p.execution_order) AS has_program_return
  FROM json_each(?) selected JOIN program_services p ON p.id=selected.value ORDER BY selected.key''',
  (json.dumps(ids[offset:offset+limit]),)).fetchall()
 options={key:[row[0] for row in c.execute(f"SELECT DISTINCT {key} FROM program_services WHERE {key}<>'' ORDER BY {key}")]
  for key in ('team_code','scheduled_date','origin')}
 return {'services':program_summaries(c,rows,with_details=True),'matched_ids':ids,'total':len(ids),'offset':offset,'options':options,'planners':planner_names(c),
  # A lista inteira tem mais de 10 mil serviços; a conta só vale a pena com filtro de data ou equipe.
  'ups_days':ups_by_day(c,ids) if (filters.get('scheduled_date') or filters.get('team_code')) and len(ids)<=2000 else None}

def program_lookup_fields(p):
 return {'qtd_ups':source_ups(p),'al':p.get('AL'),'comp':p.get('Nº COMP INSPEÇÃO'),'geo_antigo':p.get('GEO ANTIGO'),'geo_novo':p.get('GEO NOVO'),'descricao':p.get('DESCRIÇÃO DA AÇÃO P/ DEF'),'texto_adicional_defeito':p.get('TEXTO ADICIONAL DEFEITO'),'observacoes':p.get('OBSERVAÇÕES'),'qtd_defeito':p.get('qtd_def'),'executado_origem':p.get('Executado'),'origem':p.get('ORIGEM')}

def service_lookup(c, os):
 rows=c.execute('SELECT * FROM services WHERE TRIM(execution_order)=? ORDER BY id DESC',(os,)).fetchall()
 if not rows: return None
 r=rows[0]; p=payload(r)
 # A consulta usa apenas o retorno do agendamento ativo mais recente.
 ret=current_program_return(c,os)
 retorno=dict(ret) if ret else None
 return {**program_lookup_fields(p),'coordinates':coordinates(p),'retorno':retorno}

def setting(c,key,default=''):
 r=c.execute('SELECT value FROM app_settings WHERE key=?',(key,)).fetchone(); return r['value'] if r else default
def require_operator(c):
 user=getattr(_request_context,'user',None)
 if not user: raise ValueError('Sessão expirada. Entre novamente no sistema.')
 return f"{user['display_name']} [{user['username']}]"

def password_hash(password, salt=None):
 salt=salt or secrets.token_bytes(16)
 digest=hashlib.pbkdf2_hmac('sha256',password.encode('utf-8'),salt,PASSWORD_ITERATIONS)
 return f'pbkdf2_sha256${PASSWORD_ITERATIONS}${salt.hex()}${digest.hex()}'

def login_ready():
 """Falso quando o Python subiu sem o componente que confere senhas: aí toda senha pareceria errada."""
 try: return len(hashlib.pbkdf2_hmac('sha256',b'planejamento',b'teste',1))==32
 except Exception: return False

def verify_password(password, encoded):
 try:
  algorithm,iterations,salt_hex,digest_hex=encoded.split('$',3)
  if algorithm!='pbkdf2_sha256': return False
  digest=hashlib.pbkdf2_hmac('sha256',password.encode('utf-8'),bytes.fromhex(salt_hex),int(iterations))
  return hmac.compare_digest(digest.hex(),digest_hex)
 except Exception: return False

def public_user(row):
 return {**account_profile(row),'status':row['status'],'created_at':row['created_at'],'approved_at':row['approved_at'],'is_primary':bool(row['is_primary']) if 'is_primary' in row.keys() else False,'tutorial_done':row['tutorial_done'] if 'tutorial_done' in row.keys() else 0}

def own_profile(c,user_id):
 """Dados que só a própria pessoa vê em Meu perfil: criação da conta e sessões em uso."""
 now=datetime.datetime.now(datetime.timezone.utc)
 idle=(now-datetime.timedelta(minutes=SESSION_IDLE_MINUTES)).isoformat(timespec='seconds')
 sessions=c.execute('SELECT COUNT(*) FROM app_sessions WHERE user_id=? AND expires_at>=? AND last_seen_at>=?',(user_id,now.isoformat(timespec='seconds'),idle)).fetchone()[0]
 return {'created_at':c.execute('SELECT created_at FROM app_users WHERE id=?',(user_id,)).fetchone()[0],'sessions':sessions}

def valid_credentials(display_name,username,password):
 if not display_name or len(display_name)>100: raise ValueError('Informe um nome válido (até 100 caracteres).')
 if not re.fullmatch(r'[A-Za-z0-9_.-]{3,32}',username or ''): raise ValueError('O login deve ter de 3 a 32 caracteres: letras, números, ponto, hífen ou sublinhado.')
 if len(password or '')<12: raise ValueError('A senha deve ter pelo menos 12 caracteres.')

def create_session(c,user_id):
 token=secrets.token_urlsafe(32); now=datetime.datetime.now(datetime.timezone.utc)
 expires=now+datetime.timedelta(hours=SESSION_HOURS)
 c.execute('INSERT INTO app_sessions(token_hash,user_id,created_at,expires_at,last_seen_at) VALUES(?,?,?,?,?)',
  (hashlib.sha256(token.encode()).hexdigest(),user_id,now.isoformat(timespec='seconds'),expires.isoformat(timespec='seconds'),now.isoformat(timespec='seconds')))
 return token,expires
def add_history(c,sid,team,date,status,reason,actor,change_type):
 c.execute('INSERT INTO schedule_history(program_service_id,team_code,scheduled_date,created_at,status,reason,changed_by,change_type) VALUES(?,?,?,?,?,?,?,?)',(sid,team or '',date or '',datetime.datetime.now().isoformat(timespec='seconds'),status or '',reason or '',actor,change_type))
def grouped_history(c,orders):
 result={order:[[],[],[],[]] for order in orders}
 if not result: return result
 keys=(json.dumps(list(result)),)
 for index,query in enumerate((
  'SELECT execution_order,id,status,reason,observation,changed_by,changed_at,team_code,scheduled_date,program_service_id FROM service_return_history WHERE execution_order IN (SELECT value FROM json_each(?))',
  'SELECT execution_order,id,reason,excluded_by,excluded_at FROM service_base_exclusions WHERE execution_order IN (SELECT value FROM json_each(?))',
  "SELECT execution_order,id,old_payload,new_payload,changed_by,changed_at,change_type FROM service_edit_history WHERE execution_order IN (SELECT value FROM json_each(?)) AND change_type IN ('base_exclusion','base_restore') ORDER BY id",
  "SELECT execution_order,id,old_payload,new_payload,changed_by,changed_at FROM service_edit_history WHERE execution_order IN (SELECT value FROM json_each(?)) AND change_type='geo_novo' ORDER BY id",
 )):
  for row in c.execute(query,keys):
   item=dict(row)
   order=item.pop('execution_order')
   result[order][index].append(item)
 return {order:format_history(events) for order,events in result.items()}

def service_order_audit_history(c,execution_order):
 return grouped_history(c,[execution_order])[execution_order]

def format_history(events):
 # Junta retornos operacionais e exclusões da Base de Dados apenas para exibição.
 # A exclusão não entra em service_return_history, portanto nunca altera o status operacional.
 history=[{**dict(x),'status':normalize_return_status(x['status']),'event_type':'return'}
  for x in events[0]]
 history.extend([{
  'id':f"base-exclusion-{x['id']}",'status':'Excluída da Base de Dados','reason':x['reason'],
  'observation':'Registro ocultado somente na Base de Dados. Calendário e Cadastro de Serviços foram preservados.',
  'changed_by':x['excluded_by'],'changed_at':x['excluded_at'],'team_code':'','scheduled_date':'',
  'program_service_id':None,'event_type':'base_exclusion'
 } for x in events[1]])
 for edit in events[2]:
  if edit['change_type']=='base_exclusion':
   history.append({'id':f"base-exclusion-audit-{edit['id']}",'status':'Excluída da Base de Dados','reason':'Exclusão administrativa da listagem da Base de Dados.','observation':'Cadastro de Serviços e Calendário preservados.','changed_by':edit['changed_by'],'changed_at':edit['changed_at'],'team_code':'','scheduled_date':'','program_service_id':None,'event_type':'base_exclusion'})
  else:
   history.append({'id':f"base-restore-{edit['id']}",'status':'Restaurada à Base de Dados','reason':'Restauração administrativa da listagem da Base de Dados.','observation':'A ordem voltou a aparecer na Base de Dados.','changed_by':edit['changed_by'],'changed_at':edit['changed_at'],'team_code':'','scheduled_date':'','program_service_id':None,'event_type':'base_restore'})
 for edit in events[3]:
  try: old_value=json.loads(edit['old_payload']).get('GEO NOVO','')
  except Exception: old_value=''
  try: new_value=json.loads(edit['new_payload']).get('GEO NOVO','')
  except Exception: new_value=''
  history.append({'id':f"geo-update-{edit['id']}",'status':'GEO NOVO atualizado','reason':f'Valor anterior: {old_value or "—"}','observation':f'Novo valor: {new_value or "—"}','changed_by':edit['changed_by'],'changed_at':edit['changed_at'],'team_code':'','scheduled_date':'','program_service_id':None,'event_type':'geo_update'})
 def history_key(item):
  try:
   stamp=datetime.datetime.fromisoformat(str(item.get('changed_at') or ''))
   if stamp.tzinfo: stamp=stamp.astimezone(datetime.timezone.utc).replace(tzinfo=None)
  except Exception: stamp=datetime.datetime.min
  # Em empates de segundo, mostra o evento administrativo antes do retorno.
  return (stamp,1 if item.get('event_type')=='base_exclusion' else 0,int(str(item.get('id') or '0').split('-')[-1]) if str(item.get('id') or '0').split('-')[-1].isdigit() else 0)
 return sorted(history,key=history_key,reverse=True)

def calendar_rows(c,rows):
 if not rows: return []
 orders=list(dict.fromkeys(row['execution_order'] for row in rows))
 sources=latest_service_payloads(c,orders)
 histories=grouped_history(c,orders)
 returns,_=current_program_state_maps(c,orders,by_date=True)
 completed={r[0] for r in c.execute("SELECT DISTINCT execution_order FROM program_services WHERE status='Executado' AND execution_order IN (SELECT value FROM json_each(?))",(json.dumps(orders),))}
 result=[]
 for row in rows:
  key=row['execution_order']
  source=sources.get(key)
  lookup=None
  if source is not None:
   state=returns.get(key)
   lookup={**program_lookup_fields(source),'coordinates':coordinates(source),
    'retorno':{k:v for k,v in state.items() if k!='execution_order'} if state else None}
  history=histories[key]
  result.append({**dict(row),'lookup':lookup,'return_history':history,
   'program_return_history':[h for h in history if h['event_type']=='return' and h['program_service_id']==row['id']],
   'completed_elsewhere':key in completed and not str(row['status'] or '').strip()})
 return attach_last_return(c,result)

def out(c,row):
 d=dict(row)
 d['lookup']=service_lookup(c,d['execution_order'])
 d['return_history']=service_order_audit_history(c,d['execution_order'])
 d['program_return_history']=[x for x in d['return_history'] if x.get('event_type')=='return' and x.get('program_service_id')==d['id']]
 return d

def app_setting(c, key, default=''):
 row=c.execute('SELECT value FROM app_settings WHERE key=?',(key,)).fetchone()
 return str(row['value']) if row else default

def set_app_setting(c, key, value):
 c.execute('INSERT INTO app_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value',(key,str(value)))

def google_sheet_config(c):
 return {
  'spreadsheet_id':app_setting(c,'google_sheets_spreadsheet_id',DEFAULT_GOOGLE_SHEET_ID),
  'gid':app_setting(c,'google_sheets_gid',DEFAULT_GOOGLE_SHEET_GID)
 }

PROGRAM_SHEET_FIELDS=('origin','authorization','status','reason','observation')
PROGRAM_SHEET_COLUMNS=('ORIGEM','SI','STATUS','MOTIVO','OBSERVACAO')

def read_program_sheet(spreadsheet_id):
 if not re.fullmatch(r'[A-Za-z0-9_-]+',spreadsheet_id):
  raise InvalidRequest('Configure primeiro a planilha oficial na Base de Dados.')
 if not GOOGLE_SERVICE_ACCOUNT_FILE.is_file():
  raise InvalidRequest('Credencial do Google Sheets ausente no servidor.')
 try:
  from google.oauth2 import service_account
  from google.auth.transport.requests import Request
  import requests
 except ImportError:
  raise InvalidRequest('Instale as dependências da integração com o Google Sheets.') from None
 try:
  account=service_account.Credentials.from_service_account_file(str(GOOGLE_SERVICE_ACCOUNT_FILE),
   scopes=['https://www.googleapis.com/auth/spreadsheets.readonly'])
  account.refresh(Request())
  response=requests.get(f'https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}/values:batchGet',
   headers={'Authorization':f'Bearer {account.token}'},
   params={'ranges':"'Cadastro de serviço'!A:O",'valueRenderOption':'FORMULA'},timeout=(10,45))
  response.raise_for_status()
  return response.json()['valueRanges'][0].get('values',[])
 except Exception:
  LOGGER.warning('Falha na leitura da aba Cadastro de serviço',exc_info=False)
  raise InvalidRequest('Não foi possível ler a aba Cadastro de serviço da planilha configurada. Confira o acesso da conta de serviço e o nome da aba.') from None

def program_sheet_rows(values):
 required=('ORDEMSERVICO','EQUIPE','DATAPROGRAMACAO',*PROGRAM_SHEET_COLUMNS)
 if not values:
  raise InvalidRequest('A aba Cadastro de serviço está vazia.')
 headers={normalize_sheet_header(header):index for index,header in enumerate(values[0])}
 if any(column not in headers for column in required):
  raise InvalidRequest('A aba precisa ter Ordem Serviço, Equipe, Data Programação, Origem, SI, Status, Motivo e Observação.')
 rows=[]; issues=[]
 for line,row in enumerate(values[1:],2):
  padded=list(row)+['']*max(0,len(values[0])-len(row))
  get=lambda column:padded[headers[column]]
  order=order_text(get('ORDEMSERVICO'))
  if not order: continue
  team=str(get('EQUIPE') or '').strip().upper()
  raw_date=get('DATAPROGRAMACAO')
  date=program_sheet_date(raw_date)
  original=[str(get(key) or '').strip() for key in PROGRAM_SHEET_COLUMNS]
  status=normalize_return_status(original[2])
  key=(order,date or '',team)
  if order.startswith('=') or team.startswith('=') or any(value.startswith('=') for value in original):
   issues.append(program_sync_issue(line,key,'Campo do cadastro contém fórmula não resolvida.'))
  elif raw_date not in ('',None) and not plausible_schedule_date(date):
   issues.append(program_sync_issue(line,key,'Data de programação inválida. Confira o ano na planilha.'))
  elif status not in ('','Executado','Não executado','Reprogramar'):
   issues.append(program_sync_issue(line,key,'Status sem equivalente no sistema.'))
  else:
   data=dict(zip(PROGRAM_SHEET_FIELDS,(original[0] or 'PLANO DE MANUTENÇÃO',original[1],status,*original[3:])))
   rows.append((line,key,data))
 return rows,issues

def program_sheet_date(value):
 if type(value) is int:
  try: return (datetime.date(1899,12,30)+datetime.timedelta(days=value)).isoformat()
  except OverflowError: return None
 for form in ('%d/%m/%Y','%Y-%m-%d','%d/%m/%y','%d/%m/%Y %H:%M:%S'):
  try: return datetime.datetime.strptime(str(value or '').strip(),form).date().isoformat()
  except ValueError: pass
 return None

def program_sync_issue(line,key,message):
 order,date,team=key
 return {'line':line,'order':order,'date':date,'team':team,'message':message}

def program_sync_plan(c,spreadsheet_id,prepared):
 rows,invalid=prepared
 review=list(invalid)
 changes=[]; adopted=[]; identical=duplicates=0
 source={}
 for line,key,data in rows:
  source.setdefault(key,[]).append((line,data))
 active={r[0] for r in c.execute('SELECT code FROM teams WHERE active=1')}
 known={order_text(r[0]) for r in c.execute('SELECT DISTINCT execution_order FROM services')}
 snapshots={(r['execution_order'],r['scheduled_date'],r['team_code']):json.loads(r['snapshot_json'])
  for r in c.execute('SELECT * FROM program_sheet_snapshot WHERE spreadsheet_id=?',(spreadsheet_id,))}
 current={}
 for row in c.execute('SELECT * FROM program_services'):
  current.setdefault((row['execution_order'],row['scheduled_date'],row['team_code']),[]).append(row)
 for key,entries in source.items():
  order,date,team=key
  line,data=entries[0]
  if any(other!=data for _,other in entries):
   review.append(program_sync_issue(line,key,'Há linhas divergentes para a mesma ordem, data e equipe.'))
   continue
  duplicates+=len(entries)-1
  local=current.get(key,[])
  baseline=snapshots.get(key)
  issue=''
  conflict={}
  if len(local)>1:
   issue='Há mais de um cadastro no sistema para a mesma ordem, data e equipe.'
  elif local:
   row=local[0]
   before={field:row[field] for field in PROGRAM_SHEET_FIELDS}
   if before==data:
    identical+=1
    if baseline!=data: adopted.append((key,data))
    continue
   if baseline is None:
    issue='Cadastro existente sem referência anterior. Confira as diferenças antes de alterar.'
    conflict={field:{'system':before[field],'sheet':value} for field,value in data.items() if value!=before[field]}
   else:
    diff={field:value for field,value in data.items() if value!=baseline[field] and value!=before[field]}
    if not diff:
     identical+=1
     continue
    conflict={field:{'previous':baseline[field],'system':before[field],'sheet':value}
     for field,value in diff.items() if before[field]!=baseline[field]}
    if conflict:
     issue='O mesmo campo foi alterado na planilha e no sistema.'
    elif 'status' in diff and not diff['status'] and before['status']:
     issue='A planilha apagou um retorno que está registrado no sistema.'
     conflict={'status':{'previous':baseline['status'],'system':before['status'],'sheet':diff['status']}}
    else:
     changes.append({'kind':'update','line':line,'key':key,'id':row['id'],'revision':row['revision'],
      'data':data,'before':{k:before[k] for k in diff},'changes':diff})
  elif baseline is not None:
   issue='A programação antiga mudou de data, equipe ou foi removida no sistema.'
  elif order not in known:
   issue='Ordem sem correspondência na Base de Dados.'
  elif team and team not in active:
   issue='Equipe não cadastrada ou inativa.'
  elif programming_state(c,order)!='Encontrada e disponível':
   issue='Ordem já programada ou finalizada. Confira antes de incluir outra programação.'
  elif scheduling_conflict(c,team,date,None):
   issue='Equipe indisponível nessa data. Confira a programação no Cadastro.'
  else:
   changes.append({'kind':'insert','line':line,'key':key,'data':data})
  if issue:
   row=program_sync_issue(line,key,issue)
   if conflict: row['conflict']=conflict
   review.append(row)
 # A confirmação não pode criar dois agendamentos inéditos na mesma operação sem revisão.
 new_by_order={}
 for item in changes:
  if item['kind']=='insert':
   new_by_order[item['key'][0]]=new_by_order.get(item['key'][0],0)+1
 eligible=[]
 for item in changes:
  if item['kind']=='insert' and new_by_order[item['key'][0]]>1:
   review.append(program_sync_issue(item['line'],item['key'],'A planilha propõe mais de um novo cadastro para a ordem.'))
  else:
   eligible.append(item)
 return eligible,review,adopted,identical,duplicates

def save_program_sheet_snapshot(c,spreadsheet_id,key,data):
 c.execute("""INSERT INTO program_sheet_snapshot(spreadsheet_id,execution_order,scheduled_date,team_code,snapshot_json)
  VALUES(?,?,?,?,?) ON CONFLICT(spreadsheet_id,execution_order,scheduled_date,team_code)
  DO UPDATE SET snapshot_json=excluded.snapshot_json""",(spreadsheet_id,*key,json.dumps(data,ensure_ascii=False)))

def apply_program_sync(c,spreadsheet_id,changes,adopted,actor):
 now=datetime.datetime.now().isoformat(timespec='seconds')
 updated=inserted=0
 sequence={}
 for item in changes:
  order,date,team=item['key']
  data=item['data']
  diff=item.get('changes',{})
  if item['kind']=='insert':
   route=(team,date)
   if date and route not in sequence:
    sequence[route]=c.execute('SELECT COALESCE(MAX(sequence_no),0) FROM program_services WHERE team_code=? AND scheduled_date=?',route).fetchone()[0]
   if date: sequence[route]+=1
   sid=c.execute("""INSERT INTO program_services(execution_order,scheduled_date,team_code,origin,authorization,status,reason,
    observation,created_at,updated_at,sequence_no) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
    (order,date,team,*(data[field] for field in PROGRAM_SHEET_FIELDS),now,now,sequence.get(route,0))).lastrowid
   effective=data
   inserted+=1
  else:
   sid=item['id']
   assignments=','.join(field+'=?' for field in diff)
   c.execute(f'UPDATE program_services SET {assignments},updated_at=? WHERE id=?',(*diff.values(),now,sid))
   effective=c.execute('SELECT status,reason,observation FROM program_services WHERE id=?',(sid,)).fetchone()
   updated+=1
  add_history(c,sid,team,date,effective['status'],effective['reason'],actor,'Sincronização do Cadastro de Serviços')
  if effective['status'] and (item['kind']=='insert' or set(diff)&{'status','reason','observation'}):
   c.execute("""INSERT INTO service_return_history(execution_order,status,reason,observation,changed_by,changed_at,
    team_code,scheduled_date,program_service_id) VALUES(?,?,?,?,?,?,?,?,?)""",
    (order,effective['status'],effective['reason'],effective['observation'],actor,now,team,date,sid))
  if item['kind']=='insert' or set(diff)&{'status','reason','observation'}:
   refresh_current_return(c,order)
  save_program_sheet_snapshot(c,spreadsheet_id,item['key'],data)
 for key,data in adopted:
  save_program_sheet_snapshot(c,spreadsheet_id,key,data)
 return inserted,updated

# Até o lançamento oficial, a planilha e o sistema andam juntos; depois a conferência para sozinha.
SHEET_CHECK_UNTIL='2027-01-04'
_sheet_check_lock=threading.Lock()

def sheet_check_active(): return datetime.date.today().isoformat()<=SHEET_CHECK_UNTIL

def sheet_check_compare(c,rows,ancillary,today):
 """Diferenças entre a planilha oficial e o sistema. Só lê, nunca corrige."""
 recent=(datetime.date.fromisoformat(today)-datetime.timedelta(days=30)).isoformat()
 programs={}
 for row in c.execute('SELECT id,execution_order,scheduled_date,team_code,status FROM program_services'): programs.setdefault(row['execution_order'],[]).append(row)
 known={order_text(row[0]) for row in c.execute('SELECT DISTINCT execution_order FROM services')}
 day=lambda value:'/'.join(reversed(value.split('-')[1:]))
 sheet={}; missing=[]; returns=[]
 for line,key,data in rows: sheet.setdefault(key,data)
 for (order,date,team),data in sheet.items():
  if not date or not team: continue
  local=programs.get(order,[]); same=next((row for row in local if row['scheduled_date']==date and row['team_code']==team),None)
  item={'order':order,'date':date,'team':team}
  if same:
   if data['status'] and not str(same['status'] or '').strip() and date>=recent: returns.append({**item,'note':data['status']+(' · '+data['reason'] if data['reason'] and data['reason']!=data['status'] else '')})
  elif date>=today and not data['status']:
   latest=max(local,key=lambda row:(row['scheduled_date'],row['id'])) if local else None
   if order not in known: note='A ordem não existe na Base de Dados'
   elif not latest: note='Sem programação no sistema'
   elif not latest['scheduled_date'] or not latest['team_code']: note='No sistema está sem data ou sem equipe'
   else: note=f"No sistema está em {day(latest['scheduled_date'])}, {latest['team_code']}, {(latest['status'] or 'sem retorno').lower()}"
   missing.append({**item,'note':note})
 extra=[{'order':order,'date':row['scheduled_date'],'team':row['team_code'],'note':'Não está na planilha nesse dia e equipe'} for order,items in programs.items() for row in items
  if row['scheduled_date']>=today and row['team_code'] and (order,row['scheduled_date'],row['team_code']) not in sheet]
 off={ancillary_key('unavailability',row) for row in c.execute('SELECT * FROM unavailabilities')}
 absences=[{'order':row['type'],'date':row['start_date'],'team':row['team_code'],'note':'Indisponibilidade que está só na planilha'} for kind,_,row in ancillary
  if kind=='unavailability' and row['end_date']>=today and ancillary_key(kind,row) not in off]
 order=lambda item:(item['date'],item['team'],item['order'])
 return {name:sorted(items,key=order) for name,items in (('missing',missing),('returns',returns),('extra',extra),('absences',absences))}

def run_sheet_check():
 """Lê a planilha, compara e guarda o resultado do dia."""
 if not _sheet_check_lock.acquire(blocking=False): raise InvalidRequest('A conferência já está em andamento. Aguarde um instante.')
 try:
  now=datetime.datetime.now(); result={'at':now.isoformat(timespec='seconds'),'error':''}
  try:
   with database() as c: sheet=google_sheet_config(c)['spreadsheet_id']
   rows,_=program_sheet_rows(read_program_sheet(sheet)); ancillary,_=ancillary_source(sheet)
   with database() as c: result.update(sheet_check_compare(c,rows,ancillary,now.date().isoformat()))
  except (InvalidRequest,ValueError) as error: result['error']=str(error)
  with database() as c: set_app_setting(c,'sheet_check',json.dumps(result,ensure_ascii=False))
  return result
 finally: _sheet_check_lock.release()

def saved_sheet_check(c):
 try: return json.loads(app_setting(c,'sheet_check','')) or None
 except ValueError: return None

def sheet_check_summary(c):
 saved=saved_sheet_check(c)
 return None if not saved else {'at':saved['at'],'error':saved['error'],**{name:len(saved.get(name,[])) for name in ('missing','returns','extra','absences')}}

def sheet_check_loop():
 """Uma conferência por dia, de manhã; se falhar, tenta de novo a cada hora."""
 while sheet_check_active():
  try:
   now=datetime.datetime.now()
   with database() as c: saved=saved_sheet_check(c)
   last=saved['at'] if saved else ''
   if now.hour>=6 and (last[:10]<now.date().isoformat() or saved['error'] and last<(now-datetime.timedelta(hours=1)).isoformat()): run_sheet_check()
  except InvalidRequest: pass
  except Exception: LOGGER.exception('Falha na conferência diária com a planilha')
  time.sleep(300)

# Os mesmos nomes da lista de retorno (RETURN_REASONS, em src/teamKinds.ts).
REASON_NAMES={service_price_key(name):name for name in ('Sem acesso','Poste podre','Fio 6','Cabo 4 sem alma','Clima / Tempo','Falta de tempo em campo','Movido emergencial',
 'Desligamento necessário','Sem material','Sem equipamento','Cesto duplo','Oficina mecânica','Carros no local','Outros motivos')}
REASON_NAMES.update({'POSTE PODRE / POSTE TORTO':'Poste podre','CABO 4 SEM ALMA / MUITA EMENDA':'Cabo 4 sem alma'})

def reason_parts(text):
 """Motivos de um retorno, {chave: nome}: maiúsculas, acentos e nomes antigos contam como o mesmo motivo."""
 found={}
 for part in str(text or '').split(','):
  key=service_price_key(part)
  if key:
   name=REASON_NAMES.get(key) or ' '.join(part.split()); found.setdefault(service_price_key(name),name)
 return found

def reason_label(names,text):
 """Um nome só para o conjunto de motivos da ordem; `names` guarda a grafia usada para o que está fora da lista."""
 return ', '.join(names.setdefault(key,name) for key,name in sorted(reason_parts(text).items()))

def report_packs(q):
 """Pacotes escolhidos no relatório (coluna Pacote/Mês da Base de Dados). Vazio = todos."""
 packs=sorted({value.strip() for value in q.get('pack',[]) if value.strip()})
 if len(packs)>100 or any(len(value)>80 for value in packs): raise InvalidRequest('Seleção de pacotes inválida.')
 return packs

def package_filter(c,packs,rows):
 """Programações do pacote e os pacotes da base, com os que têm serviço no período primeiro."""
 orders=defect_index(c)[0]; pack=lambda row: orders.get(row['execution_order'].strip(),{}).get('pack','')
 present={pack(row) for row in rows}
 names=sorted({item['pack'] for item in orders.values() if item['pack']},key=lambda name:(name not in present,name))
 return ([row for row in rows if pack(row) in packs] if packs else rows),names

def reason_report(c,start,end,packs=()):
 """Motivos do que não foi executado, por equipe. Uma ordem com dois motivos conta nos dois."""
 names={}; counts={}; teams={}; lost=0
 rows,packages=package_filter(c,packs,c.execute('SELECT execution_order,team_code,status,reason FROM program_services WHERE scheduled_date BETWEEN ? AND ?',(start,end)).fetchall())
 for row in rows:
  status=normalize_return_status(row['status']); team=row['team_code'].strip(); entry=teams.setdefault(team,{'team':team,'scheduled':0,'executed':0,'lost':0}); entry['scheduled']+=1
  if status=='Executado': entry['executed']+=1
  if status not in ('Não executado','Reprogramar'): continue
  lost+=1; entry['lost']+=1
  for key,name in (reason_parts(row['reason']) or {'':'Sem motivo informado'}).items():
   names.setdefault(key,name); by_team=counts.setdefault(key,{}); by_team[team]=by_team.get(team,0)+1
 position={team:index for index,team in enumerate(PRIMARY_TEAMS)}
 return {'start':start,'end':end,'packages':packages,'packs':list(packs),'lost':lost,'scheduled':sum(entry['scheduled'] for entry in teams.values()),'executed':sum(entry['executed'] for entry in teams.values()),
  'teams':sorted(teams.values(),key=lambda entry:(position.get(entry['team'],999),entry['team'])),
  'reasons':sorted(({'key':key,'reason':names[key],'total':sum(by_team.values()),'teams':by_team} for key,by_team in counts.items()),key=lambda item:(-item['total'],item['reason']))}

def reason_orders(c,start,end,reasons,monthly,packs=()):
 """Ordens por trás de um motivo, com a mesma conta do relatório de onde ele veio.
 No mês, cada motivo conta em separado e entram as reprogramadas; nos demais, vale o conjunto e só o que não foi executado."""
 chosen={frozenset(() if name in ('Motivo não informado','Sem motivo informado') else reason_parts(name)) for name in reasons}
 rows=[]
 for row in package_filter(c,packs,c.execute('SELECT id,TRIM(execution_order) AS execution_order,team_code,scheduled_date,status,reason FROM program_services WHERE scheduled_date BETWEEN ? AND ?',(start,end)).fetchall())[0]:
  status=normalize_return_status(row['status']); parts=frozenset(reason_parts(row['reason']))
  if status!='Não executado' and not (monthly and status=='Reprogramar'): continue
  if parts in chosen or monthly and any(frozenset((key,)) in chosen for key in parts): rows.append((row,status))
 orders=sorted({row['execution_order'] for row,_ in rows}); sources=latest_service_payloads(c,orders); dates={}; done={}
 for item in c.execute("SELECT TRIM(execution_order) AS execution_order,scheduled_date,status FROM program_services WHERE scheduled_date<>'' AND TRIM(execution_order) IN (SELECT value FROM json_each(?)) ORDER BY scheduled_date",(json.dumps(orders),)):
  dates.setdefault(item['execution_order'],{})[item['scheduled_date']]=True
  if normalize_return_status(item['status'])=='Executado': done[item['execution_order']]=item['scheduled_date']
 today=datetime.date.today().isoformat(); items=[]
 for row,status in rows:
  order=row['execution_order']; source=sources.get(order,{}); text=lambda name: '' if (value:=' '.join(str(source.get(name) or '').split())) in ('-','N/A') else value
  # Duas equipes no mesmo dia são uma programação só.
  past=[day for day in dates[order] if day<=max(today,row['scheduled_date'])]; ahead=[day for day in dates[order] if day not in past]
  items.append({'id':row['id'],'order':order,'team':row['team_code'].strip(),'date':row['scheduled_date'],'status':status,'defect':text('DESCRIÇÃO DA AÇÃO P/ DEF'),
   'place':' · '.join(value for value in (text('CONJUNTO'),text('AL'),order_text(text('Nº COMP INSPEÇÃO'))) if value),'priority':text('PRIO DEF'),'pack':text('Pacote_Mês').replace('_',' '),
   'times':len(past),'dates':past,'next':ahead[0] if ahead else '','done':done.get(order,'')})
 return sorted(items,key=lambda item:(-item['times'],item['date'],item['team'],item['order']))

# Meta de eficiência: circuitos que faltam pouco para terminar, numa lista por mês colada pelo administrador.
# Cada linha é um componente do circuito; os defeitos vêm da Base de Dados por circuito + componente.
MONTH_NAMES=('JANEIRO','FEVEREIRO','MARCO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO')

def ensure_efficiency(c):
 c.execute("""CREATE TABLE IF NOT EXISTS efficiency_targets(id INTEGER PRIMARY KEY AUTOINCREMENT,month TEXT NOT NULL,circuit TEXT NOT NULL,component TEXT NOT NULL,
  quantity INTEGER NOT NULL,kind TEXT NOT NULL DEFAULT '',team_type TEXT NOT NULL DEFAULT '',planned_date TEXT NOT NULL DEFAULT '',si TEXT NOT NULL DEFAULT '',
  included TEXT NOT NULL DEFAULT '[]',excluded TEXT NOT NULL DEFAULT '[]',since TEXT NOT NULL,updated_by TEXT NOT NULL,updated_at TEXT NOT NULL,UNIQUE(month,circuit,component))""")

_defects={'key':None,'orders':{},'components':{}}
_defects_lock=threading.Lock()
def defect_index(c):
 """Defeito de cada ordem na versão mais recente da base, e as ordens de cada componente. Só relê quando a base muda."""
 key=tuple(c.execute('SELECT (SELECT COALESCE(MAX(id),0) FROM services),(SELECT COUNT(*) FROM services),(SELECT COALESCE(MAX(id),0) FROM service_edit_history),(SELECT COUNT(*) FROM service_base_exclusions)').fetchone())+(str(DB),)
 with _defects_lock:
  if _defects['key']!=key:
   text=lambda source,name: ' '.join(str(source.get(name) or '').split()); orders={}; components={}
   hidden={row[0].strip() for row in c.execute('SELECT execution_order FROM service_base_exclusions')}
   for row in c.execute('SELECT execution_order,source_payload FROM services ORDER BY id'):
    source=payload({'source_payload':row[1]}); order=row[0].strip()
    orders[order]={'circuit':text(source,'AL').upper(),'component':order_text(source.get('Nº COMP INSPEÇÃO')),'service':text(source,'DESCRIÇÃO DA AÇÃO P/ DEF'),'pole':text(source,'GEO ANTIGO'),
     'type':text(source,'EQUIPE PEP').upper(),'pack':text(source,'Pacote_Mês'),'inspection':text(source,'ORDEM DE INSPEÇÃO'),'item':text(source,'TEXTO ADICIONAL DEFEITO')}
   for order in hidden: orders.pop(order,None)
   for order,defect in orders.items(): components.setdefault((defect['circuit'],defect['component']),[]).append(order)
   _defects.update(key=key,orders=orders,components=components)
  return _defects['orders'],_defects['components']

def parse_efficiency_list(text,year):
 """Lê a lista copiada da planilha, com o cabeçalho. Devolve as linhas prontas ou diz o que está errado."""
 lines=[line.split('\t') for line in str(text or '').replace('\r','').split('\n') if line.strip()]
 if len(lines)<2 or len(lines[0])<4: raise InvalidRequest('Copie a lista direto da planilha, com o cabeçalho e as linhas.')
 headers=[normalize_sheet_header(value) for value in lines[0]]
 def column(*names,exact=False):
  return next((index for index,header in enumerate(headers) for name in names if (header==name if exact else name in header)),None)
 columns={'month':column('MES'),'circuit':column('SEAL','ALIMENTADOR','CIRCUITO'),'component':column('COMP'),'team_type':column('EQUIPE'),'date':column('DATAPROG'),'new_date':column('NOVADATA'),'si':column('SI',exact=True),'quantity':column('QUANT','QTD')}
 for name,label in (('month','mês'),('circuit','SEAL (circuito)'),('component','nº do componente'),('quantity','quantia de defeitos')):
  if columns[name] is None: raise InvalidRequest(f'Não encontrei a coluna de {label}. Copie a lista com o cabeçalho.')
 rows=[]; seen=set()
 for number,line in enumerate(lines[1:],2):
  cell=lambda name: ' '.join(line[columns[name]].split()) if columns[name] is not None and columns[name]<len(line) else ''
  name=normalize_sheet_header(cell('month')); circuit=cell('circuit').upper(); component=order_text(cell('component')); amount=re.match(r'(\d{1,4})\s*(.*)',cell('quantity'))
  if name not in MONTH_NAMES: raise InvalidRequest(f'Linha {number}: mês "{cell("month")}" não reconhecido.')
  if not circuit or not component: raise InvalidRequest(f'Linha {number}: falta o circuito ou o componente.')
  if not amount or not int(amount[1]): raise InvalidRequest(f'Linha {number}: a quantia de defeitos precisa começar com um número.')
  planned=''
  for value in (cell('new_date'),cell('date')):
   if not value: continue
   try: planned=datetime.datetime.strptime(value,'%d/%m/%Y').date().isoformat(); break
   except ValueError: raise InvalidRequest(f'Linha {number}: data "{value}" inválida. Use dia/mês/ano.')
  row={'month':f'{year}-{MONTH_NAMES.index(name)+1:02d}','circuit':circuit,'component':component,'quantity':int(amount[1]),'kind':amount[2].strip(),'team_type':cell('team_type'),'planned_date':planned,'si':cell('si')}
  key=(row['month'],circuit,component)
  if key in seen: raise InvalidRequest(f'Linha {number}: {circuit}, componente {component}, está repetido na lista.')
  seen.add(key); rows.append(row)
 return rows

def efficiency_match(kind,service):
 """A lista separa postes e podas; o resto (OPEX) vale para qualquer serviço do componente."""
 kind,service=service_price_key(kind),service_price_key(service)
 word=next((word for word in ('POSTE','PODA') if word in kind),'')
 return word in service

def efficiency_order_state(programs,since,today,month):
 """Situação de uma ordem dentro da meta. O que já estava executado antes da lista não conta (None)."""
 dated=[row for row in programs if row['scheduled_date'] and row['team_code']]; fresh=[row for row in dated if row['scheduled_date']>=since]
 done=[row for row in fresh if row['status']=='Executado']
 if done: return 'done',done[-1]
 if fresh and not fresh[-1]['status']:
  row=fresh[-1]; return ('waiting' if row['scheduled_date']<today else 'outside' if row['scheduled_date'][:7]>month else 'planned'),row
 if not fresh and any(row['status']=='Executado' for row in dated): return None,None
 if not dated: return 'open',None
 # Programação antiga ainda sem retorno: espera o retorno por um mês; depois disso a data não vale mais.
 return ('back' if dated[-1]['status'] else 'waiting' if dated[-1]['scheduled_date']>=(datetime.date.fromisoformat(since)-datetime.timedelta(days=30)).isoformat() else 'open'),dated[-1]

EFFICIENCY_RANK={'open':0,'back':1,'outside':2,'planned':3,'waiting':4,'done':5}
def efficiency_month(c,user,month=None):
 """Situação da lista do mês: por circuito, por defeito e por ordem. Um defeito vale pela ordem mais atrasada dele."""
 months=[row[0] for row in c.execute('SELECT DISTINCT month FROM efficiency_targets ORDER BY month')]
 if not months: return {'months':[],'month':'','targets':[],'totals':{},'reasons':[]}
 today=datetime.date.today().isoformat()
 if month not in months: month=next((value for value in months if value>=today[:7]),months[-1])
 orders,components=defect_index(c); names=planner_names(c); group=planner_group(user); targets=[]; wanted=set()
 for row in c.execute('SELECT * FROM efficiency_targets WHERE month=? ORDER BY circuit,component',(month,)):
  target=dict(row); included=json.loads(row['included']); excluded=set(json.loads(row['excluded']))
  found=[order for order in components.get((row['circuit'],row['component']),[]) if efficiency_match(row['kind'],orders[order]['service'])]
  target['orders']=[order for order in dict.fromkeys(found+included)]; target['excluded']=excluded; wanted.update(target['orders']); targets.append(target)
 programs={}; wanted=sorted(wanted)
 for start in range(0,len(wanted),500):
  batch=wanted[start:start+500]
  for row in c.execute('SELECT execution_order,scheduled_date,team_code,status,reason FROM program_services WHERE execution_order IN ('+','.join('?' for _ in batch)+') ORDER BY scheduled_date,id',batch):
   programs.setdefault(row['execution_order'],[]).append({**dict(row),'status':normalize_return_status(row['status'])})
 result=[]; totals=dict.fromkeys(('quantity','done','planned','unscheduled','outside','missing'),0); reasons={}
 for target in targets:
  defects={}; removed=[]
  for order in target['orders']:
   defect=orders.get(order,{}); rows=programs.get(order,[]); state,row=efficiency_order_state(rows,target['since'],today,month)
   if state is None and order not in json.loads(target['included']): continue
   if state is None: state,row='done',next(item for item in reversed(rows) if item['status']=='Executado')
   returns=[item for item in rows if item['status'] in ('Reprogramar','Não executado')]
   entry={'order':order,'state':state,'date':row['scheduled_date'] if row else '','team':row['team_code'] if row else '','returns':len(returns),'reason':returns[-1]['reason'] if returns else '','service':defect.get('service',''),'pole':defect.get('pole',''),'type':defect.get('type','')}
   if order in target['excluded']: removed.append(entry); continue
   for item in returns:
    if item['scheduled_date']>=target['since']:
     for key,name in (reason_parts(item['reason']) or {'':'Sem motivo informado'}).items(): reasons.setdefault(key,[name,0])[1]+=1
   key=(defect.get('inspection'),defect.get('item')) if defect.get('inspection') and defect.get('item') else order
   defects.setdefault(key,[]).append(entry)
  states=[min((item['state'] for item in items),key=EFFICIENCY_RANK.get) for items in defects.values()]
  count=lambda *wanted: sum(state in wanted for state in states)
  done,planned,unscheduled,outside=count('done'),count('planned','waiting'),count('open','back'),count('outside'); missing=max(0,target['quantity']-len(states))
  entries=sorted((item for items in defects.values() for item in items),key=lambda item:(EFFICIENCY_RANK[item['state']],item['date'],item['order']))
  types={item['type'] for item in entries if item['state'] in ('open','back')}; owners=[name for name,group_ in PLANNER_GROUPS.items() if {item['type'] for item in entries}&set(group_['types'])]
  coming=min(((item['date'],item['team']) for item in entries if item['state']=='planned'),default=None)
  result.append({**{name:target[name] for name in ('id','circuit','component','quantity','kind','team_type','planned_date','si')},'included':json.loads(target['included']),
   'tone':'open' if unscheduled else 'outside' if outside else 'missing' if missing else 'planned' if planned else 'done','found':len(states),'done':done,'planned':planned,'unscheduled':unscheduled,'outside':outside,'missing':missing,
   'mine':not group or not types or bool(types&set(PLANNER_GROUPS[group]['types'])),
   'owners':[names[name] for name in owners],'next':{'date':coming[0],'team':coming[1]} if coming else None,'defects':entries,'removed':removed})
  for name,value in (('quantity',target['quantity']),('done',min(done,target['quantity'])),('planned',planned),('unscheduled',unscheduled),('outside',outside),('missing',missing)): totals[name]+=value
 rank={'open':0,'outside':1,'missing':2,'planned':3,'done':4}
 result.sort(key=lambda item:(rank[item['tone']],item['circuit'],item['component']))
 return {'months':months,'month':month,'targets':result,'totals':totals,'reasons':[{'reason':name,'total':total} for name,total in sorted(reasons.values(),key=lambda item:(-item[1],item[0]))]}

def efficiency_missing_text(data):
 return '; '.join(f"{item['circuit']}, componente {item['component']}: {item['missing']}" for item in data['targets'] if item['missing'])

def save_efficiency_list(c,user,text,year):
 """Inclui ou atualiza as linhas da lista. Não apaga linhas antigas e avisa os administradores do que falta cadastrar."""
 rows=parse_efficiency_list(text,year); now=datetime.datetime.now().isoformat(timespec='seconds'); who=user['display_name']
 for row in rows:
  c.execute("""INSERT INTO efficiency_targets(month,circuit,component,quantity,kind,team_type,planned_date,si,since,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)
   ON CONFLICT(month,circuit,component) DO UPDATE SET quantity=excluded.quantity,kind=excluded.kind,team_type=excluded.team_type,planned_date=excluded.planned_date,si=excluded.si,updated_by=excluded.updated_by,updated_at=excluded.updated_at""",
   (*(row[name] for name in ('month','circuit','component','quantity','kind','team_type','planned_date','si')),now[:10],who,now))
 for month in sorted({row['month'] for row in rows}):
  data=efficiency_month(c,user,month); missing=efficiency_missing_text(data)
  if missing: chat_notice(c,f"Meta de eficiência {month[5:]}/{month[:4]}: {data['totals']['missing']} defeito(s) da lista não estão na Base de Dados. Falta cadastrar: {missing}.")
 return efficiency_month(c,user,rows[0]['month'])

def update_efficiency_target(c,user,p):
 """Ajuste de uma linha: quantidade, ordens ligadas à mão, ordens fora da meta ou retirada da lista."""
 try: tid=int(p.get('id'))
 except (TypeError,ValueError): raise InvalidRequest('Linha da meta não encontrada.')
 row=c.execute('SELECT * FROM efficiency_targets WHERE id=?',(tid,)).fetchone()
 if not row: raise InvalidRequest('Esta linha não está mais na meta. Atualize a página.')
 if p.get('remove') is True: c.execute('DELETE FROM efficiency_targets WHERE id=?',(tid,)); return efficiency_month(c,user,row['month'])
 quantity=p.get('quantity',row['quantity'])
 if isinstance(quantity,bool) or not isinstance(quantity,int) or not 1<=quantity<=9999: raise InvalidRequest('Informe a quantidade de defeitos, de 1 a 9999.')
 lists={}
 for name in ('included','excluded'):
  value=p.get(name,json.loads(row[name]))
  if not isinstance(value,list) or len(value)>500 or not all(isinstance(item,str) and item.strip() for item in value): raise InvalidRequest('Informe números de ordem válidos.')
  lists[name]=list(dict.fromkeys(order_text(item) for item in value))
 known=defect_index(c)[0]; unknown=[order for order in lists['included'] if order not in known]
 if unknown: raise InvalidRequest('Ordem que não está na Base de Dados: '+', '.join(unknown[:8])+'.')
 c.execute('UPDATE efficiency_targets SET quantity=?,included=?,excluded=?,updated_by=?,updated_at=? WHERE id=?',(quantity,json.dumps(lists['included']),json.dumps(lists['excluded']),user['display_name'],datetime.datetime.now().isoformat(timespec='seconds'),tid))
 return efficiency_month(c,user,row['month'])

def normalize_sheet_header(value):
 text=unicodedata.normalize('NFKD',str(value or '').strip())
 text=''.join(ch for ch in text if not unicodedata.combining(ch))
 return re.sub(r'[^A-Z0-9]','',text.upper())

def map_google_sheet_values(values):
 if len(values)<2:
  raise ValueError('A aba não possui cabeçalho e linhas de dados suficientes.')
 source_headers=list(values[0])+['']*max(0,26-len(values[0]))
 order_header=normalize_sheet_header(source_headers[2])
 if 'ORDEM' not in order_header or 'EXECUCAO' not in order_header:
  raise ValueError(f'O mapeamento oficial espera ORDEM DE EXECUÇÃO na coluna C. Cabeçalho encontrado: "{source_headers[2] or '(vazio)'}".')
 rows=[]
 for physical_line, source_row in enumerate(values[1:],2):
  padded=list(source_row)+['']*max(0,26-len(source_row))
  mapped={field:str(padded[col] if padded[col] is not None else '').strip() for col,field in GOOGLE_SHEET_COLUMN_MAP}
  mapped['GEO NOVO']=''
  if any(mapped.values()):
   mapped['_source_line']=physical_line
   rows.append(mapped)
 if not rows:
  raise ValueError('A aba não possui linhas preenchidas nas colunas mapeadas A:Z.')
 return GOOGLE_SHEET_PUBLIC_HEADERS, rows

def read_google_sheet_values(spreadsheet_id, gid, end_column='Z'):
 if not GOOGLE_SERVICE_ACCOUNT_FILE.is_file():
  raise ValueError('Credencial não encontrada. Coloque o JSON da Conta de Serviço em secrets\\google_sheets_service_account.json no computador servidor.')
 try:
  from google.oauth2 import service_account
  from google.auth.transport.requests import Request
  import requests
 except ImportError as exc:
  raise ValueError('Dependência Google ausente. Execute INSTALAR_DEPENDENCIAS_GOOGLE.bat no computador servidor.') from exc
 try:
  info=json.loads(GOOGLE_SERVICE_ACCOUNT_FILE.read_text(encoding='utf-8'))
  if info.get('type')!='service_account' or not info.get('client_email'):
   raise ValueError('O JSON informado não parece ser uma chave válida de Conta de Serviço do Google.')
  creds=service_account.Credentials.from_service_account_file(
   str(GOOGLE_SERVICE_ACCOUNT_FILE),
   scopes=['https://www.googleapis.com/auth/spreadsheets.readonly'])
  creds.refresh(Request())
  headers={'Authorization':f'Bearer {creds.token}'}
  base=f'https://sheets.googleapis.com/v4/spreadsheets/{spreadsheet_id}'
  # Reutiliza a conexão HTTPS entre as chamadas e consulta também o limite
  # de linhas da aba para evitar uma única resposta A:Z gigantesca.
  with requests.Session() as http:
   meta_resp=http.get(base,headers=headers,params={'fields':'sheets.properties(sheetId,title,gridProperties(rowCount))'},timeout=(10,45))
   if meta_resp.status_code>=400:
    try: detail=meta_resp.json().get('error',{}).get('message','')
    except Exception: detail=meta_resp.text[:300]
    if meta_resp.status_code==403:
     raise ValueError('Google recusou a leitura. Confira se a Sheets API está ativa e se a planilha foi compartilhada como Leitor com '+info['client_email']+'.')
    raise ValueError(f'Falha ao consultar a planilha (HTTP {meta_resp.status_code}): {detail}')
   meta=meta_resp.json()
   target=None; row_count=0
   for item in meta.get('sheets',[]):
    props=item.get('properties',{})
    if str(props.get('sheetId'))==str(gid):
     target=props.get('title')
     row_count=int((props.get('gridProperties') or {}).get('rowCount') or 1000)
     break
   if not target:
    gids=', '.join(f"{x.get('properties',{}).get('title')} (gid {x.get('properties',{}).get('sheetId')})" for x in meta.get('sheets',[]))
    raise ValueError(f'A aba gid={gid} não foi encontrada. Abas disponíveis: {gids or "nenhuma"}.')
   if row_count>100000:
    raise ValueError(f'A aba possui {row_count:,} linhas configuradas. Reduza as linhas vazias/formatações excedentes no Google Sheets para até 100.000 e tente novamente.')
   escaped_title=target.replace("'","''")
   values=[]; start_row=1; page_size=1000
   while start_row<=max(1,row_count):
    end_row=min(start_row+page_size-1,max(1,row_count))
    range_name=f"'{escaped_title}'!A{start_row}:{end_column}{end_row}"
    # FORMATTED_VALUE retorna o resultado calculado/exibido das fórmulas,
    # não o texto das fórmulas. Assim preservamos datas e códigos formatados.
    params={'valueRenderOption':'FORMATTED_VALUE','majorDimension':'ROWS'}
    try:
     value_resp=http.get(base+'/values/'+quote(range_name,safe="'!:"),headers=headers,params=params,timeout=(10,45))
    except requests.exceptions.Timeout:
     if page_size>125:
      page_size=max(125,page_size//2)
      continue
     raise ValueError(f'A leitura da aba {target} excedeu o tempo mesmo em blocos de {page_size} linhas. Tente novamente ou verifique se há fórmulas excessivas na aba.')
    if value_resp.status_code>=400:
     try: detail=value_resp.json().get('error',{}).get('message','')
     except Exception: detail=value_resp.text[:300]
     if value_resp.status_code==403:
      raise ValueError('Google recusou a leitura. Confira se a planilha foi compartilhada como Leitor com '+info['client_email']+'.')
     raise ValueError(f'Falha ao ler a aba {target}, linhas {start_row}-{end_row} (HTTP {value_resp.status_code}): {detail}')
    page=value_resp.json().get('values',[])
    expected=end_row-start_row+1
    # Preenche as linhas vazias omitidas pela API para manter o número real
    # da linha de origem exibido na prévia de importação.
    for offset in range(expected):
     values.append(page[offset] if offset<len(page) else [])
    start_row=end_row+1
  return target, values, info.get('client_email','')
 except ValueError:
  raise
 except Exception as exc:
  raise ValueError(f'Não foi possível conectar ao Google Sheets: {exc}') from exc

# As abas originais são importadas; a aba Demandas Extras Concluídas é uma visão derivada.
ANCILLARY_FIELDS={
 'unavailability':('start_date','end_date','team_code','type','description','observation'),
 'extras':('locality','occurrence','nds','team_code','completion_date','execution_order','al','component_no','busbar','anomaly_description','defect_qty','si','reason_observation','status','month'),
}
ANCILLARY_HEADERS={
 'unavailability':('DATAINICIO','DATAFIM','EQUIPE','TIPO','DESCRICAO','OBSERVACAO'),
 'extras':('LOCALIDADE','OCORRENCIA','NDS','NOMEEQUIPE','DATADECONCLUSAO','ORDEMSERVICO','AL','NCOMP','BARRAMENTO','DESCRICAOANOMALIA','QTDDEF','SI','MOTIVOOBSERVACAO','STATUS','MES'),
}
ANCILLARY_SHEETS={'unavailability':'716867984','extras':'1871307605'}
_ancillary_previews={}

def ancillary_source(sid):
 prepared=[]; issues=[]
 for kind,gid in ANCILLARY_SHEETS.items():
  _,values,_=read_google_sheet_values(sid,gid)
  if not values or tuple(normalize_sheet_header(h) for h in values[0][:len(ANCILLARY_FIELDS[kind])])!=ANCILLARY_HEADERS[kind]:
   raise InvalidRequest('Cabeçalho da aba '+kind+' alterado. Confira a planilha.')
  for line,raw in enumerate(values[1:],2):
   if not any(str(value or '').strip() for value in raw): continue
   row={field:str(raw[index] or '').strip() if index<len(raw) else '' for index,field in enumerate(ANCILLARY_FIELDS[kind])}
   row['team_code']=row['team_code'].upper()
   # Formulas de mês/status podem preencher linhas vazias no fim da aba.
   if kind=='extras' and not any(row[field] for field in ('occurrence','nds','execution_order','component_no','anomaly_description','locality','team_code','completion_date')): continue
   if kind=='unavailability' and not any(row[field] for field in ('start_date','end_date','team_code')): continue
   bad=False
   for field in ('start_date','end_date') if kind=='unavailability' else ('completion_date',):
    if row[field]:
     date=program_sheet_date(row[field]); bad=bad or date is None
     if date: row[field]=date
   if kind=='unavailability':
    bad=bad or not all(row[key] for key in ('start_date','end_date','team_code','type')) or row['start_date']>row['end_date']
   else:
    key=normalize_sheet_header(row['status'])
    status={'EXECUTADO':'Executado','PENDENTE':'Pendente','REPROGRAMADA':'Reprogramada','NA':'N/A','':'Pendente'}.get(key)
    if status is None: bad=True
    else: row['status']=status
    bad=bad or not any(row[key] for key in ('execution_order','occurrence','nds','component_no'))
   if bad: issues.append({'kind':kind,'line':line,'message':'Data, status ou identificação inválida.'})
   else: prepared.append((kind,line,row))
 return prepared,issues

def ancillary_key(kind,row):
 def clean(field): return str(row[field] or '').strip().casefold()
 if kind=='unavailability': return tuple(clean(field) for field in ('team_code','start_date','end_date','type'))
 order=clean('execution_order')
 if order.isdigit(): return ('order',order,clean('team_code'),clean('completion_date'))
 return ('extra',*(clean(field) for field in ('occurrence','nds','component_no','busbar','team_code','completion_date')))

def ancillary_plan(c,prepared):
 tables={'extras':'extra_demands','unavailability':'unavailabilities'}
 existing={}
 teams={row['code'] for row in c.execute('SELECT code FROM teams')}
 for kind,table in tables.items():
  index={}
  for row in c.execute('SELECT * FROM '+table):
   index.setdefault(ancillary_key(kind,row),[]).append(dict(row))
  existing[kind]=index
 grouped={}
 for kind,line,row in prepared: grouped.setdefault((kind,ancillary_key(kind,row)),[]).append((line,row))
 # Equipe e data preenchidas no sistema mudam a chave: sem isto a mesma ocorrência entraria de novo.
 moved={key[:5] for key in existing['extras'] if key[0]=='extra' and ('extras',key) not in grouped}
 changes=[]; issues=[]; identical=0
 for (kind,key),entries in grouped.items():
  line,row=entries[0]
  if len(entries)>1 and any(other!=row for _,other in entries):
   issues.append({'kind':kind,'line':line,'message':'Chave repetida com informações diferentes. Revisar na origem.'}); continue
  candidates=existing[kind].get(key,[])
  if any(all(str(candidate[field] or '').strip()==value for field,value in row.items()) for candidate in candidates):
   identical+=len(entries); continue
  if row['team_code'] and row['team_code'] not in teams:
   issues.append({'kind':kind,'line':line,'message':'Equipe ainda não cadastrada: '+row['team_code']}); continue
  if len(candidates)>1:
   issues.append({'kind':kind,'line':line,'message':'Há mais de um registro correspondente no sistema.'}); continue
  if not candidates:
   if kind=='extras' and key[0]=='order' and any(k[:2]==key[:2] for k in existing[kind]):
    issues.append({'kind':kind,'line':line,'message':'Ordem existente em outra data ou equipe. Revisar antes de duplicar.'}); continue
   if kind=='extras' and key[0]=='extra' and key[:5] in moved:
    issues.append({'kind':kind,'line':line,'message':'Demanda já existe no sistema com outra equipe ou data. Nada foi alterado.'}); continue
   changes.append({'key':kind+':'+str(line),'kind':kind,'line':line,'action':'insert','data':row})
   continue
  local=candidates[0]
  before={field:local[field] for field,value in row.items() if value and str(local[field] or '').strip()!=value}
  if kind=='extras':
   if before.get('month') and before['month'].strip().casefold()==row['month'].casefold(): del before['month']
   # O retorno dado no sistema vale mais que a situação antiga da planilha.
   if before.get('status')=='Executado': del before['status']
  if not before: identical+=1; continue
  changes.append({'key':kind+':'+str(line),'kind':kind,'line':line,'action':'update','id':local['id'],'before':before,'data':{field:row[field] for field in before}})
 return changes,issues,identical

def ancillary_apply(c,changes,approved,actor):
 stamp=datetime.datetime.now().isoformat(timespec='seconds'); inserted=updated=0
 for item in changes:
  kind=item['kind']; data=item['data']; fields=ANCILLARY_FIELDS[kind]
  if item['action']=='insert':
   if kind=='extras':
    c.execute('INSERT INTO extra_demands('+','.join(fields)+',created_by,created_at,updated_by,updated_at) VALUES('+','.join('?' for _ in range(len(fields)+4))+')',
      (*[data[field] for field in fields],actor,stamp,actor,stamp))
   else:
    c.execute('INSERT INTO unavailabilities('+','.join(fields)+',group_id,created_by,created_at) VALUES('+','.join('?' for _ in range(len(fields)+3))+')',
      (*[data[field] for field in fields],uuid.uuid4().hex,actor,stamp))
   inserted+=1
  elif item['key'] in approved:
   table='extra_demands' if kind=='extras' else 'unavailabilities'
   allowed=[field for field in fields if field in data]
   values=[data[field] for field in allowed]
   if kind=='extras': allowed+=['updated_by','updated_at']; values += [actor,stamp]
   c.execute('UPDATE '+table+' SET '+','.join(field+'=?' for field in allowed)+' WHERE id=?',(*values,item['id']))
   updated+=1
  if kind=='extras' and data.get('locality') and (item['action']=='insert' or item['key'] in approved): c.execute('INSERT OR IGNORE INTO extra_demand_cities(name) VALUES(?)',(data['locality'],))
 return inserted,updated

def google_sheet_rows(spreadsheet_id,gid):
 target,values,email=read_google_sheet_values(spreadsheet_id,gid)
 headers,rows=map_google_sheet_values(values)
 return target,headers,rows,email

def sheet_point(value):
 """'-29.623833, -49.945333' da coluna COORDENADAS; fora do Rio Grande do Sul é erro de digitação."""
 match=re.fullmatch(r'\s*(-?\d{2}[.,]\d+)°?\s*[,;/ ]\s*(-?\d{2}[.,]\d+)°?\s*',value)
 if not match: return None
 lat,lng=(float(part.replace(',','.')) for part in match.groups())
 return [lat,lng] if -34<lat<-27 and -58<lng<-48 else None

def emergency_calendar_rows(values):
 # A aba tem duas colunas OCORRENCIA: o número em C e a descrição em S.
 columns={
  0:('note','NOTA'),2:('occurrence','OCORRENCIA'),3:('team','PREFIXO'),6:('circuit','CIRCUITO'),
  8:('city','CIDADE'),9:('status','STATUS'),10:('date','DATA'),15:('started','INICIO'),
  16:('expected_end','PREVISAO DE TERMINO'),17:('finished','CONCLUIDA EM CAMPO'),
  18:('description','OCORRENCIA'),25:('notes','OBS'),
 }
 def cell(row,column):
  value=str(row[column]).strip() if column<len(row) and row[column] is not None else ''
  return '' if value.startswith(('#REF!','#N/A','#VALUE!','#ERROR!','#DIV/0!','#NAME?','#NUM!','#NULL!')) else value
 def header(value):
  return ''.join(c for c in unicodedata.normalize('NFKD',value.upper()) if not unicodedata.combining(c)).rstrip(':').strip()
 if not values or any(header(cell(values[0],index))!=label for index,(_,label) in columns.items()):
  raise ValueError('O cabeçalho da aba de acionamentos mudou. Confira as colunas na planilha.')
 located=header(cell(values[0],7))=='COORDENADAS'; items=[]
 for line,row in enumerate(values[1:],2):
  record={key:cell(row,index) for index,(key,_) in columns.items()}
  date=program_sheet_date(record['date'])
  if not date or not any(record[key] for key in ('occurrence','note','team','city','description')):
   continue
  record.update(line=line,date=date,team=record['team'].upper(),gps=sheet_point(cell(row,7)) if located else None)
  items.append(record)
 return items

def save_sheet_copy(name,values):
 """Guarda a última leitura boa da planilha, para as telas abrirem quando o Google não responder."""
 _sheet_saved.pop(name,None)
 data=zlib.compress(json.dumps(values,ensure_ascii=False).encode()); now=datetime.datetime.now()
 try:
  with database() as c:
   old=c.execute('SELECT saved_at,data FROM sheet_copies WHERE name=?',(name,)).fetchone()
   if old and old['data']==data and old['saved_at']>(now-datetime.timedelta(minutes=10)).isoformat(): return
   c.execute('INSERT INTO sheet_copies(name,saved_at,data) VALUES(?,?,?) ON CONFLICT(name) DO UPDATE SET saved_at=excluded.saved_at,data=excluded.data',(name,now.isoformat(timespec='seconds'),data))
 except sqlite3.Error: LOGGER.warning('Não foi possível guardar a cópia da planilha %s',name)

def load_sheet_copy(name,error):
 with database() as c: row=c.execute('SELECT saved_at,data FROM sheet_copies WHERE name=?',(name,)).fetchone()
 if not row: raise error
 if name not in _sheet_saved: LOGGER.warning('Planilha %s sem resposta (%s): usando a leitura de %s',name,error,row['saved_at'])
 _sheet_saved[name]=row['saved_at']
 return json.loads(zlib.decompress(row['data']))

def emergency_records():
 global _emergency_calendar_cache
 with _emergency_calendar_lock:
  now=time.monotonic()
  if _emergency_calendar_cache is None or now>=_emergency_calendar_cache[0]:
   try:
    title,values,_=read_google_sheet_values(EMERGENCY_SPREADSHEET_ID,EMERGENCY_SHEET_GID)
    items=emergency_calendar_rows(values); save_sheet_copy('emergency',[title,items])
   except ValueError as error: title,items=load_sheet_copy('emergency',error)
   last_date=max((item['date'] for item in items),default='')
   _emergency_calendar_cache=(time.monotonic()+60,title,items,last_date)
  return _emergency_calendar_cache[1:]

def emergency_calendar(start,end):
 title,items,last_date=emergency_records()
 return {'items':[item for item in items if start<=item['date']<=end],
  'source_title':title,'source_url':f'https://docs.google.com/spreadsheets/d/{EMERGENCY_SPREADSHEET_ID}/edit?gid={EMERGENCY_SHEET_GID}',
  'last_date':last_date,'saved_at':_sheet_saved.get('emergency','')}

def measurement_values(section):
 ranges={
  'production':("'PRODUÇÃO'!A:N","'BASE.PRODUCAO'!A:C"),
  'previsto':("'RECOLHA'!A:P",),
  'budget':("'CAD.OPEX'!A:D","'CAD.CAPEX'!A:D","'CAD.OBRAS'!A:D"),
 }[section]
 with _measurement_lock:
  cached=_measurement_cache.get(section)
  if cached and time.monotonic()<cached[0]:
   return cached[1]
  try: values=read_measurement(ranges); save_sheet_copy(section,values)
  except ValueError as error: values=load_sheet_copy(section,error)
  _measurement_cache[section]=(time.monotonic()+90,values)
  return values

def read_measurement(ranges):
  if not GOOGLE_SERVICE_ACCOUNT_FILE.is_file():
   raise ValueError('Credencial do Google Sheets ausente no servidor.')
  try:
   import requests
   from google.auth.transport.requests import Request
   from google.oauth2 import service_account
   credentials=service_account.Credentials.from_service_account_file(str(GOOGLE_SERVICE_ACCOUNT_FILE),
    scopes=['https://www.googleapis.com/auth/spreadsheets.readonly'])
   credentials.refresh(Request())
   response=requests.get(f'https://sheets.googleapis.com/v4/spreadsheets/{MEASUREMENT_SPREADSHEET_ID}/values:batchGet',
    headers={'Authorization':f'Bearer {credentials.token}'},
    params={'ranges':ranges,'valueRenderOption':'UNFORMATTED_VALUE'},timeout=(8,20))
   response.raise_for_status()
   values=[item.get('values',[]) for item in response.json()['valueRanges']]
   if len(values)!=len(ranges): raise ValueError('Resposta da planilha incompleta.')
  except Exception as error:
   raise ValueError('Não foi possível ler a planilha de medição.') from error
  return values

def sheet_copy_loop():
 """Lê as planilhas de hora em hora, para sempre existir uma cópia recente se o Google cair."""
 while True:
  for section in ('previsto','production','budget'):
   try: measurement_values(section)
   except ValueError as error: LOGGER.warning('Cópia da planilha %s não atualizada: %s',section,error)
   except Exception: LOGGER.exception('Falha ao guardar a cópia da planilha %s',section)
  try: emergency_calendar('','')
  except ValueError as error: LOGGER.warning('Cópia da agenda de emergências não atualizada: %s',error)
  except Exception: LOGGER.exception('Falha ao guardar a cópia da agenda de emergências')
  time.sleep(3600)

def measurement_decimal(value):
 if type(value) in (int,float):
  amount=Decimal(str(value))
  return amount if amount.is_finite() else None
 text=str(value or '').replace('R$','').strip()
 if not re.fullmatch(r'-?\d+(?:\.\d{3})*(?:,\d+)?',text): return None
 return Decimal(text.replace('.','').replace(',','.'))

def measurement_day(value):
 # A planilha às vezes traz a hora junto com a data (46246,33): vale só o dia.
 return program_sheet_date(int(value) if type(value) is float else value)

def measurement_day_ok(day):
 today=datetime.date.today()
 return bool(day) and (today-datetime.timedelta(days=366)).isoformat()<=day<=today.isoformat()

def measurement_read_at(section):
 if section in _sheet_saved: return _sheet_saved[section]
 cached=_measurement_cache.get(section)
 age=max(0,90-(cached[0]-time.monotonic())) if cached else 0
 return (datetime.datetime.now()-datetime.timedelta(seconds=age)).isoformat(timespec='seconds')

def measurement_production(period=None):
 goals,entries=measurement_values('production')
 if not goals or not entries or service_price_key(goals[0][0]) not in ('EQUPE','EQUIPE') or entries[0][:3]!=['EQUIPE','DATA','VALOR']:
  raise ValueError('Estrutura da aba de produção mudou.')
 if period is None:
  # As datas digitadas na aba PRODUÇÃO ficam paradas; o padrão é o mês atual até hoje.
  period=(datetime.date.today().replace(day=1),datetime.date.today())
 start,end=period
 first,last=start.isoformat(),end.isoformat()
 monthly_targets={}
 teams=list(dict.fromkeys(str(row[0]).strip() for row in goals[1:] if row and str(row[0]).strip()))
 for row in goals[1:]:
  if len(row)<12 or not str(row[11]).strip(): continue
  target=measurement_decimal(row[10])
  if target is not None: monthly_targets.setdefault(str(row[11]).strip(),target)
 totals={}
 counts={}
 months={}; last_days={}; wrong=[]
 for line,row in enumerate(entries[1:],2):
  if len(row)<3 or not str(row[0]).strip(): continue
  day=measurement_day(row[1])
  value=measurement_decimal(row[2])
  if value is None: continue
  name=str(row[0]).strip()
  if not measurement_day_ok(day): wrong.append({'line':line,'team':name,'date':day or str(row[1]),'cents':service_price_cents(value)})
  else:
   months.setdefault(day[:7],{}); months[day[:7]][name]=months[day[:7]].get(name,Decimal(0))+value
   last_days[name]=max(last_days.get(name,''),day)
  if day and first<=day<=last:
   team=name
   totals[team]=totals.get(team,Decimal(0))+value
   counts[team]=counts.get(team,0)+1
 days=(end-start).days+1
 denominator=monthrange(start.year,start.month)[1]
 result=[]
 for team in dict.fromkeys([*teams,*monthly_targets,*sorted(totals)]):
  goal=monthly_targets.get(team)
  period_goal=goal*days/denominator if goal is not None else None
  produced=totals.get(team,Decimal(0))
  result.append({'team':team,'last_date':last_days.get(team,''),'entries':counts.get(team,0),'produced_cents':service_price_cents(produced),
   'monthly_goal_cents':service_price_cents(goal) if goal is not None else None,
   'period_goal_cents':service_price_cents(period_goal) if period_goal is not None else None,
   'monthly_ratio':float(produced/goal) if goal else None,
   'period_ratio':float(produced/period_goal) if period_goal else None})
 return {'start':first,'end':last,'teams':result,'wrong_dates':wrong,'last_date':max(last_days.values(),default=''),'read_at':measurement_read_at('production'),'saved_at':_sheet_saved.get('production',''),
  'months':[{'month':month,'teams':{team:service_price_cents(value) for team,value in months[month].items()}} for month in sorted(months)[-6:]],'source_url':
  f'https://docs.google.com/spreadsheets/d/{MEASUREMENT_SPREADSHEET_ID}/edit?gid={MEASUREMENT_PRODUCTION_GID}'}

def measurement_budget_items():
 catalogs=measurement_values('budget')
 items=[]
 for category,rows in zip(('OPEX','CAPEX','OBRAS'),catalogs):
  if not rows or rows[0][:4]!=['TIPO','SERVIÇOS','VALORES','UNIDADE']:
   raise ValueError('Estrutura do catálogo de orçamento mudou.')
  seen=set()
  for index,row in enumerate(rows[1:],2):
   if len(row)<4 or not str(row[1]).strip(): continue
   name=str(row[1]).strip()
   unit=str(row[3] or 'UN').strip().upper()
   value=measurement_decimal(row[2])
   if value is None or value<0: continue
   cents=service_price_cents(value)
   key=(service_price_key(name),unit,cents)
   if key in seen: continue
   seen.add(key)
   items.append({'id':f'{category}-{index}','type':category,'name':name,'unit':unit,'unit_cents':cents})
 return sorted(items,key=lambda item:(item['type'],service_price_key(item['name']),item['unit'],item['unit_cents']))

PROVISIONAL_ORDER=re.compile(r'(?:SEM|CRIAR)\s+ORDEM\b',re.I)
def orders_by_indexing(c):
 # Indexação -> ordens visíveis na Base. A mesma indexação é o mesmo defeito, mesmo que o número da ordem mude.
 hidden={row[0].strip() for row in c.execute('SELECT execution_order FROM service_base_exclusions')}; found={}
 for order,indexing in c.execute("SELECT TRIM(execution_order),UPPER(TRIM(indexing)) FROM services WHERE TRIM(COALESCE(execution_order,''))<>'' AND LENGTH(TRIM(COALESCE(indexing,'')))>5 ORDER BY id"):
  if order not in hidden and order not in found.setdefault(indexing,[]): found[indexing].append(order)
 return found
def same_indexing(index, data, order):
 # Devolve (ordens provisórias, ordens com número) que têm a mesma indexação e outro número.
 others=[x for x in index.get(str(data.get('INDEXAÇÃO') or '').strip().upper(),[]) if x!=order]
 return [x for x in others if PROVISIONAL_ORDER.match(x)],[x for x in others if x.isdigit()]
def latest_service(c, order):
 return c.execute('SELECT * FROM services WHERE TRIM(execution_order)=? ORDER BY id DESC LIMIT 1',(order,)).fetchone()
def replace_provisional_order(c, old, new):
 # A ordem provisória recebeu o número definitivo: programação, retornos e plano acompanham.
 for table in ('services','program_services','service_return_history','planner_handoffs'):
  if c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?",(table,)).fetchone(): # os repasses só têm tabela depois do primeiro uso
   c.execute(f'UPDATE {table} SET execution_order=? WHERE TRIM(execution_order)=?',(new,old))
 for table in ('service_plan_links','service_returns','program_sheet_snapshot'):
  c.execute(f'UPDATE OR IGNORE {table} SET execution_order=? WHERE TRIM(execution_order)=?',(new,old))

def removable_provisional(c, orders):
 return [x for x in orders if not c.execute('SELECT 1 FROM program_services WHERE TRIM(execution_order)=?',(x,)).fetchone()]

PLAN_ALIAS_UNTIL='2027-01-31'
def plan_aliases(c):
 """Planos renomeados no sistema (nome antigo -> nome com o ano). A planilha pode continuar com o nome antigo."""
 try: names=json.loads(app_setting(c,'plan_aliases','{}'))
 except ValueError: return {}
 return names if isinstance(names,dict) else {}
def use_plan_alias(names,data,current=''):
 # Depois do prazo o nome sem ano passa a ser o do plano novo; só a ordem que já está no plano renomeado continua igual.
 new=names.get(str(data.get('Pacote_Mês') or '').strip())
 if new and (new==str(current or '').strip() or datetime.date.today().isoformat()<=PLAN_ALIAS_UNTIL): data['Pacote_Mês']=new

def build_google_preview(c, rows):
 names=plan_aliases(c); index=orders_by_indexing(c); listed={order_text(r.get('ORDEM DE EXECUÇÃO','')) for r in rows}; replaced=set()
 results=[]; seen=set(); counts={'new_count':0,'changed_count':0,'same_count':0,'invalid_count':0,'duplicate_count':0}
 for idx,data_in in enumerate(rows,2):
  line=int(data_in.get('_source_line',idx)) if isinstance(data_in,dict) else idx
  data={str(k):str(v or '').strip() for k,v in data_in.items() if not str(k).startswith('_')}
  os=order_text(data.get('ORDEM DE EXECUÇÃO',''))
  if not os:
   results.append({'line':line,'execution_order':'','kind':'invalid','issue':'ORDEM DE EXECUÇÃO vazia','data':data,'differences':{}}); counts['invalid_count']+=1; continue
  if os in seen:
   results.append({'line':line,'execution_order':os,'kind':'duplicate-paste','issue':'Ordem repetida na própria planilha','data':data,'differences':{}}); counts['duplicate_count']+=1; continue
  seen.add(os)
  oldrow=c.execute('SELECT * FROM services WHERE TRIM(execution_order)=? ORDER BY id DESC LIMIT 1',(os,)).fetchone()
  replaces=''
  if not oldrow:
   provisional,numbered=same_indexing(index,data,os)
   if PROVISIONAL_ORDER.match(os) and numbered: counts['same_count']+=1; continue
   if os.isdigit(): replaces=next((x for x in provisional if x not in listed and x not in replaced),'')
   if replaces: replaced.add(replaces); oldrow=latest_service(c,replaces)
  use_plan_alias(names,data,payload(oldrow).get('Pacote_Mês') if oldrow else '')
  if not oldrow:
   results.append({'line':line,'execution_order':os,'kind':'new','issue':'Nova ordem','data':data,'differences':{},'_old_snapshot':None}); counts['new_count']+=1; continue
  old=payload(oldrow)
  # Célula vazia na origem não apaga um dado já existente; apenas valores preenchidos são comparados.
  diffs={k:{'old':str(old.get(k,'') or ''),'new':str(v or '')} for k,v in data.items() if str(v or '').strip() and str(old.get(k,'') or '').strip()!=str(v or '').strip()}
  if diffs:
   results.append({'line':line,'execution_order':os,'kind':'update','issue':f'Número novo de {replaces} — requer confirmação' if replaces else 'Dados diferentes — requer confirmação','data':data,'differences':diffs,'replaces':replaces,'_old_snapshot':{k:str(old.get(k,'') or '') for k,v in data.items() if str(v or '').strip()}}); counts['changed_count']+=1
  else:
   counts['same_count']+=1
 return results, counts

def redact_profile_values(value):
 if isinstance(value,dict):
  return {key:redact_profile_values(item) for key,item in value.items()
   if key not in ('service_price','_valor_servico','daily_goals','goal_workdays','price_cents_by_team','executed_by_team')}
 if isinstance(value,list): return [redact_profile_values(item) for item in value]
 return value

GZIP_MINIMUM=2048
def accepts_gzip(self): return 'gzip' in {item.split(';')[0].strip() for item in self.headers.get('Accept-Encoding','').split(',')}

@functools.lru_cache(maxsize=32)
def packed_file(path,changed):
 # Uma compactação por versão do arquivo; a chave muda quando ele é recompilado.
 return gzip.compress(Path(path).read_bytes(),compresslevel=6)

def send(self,status,data,compress=False):
 user=getattr(self,'user',None)
 if user and user.get('profile') and not user['can_view_values']:
  data=redact_profile_values(data)
 body=json.dumps(data,ensure_ascii=False,default=str,separators=(',',':')).encode()
 compress=compress or len(body)>=GZIP_MINIMUM
 compressed=compress and accepts_gzip(self)
 if compressed:
  body=gzip.compress(body,compresslevel=3)
 self.send_response(status)
 self.send_header('Content-Type','application/json; charset=utf-8')
 self.send_header('Content-Length',str(len(body)))
 self.send_header('Cache-Control','no-store')
 if compress: self.send_header('Vary','Accept-Encoding')
 if compressed: self.send_header('Content-Encoding','gzip')
 for key,value in getattr(self,'_extra_headers',[]): self.send_header(key,value)
 self.end_headers()
 self.wfile.write(body)
def record_bulk_change(c,batch,operation,actor,stamp,row,changes):
 before={field:row[field] for field in changes}
 occurrence=row['occurrence'] if operation=='Demandas extras' else ''
 c.execute("""INSERT INTO bulk_change_audit(batch_id,operation,actor,changed_at,record_id,execution_order,
  occurrence,team_before,team_after,before_json,after_json) VALUES(?,?,?,?,?,?,?,?,?,?,?)""",
  (batch,operation,actor,stamp,row['id'],row['execution_order'],occurrence,row['team_code'],
   changes.get('team_code',row['team_code']),json.dumps(before,ensure_ascii=False),json.dumps(changes,ensure_ascii=False)))

def remember_change(c,kind,action,rows,stamp,batch=None):
 """Os dados de restauração ficam no servidor e nunca são aceitos do navegador."""
 if not rows: return
 actor=require_operator(c)
 batch=batch or uuid.uuid4().hex
 records=[dict(r) for r in rows]
 after=[]
 if kind in ('schedule','extra'):
  table={'schedule':'program_services','extra':'extra_demands'}[kind]
  keys=json.dumps([r['id'] for r in records])
  after=[dict(r) for r in c.execute(f'SELECT * FROM {table} WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id',(keys,))]
  if len(after)!=len(records): raise InvalidRequest('O lote foi alterado. Recarregue a lista.')
 c.execute('INSERT INTO operation_recovery(id,kind,action,actor,stamp,previous,current) VALUES(?,?,?,?,?,?,?)',
           (batch,kind,action,actor,stamp,json.dumps(records,ensure_ascii=False),json.dumps(after,ensure_ascii=False)))

def recovery_items(c):
 rows=c.execute("""SELECT id,kind,action,actor,stamp,restored_at,restored_by,json_array_length(previous) AS total,
  json_extract(previous,'$[0].execution_order') AS first_order,json_extract(previous,'$[0].team_code') AS team
  FROM operation_recovery ORDER BY rowid DESC LIMIT 60""")
 return [dict(row) for row in rows]

def recover_change(c,user,request):
 """Reversão administrativa integral. A transação começa antes de ler a primeira versão."""
 key=request.get('id')
 if not isinstance(key,str): raise InvalidRequest('Selecione uma operação.')
 c.execute('BEGIN IMMEDIATE')
 item=c.execute('SELECT * FROM operation_recovery WHERE id=?',(key,)).fetchone()
 if not item or item['restored_at']: return 'Operação indisponível ou já recuperada.'
 before=json.loads(item['previous']); after=json.loads(item['current'])
 now=datetime.datetime.now().isoformat(timespec='seconds')
 actor=require_operator(c)
 kind=item['kind']
 if kind in ('schedule','extra'):
  table={'schedule':'program_services','extra':'extra_demands'}[kind]
  actual=[dict(r) for r in c.execute(f'SELECT * FROM {table} WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id',
          (json.dumps([row['id'] for row in after]),))]
  if not after or actual!=after: return 'Há alterações posteriores. Nenhum item do lote foi revertido.'
  finance_exists=c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='finance_closings'").fetchone()
  for row in after:
   if finance_exists and c.execute("SELECT 1 FROM finance_closings WHERE kind=? AND source_id=? AND reopened_at=''",('program' if kind=='schedule' else 'extra',row['id'])).fetchone():
    return 'Há um fechamento financeiro. Revise-o antes de desfazer.'
 if kind=='schedule':
  moves=[]; helpers=[]
  previous={r['id']:r for r in before}
  for row in after:
   original=previous[row['id']]
   if row['status']!=original['status']: return 'Há mudança de retorno. Revise a ordem individualmente.'
   team=original['team_code']; day=original['scheduled_date']; order=original['execution_order']
   if day!=row['scheduled_date'] or team!=row['team_code']:
    if row['status']=='Executado' or programming_state(c,order)=='Já finalizada': return f'Ordem {order} já executada. Confira o histórico.'
    if team and day:
     if not c.execute("SELECT 1 FROM teams WHERE code=? AND active=1",(team,)).fetchone(): return 'Equipe anterior indisponível.'
     if c.execute('SELECT 1 FROM program_services WHERE execution_order=? AND team_code=? AND scheduled_date=? AND id<>?',(order,team,day,row['id'])).fetchone():
      return 'A programação original já existe.'
     moves.append((team,day,order))
   if day and (day!=row['scheduled_date'] or original['support_teams']!=row['support_teams']): helpers.extend((code,day) for code in team_list(original['support_teams']))
  if (moves or helpers) and moves_conflict(c,moves,None,helpers): return 'A agenda atual tem conflito. Revise as equipes antes da recuperação.'
  for original in before:
   sid=original['id']
   c.execute("""UPDATE program_services SET scheduled_date=?,team_code=?,authorization=?,shutdown_mode=?,support_teams=?,sequence_no=?,updated_at=? WHERE id=?""",
      (*(original[k] for k in ('scheduled_date','team_code','authorization','shutdown_mode','support_teams','sequence_no')),now,sid))
   add_history(c,sid,original['team_code'],original['scheduled_date'],original['status'],original['reason'],actor,'Restauração de lote')
   refresh_current_return(c,original['execution_order'])
 elif kind in ('extra','deleted_extra','absence'):
  absence=kind=='absence'
  table='unavailabilities' if absence else 'extra_demands'
  cols=('id','group_id','start_date','end_date','team_code','type','description','observation','created_by','created_at','updated_by','updated_at') if absence else (
   'id','locality','occurrence','nds','team_code','scheduled_date','completion_date','execution_order','al','component_no','busbar',
   'anomaly_description','defect_qty','si','reason_observation','status','month','created_by','created_at','updated_by','updated_at')
  for row in before:
   if kind!='extra' and c.execute(f'SELECT 1 FROM {table} WHERE id=?',(row['id'],)).fetchone():return 'Registro já recuperado.'
   if absence:
    if c.execute("SELECT 1 FROM unavailabilities WHERE group_id=? OR (team_code=? AND start_date<=? AND end_date>=?)",(row['group_id'],row['team_code'],row['end_date'],row['start_date'])).fetchone(): return 'Já existe uma indisponibilidade no intervalo.'
    if row['type']!='Sobreaviso':
     team,first,last=row['team_code'],row['start_date'],row['end_date']
     if any(code==team for code,day in extra_day_counts(c,first,last)) or any(team in group['teams'] for group in shutdown_groups(c,first,last,True)):
      return 'Há uma demanda ou apoio no intervalo. Confira o calendário.'
    if row['type']!='Sobreaviso' and c.execute("SELECT 1 FROM program_services WHERE team_code=? AND scheduled_date BETWEEN ? AND ?",(row['team_code'],row['start_date'],row['end_date'])).fetchone():return 'Há serviços programados neste período. Revise a agenda.'
   elif c.execute('SELECT 1 FROM extra_demands WHERE id<>? AND occurrence=? AND execution_order=? AND team_code=? AND scheduled_date=? AND completion_date=?',(row['id'],row['occurrence'],row['execution_order'],row['team_code'],row['scheduled_date'],row['completion_date'])).fetchone():return 'Possível duplicidade de demanda extra.'
  for row in before:
   if kind=='extra':
    fields=[k for k in cols if k not in ('id','created_by','created_at','updated_by','updated_at')]
    c.execute("UPDATE extra_demands SET "+','.join(k+'=?' for k in fields)+",updated_by=?,updated_at=? WHERE id=?",(*(row[k] for k in fields),actor,now,row['id']))
   else:
    c.execute(f"INSERT INTO {table}({','.join(cols)}) VALUES({','.join('?' for _ in cols)})",tuple(row[k] for k in cols))
 else: return 'Operação não suportada.'
 c.execute('UPDATE operation_recovery SET restored_at=?,restored_by=? WHERE id=?',(now,actor,key))
 return ''

def launch_review(c,start):
 first=datetime.date.fromisoformat(start)
 end=(first+datetime.timedelta(days=6)).isoformat()
 done=executed_order_set(c)
 executed_dates={r[0]:r[1] for r in c.execute("SELECT execution_order,MAX(scheduled_date) FROM program_services WHERE status='Executado' GROUP BY execution_order")}
 done.update(executed_dates)
 rows=[]; coverage=[]
 for r in c.execute("""SELECT id,execution_order,scheduled_date,team_code,status FROM program_services
  WHERE scheduled_date BETWEEN ? AND ? OR TRIM(scheduled_date)='' OR TRIM(team_code)='' ORDER BY scheduled_date,team_code,id""",(start,end)):
  order=r['execution_order']
  if order not in done: continue
  pending=not r['scheduled_date'].strip() or not r['team_code'].strip()
  if not pending and r['status']=='Executado': continue
  rows.append({'id':r['id'],'order':order,'date':r['scheduled_date'],'team':r['team_code'],'executed':executed_dates.get(order,''),'pending':pending})
 counts={}
 for team,day,total in c.execute('SELECT team_code,scheduled_date,count(*) FROM program_services WHERE scheduled_date BETWEEN ? AND ? GROUP BY team_code,scheduled_date',(start,end)):
  counts[team,day]=total
 off=c.execute("SELECT team_code,start_date,end_date FROM unavailabilities WHERE start_date<=? AND end_date>=? AND type<>'Sobreaviso'",(end,start)).fetchall()
 extras=extra_day_counts(c,start,end)
 support={(code,row['scheduled_date']) for row in c.execute("SELECT scheduled_date,support_teams FROM program_services WHERE scheduled_date BETWEEN ? AND ? AND support_teams<>''",(start,end)) for code in team_list(row['support_teams'])}
 for i in range(7):
  day=(first+datetime.timedelta(days=i)).isoformat()
  absent={t for t,a,b in off if a<=day<=b}
  busy={t for t in PRIMARY_TEAMS if counts.get((t,day)) or extras.get((t,day)) or (t,day) in support}
  coverage.append({'day':day,'free':[t for t in PRIMARY_TEAMS if t not in absent|busy],
    'conflicts':sorted(absent & busy),'total':sum(counts.get((t,day),0) for t in PRIMARY_TEAMS)})
 extra=c.execute("""SELECT count(*) FROM extra_demands WHERE status IN ('Pendente','Reprogramada')
   AND (TRIM(team_code)='' OR (TRIM(scheduled_date)='' AND TRIM(completion_date)=''))""").fetchone()[0]
 saved=saved_sheet_check(c)
 sheet=None
 if saved and not saved.get('error') and sheet_check_active():
  active={(r[0],r[1],r[2]) for r in c.execute('SELECT execution_order,scheduled_date,team_code FROM program_services WHERE scheduled_date>=?',(start,))}
  remaining=[x for x in saved.get('missing',[]) if start<=x['date']<=end and (x['order'],x['date'],x['team']) not in active]
  sheet={'at':saved['at'],'missing':len(remaining)}
 return {'rows':rows,'coverage':coverage,'extras':extra,'sheet':sheet,'recovery':recovery_items(c)}

def list_bulk_changes(c,q):
 order=q.get('order',[''])[0].strip()
 team=q.get('team',[''])[0].strip()
 start=q.get('start',[''])[0]
 end=q.get('end',[''])[0]
 try:
  page=max(0,min(1000000,int(q.get('page',['0'])[0])))
  for date in (start,end):
   if date and datetime.date.fromisoformat(date).isoformat()!=date: raise ValueError()
  if start and end and start>end: raise ValueError()
 except ValueError:
  raise InvalidRequest('Informe um período válido para o histórico.') from None
 where="""WHERE (?='' OR instr(execution_order,?)>0 OR instr(lower(occurrence),lower(?))>0)
  AND (?='' OR instr(upper(team_before),upper(?))>0 OR instr(upper(team_after),upper(?))>0)
  AND (?='' OR changed_at>=?) AND (?='' OR changed_at<?||'T24')"""
 args=(order,order,order,team,team,team,start,start,end,end)
 total=c.execute(f'SELECT count(DISTINCT batch_id) FROM bulk_change_audit {where}',args).fetchone()[0]
 size=10
 page=min(page,max(0,(total-1)//size))
 batches=c.execute(f"""SELECT batch_id,operation,actor,changed_at,max(id) AS last_id
  FROM bulk_change_audit {where} GROUP BY batch_id ORDER BY changed_at DESC,last_id DESC LIMIT ? OFFSET ?""",
  (*args,size,page*size)).fetchall()
 result=[]
 for batch in batches:
  bid=batch['batch_id']
  count=c.execute('SELECT count(*) FROM bulk_change_audit WHERE batch_id=?',(bid,)).fetchone()[0]
  rows=c.execute(f'SELECT * FROM bulk_change_audit {where} AND batch_id=? ORDER BY id',(*args,bid)).fetchall()
  changes=[{'id':row['id'],'order':row['execution_order'],'occurrence':row['occurrence'],'team':row['team_after'],
   'before':json.loads(row['before_json']),'after':json.loads(row['after_json'])} for row in rows]
  result.append({**dict(batch),'count':count,'changes':changes})
 return {'batches':result,'page':page,'total':total,'page_size':size}

def siprog_week(start,end):
 try:
  first=datetime.date.fromisoformat(start)
  last=datetime.date.fromisoformat(end)
  if (last-first).days!=6:
   raise ValueError()
  return first.isoformat(),last.isoformat()
 except (TypeError,ValueError):
  raise InvalidRequest('Informe uma semana válida para o SIPROG.') from None

def siprog_schedule_fields(row):
 return {'order':row['execution_order'],'date':row['scheduled_date'],'team':row['team_code']}

def maintenance_progress(c,programs,shared,packs=()):
 """Foto atual da base e recorte por data de programação. Uma OS só avança uma vez."""
 # Mesma precedência da Base de Dados: última versão elegível e retorno executado.
 done=executed_order_set(c)
 done.update(order_text(r[0]) for r in c.execute("SELECT DISTINCT execution_order FROM program_services WHERE status='Executado'"))
 excluded={order_text(r[0]) for r in c.execute('SELECT execution_order FROM service_base_exclusions')}
 plan=set()
 for row in c.execute("""SELECT s.execution_order,json_extract(s.source_payload,'$.ORIGEM') AS origin,
    json_extract(s.source_payload,'$.Executado') AS imported_status,json_extract(s.source_payload,'$."Pacote_Mês"') AS pack
    FROM services s JOIN (SELECT MAX(id) AS id FROM services WHERE TRIM(execution_order)<>'' GROUP BY TRIM(execution_order)) latest ON latest.id=s.id
    WHERE json_valid(s.source_payload) ORDER BY s.id DESC"""):
  order=order_text(row['execution_order'])
  if not order or order in excluded: continue
  excluded.add(order)
  if normalize_sheet_header(row['origin'])!='PLANODEMANUTENCAO': continue
  if packs and ' '.join(str(row['pack'] or '').split()) not in packs: continue
  plan.add(order)
  if normalize_return_status(row['imported_status'])=='Executado': done.add(order)
 # As extras e o plano têm indicadores separados, nunca somamos as duas fontes.
 # Uma OS pode reaparecer em outro dia ou com uma equipe de apoio.
 latest={}
 for row in programs:
  order=order_text(row['execution_order'])
  if order not in plan or normalize_sheet_header(row['origin'])!='PLANODEMANUTENCAO': continue
  if (order,row['team_code'].strip(),row['scheduled_date']) in shared: continue
  key=(normalize_return_status(row['status'])=='Executado',row['scheduled_date'],row['id'])
  if order not in latest or latest[order][0]<key: latest[order]=(key,normalize_return_status(row['status']))
 statuses=[status for _,status in latest.values()]
 return {'as_of':datetime.date.today().isoformat(),'total':len(plan),'executed':len(plan & done),
         'period_total':len(statuses),'period_executed':statuses.count('Executado'),
         'period_no_return':statuses.count(''),'period_reschedule':statuses.count('Reprogramar'),
         'period_not_executed':statuses.count('Não executado')}

def meeting_extras(c,start,end):
 """Conclusão efetiva para executadas. Para as abertas, a data exibida no calendário."""
 records=[]; shared=set(); undated={'open':0,'executed':0,'months':{}}
 for row in c.execute("""SELECT id,TRIM(team_code) AS team_code,scheduled_date,completion_date,TRIM(status) AS status,
    occurrence,execution_order,locality,anomaly_description FROM extra_demands WHERE TRIM(status)<>'N/A'
    ORDER BY id DESC"""):
  # Mesmo que a conclusão caia fora do período, a programação pode coincidir com uma OS.
  for event in (row['scheduled_date'].strip(),row['completion_date'].strip()):
   if start<=event<=end and order_text(row['execution_order']):
    shared.add((order_text(row['execution_order']),row['team_code'],event))
  done=row['status']=='Executado'
  day=row['completion_date'].strip() if done else (row['scheduled_date'].strip() or row['completion_date'].strip())
  if not day:
   undated['executed' if done else 'open']+=1
   if not done:
    # Sem data, o mês só aparece no número da ocorrência (EMERGENCIAL 2026-12/ 56878318).
    found=re.search(r'\b(20\d\d)\s*-\s*(0?[1-9]|1[0-2])\s*/',row['occurrence'] or '')
    month=found[1]+'-'+found[2].zfill(2) if found else ''
    undated['months'][month]=undated['months'].get(month,0)+1
  elif start<=day<=end:
   records.append({**dict(row),'report_date':day})
 return records,undated,shared

_report_cache={}
_report_lock=threading.Lock()

def meeting_report(c,start,end,packs,details=False):
 # O chamador já abriu uma transação de leitura. Dados independentes de perfil.
 version=c.execute('SELECT version FROM report_epoch WHERE id=1').fetchone()[0]
 key=(str(DB),version,datetime.date.today(),start,end,tuple(packs),details)
 with _report_lock:
  stamp,result=_report_cache.get(key,(0,None))
  if result is not None and time.monotonic()-stamp<20: return result
 result=weekly_report(c,start,end,include_details=details,meeting=True,packs=packs)
 with _report_lock:
  if len(_report_cache)>=6: _report_cache.pop(next(iter(_report_cache)))
  _report_cache[key]=(time.monotonic(),result)
 return result

def weekly_report(c,start,end,include_details=False,meeting=False,packs=()):
 first=datetime.date.fromisoformat(start)
 last=datetime.date.fromisoformat(end)
 dates=[(first+datetime.timedelta(days=i)).isoformat() for i in range((last-first).days+1)]
 today=datetime.date.today().isoformat()
 programs=c.execute("""SELECT id,execution_order,origin,team_code,scheduled_date,status,reason,authorization,observation,shutdown_mode FROM program_services
  WHERE scheduled_date BETWEEN ? AND ? ORDER BY team_code,id""",(start,end)).fetchall()
 tracking={}
 if meeting:
  extras,undated,shared=meeting_extras(c,start,end)
  programs,packages=package_filter(c,packs,programs)
  # Demanda extra não tem pacote: com o filtro, o relatório é só das ordens do pacote.
  if packs: extras,undated=[],{'open':0,'executed':0,'months':{}}
  tracking={'packages':packages,'packs':list(packs),'plan':maintenance_progress(c,programs,shared,packs),'undated':undated,
   'extra_items':[{'id':r['id'],'team':r['team_code'],'date':r['report_date'],'order':r['execution_order'],
     'occurrence':r['occurrence'],'locality':r['locality'],'description':r['anomaly_description'],
     'status':r['status'] or 'Pendente'} for r in extras]}
 else:
  extras=c.execute("""SELECT id,team_code,completion_date AS report_date,status,occurrence,execution_order FROM extra_demands
   WHERE completion_date BETWEEN ? AND ? ORDER BY team_code,id""",(start,end)).fetchall()
 unavailable=c.execute("""SELECT team_code,start_date,end_date FROM unavailabilities
  WHERE start_date<=? AND end_date>=? AND type<>'Sobreaviso'""",(end,start)).fetchall()
 sources=latest_service_payloads(c,(row['execution_order'] for row in programs))
 prices=service_prices(c)
 keys=('scheduled','executed','not_executed','reschedule','no_return','other','overdue','price_cents','executed_price_cents','executed_without_total',
  'without_total','extra','extra_executed','extra_pending','extra_other','unavailable_days','shutdown','shutdown_executed')
 def metrics():
  return {**dict.fromkeys(keys,0),'ups':Decimal(0),'executed_ups':Decimal(0)}
 all_metrics=metrics()
 days={day:metrics() for day in dates}
 teams={team:metrics() for team in PRIMARY_TEAMS}
 reasons={}; reason_names={}
 by_team_reasons={}
 by_team_components={}
 by_team_occurrences={}
 goal_days={team:{date:{'cents':0,'programmed':0,'excluded':0} for date in dates} for team in TEAM_DAILY_GOALS}
 def count_item(group,team,value):
  if value:
   counts=group.setdefault(team,{})
   counts[value]=counts.get(value,0)+1
 def values_for(group,team):
  counts=group.get(team,{})
  return sorted(counts,key=lambda value:(-counts[value],value))
 def targets(team,date):
  if team not in teams:
   teams[team]=metrics()
  return all_metrics,teams[team],days[date]
 details=[]
 statuses={'Executado':'executed','Não executado':'not_executed','Reprogramar':'reschedule','':'no_return'}
 for row in programs:
  date=row['scheduled_date']
  status=normalize_return_status(row['status'])
  source=sources.get(row['execution_order'],{})
  units=str(source.get('QTD UPS') or '').strip()
  ups=Decimal(units.replace(',','.')) if re.fullmatch(r'[0-9]+(?:[.,][0-9]+)?',units) else Decimal(0)
  price=price_for(prices,source.get('DESCRIÇÃO DA AÇÃO P/ DEF'))
  cents=price['program_cents'] if price else None
  team=row['team_code'].strip()
  shutdown=(row['shutdown_mode']=='with_shutdown' or not row['shutdown_mode'] and any(
   re.search(r'\bdeslig(?:amentos?|ar|ad[oa]s?)\b',str(value or ''),re.I) for value in (
    row['authorization'],row['observation'],row['reason'],source.get('OBSERVAÇÕES'),source.get('DESCRIÇÃO DA AÇÃO P/ DEF'),source.get('TEXTO ADICIONAL DEFEITO'))))
  if include_details:
   details.append({'id':row['id'],'team':team,'order':row['execution_order'],
    'description':source.get('DESCRIÇÃO DA AÇÃO P/ DEF') or '', 'status':status,'cents':cents})
  if team in goal_days:
   progress=goal_days[team][date]
   progress['programmed']+=1
   progress['cents']+=cents or 0
   progress['excluded']+=cents is None
  if status=='Não executado':
   reason=reason_label(reason_names,row['reason']) or 'Motivo não informado'
   reasons[reason]=reasons.get(reason,0)+1
   count_item(by_team_reasons,team,reason)
   count_item(by_team_components,team,order_text(source.get('Nº COMP INSPEÇÃO')))
  for bucket in targets(row['team_code'].strip(),date):
   bucket['scheduled']+=1
   bucket['shutdown']+=bool(shutdown)
   bucket['shutdown_executed']+=bool(shutdown) and status=='Executado'
   bucket[statuses.get(status,'other')]+=1
   bucket['overdue']+=status=='' and date<today
   bucket['ups']+=ups
   bucket['price_cents']+=cents or 0
   bucket['without_total']+=cents is None
   if status=='Executado':
    bucket['executed_ups']+=ups
    bucket['executed_price_cents']+=cents or 0
    bucket['executed_without_total']+=cents is None
 for row in extras:
  count_item(by_team_occurrences,row['team_code'].strip(),row['occurrence'].strip())
  for bucket in targets(row['team_code'].strip(),row['report_date']):
   bucket['extra']+=1
   bucket['extra_executed']+=row['status']=='Executado'
   bucket['extra_pending']+=row['status'] in ('Pendente','')
   bucket['extra_other']+=row['status'] not in ('Executado','Pendente','')
 occupied={(row['team_code'].strip(),date) for row in unavailable for date in dates if row['start_date']<=date<=row['end_date']}
 for team,date in occupied:
  for bucket in targets(team,date):
   bucket['unavailable_days']+=1
 for bucket in (all_metrics,*days.values(),*teams.values()):
  bucket['ups']=float(bucket['ups'])
  bucket['executed_ups']=float(bucket['executed_ups'])
 week=first.isocalendar()
 return {'start':start,'end':last.isoformat(),'week':week.week,'year':week.year,'totals':all_metrics,**tracking,
  **({'orders':details,'executed_extras':[{'id':r['id'],'team':r['team_code'].strip(),
   'order':r['execution_order'],'occurrence':r['occurrence']} for r in extras if r['status']=='Executado']} if include_details else {}),
  'days':[{'date':day,**value} for day,value in days.items()],
  'goal_workdays':TEAM_GOAL_WORKDAYS,
  'goals':[{'team':team,'target_cents':target,'days':goal_days[team]} for team,target in sorted(TEAM_DAILY_GOALS.items())],
  'reasons':[{'label':label,'count':count} for label,count in sorted(reasons.items(),key=lambda item:(-item[1],item[0]))],
  'teams':[{'team':team,'reasons':values_for(by_team_reasons,team),'components':values_for(by_team_components,team),
   'occurrences':values_for(by_team_occurrences,team),**value} for team,value in sorted(teams.items())]}

def intelligence_report(c,start,end):
 first=datetime.date.fromisoformat(start)
 last=datetime.date.fromisoformat(end)
 length=(last-first).days+1
 if not 1<=length<=92: raise InvalidRequest('Selecione um período de até 92 dias.')
 current=weekly_report(c,start,end)
 previous=weekly_report(c,(first-datetime.timedelta(days=length)).isoformat(),(first-datetime.timedelta(days=1)).isoformat())
 full_month=first.day==1 and last.month==first.month and (last+datetime.timedelta(days=1)).day==1
 reference_days=22 if full_month else sum((first+datetime.timedelta(days=i)).weekday()<5 for i in range(length))
 for team in current['teams']:
  target=TEAM_DAILY_GOALS.get(team['team'])
  team['reference_target_cents']=target*reference_days if target is not None else None
 return {'start':start,'end':end,'reference_days':reference_days,'current':current,'previous':{'start':previous['start'],'end':previous['end'],'totals':previous['totals']}}

def day_planning_load(c,team,date):
 scheduled=c.execute('SELECT COUNT(*) FROM program_services WHERE team_code=? AND scheduled_date=?',(team,date)).fetchone()[0]
 extras=c.execute('SELECT COUNT(*) FROM extra_demands WHERE team_code=? AND scheduled_date=?',(team,date)).fetchone()[0]
 return scheduled+extras

# Tipo de serviço da ordem (campo EQUIPE PEP) e letras das equipes que podem executá-lo:
# RS-OSO-T… = TAT, RS-OSO-V… = Linha Viva, RS-OSO-P… = PV, RS-OSO-O… = Linha Morta. Tipos fora da tabela exigem revisão manual.
SERVICE_TYPE_TEAMS={'TT':{'T'},'LV':{'V','P'},'PV':{'V','P'},'PO':{'P'},'LM':{'O'}}

def team_accepts_service(team,service_type):
 allowed=SERVICE_TYPE_TEAMS.get(service_type)
 if not allowed: return False
 match=re.fullmatch(r'RS-OSO-([A-Z])\d+M',team or '')
 return bool(match) and match.group(1) in allowed

# Motivos que se resolvem sozinhos: a ordem pode voltar para a rua. Qualquer outro pede solução antes.
READY_REASON=re.compile(r'CLIMA|EMERGENC|FALTA DE TEMPO|FOLGA|OFICINA|PLANEJAMENTO|CARROS')
PLANNING_WEIGHT={'A':3,'P1':2}

TEAM_BASE=(-29.8903984,-50.2782501)  # de onde todas as equipes saem, em Osório

# Trajeto pelas ruas: o OSRM roda neste computador, só para o próprio servidor. Sem ele, o sistema usa linha reta.
ROUTES_DIR=DATA_DIR/'rotas'; ROUTES_PORT=8767
ROAD_SNAP=500  # metros: ponto mais longe que isso de qualquer rua não tem caminho confiável
_road={'process':None,'base':{}}; _road_lock=threading.Lock()

def road_job():
 """Prende o OSRM ao servidor: quando o servidor fecha, de qualquer jeito, o Windows fecha o OSRM junto."""
 import ctypes
 kernel=ctypes.WinDLL('kernel32',use_last_error=True); kernel.CreateJobObjectW.restype=ctypes.c_void_p
 job=ctypes.c_void_p(kernel.CreateJobObjectW(None,None)); limits=(ctypes.c_byte*144)()
 ctypes.c_uint32.from_buffer(limits,16).value=0x2000  # KILL_ON_JOB_CLOSE
 if not job or not kernel.SetInformationJobObject(job,9,limits,144): raise OSError('Não foi possível criar o grupo do OSRM.')
 return kernel,job

def road_loop():
 """Mantém o OSRM ligado. Se ele cair, tenta de novo com espera cada vez maior."""
 import ctypes
 program=ROUTES_DIR/'osrm-routed.exe'
 if os.name!='nt' or not program.is_file(): LOGGER.info('Mapa de ruas não instalado; distâncias em linha reta.'); return
 wait=5
 while True:
  try:
   kernel,job=road_job()
   process=subprocess.Popen([str(program),'-i','127.0.0.1','-p',str(ROUTES_PORT),'-t','2','--algorithm','ch','--max-table-size','300','--max-trip-size','150','--max-viaroute-size','400','litoral.osrm'],
    cwd=ROUTES_DIR,stdin=subprocess.DEVNULL,stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL,creationflags=subprocess.CREATE_NO_WINDOW)
   kernel.AssignProcessToJobObject(job,ctypes.c_void_p(int(process._handle)))
   _road['process']=process; started=time.time(); process.wait()
   LOGGER.warning('O OSRM parou (código %s); distâncias em linha reta até voltar.',process.returncode)
   if time.time()-started>600: wait=5
  except OSError as error: LOGGER.warning('Não foi possível iniciar o OSRM: %s',error)
  time.sleep(wait); wait=min(wait*2,600)

def road_call(service,points,options):
 """Consulta o OSRM local; None quando ele não está disponível ou não acha caminho."""
 process=_road['process']
 if not process or process.poll() is not None: return None
 from http.client import HTTPConnection, HTTPException
 connection=HTTPConnection('127.0.0.1',ROUTES_PORT,timeout=8)
 try:
  connection.request('GET',f"/{service}/v1/driving/{';'.join(f'{lng:.6f},{lat:.6f}' for lat,lng in points)}?{options}"); reply=json.loads(connection.getresponse().read())
 except (OSError,ValueError,HTTPException): return None
 finally: connection.close()
 return reply if reply.get('code')=='Ok' else None

def road_from_base(points):
 """{ponto: (km, minutos)} da base até cada ponto, pelas ruas. Pontos sem caminho confiável ficam fora."""
 with _road_lock: known=dict(_road['base'])
 missing=[point for point in dict.fromkeys(points) if point not in known]
 for start in range(0,len(missing),200):
  part=missing[start:start+200]; reply=road_call('table',[TEAM_BASE,*part],'sources=0&annotations=distance,duration')
  if not reply: break
  for point,spot,meters,seconds in zip(part,reply['destinations'][1:],reply['distances'][0][1:],reply['durations'][0][1:]):
   known[point]=(round(meters/1000,1),round(seconds/60)) if meters is not None and spot['distance']<=ROAD_SNAP else None
 with _road_lock: _road['base'].update({point:known[point] for point in missing if point in known})
 return {point:known[point] for point in points if known.get(point)}

def road_order(items,origin):
 """Melhor sequência dos postes pelas ruas, saindo de origin e voltando para a base. Sem o OSRM, mantém a atual."""
 spots=list(dict.fromkeys((item['lat'],item['lng']) for item in items))
 if len(spots)<3: return items
 reply=road_call('trip',[origin,*spots,TEAM_BASE],'source=first&destination=last&roundtrip=false&overview=false')
 if not reply or len(reply.get('trips',()))!=1: return items
 place={spot:point['waypoint_index'] for spot,point in zip(spots,reply['waypoints'][1:-1])}
 return sorted(items,key=lambda item:place[(item['lat'],item['lng'])])

def road_route(points):
 """Percurso completo pelas ruas, na ordem dada: km, minutos e a linha para o mapa."""
 reply=road_call('route',points,'overview=full&geometries=geojson&steps=false')
 if not reply: return {'available':False}
 route=reply['routes'][0]
 return {'available':True,'km':round(route['distance']/1000,1),'minutes':round(route['duration']/60),'far':sum(point['distance']>ROAD_SNAP for point in reply['waypoints']),
  'line':[[round(lat,5),round(lng,5)] for lng,lat in route['geometry']['coordinates']]}

def planning_pace(c):
 """Ordens por dia de cada equipe: a mediana dos dias programados nos últimos 60 dias."""
 today=datetime.date.today(); days={}
 for row in c.execute('SELECT team_code,COUNT(DISTINCT execution_order) AS total FROM program_services WHERE scheduled_date BETWEEN ? AND ? GROUP BY team_code,scheduled_date',
  ((today-datetime.timedelta(days=60)).isoformat(),today.isoformat())): days.setdefault(row['team_code'],[]).append(row['total'])
 return {team:max(1,sorted(days[team])[len(days[team])//2]) if team in days else 10 for team in PRIMARY_TEAMS}

def planning_team_accepts(team,kind): return team_accepts_service(team,kind) or (kind,team_letter(team)) in ROUTINE_EXCEPTIONS

def pole_label(source,kml=False):
 """GEO do poste como aparece nos mapas: vale o GEO NOVO; sem ele, o GEO ANTIGO. Avisa quando a posição veio do KML."""
 new,old=(str(source.get(name) or '').strip() for name in ('GEO NOVO','GEO ANTIGO'))
 return (f'{new} (antigo {old})' if new and old and new!=old else new or old)+(' · KML' if kml else '')

def map_km(point): return point[0]*111.2,point[1]*96.5  # plano em km na latitude da região; basta para comparar vizinhos

PLANNING_NEAR=5  # km: tamanho de uma região. Não limita a sugestão, que segue para outras localidades quando esta acaba.

def nearby_group(items,size,anchors,avoid):
 """Escolhe até size ordens da mesma região, próximas entre si, com as mais urgentes primeiro.
 Com anchors (serviços do dia ou ponto escolhido) parte deles; sem, procura a região com mais serviço junto."""
 radius=PLANNING_NEAR
 poles={}; cells={}
 for item in sorted(items,key=lambda item:-item['weight']): poles.setdefault(map_km((item['lat'],item['lng'])),[]).append(item)
 # Cada ordem a mais no mesmo poste pesa menos, para um poste só não ganhar de uma rua inteira.
 for (y,x),same in poles.items(): cells.setdefault((y//radius,x//radius),[]).append((y,x,[item['weight']/math.sqrt(index) for index,item in enumerate(same,1)]))
 def around(y,x):
  near=((math.hypot(spot[0]-y,spot[1]-x),spot) for dy in (-1,0,1) for dx in (-1,0,1) for spot in cells.get((y//radius+dy,x//radius+dx),()))
  return [(gap,spot) for gap,spot in near if gap<=radius]
 near=[]; start=None; away=[map_km(point) for point in avoid]; refused=lambda y,x:any(math.hypot(y-other[0],x-other[1])<radius for other in away)
 if anchors:
  near=[spot for point in anchors for _,spot in around(*map_km(point)) if not refused(spot[0],spot[1])]; start=map_km(anchors[-1])
 else:
  # Um ponto de partida por quadra; fica a região que soma mais serviço urgente e perto.
  seeds={}; best=0; block=max(1,radius/3)
  for y,x in poles: seeds.setdefault((y//block,x//block),(y,x))
  for y,x in seeds.values():
   if refused(y,x): continue
   found=around(y,x); total=sum(heapq.nlargest(size,(value/(1+gap) for gap,spot in found for value in spot[2])))
   if total>best: best,start,near=total,(y,x),[spot for _,spot in found]
  if not start: return []
 pool={item['order']:(y,x,item) for y,x,_ in near for item in poles[(y,x)]}
 chosen=[]; y,x=start
 while pool and len(chosen)<size:
  spot=min(pool.values(),key=lambda spot:((.15+math.hypot(spot[0]-y,spot[1]-x))/spot[2]['weight'],spot[2]['order']))
  del pool[spot[2]['order']]; chosen.append(spot[2]); y,x=spot[0],spot[1]
 return chosen

def farther_orders(items,size,points,avoid):
 """Completa o dia fora da região: busca em círculos cada vez maiores em volta de points, sem distância máxima.
 Regiões já recusadas (avoid) ficam fora."""
 if not points or size<1: return []
 from_=[map_km(point) for point in points]; away=[map_km(point) for point in avoid]; rings={}
 for item in items:
  y,x=map_km((item['lat'],item['lng']))
  if any(math.hypot(y-other[0],x-other[1])<PLANNING_NEAR for other in away): continue
  gap=min(math.hypot(y-other[0],x-other[1]) for other in from_); ring=0
  while gap>PLANNING_NEAR*2**ring: ring+=1
  rings.setdefault(ring,{})[item['order']]=(y,x,item)
 chosen=[]; y,x=from_[-1]
 for ring in sorted(rings):
  pool=rings[ring]
  while pool and len(chosen)<size:
   spot=min(pool.values(),key=lambda spot:((.15+math.hypot(spot[0]-y,spot[1]-x))/spot[2]['weight'],spot[2]['order']))
   del pool[spot[2]['order']]; chosen.append({**spot[2],'far':True}); y,x=spot[0],spot[1]
 return chosen

def short_route(items,start=None):
 """Desfaz cruzamentos do caminho, trocando trechos enquanto a distância diminuir."""
 points=([start] if start else [])+[(item['lat'],item['lng']) for item in items]; offset=1 if start else 0
 path=list(range(len(points))); gap=lambda a,b:math.hypot(places[a][0]-places[b][0],places[a][1]-places[b][1]); places=[map_km(point) for point in points]; better=len(path)>2; rounds=0
 while better and rounds<12:
  better=False; rounds+=1
  for i in range(offset,len(path)-1):
   for j in range(i+1,len(path)):
    before=(gap(path[i-1],path[i]) if i else 0)+(gap(path[j],path[j+1]) if j+1<len(path) else 0)
    after=(gap(path[i-1],path[j]) if i else 0)+(gap(path[i],path[j+1]) if j+1<len(path) else 0)
    if after<before-1e-6: path[i:j+1]=reversed(path[i:j+1]); better=True
 return [items[index-offset] for index in path[offset:]]

def planning_suggestions(c,user,date,teams,limit=0,area='',package='',start=None,avoid=(),taken=(),blocked=False,defects=(),every=False):
 """Sugere, por equipe, ordens da base ainda sem data: do tipo certo, perto umas das outras e na sequência do caminho.
 limit 0 usa o ritmo de cada equipe. Sem equipes, devolve só as opções dos filtros. Com every, devolve todas as prontas, sem agrupar."""
 if not 0<=limit<=100 or len(teams)>len(PRIMARY_TEAMS): raise InvalidRequest('Informe até 100 ordens por equipe.')
 if not plausible_schedule_date(date) or date<datetime.date.today().isoformat(): raise InvalidRequest('Selecione hoje ou uma data futura.')
 active={row['code'] for row in c.execute('SELECT code FROM teams WHERE active=1')}
 if any(team not in PRIMARY_TEAMS or team not in active for team in teams): raise InvalidRequest('Selecione equipes primárias ativas.')
 scoped=user.get('profile') in ('planner','supervisor')
 if scoped and any(team not in user['team_codes'] for team in teams): raise PermissionError('Selecione somente equipes vinculadas à sua conta.')
 scope=teams or [team for team in PRIMARY_TEAMS if team in active and (not scoped or team in user['team_codes'])]
 pace=planning_pace(c); mapped=set(); rows,places=unscheduled_orders(c,mapped); waiting,_=planner_handoffs(c)
 accepted={}
 def accepts(team,kind):
  key=(team,kind)
  if key not in accepted: accepted[key]=planning_team_accepts(team,kind)
  return accepted[key]
 clean=lambda value:' '.join(str(value or '').split()); names={'area':{},'package':{}}; reasons={}; reason_names={}; defects=set(defects); labels={}; suspects=[]; lost=[]
 counts=dict.fromkeys(('total','ready','no_gps','suspect','blocked','handoff','no_team'),0); items=[]; taken=set(taken)
 # Centro de cada alimentador: posição a mais de 20 km dele e sem vizinha do mesmo alimentador é provável erro de digitação.
 feeders={}
 for row in rows:
  if row['point']: feeders.setdefault(clean(row['source'].get('AL')),[]).append(row['point'])
 centers={name:(sorted(p[0] for p in points)[len(points)//2],sorted(p[1] for p in points)[len(points)//2]) for name,points in feeders.items() if name and len(points)>=8}
 for row in rows:
  source=row['source']; kind=clean(source.get('EQUIPE PEP')).upper(); place=clean(source.get('CONJUNTO')).upper() or 'SEM ÁREA'; pack=clean(source.get('Pacote_Mês')) or 'SEM PACOTE'
  counts['total']+=1
  if not any(accepts(team,kind) for team in scope): counts['no_team']+=1; continue
  for key,value in (('area',place),('package',pack)): names[key][value]=names[key].get(value,0)+1
  # O mesmo defeito aparece com acentos e maiúsculas diferentes: vale a chave, com o texto mais usado.
  text=clean(source.get('DESCRIÇÃO DA AÇÃO P/ DEF')) or 'Sem descrição'; defect=service_price_key(text); label=labels.setdefault(defect,{}); label[text]=label.get(text,0)+1
  if (area and place!=area) or (package and pack!=package) or (defects and defect not in defects): continue
  if row['order'] in waiting: counts['handoff']+=1; continue
  reason=row['reason'] if row['kind'] else ''
  if reason and any(part.strip() and not READY_REASON.search(service_price_key(part)) for part in reason.split(',')):
   counts['blocked']+=1; label_text=reason_label(reason_names,reason); reasons[label_text]=reasons.get(label_text,0)+1
   if not blocked: continue
  if not row['point']: counts['no_gps']+=1; lost.append({'order':row['order'],'geo':pole_label(source),'al':clean(source.get('AL')),'area':place,'description':text}); continue
  feeder=clean(source.get('AL')); center=centers.get(feeder)
  if center and route_distance(row['point'],center)>20 and sum(route_distance(row['point'],other)<3 for other in feeders[feeder])<4:
   counts['suspect']+=1; suspects.append({'order':row['order'],'al':feeder,'km':round(route_distance(row['point'],center))}); continue
  counts['ready']+=1
  if row['order'] in taken: continue
  priority=clean(source.get('PRIO DEF')).upper().strip('-')
  items.append({'order':row['order'],'type':kind,'lat':round(row['point'][0],6),'lng':round(row['point'][1],6),'recovered':row['recovered'],'area':place,'geo':pole_label(source,row['order'] in mapped),'al':feeder,'priority':priority,'package':pack,
   'description':clean(source.get('DESCRIÇÃO DA AÇÃO P/ DEF')),'kind':row['kind'],'base_km':round(route_distance(TEAM_BASE,row['point']),1),'reason':reason,'last_date':row['date'],'weight':PLANNING_WEIGHT.get(priority,1)+(.5 if row['kind'] else 0)})
 if every: return items
 ranked=lambda values:[{'name':name,'total':total} for name,total in sorted(values.items(),key=lambda item:(-item[1],item[0]))]
 result={'date':date,'counts':counts,'areas':ranked(names['area']),'packages':ranked(names['package']),'base':TEAM_BASE,
  'defects':sorted(({'key':key,'name':max(label,key=label.get),'total':sum(label.values())} for key,label in labels.items()),key=lambda item:(-item['total'],item['key'])),'reasons':ranked(reasons)[:6],'suspects':sorted(suspects,key=lambda item:-item['km'])[:60],
  'no_gps':lost,'pace':{team:pace[team] for team in scope},'weather':weather_day(date) if teams else None,'groups':[]}
 if not teams: return result
 show_items=not user.get('profile') or user.get('can_view_values'); show_total=show_items or user.get('profile')=='planner'; prices=service_prices(c) if show_total else {}
 price=lambda text:(price_for(prices,text) or {}).get('program_cents')
 planned={}
 for row in c.execute('SELECT DISTINCT execution_order,team_code FROM program_services WHERE scheduled_date=? AND team_code IN (SELECT value FROM json_each(?)) ORDER BY sequence_no,id',(date,json.dumps(teams))): planned.setdefault(row['team_code'],[]).append(row['execution_order'])
 # Quem está fora no dia, por qual motivo, e a primeira data em que volta a ficar disponível.
 off={}; away={}; first_day=datetime.date.fromisoformat(date)
 for row in c.execute("SELECT team_code,type,start_date,end_date,observation FROM unavailabilities WHERE end_date>=? AND type<>'Sobreaviso' ORDER BY start_date",(date,)):
  away.setdefault(row['team_code'],[]).append((row['start_date'],row['end_date']))
  if row['start_date']<=date: off.setdefault(row['team_code'],{'type':row['type'],'start':row['start_date'],'end':row['end_date'],'note':clean(row['observation'])[:120]})
 for team,info in off.items():
  info['back']=next((day for day in ((first_day+datetime.timedelta(days=n)).isoformat() for n in range(1,61)) if not any(start<=day<=end for start,end in away[team])),'')
 values=scheduled_values(c,date,date,teams) if show_total else {}
 groups=[]; known=latest_service_payloads(c,[order for team in planned.values() for order in team])
 for team in dict.fromkeys(teams):
  points=[[order,round(places[order][0],6),round(places[order][1],6),pole_label(known.get(order) or {},order in mapped)] for order in planned.get(team,[]) if places.get(order)]; load=day_planning_load(c,team,date); goal=limit or pace[team]
  groups.append({'team':team,'load':load,'limit':goal,'off':off.get(team,{}).get('type',''),'away':off.get(team),'planned':points,'items':[],'km':0})
 # Quem já tem serviço no dia escolhe primeiro, perto dele; as equipes P, que aceitam mais tipos, por último.
 for group in sorted(groups,key=lambda group:(not group['planned'],'VOTP'.find(team_letter(group['team'])),group['team'])):
  size=0 if group['off'] else max(0,group['limit']-group['load'])
  anchors=[start] if start else [(lat,lng) for _,lat,lng,_ in group['planned']]
  if size: group['items']=nearby_group([item for item in items if accepts(group['team'],item['type'])],size,anchors,avoid)
  used={item['order'] for item in group['items']}; items=[item for item in items if item['order'] not in used]
  group['missing'],group['from']=size-len(used),anchors+[(item['lat'],item['lng']) for item in group['items']]
 # Só depois que cada equipe garantiu a sua região, quem ficou com espaço no dia busca em outras localidades.
 for group in groups:
  group['items']+=farther_orders([item for item in items if accepts(group['team'],item['type'])],group.pop('missing'),group.pop('from'),avoid)
  used={item['order'] for item in group['items']}; items=[item for item in items if item['order'] not in used]
  origin=tuple(group['planned'][-1][1:3]) if group['planned'] else TEAM_BASE; group['items']=road_order(short_route(group['items'],origin),origin)
 for group in groups:
  spots=[(item['lat'],item['lng']) for item in group['items']]; group['poles']=len(set(spots)); group['left']=sum((item['lat'],item['lng']) in spots and accepts(group['team'],item['type']) for item in items)
  group['km']=round(sum(route_distance(a,b) for a,b in zip(spots,spots[1:])),1)
  if show_total: group.update(planned_cents=values.get((group['team'],date),[0])[0],suggested_cents=sum(price(item['description']) or 0 for item in group['items']),goal_cents=TEAM_DAILY_GOALS.get(group['team']))
  group['items']=[{**{key:value for key,value in item.items() if key!='weight'},**({'cents':price(item['description'])} if show_items else {})} for item in group['items']]
 roads=road_from_base([(item['lat'],item['lng']) for group in groups for item in group['items']])
 for group in groups:
  for item in group['items']:
   road=roads.get((item['lat'],item['lng'])); item['road']=bool(road)
   if road: item['base_km'],item['base_min']=road
 result['groups']=groups
 return result

# As mesmas opções de src/theme/look.ts.
APPEARANCE_CHOICES={'mode':('system','light','dark'),'side':('dark','light','color'),'tint':('neutral','soft','strong'),
 'font':('inter','segoe','verdana','trebuchet','calibri'),'size':('small','normal','large','larger'),'corner':('square','normal','round')}

TUTORIAL_LESSONS=5
def tutorial_state(c,user_id,session):
 """Aulas do tutorial: uma por entrada no sistema, nas cinco primeiras. O progresso é da conta, não do computador."""
 row=c.execute('SELECT done,dismissed,last_session FROM account_tutorial WHERE user_id=?',(user_id,)).fetchone()
 done=row['done'] if row else 0
 return {'done':done,'total':TUTORIAL_LESSONS,'show':done<TUTORIAL_LESSONS and not (row and (row['dismissed'] or row['last_session']==session))}

def assistant_state(c):
 """Assistente de chamados: ligado ou não e o que registrou por ferramentas/assistente.py."""
 return {'enabled':app_setting(c,'assistant_enabled','1')!='0','changed_at':app_setting(c,'assistant_changed_at',''),
  'open_tickets':c.execute("SELECT COUNT(*) FROM user_feedback WHERE status<>'resolved'").fetchone()[0],
  'entries':[dict(row) for row in c.execute('SELECT l.id,l.step,l.feedback_id,f.title AS feedback_title,l.text,l.commit_id,l.created_at,l.note FROM assistant_log l LEFT JOIN user_feedback f ON f.id=l.feedback_id ORDER BY l.id DESC LIMIT 100')]}

def agent_status():
 path=DATA_DIR/'monitor.db'
 result={'snapshot':None,'analysis':None,'pending':(DATA_DIR/'agent_request.flag').exists(),'model':'qwen2.5:1.5b'}
 if not path.is_file(): return result
 try:
  with closing(sqlite3.connect(path.resolve().as_uri()+'?mode=ro',uri=True,timeout=2)) as c:
   c.row_factory=sqlite3.Row
   tables={row[0] for row in c.execute("SELECT name FROM sqlite_master WHERE type='table'")}
   if 'operational_snapshots' in tables:
    row=c.execute('SELECT checked_at,status,summary FROM operational_snapshots ORDER BY id DESC LIMIT 1').fetchone()
    if row: result['snapshot']={**dict(row),'summary':json.loads(row['summary'])}
   if 'agent_analyses' in tables:
    row=c.execute('SELECT checked_at,status,model,analysis FROM agent_analyses ORDER BY id DESC LIMIT 1').fetchone()
    if row: result['analysis']=dict(row)
 except (sqlite3.Error,ValueError): result['unavailable']=True
 return result

def parse_coordinate(value,limit):
 try: number=float(str(value or '').strip().replace(',','.'))
 except ValueError: return None
 return number if number and -limit<=number<=limit else None

def ensure_siga_tables(c):
 # A integração com o SIGA foi retirada em 29/12/2026. As tabelas guardam o que já tinha chegado: histórico das ordens e backup das fotos.
 c.execute('''CREATE TABLE IF NOT EXISTS siga_activities(aid TEXT PRIMARY KEY,execution_order TEXT NOT NULL,team_code TEXT NOT NULL DEFAULT '',
  activity_date TEXT NOT NULL,status TEXT NOT NULL DEFAULT '',start_time TEXT NOT NULL DEFAULT '',end_time TEXT NOT NULL DEFAULT '',
  lat REAL,lng REAL,updated_at TEXT NOT NULL)''')
 if 'captured_at' not in {row['name'] for row in c.execute('PRAGMA table_info(siga_activities)')}:
  c.execute("ALTER TABLE siga_activities ADD COLUMN captured_at TEXT NOT NULL DEFAULT ''")
 c.execute('CREATE INDEX IF NOT EXISTS idx_siga_order_date ON siga_activities(execution_order,activity_date)')
 c.execute('CREATE TABLE IF NOT EXISTS siga_sync(id INTEGER PRIMARY KEY CHECK(id=1),synced_at TEXT NOT NULL,received INTEGER NOT NULL)')
 if 'captured_at' not in {row['name'] for row in c.execute('PRAGMA table_info(siga_sync)')}:
  c.execute("ALTER TABLE siga_sync ADD COLUMN captured_at TEXT NOT NULL DEFAULT ''")
 c.execute('''CREATE TABLE IF NOT EXISTS siga_photos(file_id TEXT PRIMARY KEY,aid TEXT NOT NULL,form_label TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',size INTEGER NOT NULL,created_at TEXT NOT NULL)''')
 c.execute('CREATE INDEX IF NOT EXISTS idx_siga_photos_aid ON siga_photos(aid)')
 c.execute('''CREATE TABLE IF NOT EXISTS siga_return_sync(
  aid TEXT PRIMARY KEY, program_id INTEGER, history_id INTEGER, status TEXT NOT NULL,
  outcome TEXT NOT NULL, updated_at TEXT NOT NULL, applied_at TEXT
 )''')
 c.execute('CREATE TABLE IF NOT EXISTS siga_photo_checks(aid TEXT PRIMARY KEY,checked_at TEXT NOT NULL,found INTEGER NOT NULL)')

CHAT_CHANNELS=('tickets','talk')
def ensure_admin_chat(c):
 c.execute('''CREATE TABLE IF NOT EXISTS admin_chat(id INTEGER PRIMARY KEY AUTOINCREMENT,user_id INTEGER NOT NULL,
  author TEXT NOT NULL,text TEXT NOT NULL,created_at TEXT NOT NULL)''')
 if 'feedback_id' not in {r[1] for r in c.execute('PRAGMA table_info(admin_chat)')}:
  c.execute('ALTER TABLE admin_chat ADD COLUMN feedback_id INTEGER')
 if 'channel' not in {r[1] for r in c.execute('PRAGMA table_info(admin_chat)')}:
  # Dois canais: 'tickets' guarda a vida dos chamados e não se apaga; 'talk' é a conversa.
  c.execute("ALTER TABLE admin_chat ADD COLUMN channel TEXT NOT NULL DEFAULT 'talk'")
  c.execute("UPDATE admin_chat SET channel='tickets' WHERE feedback_id IS NOT NULL")
  for row in c.execute("SELECT id,author,title,created_at FROM user_feedback WHERE status<>'resolved' AND id NOT IN (SELECT feedback_id FROM admin_chat WHERE feedback_id IS NOT NULL) ORDER BY id").fetchall():
   try: moment=datetime.datetime.fromisoformat(row['created_at']).astimezone().replace(tzinfo=None).isoformat(timespec='seconds')
   except ValueError: moment=row['created_at']
   c.execute("INSERT INTO admin_chat(user_id,author,text,created_at,feedback_id,channel) VALUES(0,'Bot do Sistema',?,?,?,'tickets')",(f"Relato #{row['id']} de {row['author']}: {row['title']}. Quem assume?",moment,row['id']))

# Prints dos chamados e do chat ficam no próprio banco: entram em todo backup e voltam em toda restauração.
REPORT_IMAGE_MAX=700*1024
IMAGE_ONLY='(imagem)'
def report_images(value):
 if value is None: return []
 if not isinstance(value,list) or len(value)>3 or any(not isinstance(item,str) for item in value): raise InvalidRequest('Envie até 3 imagens.')
 images=[]
 for item in value:
  try: data=base64.b64decode(item.split(',',1)[-1],validate=True)
  except ValueError: raise InvalidRequest('Imagem inválida.') from None
  if not data.startswith(b'\xff\xd8\xff') or len(data)>REPORT_IMAGE_MAX: raise InvalidRequest('Cada imagem deve ser JPG de até 700 KB.')
  images.append(data)
 return images
def save_report_images(c,images,user_id,feedback_id=None,message_id=None):
 now=datetime.datetime.now().isoformat(timespec='seconds')
 c.executemany('INSERT INTO report_images(feedback_id,message_id,user_id,created_at,data) VALUES(?,?,?,?,?)',[(feedback_id,message_id,user_id,now,data) for data in images])
def image_ids(c,column,ids):
 found={}
 if ids:
  for owner,image in c.execute(f"SELECT {column},id FROM report_images WHERE {column} IN ({','.join('?'*len(ids))}) ORDER BY id",list(ids)): found.setdefault(owner,[]).append(image)
 return found
def with_images(c,rows):
 found=image_ids(c,'feedback_id',[row['id'] for row in rows])
 return [dict(row,images=found.get(row['id'],[])) for row in rows]

AVATAR_DIR=DATA_DIR/'avatars'
AVATAR_MAX=400*1024
def avatar_versions():
 """Fotos de perfil existentes: id do usuário -> versão (horário do arquivo), para o navegador recarregar ao trocar."""
 if not AVATAR_DIR.is_dir(): return {}
 return {int(p.stem):int(p.stat().st_mtime) for p in AVATAR_DIR.glob('*.jpg') if p.stem.isdigit()}

def ensure_chat_reads(c):
 ensure_admin_chat(c)
 c.execute('CREATE TABLE IF NOT EXISTS admin_chat_reads(user_id INTEGER PRIMARY KEY,last_id INTEGER NOT NULL)')
 c.execute('CREATE TABLE IF NOT EXISTS admin_chat_seen(user_id INTEGER NOT NULL,channel TEXT NOT NULL,last_id INTEGER NOT NULL,PRIMARY KEY(user_id,channel))')

def chat_unread(c,user_id):
 """Mensagens que este administrador ainda não viu, sem contar as dele."""
 ensure_chat_reads(c)
 old=c.execute('SELECT last_id FROM admin_chat_reads WHERE user_id=?',(user_id,)).fetchone(); base=old['last_id'] if old else 0
 seen={row['channel']:row['last_id'] for row in c.execute('SELECT channel,last_id FROM admin_chat_seen WHERE user_id=?',(user_id,))}
 # Cada chamado também tem o seu ponto de leitura ('ticket:23'): abrir um não marca os outros como lidos.
 fresh="m.channel=? AND m.id>? AND m.user_id<>? AND m.id>COALESCE((SELECT s.last_id FROM admin_chat_seen s WHERE s.user_id=? AND s.channel='ticket:'||m.feedback_id),0)"
 channels={}; items=[]
 for channel in CHAT_CHANNELS:
  params=(channel,max(base,seen.get(channel,0)),user_id,user_id)
  channels[channel]=c.execute(f'SELECT COUNT(*) FROM admin_chat m WHERE {fresh}',params).fetchone()[0]
  items+=[dict(row) for row in c.execute(f'''SELECT m.id,m.user_id,m.author,substr(m.text,1,220) AS text,m.channel,m.created_at,m.feedback_id,COALESCE(f.title,'') AS ticket
    FROM admin_chat m LEFT JOIN user_feedback f ON f.id=m.feedback_id WHERE {fresh} ORDER BY m.id DESC LIMIT 6''',params)]
 tickets={str(row[0] or 0):row[1] for row in c.execute(f'SELECT m.feedback_id,COUNT(*) FROM admin_chat m WHERE {fresh} GROUP BY m.feedback_id',('tickets',max(base,seen.get('tickets',0)),user_id,user_id))}
 items.sort(key=lambda item:item['id']); versions=avatar_versions() if items else {}
 for item in items: item['avatar']=versions.get(item['user_id'],0)
 return {'unread':sum(channels.values()),'channels':channels,'latest':items[-1] if items else None,'items':items,'tickets':tickets,'seen':{**seen,**{channel:max(base,seen.get(channel,0)) for channel in CHAT_CHANNELS}}}

def feedback_words(text):
 return {word for word in re.findall(r'[A-Z0-9]{4,}',service_price_key(text)) if word not in ('PARA','QUANDO','COMO','ESTA','ESSE','ESSA','MAIS','SISTEMA','TELA','TESTE','ALGUNS','TAMBEM','VEZES')}

def feedback_diagnostic(c,user,title,description,client):
 """Retrato do momento em que o chamado foi aberto. Sem IA: só junta fatos e aponta o que foge do normal."""
 client=client if isinstance(client,dict) else {}
 text=lambda value,size: value[:size] if isinstance(value,str) else ''
 size=[client.get(key) for key in ('width','height')]; size=size if all(type(value) is int and 0<value<20000 for value in size) else None
 now=datetime.datetime.now(); since=(now-datetime.timedelta(minutes=30)).isoformat(timespec='seconds')
 with _runtime_lock: failures=[item for item in _recent_failures if item['at']>=since]
 mine=[{key:item[key] for key in ('at','call','status','cause')} for item in failures if item['user']==user['id']][-8:]
 others=[{key:item[key] for key in ('at','call','status','cause')} for item in failures if item['user']!=user['id'] and item['status']>=500][-5:]
 page=[{'at':text(item.get('at'),30),'text':text(item.get('text'),200)} for item in client.get('errors',[])[:5] if isinstance(item,dict)] if isinstance(client.get('errors'),list) else []
 saved=last_backup(); backup=saved.isoformat(timespec='seconds') if saved else ''
 uptime=int((time.time()-STARTED)/60); version=text(client.get('version'),40); ready=login_ready()
 words=feedback_words(title+' '+description); similar=[]
 for row in c.execute("SELECT id,title,description,resolution FROM user_feedback WHERE status='resolved' ORDER BY id DESC LIMIT 300"):
  common=len(words&feedback_words(row['title']+' '+row['description']))
  if common>=2: similar.append((common,{'id':row['id'],'title':row['title'],'resolution':row['resolution'][:300]}))
 alerts=[]
 if any(item['status']>=500 for item in mine): alerts.append('O servidor deu erro para esta pessoa nos últimos 30 minutos.')
 elif others: alerts.append('O servidor deu erro para outras pessoas nos últimos 30 minutos.')
 if any(item['status']==403 for item in mine): alerts.append('O sistema recusou uma ação por falta de permissão. Pode ser o cargo, e não um defeito.')
 if any(item['status']==409 for item in mine): alerts.append('Uma gravação foi recusada por regra ou por mudança feita ao mesmo tempo.')
 if page: alerts.append('A página registrou erro no navegador.')
 if version and WEB_VERSION and version!=WEB_VERSION: alerts.append('A pessoa estava com a página desatualizada. Atualizar pode resolver.')
 if uptime<10: alerts.append(f'O servidor tinha reiniciado há {uptime} min. Pode ser efeito da atualização.')
 if not ready: alerts.append('O login não estava funcionando.')
 if not backup or backup<(now-datetime.timedelta(hours=36)).isoformat(): alerts.append('O último backup tem mais de 36 horas.')
 if size and size[0]<1000: alerts.append('Janela estreita ou celular: algo pode ter ficado cortado.')
 profile={'planner':'Programador','supervisor':'Supervisor','finance':'Financeiro','viewer':'Consulta'}.get(user.get('profile') or '','Administrador' if user.get('role')=='admin' else 'Usuário')
 return {'at':now.isoformat(timespec='seconds'),'alerts':alerts,'profile':profile,'teams':len(user.get('team_codes') or []),'version':version,'server_version':WEB_VERSION,
  'window':size,'browser':text(client.get('browser'),20),'uptime_minutes':uptime,'login_ready':ready,'backup':backup,'failures':mine,'server_errors':others,'page_errors':page,
  'similar':[item for _,item in sorted(similar,key=lambda pair:-pair[0])[:3]]}

# Bot de triagem: regras fixas, sem IA. Só lê o sistema e conversa com quem abriu; nunca muda dados nem fecha chamado.
TRIAGE_EMPTY={'TESTE','TESTES','TESTAR','TESTANDO','TESTA','PROBLEMA','PROBLEMAS','ERRO','ERROS','MELHORIA','MELHORIAS','SISTEMA','AJUDA','PARA','COM','QUE','NAO','UMA','DOS','DAS','VAMO','VAMOS','RESOLVER','FAVOR','POR'}
TRIAGE_URGENT=re.compile(r'\bNAO (?:CONSIGO|CONSEGUI|CONSEGUIMOS|DEIXA|ABRE|SALVA|SALVOU|ENTRA|CARREGA|GRAVA|GRAVOU)\b|\b(?:SUMIU|SUMIRAM|PERDI|PERDEU|APAGOU|TRAVOU|TRAVADO|URGENTE|PARADO|FORA DO AR)\b')
TRIAGE_VISUAL=re.compile(r'\b(?:TELA|FONTE|FONTES|TEXTO|TEXTOS|LETRA|LETRAS|COR|CORES|BOTAO|BOTOES|CORTAD[OA]S?|PISCANDO|LAYOUT|JANELA)\b')
TRIAGE_ORDER=re.compile(r'\b(?:ORDEM|ORDENS|SERVICO|SERVICOS|RETORNO|RETORNOS|PROGRAMACAO)\b')
TRIAGE_QUESTION=re.compile(r'^(?:COMO|ONDE|QUAL|QUANDO|POR ?QUE|POSSO|DA PRA|TEM COMO)\b|\bDUVIDA\b')
TRIAGE_REQUEST=re.compile(r'^(?:CRIAR|CRIEM|ADICIONAR|INCLUIR|COLOCAR|ACRESCENTAR|MUDAR|TROCAR|RENOMEAR|RESETAR|DEIXAR|FAZER|PRECISO|PRECISAMOS|NECESSITAMOS|GOSTARIA)\b|\bSERIA (?:BOM|INTERESSANTE|LEGAL)\b|\bPODERIA (?:TER|SER)\b')
TRIAGE_ASK={'detail':'O que você estava fazendo, em qual tela, e o que apareceu?','idea':'O que você quer mudar e em qual tela?','order':'Qual é o número da ordem?','team':'Qual é a equipe? Exemplo: P001M.','print':'Consegue mandar um print da tela?'}

def triage_enabled(c): return app_setting(c,'triage_enabled','1')!='0'

def triage_orders(c,text):
 """Ordens citadas: número de 10 dígitos ou outro que exista no sistema."""
 found=dict.fromkeys(re.findall(r'(?<!\d)(?<!\d[.,])\d{7,10}(?!\d|,\d)',text))
 return [order for order in found if len(order)==10 or service_lookup(c,order)][:3]

def triage_similar(c,fid,text):
 """Resposta já dada em um caso realmente parecido, sem o nome de quem recebeu."""
 words=feedback_words(text); best=None
 for row in c.execute("SELECT id,title,description,resolution FROM user_feedback WHERE status='resolved' AND TRIM(COALESCE(resolution,''))<>'' AND id<>? ORDER BY id DESC LIMIT 300",(fid,)):
  common=len(words&feedback_words(row['title']+' '+row['description'])); score=common/max(len(words),1)
  if common>=3 and score>=.4 and (not best or score>best[0]): best=(score,row)
 if not best: return None
 # Trecho com ordem, data ou equipe só servia para aquele caso.
 parts=[part.strip() for part in re.split(r'\n+',best[1]['resolution']) if part.strip() and not re.search(r'\d{5}|\d/\d|\b[PVTO]\d{3}M',part)]
 answer=re.sub(r'^[A-ZÀ-Ý][a-zà-ÿ]+,\s*','',' '.join(parts)); answer=answer[:1].upper()+answer[1:]
 if not answer: return None
 return {'id':best[1]['id'],'text':answer if len(answer)<=420 else answer[:420].rsplit(' ',1)[0]+'...'}

def triage_ticket(c,ticket,said='',images=0):
 """Classifica o chamado e diz o que falta. `said` é o que a pessoa escreveu depois."""
 text=' '.join((ticket['title'],ticket['description'],said)); key=' '.join(service_price_key(text).split()); problem=ticket['kind']=='problem'
 try: diagnostic=json.loads(ticket['diagnostic'] or '{}')
 except ValueError: diagnostic={}
 orders=triage_orders(c,text); teams=[f'RS-OSO-{kind}{int(number):03d}M' for kind,number in re.findall(r'\b([PVTO])\s*-?\s*0*(\d{1,3})\s*M\b',text.upper())]
 real={word for word in re.findall(r'[A-Z]{3,}',key) if re.search('[AEIOU]',word)}-TRIAGE_EMPTY
 # Pedido de mudança aberto como problema: vale como melhoria, a não ser que conte algo que falhou.
 if problem and any(TRIAGE_REQUEST.search(service_price_key(ticket[part])) for part in ('title','description')) and not re.search(r'\bNAO\b',key) and not TRIAGE_URGENT.search(key): problem=False
 category='question' if '?' in text or TRIAGE_QUESTION.search(key) else 'problem' if problem else 'improvement'; missing=[]
 if len(real)<4 and not orders: missing=['detail' if problem else 'idea']
 elif problem:
  about_order=TRIAGE_ORDER.search(key) and ticket['module'] in ('Meu dia','Calendário','Cadastro de serviços','Base de dados','Demandas extras','Pendências','SIPROG')
  if about_order and not orders and not re.search(r'\bTOD[OA]S\b',key): missing.append('order')
  if re.search(r'\bEQUIPE\b',key) and not teams and not orders: missing.append('team')
  if TRIAGE_VISUAL.search(key) and not images and not about_order: missing.append('print')
 failures=diagnostic.get('failures') or []; urgent=''
 if problem and any(item.get('status',0)>=500 for item in failures): urgent='o servidor deu erro para esta pessoa'
 elif problem and diagnostic and not diagnostic.get('login_ready',True): urgent='o login não estava funcionando'
 elif problem and category!='question' and TRIAGE_URGENT.search(key): urgent='a pessoa pode estar parada'
 return {'category':category,'urgent':urgent,'missing':missing,'orders':orders}

def triage_tips(ticket):
 """O que a própria pessoa pode tentar, só com o que o sistema registrou para ela."""
 try: data=json.loads(ticket['diagnostic'] or '{}')
 except ValueError: return []
 if ticket['kind']!='problem': return []
 failures=data.get('failures') or []; tips=[]
 if data.get('version') and data.get('server_version') and data['version']!=data['server_version']: tips.append('Sua página estava em uma versão antiga. Atualize com F5 e tente de novo.')
 if any(item.get('status')>=500 for item in failures): tips.append('Vi um erro do servidor na sua conta agora há pouco. Já foi junto no chamado.')
 refused=next((item for item in reversed(failures) if item.get('status') in (400,403,409) and item.get('cause')),None)
 if refused: tips.append('O sistema recusou uma ação sua: '+refused['cause'])
 return tips

def triage_say(c,fid,text):
 c.execute("INSERT INTO feedback_messages(feedback_id,user_id,author,text,created_at) VALUES(?,0,'Bot do Sistema',?,?)",(fid,text[:4000],datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')))

def triage_order_text(c,user,orders): return [chat_command(c,user,'/ordem '+order) for order in orders]

def triage_open(c,user,fid,images=0):
 """Primeira resposta do bot. Devolve o resumo para o canal Chamados."""
 ticket=c.execute('SELECT * FROM user_feedback WHERE id=?',(fid,)).fetchone(); data=triage_ticket(c,ticket,images=images)
 facts=triage_order_text(c,user,data['orders']); tips=triage_tips(ticket); similar=None if data['missing'] in (['detail'],['idea']) else triage_similar(c,fid,ticket['title']+' '+ticket['description'])
 data['help']=bool(tips or similar)
 parts=[f'Recebi o chamado nº {fid} e já avisei os administradores.',*facts,*tips]
 if similar: parts.append(f"Um caso parecido, o nº {similar['id']}, teve esta resposta:\n{similar['text']}")
 if data['missing']: parts.append('Para resolver mais rápido, me responda aqui:\n'+'\n'.join('• '+TRIAGE_ASK[item] for item in data['missing']))
 else: parts.append(('Enquanto isso, o botão "?" no topo tem o passo a passo das telas. ' if data['category']=='question' else 'Por enquanto não falta nada. ')+'A resposta aparece em Meus relatos.')
 triage_say(c,fid,'\n\n'.join(parts)); c.execute('UPDATE user_feedback SET triage=? WHERE id=?',(json.dumps(data,ensure_ascii=False),fid))
 label={'question':'dúvida','problem':'problema','improvement':'melhoria'}[data['category']]
 return '\n'.join([f"Triagem: {label}"+(f". URGENTE: {data['urgent']}" if data['urgent'] else '')+'.']+(['Perguntei: '+' '.join(TRIAGE_ASK[item] for item in data['missing'])] if data['missing'] else [])
  +facts+([f"Mostrei a resposta do nº {similar['id']}, que é parecido."] if similar else []))

def triage_reply(c,user,ticket,text,solved,images=0):
 """A pessoa respondeu: completa a triagem, consulta ordem nova e avisa os administradores. Não repete pergunta."""
 fid=ticket['id']; said=' '.join(row['text'] for row in c.execute('SELECT text FROM feedback_messages WHERE feedback_id=? AND user_id<>0 ORDER BY id',(fid,)))
 try: old=json.loads(ticket['triage'] or '{}')
 except ValueError: old={}
 data=triage_ticket(c,ticket,said,images); fresh=[order for order in data['orders'] if order not in old.get('orders',[])]
 data['missing']=[item for item in data['missing'] if item in ('detail','idea') and not images]; data['help']=False; data['solved']=solved
 facts=triage_order_text(c,user,fresh)
 if solved: answer=['Que bom! Avisei os administradores, e eles encerram o chamado.']
 elif ticket['status']=='resolved': answer=[*facts,'Este chamado já estava resolvido. Avisei os administradores para olharem de novo.']
 elif data['missing']: answer=['Anotei. Se puder, conte com mais detalhes: '+TRIAGE_ASK[data['missing'][0]]]
 else: answer=[*facts,'Obrigado! Juntei ao chamado e avisei os administradores.']
 triage_say(c,fid,'\n\n'.join(answer)); c.execute('UPDATE user_feedback SET triage=? WHERE id=?',(json.dumps(data,ensure_ascii=False),fid))
 note='disse que já resolveu' if solved else 'respondeu'
 return '\n'.join([f"{user['display_name']} {note} no relato #{fid}"+(', que estava resolvido' if ticket['status']=='resolved' else '')+(f': {text[:300]}' if not solved else '.')]+facts)

def with_messages(c,items):
 ids=[item['id'] for item in items]; found={}
 if ids:
  for row in c.execute(f"SELECT id,feedback_id,user_id,author,text,created_at FROM feedback_messages WHERE feedback_id IN ({','.join('?'*len(ids))}) ORDER BY id",ids): found.setdefault(row['feedback_id'],[]).append({key:row[key] for key in ('id','author','text','created_at')}|{'bot':row['user_id']==0})
 return [dict(item,messages=found.get(item['id'],[])) for item in items]

def chat_notice(c,text,feedback_id=None):
 """Mensagem automática do sistema no chat dos administradores (user_id 0)."""
 ensure_admin_chat(c)
 c.execute('INSERT INTO admin_chat(user_id,author,text,created_at,feedback_id,channel) VALUES(0,?,?,?,?,?)',
  ('Bot do Sistema',text[:2000],datetime.datetime.now().isoformat(timespec='seconds'),feedback_id,'tickets' if feedback_id else 'talk'))

CHAT_TICKET_FIELDS="id,title,kind,status,author,module,description,COALESCE(resolution,'') resolution,COALESCE(assigned_to,'') assigned_to"
TICKET_STATUS={'open':'aberto','in_progress':'em andamento','resolved':'resolvido'}
def change_ticket(c,user,fid,status,claim=False,assign=None,resolution=None):
 """Muda situação, responsável ou resposta de um chamado e conta no canal Chamados. Falso se ele não existe."""
 who=user['display_name']; target=who
 if assign is not None:
  row=c.execute("SELECT display_name FROM app_users WHERE id=? AND role='admin' AND status='active'",(assign,)).fetchone()
  if not row: raise InvalidRequest('Escolha um administrador ativo.')
  target=row['display_name']; claim=True
 before=c.execute('SELECT status,assigned_to,title FROM user_feedback WHERE id=?',(fid,)).fetchone()
 if not before: return False
 c.execute("UPDATE user_feedback SET status=?,assigned_to=CASE WHEN ? THEN ? ELSE assigned_to END,resolution=COALESCE(?,resolution),updated_at=? WHERE id=?",
  (status,claim,target,resolution,datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),fid))
 if claim and before['assigned_to']!=target: chat_notice(c,f"{who} assumiu o relato #{fid}: {before['title']}" if target==who else f"{who} passou o relato #{fid} para {target}: {before['title']}",fid)
 elif before['status']!=status: chat_notice(c,f"{who} marcou o relato #{fid} como {TICKET_STATUS[status]}: {before['title']}",fid)
 return True

def last_backup():
 times=[path.stat().st_mtime for path in (DATA_DIR/'backups').glob('*.db')]
 return datetime.datetime.fromtimestamp(max(times)) if times else None

CHAT_COMMANDS=(('hoje','','Serviços, retornos, valor e meta de hoje'),('equipe','P001M amanhã','Programação de uma equipe, hoje ou em outro dia'),('ordem','6001234567','Onde está uma ordem e o histórico dela'),
 ('pendentes','','Retornos atrasados por equipe'),('planilha','','Diferenças da última conferência com a planilha'),('tempo','','Previsão de hoje e de amanhã'),('status','','Servidor, login e backup'),
 ('chamados','','Chamados em aberto'),('assumir','11','Assumir um chamado'),('passar','11 Gilmar','Passar um chamado para outro administrador'),('resolver','11 resposta','Marcar como resolvido, com resposta para quem abriu'),('reabrir','11','Reabrir um chamado'),
 ('limpar','','Apagar as mensagens da Conversa'),('ajuda','','Lista dos comandos'))

WEEKDAYS=('SEGUNDA','TERCA','QUARTA','QUINTA','SEXTA','SABADO','DOMINGO')
def spoken_day(text,today=None):
 """Dia citado numa frase: hoje, amanhã, ontem, dia da semana ou 05/01. None se não há; ValueError se a data não existe."""
 today=today or datetime.date.today(); words=service_price_key(text)
 if re.search(r'\bDEPOIS DE AMANHA\b',words): return today+datetime.timedelta(days=2)
 if re.search(r'\bAMANHA\b',words): return today+datetime.timedelta(days=1)
 if re.search(r'\bONTEM\b',words): return today-datetime.timedelta(days=1)
 if re.search(r'\bHOJE\b',words): return today
 found=re.search(r'\b(\d{1,2})/(\d{1,2})(?:/(\d{4}|\d{2}))?\b',text)
 if found:
  day,month=int(found[1]),int(found[2])
  if found[3]: return datetime.date(int(found[3]) if len(found[3])==4 else 2000+int(found[3]),month,day)
  # Sem o ano, vale a data mais próxima: em dezembro, 05/01 é do ano que vem.
  datetime.date(2028,month,day); options=[]
  for year in (today.year-1,today.year,today.year+1):
   try: options.append(datetime.date(year,month,day))
   except ValueError: pass
  return min(options,key=lambda value:abs((value-today).days))
 for index,name in enumerate(WEEKDAYS):
  if re.search(rf'\b{name}\b',words): return today+datetime.timedelta(days=(index-today.weekday())%7)
 return None

def free_teams(c,day):
 occupied={r[0] for r in c.execute('SELECT DISTINCT team_code FROM program_services WHERE scheduled_date=?',(day,))}
 occupied.update(t for t,_ in extra_day_counts(c,day,day))
 occupied.update(t for g in shutdown_groups(c,day,day,True) for t in g['teams'])
 occupied.update(r[0] for r in c.execute("SELECT team_code FROM unavailabilities WHERE start_date<=? AND end_date>=? AND type<>'Sobreaviso'",(day,day)))
 return [t for t in PRIMARY_TEAMS if t not in occupied]

def help_answer(c,user,text,team=''):
 """Chat de ajuda do botão "?": consultas em linguagem simples, por regras fixas. Só lê, e só o que o perfil já pode ver."""
 key=' '.join(service_price_key(text).split()); scoped=user.get('profile') in ('planner','supervisor'); mine=set(user.get('team_codes') or [])
 values=not user.get('profile') or user.get('role')=='admin' or bool(user.get('can_view_values'))
 label=lambda day: {0:'hoje',1:'amanhã',-1:'ontem'}.get((day-datetime.date.today()).days,f"em {day:%d/%m}")
 answer=lambda text,**more: {'understood':True,'text':text,'orders':[],'team':'','section':'',**more}
 orders=triage_orders(c,text)
 if orders: return answer('\n\n'.join(triage_order_text(c,user,orders)),orders=orders)
 try: day=spoken_day(text)
 except ValueError: return answer('Não entendi a data. Escreva como 05/01.')
 found=re.search(r'\b([PVTO])\s*-?\s*0*(\d{1,3})\s*M\b',text.upper())
 wants=lambda pattern: re.search(pattern,key)
 moment=day or datetime.date.today(); iso=moment.isoformat()
 specified=f'RS-OSO-{found[1]}{int(found[2]):03d}M' if found else ''
 allowed=lambda code:(not scoped or code in mine) and (not specified or specified==code)
 if wants(r'\b(LIVRES?|DISPONIVEIS|DISPONIVEL|SEM (?:AGENDA|PROGRAMACAO|SERVICOS?))\b') and not wants(r'\bINDISPON'):
  names=[t for t in free_teams(c,iso) if allowed(t)]
  return answer(f"Equipes sem programação, apoio ou afastamento {label(moment)}: "+(', '.join(names) or 'nenhuma')+'.',section='Calendário')
 if wants(r'\bEXTRAS?\b') and wants(r'\b(PENDENTES?|ABERTAS?|SEM RETORNO)\b'):
  rows=c.execute("""SELECT team_code,count(*) FROM extra_demands WHERE status IN ('Pendente','Reprogramada')
   AND (? IS NULL OR COALESCE(NULLIF(scheduled_date,''),completion_date)=?) GROUP BY team_code ORDER BY team_code""",(iso if day else None,iso))
  counts=[(t or 'Sem equipe',n) for t,n in rows if allowed(t)]
  return answer(f"{sum(n for _,n in counts)} demandas extras pendentes ou reprogramadas"+(' '+label(moment) if day else '')+'.'+''.join(f'\n{t}: {n}' for t,n in counts),section='Demandas Extras')
 if wants(r'\b(PRODUCAO|PRODUZIU|PRODUZIDO|ABAIXO D[AE] META)\b'):
  if not values: return answer('Seu perfil não tem acesso aos valores de produção.')
  lines=[]
  for row in weekly_report(c,iso,iso)['teams']:
   t=row['team']; goal=TEAM_DAILY_GOALS.get(t); cents=row['executed_price_cents']
   if not allowed(t) or not row['scheduled']: continue
   if 'ABAIXO' in key and (not goal or cents>=goal or row['executed_without_total']): continue
   money=f'{cents//100:,}'.replace(',','.')+f',{cents%100:02d}'
   lines.append(f"{t}: R$ {money}"+(f" · {cents*100//goal}% da meta" if goal else '')+(' (parcial)' if row['executed_without_total'] else ''))
  title='Equipes abaixo da meta com valores completos' if 'ABAIXO' in key else 'Produção executada'
  return answer(f'{title} {label(moment)}:\n'+('\n'.join(lines) or 'Nenhuma equipe com dados nesse recorte.'),section='Calendário')
 if found or team and day and len(key.split())<=4 and not wants(r'\b(?:FOLGA|FERIAS|RETORNO|RETORNOS|DESLIGAMENTO|DESLIGAMENTOS|TEMPO|CHUVA|PREVISAO)'):
  code=f'RS-OSO-{found[1]}{int(found[2]):03d}M' if found else team; moment=day or datetime.date.today()
  return answer(chat_command(c,user,f'/equipe {code[-5:]} {moment:%d/%m/%Y}',values or user.get('profile')=='planner' and code in mine),team=code,section='Calendário')
 if wants(r'\bRETORNOS?\b.*\b(?:PENDENTES?|ATRASAD\w+|FALTA\w*|ABERTOS?)\b|\b(?:PENDENTES?|ATRASAD\w+|FALTA\w*|SEM)\b.*\bRETORNOS?\b|^PENDENCIAS?$|^PENDENTES$'):
  teams={}
  for item in missing_returns(c)['items']:
   if item['valid_date'] and (not scoped or item['team_code'] in mine): teams[item['team_code'] or 'Sem equipe']=teams.get(item['team_code'] or 'Sem equipe',0)+1
  total=sum(teams.values())
  return answer('Nenhum retorno atrasado'+(' nas suas equipes.' if scoped else '.') if not total else f"{total} {'retorno atrasado' if total==1 else 'retornos atrasados'}"+(' nas suas equipes' if scoped else '')+':\n'+'\n'.join(f'{name}: {count}' for name,count in sorted(teams.items(),key=lambda pair:(-pair[1],pair[0]))),section='Pendências')
 if wants(r'\b(?:QUEM|QUAL|QUAIS|QUE|TEM|ALGUEM|EQUIPES?|HOJE|AMANHA)\b.*\b(?:FOLGAS?|FERIAS|AFASTAD\w+|INDISPONIVE\w+|INDISPONIBILIDADES?)\b|^(?:FOLGAS?|FERIAS|INDISPONIBILIDADES?)\b'):
  rows=c.execute('SELECT DISTINCT team_code,type FROM unavailabilities WHERE start_date<=? AND end_date>=? ORDER BY team_code',(iso,iso)).fetchall()
  return answer(f"{label(moment).capitalize()}, fora do trabalho:\n"+'\n'.join(f"{row['team_code']}: {row['type']}" for row in rows) if rows else f'Nenhuma equipe com folga ou afastamento {label(moment)}.',section='Indisponibilidades')
 if wants(r'\bDESLIGAMENTOS?\b') and (day or wants(r'\b(?:TEM|QUAL|QUAIS|QUANTOS)\b') or len(key.split())==1):
  groups=shutdown_groups(c,iso,iso,planned=True)
  return answer(f"Desligamentos {label(moment)}:\n"+'\n'.join(', '.join(group['teams'])+(': '+', '.join(group['orders']) if group['orders'] else '') for group in groups) if groups else f'Nenhum desligamento {label(moment)}.',section='Calendário')
 if wants(r'\b(?:TEMPO|CHUVA|CHOVER|CHOVE|CLIMA)\b') and not wants(r'\bMOTIVO\b'): return answer(chat_command(c,user,'/tempo'),section='Meu dia')
 if day and (wants(r'\b(?:SERVICOS?|PROGRAMACAO|PROGRAMAD\w+|QUANTOS|RESUMO|EQUIPES|DIA|TEMOS|TENHO)\b') or len(key.split())<=2) or wants(r'^(?:RESUMO|MEU DIA|MINHAS EQUIPES)$'):
  counts={row['team_code']:[row['total'],row['returned']] for row in c.execute("SELECT team_code,COUNT(*) AS total,SUM(TRIM(COALESCE(status,''))<>'') AS returned FROM program_services WHERE scheduled_date=? AND TRIM(team_code)<>'' GROUP BY team_code",(iso,))}
  for (code,_),(total,returned) in extra_day_counts(c,iso,iso).items(): entry=counts.setdefault(code,[0,0]); entry[0]+=total; entry[1]+=returned
  counts={code:entry for code,entry in counts.items() if not scoped or code in mine}; total=sum(entry[0] for entry in counts.values())
  if not total: return answer('Nada programado '+label(moment)+(' nas suas equipes.' if scoped else '.'),section='Calendário')
  return answer(f"{label(moment).capitalize()}: {total} {'serviço' if total==1 else 'serviços'}"+(' nas suas equipes' if scoped else '')+', com as demandas extras.\n'+'\n'.join(f'{code}: {entry[0]}'+(f', {entry[1]} com retorno' if entry[1] else '') for code,entry in sorted(counts.items())),section='Calendário')
 return {'understood':False,'text':'','orders':[],'team':'','section':''}

def chat_command(c,user,text,values=True):
 """Resposta de um comando do chat. Só consulta o sistema e mexe em chamados; nunca altera programação ou retorno."""
 name,_,rest=text[1:].strip().partition(' '); name=service_price_key(name).lower(); rest=rest.strip()
 today=datetime.date.today(); day=lambda value:'/'.join(reversed(value.split('-')))
 count=lambda total,one,many:f"{total} {one if total==1 else many}"
 money=lambda cents:'R$ '+f'{round(cents/100):,}'.replace(',','.')
 if name in ('ajuda','help','comandos',''): return 'Comandos:\n'+'\n'.join(f"/{command}{' '+sample if sample else ''}: {description}" for command,sample,description in CHAT_COMMANDS)
 if name=='hoje':
  data=team_overview(c,user); rows=data['rows']; total=sum(row['today'] for row in rows); done=sum(row['returned'] for row in rows); value=data['value'][0]
  idle=[row['team'][-5:] for row in rows if not row['today'] and not row['off'] and not row['shutdown']]
  lines=[f"Hoje, {today:%d/%m}: {count(total,'serviço','serviços')}, {count(done,'com retorno','com retorno')}.",f"Programado: {money(value['cents'])}"+(f", {value['cents']*100//data['goal']['cents']}% da meta de {money(data['goal']['cents'])}." if data.get('goal') else '.')]
  if value['unpriced']: lines.append(f"{count(value['unpriced'],'serviço sem valor','serviços sem valor')} fora da soma.")
  if idle: lines.append('Sem serviço: '+', '.join(idle)+'.')
  return '\n'.join(lines)
 if name=='equipe':
  found=re.search(r'\b([PVTO])\s*0*(\d{1,3})\s*M?\b',rest.upper())
  if not found: return 'Diga a equipe. Exemplo: /equipe P001M amanhã'
  team=f'RS-OSO-{found[1]}{int(found[2]):03d}M'
  try: moment=spoken_day(rest,today) or today
  except ValueError: return 'Não entendi a data. Exemplo: /equipe P001M 28/12'
  if not c.execute('SELECT 1 FROM teams WHERE code=?',(team,)).fetchone(): return f'Não encontrei a equipe {team}.'
  iso=moment.isoformat(); rows=c.execute('SELECT execution_order,status FROM program_services WHERE team_code=? AND scheduled_date=? ORDER BY sequence_no,id',(team,iso)).fetchall()
  off=[row['type'] for row in c.execute('SELECT type FROM unavailabilities WHERE team_code=? AND start_date<=? AND end_date>=?',(team,iso,iso))]
  extra=extra_day_counts(c,iso,iso).get((team,iso),(0,0))[0]; cents=scheduled_values(c,iso,iso,[team]).get((team,iso),[0,0])[0]; goal=TEAM_DAILY_GOALS.get(team)
  lines=[f"{team} em {moment:%d/%m}: {count(len(rows),'serviço','serviços')}"+(f" e {count(extra,'demanda extra','demandas extras')}" if extra else '')+(f". {', '.join(sorted(set(off)))}" if off else '')+'.']
  if rows and values: lines.append(f'Programado: {money(cents)}'+(f', {cents*100//goal}% da meta.' if goal else '.'))
  lines+=[f"{row['execution_order']}: {row['status'] or 'sem retorno'}" for row in rows[:12]]
  if len(rows)>12: lines.append(f'e mais {len(rows)-12}.')
  return '\n'.join(lines)
 if name=='ordem':
  order=order_text(rest)
  if not order: return 'Diga o número. Exemplo: /ordem 6001234567'
  source=service_lookup(c,order); rows=c.execute('SELECT team_code,scheduled_date,status,reason FROM program_services WHERE execution_order=? ORDER BY scheduled_date DESC,id DESC LIMIT 6',(order,)).fetchall()
  if not source and not rows: return f'Não encontrei a ordem {order}.'
  lines=[f"Ordem {order}: {(source or {}).get('descricao') or 'sem descrição na base'}.",programming_state(c,order)+'.' if source else 'Não está na Base de Dados.']
  return '\n'.join(lines+[f"{day(row['scheduled_date']) if row['scheduled_date'] else 'Sem data'}, {row['team_code'] or 'sem equipe'}: {row['status'] or 'sem retorno'}"+(f" ({row['reason']})" if row['reason'] and row['reason']!=row['status'] else '') for row in rows])
 if name in ('pendentes','retornos'):
  items=[item for item in missing_returns(c)['items'] if item['valid_date']]; teams={}
  if not items: return 'Nenhum retorno atrasado.'
  for item in items: teams[item['team_code'] or 'Sem equipe']=teams.get(item['team_code'] or 'Sem equipe',0)+1
  return f"{count(len(items),'retorno atrasado','retornos atrasados')}, desde {day(min(item['scheduled_date'] for item in items))}.\n"+'\n'.join(f'{team}: {total}' for team,total in sorted(teams.items(),key=lambda pair:(-pair[1],pair[0])))
 if name=='planilha':
  data=sheet_check_summary(c)
  if not data: return 'Ainda não houve conferência com a planilha.'
  if data['error']: return 'A última conferência falhou: '+data['error']
  return f"Conferência de {datetime.datetime.fromisoformat(data['at']):%d/%m às %H:%M}:\nFaltam no sistema: {data['missing']}\nRetornos só na planilha: {data['returns']}\nSó no sistema: {data['extra']}\nIndisponibilidades: {data['absences']}\nA lista está no Meu dia."
 if name=='tempo':
  data=weather_summary()
  if not data: return 'Sem previsão do tempo agora.'
  label={'sun':'sol','part':'poucas nuvens','cloud':'nublado','rain':'chuva','storm':'chuva com trovoada'}
  return '\n'.join([f"{title} em {data['city']}: {value['min']}° a {value['max']}°, {label[value['kind']]}." for title,value in (('Hoje',data['today']),('Amanhã',data['tomorrow'])) if value]+['Fonte: INMET.'])
 if name=='status':
  backup=last_backup(); minutes=int((time.time()-STARTED)/60)
  return f"Servidor ligado há {minutes if minutes<120 else minutes//60} {'min' if minutes<120 else 'h'}.\nLogin: {'funcionando' if login_ready() else 'COM FALHA'}.\nÚltimo backup: {f'{backup:%d/%m às %H:%M}' if backup else 'nenhum'}.\nOnline agora: {', '.join(person['name'] for person in online_users(c)) or 'ninguém'}."
 if name=='chamados':
  rows=c.execute("SELECT id,title,status,COALESCE(assigned_to,'') AS assigned_to FROM user_feedback WHERE status<>'resolved' ORDER BY id").fetchall()
  return '\n'.join([count(len(rows),'chamado em aberto','chamados em aberto')+(':' if rows else '.')]+[f"#{row['id']} {row['title']} ({TICKET_STATUS[row['status']]}, {row['assigned_to'] or 'sem responsável'})" for row in rows[:20]])
 if name in ('assumir','passar','resolver','reabrir'):
  number,_,detail=rest.lstrip('#').partition(' '); detail=detail.strip()
  if not re.fullmatch(r'[0-9]{1,9}',number): return f'Diga o número do chamado. Exemplo: /{name} 11'
  fid=int(number); ticket=c.execute('SELECT status,assigned_to FROM user_feedback WHERE id=?',(fid,)).fetchone()
  if not ticket: return f'Não encontrei o chamado {fid}.'
  if name=='assumir': change_ticket(c,user,fid,'in_progress' if ticket['status']=='open' else ticket['status'],True); return f'Chamado #{fid} é seu.'
  if name=='resolver':
   change_ticket(c,user,fid,'resolved',resolution=detail[:4000] or None); return f'Chamado #{fid} resolvido.'+(' A resposta aparece para quem abriu.' if detail else ' Sem resposta para quem abriu; use /resolver '+str(fid)+' seguido do texto para incluir uma.')
  if name=='reabrir': change_ticket(c,user,fid,'open'); return f'Chamado #{fid} reaberto.'
  wanted=service_price_key(detail); admins=c.execute("SELECT id,display_name,username FROM app_users WHERE role='admin' AND status='active'").fetchall()
  chosen=[row for row in admins if wanted and wanted in service_price_key(row['display_name']+' '+row['username'])]
  if len(chosen)!=1: return 'Diga para quem: '+', '.join(row['display_name'] for row in admins)+f'. Exemplo: /passar {fid} {admins[0]["display_name"].split()[0]}'
  change_ticket(c,user,fid,'in_progress',True,chosen[0]['id']); return f"Chamado #{fid} passado para {chosen[0]['display_name']}."
 return f'Não conheço o comando /{name}. Digite /ajuda para ver a lista.'

def missing_returns(c):
 """Serviços vencidos sem retorno, só para consulta (nada é gravado)."""
 today=datetime.date.today()
 rows=c.execute('SELECT p.id,p.execution_order,p.team_code,p.scheduled_date FROM program_services p WHERE '
  +PENDING_FILTERS['overdue']+" ORDER BY p.scheduled_date DESC,p.team_code,p.sequence_no",(today.isoformat(),)).fetchall()
 orders=json.dumps(sorted({r['execution_order'] for r in rows}))
 newer={}
 for r in c.execute('SELECT execution_order,MAX(scheduled_date) AS day FROM program_services WHERE execution_order IN (SELECT value FROM json_each(?)) GROUP BY execution_order',(orders,)):
  newer[r['execution_order']]=r['day']
 items=[]
 for r in rows:
  valid=plausible_schedule_date(r['scheduled_date'])
  items.append({**dict(r),'valid_date':valid,'days_late':(today-datetime.date.fromisoformat(r['scheduled_date'])).days if valid else None,
   'newer_date':newer[r['execution_order']] if newer[r['execution_order']]>r['scheduled_date'] else ''})
 return {'items':items}

def ensure_finance(c):
 c.execute('''CREATE TABLE IF NOT EXISTS finance_closings(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL CHECK(kind IN ('program','extra')),source_id INTEGER NOT NULL,
  execution_order TEXT NOT NULL,team_code TEXT NOT NULL,service_date TEXT NOT NULL,service TEXT NOT NULL,quantity TEXT NOT NULL,unit_cents INTEGER,total_cents INTEGER NOT NULL CHECK(total_cents>=0),
  charged INTEGER NOT NULL,note TEXT NOT NULL,closed_by TEXT NOT NULL,closed_at TEXT NOT NULL,reopened_by TEXT NOT NULL DEFAULT '',reopened_at TEXT NOT NULL DEFAULT '',reopen_reason TEXT NOT NULL DEFAULT '')''')
 # Uma ordem só pode ter um fechamento válido; os reabertos ficam guardados como histórico.
 c.execute("CREATE UNIQUE INDEX IF NOT EXISTS idx_finance_active ON finance_closings(kind,source_id) WHERE reopened_at=''")
 c.execute('CREATE INDEX IF NOT EXISTS idx_finance_date ON finance_closings(service_date)')
 if 'services' not in {row['name'] for row in c.execute('PRAGMA table_info(finance_closings)')}:
  c.execute("ALTER TABLE finance_closings ADD COLUMN services TEXT NOT NULL DEFAULT '[]'")
 # Serviços somados à ordem além do que veio com o defeito; os removidos ficam como histórico.
 c.execute('''CREATE TABLE IF NOT EXISTS finance_services(id INTEGER PRIMARY KEY AUTOINCREMENT,kind TEXT NOT NULL CHECK(kind IN ('program','extra')),source_id INTEGER NOT NULL,
  service TEXT NOT NULL,quantity TEXT NOT NULL,unit_cents INTEGER NOT NULL,total_cents INTEGER NOT NULL CHECK(total_cents>0),
  added_by TEXT NOT NULL,added_at TEXT NOT NULL,removed_by TEXT NOT NULL DEFAULT '',removed_at TEXT NOT NULL DEFAULT '')''')
 c.execute("CREATE INDEX IF NOT EXISTS idx_finance_services ON finance_services(kind,source_id) WHERE removed_at=''")

FINANCE_EXTRA_DATE="COALESCE(NULLIF(TRIM(e.completion_date),''),e.scheduled_date)"
FINANCE_EXECUTED=f"""(SELECT 'program' AS kind,p.id,TRIM(p.execution_order) AS execution_order,p.team_code,p.scheduled_date AS day,'' AS description,'' AS amount FROM program_services p WHERE TRIM(p.status)='Executado'
 UNION ALL SELECT 'extra',e.id,TRIM(e.execution_order),e.team_code,{FINANCE_EXTRA_DATE},e.anomaly_description,e.defect_qty FROM extra_demands e WHERE TRIM(e.status)='Executado') r"""
FINANCE_SHEET_DAYS=45
def br_day(day): return '/'.join(reversed((day or '').split('-'))) or 'sem data'

def finance_sheet_lines():
 """Linhas da aba RECOLHA, com o previsto e o fechado que o Financeiro lança. Ler antes de abrir o banco."""
 rows=measurement_values('previsto')[0]
 names=[service_price_key(value) for value in (rows[0] if rows else [])]
 if [names[index] for index in (1,5,9,11) if index<len(names)]!=['DATA DE EXECUCAO','EQUIPE','VALOR PREVISTO','VALOR FECHADO']:
  raise ValueError('Estrutura da aba RECOLHA mudou.')
 lines=[]
 for number,row in enumerate(rows[1:],2):
  row=[*row,*['']*16][:16]; day=measurement_day(row[1]) if row[1] else ''
  teams=[code.strip().upper() for code in str(row[5]).split(',') if code.strip()]
  if not teams or not measurement_day_ok(day): continue
  planned,done=(None if value is None else service_price_cents(value) for value in (measurement_decimal(row[9]),measurement_decimal(row[11])))
  lines.append({'line':number,'type':str(row[0]).strip(),'date':day,'order':str(row[2]).strip(),'orders':re.findall(r'\d{6,}',str(row[2])),'occurrence':str(row[4]).strip(),
   'teams':teams,'team':', '.join(teams),'service':str(row[6]).strip() or str(row[14]).strip(),'cents':planned,'closed_cents':done})
 return lines

def finance_match(c,lines):
 """Liga cada linha da planilha à execução mais próxima da mesma ordem, com até 45 dias de diferença."""
 executed={}
 for row in c.execute(f'SELECT * FROM {FINANCE_EXECUTED} WHERE execution_order IN (SELECT value FROM json_each(?))',(json.dumps(sorted({order for line in lines for order in line['orders']})),)):
  executed.setdefault(row['execution_order'],[]).append(row)
 owned={}
 for line in lines:
  options=[]
  for row in (row for order in line['orders'] for row in executed.get(order,[])):
   if not plausible_schedule_date(row['day']): continue
   gap=abs((datetime.date.fromisoformat(row['day'])-datetime.date.fromisoformat(line['date'])).days)
   if gap<=FINANCE_SHEET_DAYS: options.append((gap,row['kind']=='extra',row['id'],row['kind']))
  line['owner']=(min(options)[3],min(options)[2]) if options else None
  if options: owned.setdefault(line['owner'],[]).append(line)
 return owned

def finance_sheet_closed(found):
 priced=[line for line in found if line['cents'] is not None]
 return bool(priced) and all(line['closed_cents'] is not None for line in priced)

def finance_open(c,lines,start='',end='',keys=None,owned=None):
 """Ordens executadas sem fechamento. O valor é o previsto da planilha; sem ele, a ordem espera o lançamento."""
 if owned is None: owned=finance_match(c,lines)
 # Quem já foi lançado entra no dia da planilha; quem não foi, no dia da execução.
 dated={key:max(line['date'] for line in found) for key,found in owned.items()}
 rows=[row for row in c.execute(f"SELECT * FROM {FINANCE_EXECUTED} WHERE NOT EXISTS(SELECT 1 FROM finance_closings f WHERE f.kind=r.kind AND f.source_id=r.id AND f.reopened_at='')")
  if ((row['kind'],row['id']) in keys if keys is not None else start<=dated.get((row['kind'],row['id']),row['day'] or '')<=end)]
 prices=service_prices(c); sources=latest_service_payloads(c,(row['execution_order'] for row in rows if row['kind']=='program'))
 added={}
 for item in c.execute("SELECT id,kind,source_id,service,quantity,unit_cents,total_cents FROM finance_services WHERE removed_at='' ORDER BY id"):
  added.setdefault((item['kind'],item['source_id']),[]).append({'id':item['id'],'service':item['service'],'quantity':item['quantity'],'unit_cents':item['unit_cents'],'cents':item['total_cents']})
 by_order={}
 for line in lines:
  for order in line['orders']: by_order.setdefault(order,[]).append(line)
 result=[]
 for row in sorted(rows,key=lambda row:(dated.get((row['kind'],row['id']),row['day'] or ''),row['team_code'] or '',row['kind'],row['id'])):
  key=(row['kind'],row['id']); found=owned.get(key,[]); services=added.get(key,[])
  if finance_sheet_closed(found): continue
  priced=[line for line in found if line['cents'] is not None]
  source=sources.get(row['execution_order'],{}) if row['kind']=='program' else {}
  service=str(row['description'] or source.get('DESCRIÇÃO DA AÇÃO P/ DEF') or '').strip()
  amount=str(row['amount'] or source.get('qtd_def') or '').strip()
  price=price_for(prices,service)
  catalog=price['program_cents']*(int(amount) if re.fullmatch(r'\d{1,6}',amount) and int(amount)>0 else 1) if price and price['program_cents'] is not None else None
  code=reason=''
  if not priced:
   others=[line for line in by_order.get(row['execution_order'],[]) if line not in found]
   if found: code,reason='blank',f"Está na linha {found[0]['line']} da planilha, mas sem valor previsto."
   elif others: code,reason='other',f"O previsto desta ordem foi lançado em {br_day(others[-1]['date'])} ({others[-1]['team']})."
   else: code,reason='missing','Ainda não foi lançada na planilha.'
  result.append({'key':f"{row['kind']}-{row['id']}",'kind':row['kind'],'id':row['id'],'order':row['execution_order'] or 'Sem ordem','team':found[0]['team'] if found else row['team_code'] or '','date':dated.get(key,row['day'] or ''),
   'service':service,'charged':' + '.join(dict.fromkeys(line['service'] for line in priced if line['service'])),'lines':[line['line'] for line in found],
   'catalog_cents':None if code=='other' else catalog,'cents':sum(line['cents'] for line in priced)+sum(item['cents'] for item in services) if priced else None,'code':code,'reasons':[reason] if reason else [],'added':services})
 return result

def finance_sheet_only(c,lines):
 """Linhas da planilha sem execução correspondente no sistema, com a situação de cada ordem."""
 latest={row['o']:row for row in c.execute("SELECT TRIM(execution_order) AS o,status,scheduled_date,team_code FROM program_services WHERE TRIM(execution_order) IN (SELECT value FROM json_each(?)) ORDER BY scheduled_date,id",
  (json.dumps(sorted({order for line in lines for order in line['orders']})),))}
 result=[]
 for line in sorted(lines,key=lambda line:(line['date'],line['line'])):
  row=next((latest[order] for order in line['orders'] if order in latest),None)
  if row: code,text='notdone',f"No sistema: {row['status'] or 'Sem retorno'}, {br_day(row['scheduled_date'])} ({row['team_code'] or 'sem equipe'})"
  elif line['orders']: code,text='notfound','Ordem que não foi programada no sistema.'
  else: code,text='noorder','Lançamento sem número de ordem.'
  result.append({**{key:line[key] for key in ('line','type','date','order','occurrence','team','service','cents','closed_cents')},'code':code,'status':text})
 return result

def finance_closing(c,lines,start,end,goals=None):
 ensure_finance(c)
 owned=finance_match(c,lines); items=finance_open(c,lines,start,end,owned=owned)
 closed=[{'id':row['id'],'kind':row['kind'],'order':row['execution_order'],'team':row['team_code'],'date':row['service_date'],'service':row['service'],
  'cents':row['total_cents'],'charged':bool(row['charged']),'note':row['note'],'closed_by':row['closed_by'],'closed_at':row['closed_at'],'changed':row['current']!='Executado','added':json.loads(row['services']),'sheet':False}
  for row in c.execute('''SELECT f.*,TRIM(COALESCE(CASE f.kind WHEN 'program' THEN (SELECT status FROM program_services WHERE id=f.source_id) ELSE (SELECT status FROM extra_demands WHERE id=f.source_id) END,'')) AS current
   FROM finance_closings f WHERE f.reopened_at='' AND f.service_date BETWEEN ? AND ? ORDER BY f.closed_at DESC,f.id DESC''',(start,end))]
 here={(row['kind'],row['source_id']) for row in c.execute("SELECT kind,source_id FROM finance_closings WHERE reopened_at=''")}
 inside=[line for line in lines if start<=line['date']<=end]; only=[]; entries={}
 def add(teams,day,stage,cents):
  # Lançamento de várias equipes é dividido por igual, como faz a planilha.
  for index,team in enumerate(teams):
   key=(day,team,stage); entries[key]=entries.get(key,0)+cents//len(teams)+(index<cents%len(teams))
 for line in inside:
  done=line['owner'] in here or (finance_sheet_closed(owned[line['owner']]) if line['owner'] else line['closed_cents'] is not None)
  add(line['teams'],line['date'],'closed' if done else 'ready',line['cents'] or 0)
  if line['owner'] in here: continue
  if done: closed.append({'id':-line['line'],'kind':'sheet','order':line['order'] or 'Sem ordem','team':line['team'],'date':line['date'],'service':line['service'],'cents':line['closed_cents'] or 0,
   'charged':True,'note':'','closed_by':'Planilha','closed_at':'','changed':False,'added':[],'sheet':True})
  elif not line['owner']: only.append(line)
 seen=set()
 for item in items:
  # A mesma ordem executada duas vezes sem lançamento conta uma vez só na estimativa.
  if item['cents'] is None and item['catalog_cents'] and item['order'] not in seen: seen.add(item['order']); add([item['team']],item['date'],'review',item['catalog_cents'])
 return {'start':start,'end':end,'open':items,'closed':closed,'sheet':finance_sheet_only(c,only),'entries':[{'date':day,'team':team,'stage':stage,'cents':cents} for (day,team,stage),cents in entries.items() if cents],
  'goals':goals or {},'last_date':max((line['date'] for line in lines),default=''),'read_at':measurement_read_at('previsto'),'saved_at':_sheet_saved.get('previsto','')}

def finance_goals(start,end):
 """Meta de cada equipe na planilha: a do período, proporcional até hoje, e a de um dia."""
 last=min(end,datetime.date.today())
 if last<start: return {}
 return {row['team']:{'period':row['period_goal_cents'],'day':round(row['monthly_goal_cents']/monthrange(start.year,start.month)[1])} for row in measurement_production((start,last))['teams'] if row['monthly_goal_cents']}

def finance_quantity(value,by_meter):
 text=str(value)
 if not re.fullmatch(r'\d{1,6}(\.\d{1,3})?' if by_meter else r'\d{1,6}',text) or Decimal(text)<=0: raise InvalidRequest('Informe uma quantidade maior que zero.')
 return text
def finance_total(unit,quantity): return int((Decimal(unit)*Decimal(quantity)).quantize(Decimal(1),rounding=ROUND_HALF_UP))

def finance_add_service(c,p,actor,lines):
 kind,source_id=p.get('kind'),p.get('id')
 if kind not in ('program','extra') or type(source_id) is not int: raise InvalidRequest('Ordem inválida.')
 if not finance_open(c,lines,keys={(kind,source_id)}):
  raise FinanceConflict('Esta ordem já foi fechada ou não está mais como Executado.')
 price=c.execute('SELECT description,amount,unit FROM service_price_catalog WHERE description_key=?',(str(p.get('service_id') or ''),)).fetchone()
 if not price: raise InvalidRequest('Selecione um serviço do catálogo.')
 quantity=finance_quantity(p.get('quantity'),'METRO' in price['unit'].upper())
 unit=service_price_cents(price['amount']); total=finance_total(unit,quantity)
 if total!=p.get('cents'): raise FinanceConflict('O preço deste serviço mudou. Selecione de novo.')
 c.execute('INSERT INTO finance_services(kind,source_id,service,quantity,unit_cents,total_cents,added_by,added_at) VALUES(?,?,?,?,?,?,?,?)',
  (kind,source_id,price['description'],quantity,unit,total,actor,datetime.datetime.now().isoformat(timespec='seconds')))

def finance_remove_service(c,service_id,actor):
 if type(service_id) is not int: raise InvalidRequest('Serviço inválido.')
 changed=c.execute('''UPDATE finance_services SET removed_by=?,removed_at=? WHERE id=? AND removed_at='' AND NOT EXISTS(
  SELECT 1 FROM finance_closings f WHERE f.kind=finance_services.kind AND f.source_id=finance_services.source_id AND f.reopened_at='')''',
  (actor,datetime.datetime.now().isoformat(timespec='seconds'),service_id)).rowcount
 if not changed: raise FinanceConflict('Este serviço já foi removido ou a ordem já está fechada.')

def finance_close(c,items,actor,lines):
 """Grava os fechamentos; o valor é sempre recalculado aqui e precisa bater com o que a pessoa viu."""
 if not isinstance(items,list) or not 1<=len(items)<=3000: raise InvalidRequest('Selecione as ordens do fechamento.')
 wanted={}
 for item in items:
  if not isinstance(item,dict) or item.get('kind') not in ('program','extra') or type(item.get('id')) is not int or type(item.get('cents')) is not int: raise InvalidRequest('Fechamento inválido.')
  wanted[(item['kind'],item['id'])]=item
 if len(wanted)!=len(items): raise InvalidRequest('A mesma ordem foi enviada duas vezes.')
 found={(row['kind'],row['id']):row for row in finance_open(c,lines,keys=set(wanted))}
 now=datetime.datetime.now().isoformat(timespec='seconds')
 for key,item in wanted.items():
  row=found.get(key)
  if not row: raise FinanceConflict('Uma das ordens já foi fechada ou não está mais como Executado. A lista foi atualizada.')
  note=str(item.get('note') or '').strip()[:300]; charged=True
  services=row['added']; extra=sum(service['cents'] for service in services)
  if item.get('skip') is True:
   if not note: raise InvalidRequest('Informe por que a ordem não será cobrada.')
   charged=False; cents=0; services=[]; extra=0
  elif item.get('manual') is True:
   cents=item['cents']-extra
   if not 0<cents<=10_000_000_00: raise InvalidRequest('Informe um valor maior que zero.')
  else:
   if row['cents'] is None: raise FinanceConflict(f"A ordem {row['order']} ainda não tem previsto na planilha.")
   cents=row['cents']-extra
  cents+=extra
  if cents!=item['cents']: raise FinanceConflict(f"O valor da ordem {row['order']} mudou. Confira de novo antes de fechar.")
  c.execute('INSERT INTO finance_closings(kind,source_id,execution_order,team_code,service_date,service,quantity,unit_cents,total_cents,charged,note,closed_by,closed_at,services) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
   (*key,row['order'],row['team'],row['date'],row['charged'] or row['service'],'',None,cents,charged,note,actor,now,json.dumps(services,ensure_ascii=False)))
 return len(wanted)

class FinanceConflict(Exception): pass

SHUTDOWN_TEXT=re.compile(r'\bdeslig(?:amentos?|ar|ad[oa]s?)\b',re.I)
def mentions_shutdown(*values): return any(SHUTDOWN_TEXT.search(str(value or '')) for value in values)
def team_list(text): return [code.strip() for code in (text or '').split(',') if code.strip()]

def shutdown_groups(c,start,end,planned=False):
 """Desligamentos do período com todas as equipes envolvidas. São o mesmo desligamento, no mesmo dia,
 os serviços da mesma ordem ou da mesma SI. planned: ignora textos do retorno, escritos depois do serviço."""
 rows=c.execute("SELECT * FROM program_services WHERE scheduled_date BETWEEN ? AND ? AND TRIM(team_code)<>'' ORDER BY scheduled_date,id",(start,end)).fetchall()
 sources=latest_service_payloads(c,(row['execution_order'] for row in rows))
 entries=[]; plain=[]
 for row in rows:
  source=sources.get(row['execution_order']) or {}
  texts=[row['authorization'],source.get('OBSERVAÇÕES'),source.get('DESCRIÇÃO DA AÇÃO P/ DEF'),source.get('TEXTO ADICIONAL DEFEITO')]
  if not planned: texts+=[row['observation'],row['reason']]
  entry=(row['scheduled_date'],row['execution_order'].strip(),row['authorization'],[row['team_code'].strip(),*(team_list(row['support_teams']) if row['shutdown_mode']=='with_shutdown' else [])],source.get('DESCRIÇÃO DA AÇÃO P/ DEF') or '')
  if row['shutdown_mode']=='with_shutdown' or not row['shutdown_mode'] and mentions_shutdown(*texts): entries.append(entry)
  elif not row['shutdown_mode']: plain.append(entry)
 for row in c.execute("""SELECT *,COALESCE(NULLIF(scheduled_date,''),completion_date) AS day FROM extra_demands
  WHERE COALESCE(NULLIF(scheduled_date,''),completion_date) BETWEEN ? AND ? AND TRIM(team_code)<>'' ORDER BY id""",(start,end)):
  if mentions_shutdown(row['si'],row['anomaly_description'],'' if planned else row['reason_observation']):
   entries.append((row['day'],row['execution_order'].strip(),row['si'],[row['team_code'].strip()],row['anomaly_description']))
 groups=[]; index={}
 for day,order,si,teams,description in entries:
  si=' '.join(str(si or '').split()); keys=[]
  if order: keys.append((day,'ordem',order))
  if re.search(r'\d',si): keys.append((day,'si',si.upper()))
  same=list({id(index[key]):index[key] for key in keys if key in index}.values())
  if same: group=same[0]
  else: group={'date':day,'orders':[],'teams':[],'si':'','description':description}; groups.append(group)
  for other in same[1:]:
   group['orders']+=other['orders']; group['teams']+=other['teams']; groups[:]=[item for item in groups if item is not other]
   for key,value in list(index.items()):
    if value is other: index[key]=group
  if order: group['orders'].append(order)
  group['teams']+=teams; group['si']=group['si'] or si
  for key in keys: index[key]=group
 for day,order,_,teams,_ in plain:
  if (day,'ordem',order) in index: index[(day,'ordem',order)]['teams']+=teams
 position={team:number for number,team in enumerate(PRIMARY_TEAMS)}
 for group in groups:
  group['orders']=list(dict.fromkeys(group['orders']))
  group['teams']=sorted(set(group['teams']),key=lambda team:(position.get(team,999),team))
 return groups

def shutdowns_today(c,user):
 """Aviso do dia: só para programador e supervisor, e só quando uma das equipes da conta participa."""
 today=datetime.date.today().isoformat(); mine=set(user.get('team_codes') or [])
 items=[group for group in shutdown_groups(c,today,today,True) if mine.intersection(group['teams'])] if user.get('profile') in ('planner','supervisor') else []
 return {'date':today,'items':items}

def extra_day_counts(c,start,end):
 """Demandas extras por (equipe, dia): [total, com retorno], na data do calendário.
 A ordem que também está no Cadastro, na mesma equipe e dia, já foi contada lá."""
 counts={}
 for row in c.execute("""SELECT TRIM(team_code) AS team,COALESCE(NULLIF(scheduled_date,''),completion_date) AS day,status FROM extra_demands e
  WHERE COALESCE(NULLIF(scheduled_date,''),completion_date) BETWEEN ? AND ? AND TRIM(team_code)<>'' AND NOT EXISTS(
   SELECT 1 FROM program_services p WHERE p.execution_order=TRIM(e.execution_order) AND p.team_code=TRIM(e.team_code) AND p.scheduled_date=COALESCE(NULLIF(e.scheduled_date,''),e.completion_date))""",(start,end)):
  entry=counts.setdefault((row['team'],row['day']),[0,0]); entry[0]+=1; entry[1]+=row['status']!='Pendente'
 return counts

def planner_schedule(c,user):
 """Programação por equipe do programador: hoje e os quatro dias úteis seguintes."""
 today=datetime.date.today(); days=[today]
 while len(days)<5:
  following=days[-1]+datetime.timedelta(days=1)
  while following.weekday()>4: following+=datetime.timedelta(days=1)
  days.append(following)
 days=[day.isoformat() for day in days]
 codes=json.dumps(user['team_codes'])
 counts={(row['team_code'],row['scheduled_date']):row['total'] for row in c.execute('''SELECT team_code,scheduled_date,COUNT(*) AS total FROM program_services
  WHERE scheduled_date BETWEEN ? AND ? AND team_code IN (SELECT value FROM json_each(?)) GROUP BY team_code,scheduled_date''',(days[0],days[-1],codes))}
 off={}
 for row in c.execute('''SELECT team_code,type,start_date,end_date FROM unavailabilities
  WHERE start_date<=? AND end_date>=? AND team_code IN (SELECT value FROM json_each(?))''',(days[-1],days[0],codes)):
  for day in days:
   if row['start_date']<=day<=row['end_date']: off[(row['team_code'],day)]=row['type']
 order={team:index for index,team in enumerate(PRIMARY_TEAMS)}
 teams=sorted(user['team_codes'],key=lambda team:(order.get(team,999),team))
 unscheduled=c.execute('SELECT COUNT(*) FROM program_services p WHERE '+PENDING_FILTERS['unassigned']+' AND p.team_code IN (SELECT value FROM json_each(?))',(codes,)).fetchone()[0]
 extras=extra_day_counts(c,days[0],days[-1])
 outages={(team,group['date']) for group in shutdown_groups(c,days[0],days[-1],True) for team in group['teams']}
 return {'today':days[0],'days':days,'unscheduled':unscheduled,
  'schedule':[{'team':team,'days':[{'total':counts.get((team,day),0)+extras.get((team,day),(0,))[0],'off':off.get((team,day),''),**({'extra':extras[(team,day)][0]} if (team,day) in extras else {}),**({'shutdown':True} if (team,day) in outages else {})} for day in days]} for team in teams]}

def scheduled_values(c,start,end,codes):
 """Valor programado por (equipe, dia): [centavos, serviços sem valor]. Mesma regra do Calendário:
 preço do catálogo; por metro ou sem preço fica fora da soma e é contado à parte."""
 rows=c.execute("""SELECT team_code,scheduled_date,TRIM(execution_order) AS execution_order FROM program_services
  WHERE scheduled_date BETWEEN ? AND ? AND team_code IN (SELECT value FROM json_each(?))""",(start,end,json.dumps(codes))).fetchall()
 prices=service_prices(c); sources=latest_service_payloads(c,(row['execution_order'] for row in rows)); values={}
 for row in rows:
  value=values.setdefault((row['team_code'],row['scheduled_date']),[0,0])
  cents=(price_for(prices,(sources.get(row['execution_order']) or {}).get('DESCRIÇÃO DA AÇÃO P/ DEF')) or {}).get('program_cents')
  if cents is None: value[1]+=1
  else: value[0]+=cents
 return values

def team_overview(c,user):
 """Hoje, próximo dia útil e semana de cada equipe da conta, e o que ainda pede decisão."""
 scoped=user.get('profile') in ('planner','supervisor'); order={team:index for index,team in enumerate(PRIMARY_TEAMS)}
 codes=sorted(user['team_codes'],key=lambda team:(order.get(team,999),team)) if scoped else list(PRIMARY_TEAMS)
 today=datetime.date.today(); following=today+datetime.timedelta(days=1)
 while following.weekday()>4: following+=datetime.timedelta(days=1)
 monday=today-datetime.timedelta(days=today.weekday()); sunday=monday+datetime.timedelta(days=6)
 day,next_day,first,last=(value.isoformat() for value in (today,following,monday,max(sunday,following)))
 counts={}
 for row in c.execute("""SELECT team_code,scheduled_date,COUNT(*) AS total,SUM(TRIM(COALESCE(status,''))<>'') AS returned FROM program_services
  WHERE scheduled_date BETWEEN ? AND ? AND TRIM(team_code)<>'' GROUP BY team_code,scheduled_date""",(first,last)): counts[(row['team_code'],row['scheduled_date'])]=[row['total'],row['returned']]
 for key,(total,returned) in extra_day_counts(c,first,last).items():
  entry=counts.setdefault(key,[0,0]); entry[0]+=total; entry[1]+=returned
 off={}; away=set()
 for row in c.execute('SELECT team_code,type,description,start_date,end_date FROM unavailabilities WHERE start_date<=? AND end_date>=?',(next_day,day)):
  for value in (day,next_day):
   if row['start_date']<=value<=row['end_date']: off[(row['team_code'],value)]=row['type']
  # Só a ausência o dia inteiro, e sem serviço no dia, tira a meta da equipe.
  if not counts.get((row['team_code'],day),[0])[0] and row['type']!='Sobreaviso' and row['description']!='Meio Turno' and row['start_date']<=day<=row['end_date']: away.add(row['team_code'])
 groups=shutdown_groups(c,day,(today+datetime.timedelta(days=7)).isoformat(),True); outage={(team,group['date']) for group in groups for team in group['teams']}
 rows=[]
 for team in codes:
  week=[value for (code,date),value in counts.items() if code==team and first<=date<=sunday.isoformat()]
  rows.append({'team':team,'today':counts.get((team,day),[0,0])[0],'returned':counts.get((team,day),[0,0])[1],'next':counts.get((team,next_day),[0,0])[0],
   'week':sum(value[0] for value in week),'week_returned':sum(value[1] for value in week),'off':off.get((team,day),''),'next_off':off.get((team,next_day),''),
   'shutdown':(team,day) in outage,'next_shutdown':(team,next_day) in outage})
 goals={}; value=None
 # O programador vê valor e meta aqui, só das equipes dele; as telas de valores continuam fechadas para ele.
 if not user.get('profile') or user.get('can_view_values') or user['profile']=='planner':
  amounts=scheduled_values(c,day,next_day,codes)
  value=[{'cents':sum(item[0] for (_,date),item in amounts.items() if date==wanted),'unpriced':sum(item[1] for (_,date),item in amounts.items() if date==wanted)} for wanted in (day,next_day)]
  goals={team:TEAM_DAILY_GOALS[team] for team in codes if team in TEAM_DAILY_GOALS and team not in away}
  for row in rows: row['goal_cents']=goals.get(row['team']); row['cents']=amounts.get((row['team'],day),[0])[0]
 group=planner_group(user); waiting,returned=planner_handoffs(c) if group else ({},{})
 return {'rows':rows,'next_date':next_day,**({'value':value} if value else {}),**({'goal':{'cents':sum(goals.values()),'teams':len(goals)}} if goals else {}),
  'received':len(waiting) if group=='OT' else 0,'given_back':len(returned) if group=='VP' else 0,
  'shutdowns_without_si':[{'date':group['date'],'teams':group['teams'],'orders':group['orders']} for group in groups if not re.search(r'\d',group['si']) and (not scoped or set(codes).intersection(group['teams']))],
  'extras_waiting':c.execute("""SELECT COUNT(*) FROM extra_demands WHERE status IN ('Pendente','Reprogramada')
   AND (TRIM(team_code)='' OR (COALESCE(scheduled_date,'')='' AND COALESCE(completion_date,'')=''))""").fetchone()[0]}

_base_orders={'key':None,'data':None}
_base_orders_lock=threading.Lock()
def base_orders(c):
 """Versão atual de cada ordem da base e a posição dela. Só relê quando a base ou os postes mudam: toda alteração deixa histórico. Não modificar o que volta daqui."""
 key=tuple(c.execute("""SELECT (SELECT COALESCE(MAX(id),0) FROM services),(SELECT COUNT(*) FROM services),(SELECT COALESCE(MAX(id),0) FROM service_edit_history),
  (SELECT COUNT(*) FROM service_base_exclusions),(SELECT COUNT(*) FROM pole_positions),(SELECT TOTAL(lat+lng) FROM pole_positions)""").fetchone())+(str(DB),)
 with _base_orders_lock:
  if _base_orders['key']!=key: _base_orders.update(key=key,data=read_base_orders(c))
  return _base_orders['data']

def read_base_orders(c):
 sources=[(row['order_key'],json.loads(row['source_payload'])) for row in c.execute("""SELECT latest.order_key,service.source_payload FROM
  (SELECT TRIM(execution_order) AS order_key,MAX(id) AS latest_id FROM services GROUP BY TRIM(execution_order)) AS latest JOIN services AS service ON service.id=latest.latest_id
  WHERE latest.order_key<>'' AND latest.order_key NOT IN (SELECT TRIM(execution_order) FROM service_base_exclusions)""")]
 pole=lambda source:str(source.get('GEO ANTIGO') or '').strip(); places={}; poles={}; borrowed=set()
 for order,source in sources:
  places[order]=coordinates(source)
  if places[order] and re.search(r'\d{5}',pole(source)): poles.setdefault(pole(source),[]).append(places[order])
 for order,source in sources:
  same=None if places[order] else poles.get(pole(source))
  if same and all(route_distance(same[0],other)<.3 for other in same): places[order]=same[0]; borrowed.add(order)
 found=kml_points(c,{order:source for order,source in sources if not places[order]}); places.update(found)
 return sources,places,borrowed,found

def unscheduled_orders(c,mapped=None):
 """Ordens da Base de Dados que ainda precisam de data, e a posição de cada ordem da base.
 Tipos: 0 nunca programada ou sem equipe/data, 1 para reprogramar, 2 não executada. Executadas e já programadas ficam fora.
 Sem GPS, vale a posição das outras ordens do mesmo poste (GEO ANTIGO), quando elas concordam entre si; depois, a do KML da rede.
 As ordens posicionadas pelo KML entram em mapped."""
 sources,places,borrowed,found=base_orders(c)
 programmed=[row[0] for row in c.execute('SELECT DISTINCT execution_order FROM program_services')]
 returns,latest=current_program_state_maps(c,programmed); rows=[]
 if mapped is not None: mapped.update(found)
 for order,source in sources:
  recovered=order in borrowed
  program=latest.get(order); result=returns.get(order) or {}; status=result.get('status')
  if status=='Executado' or normalize_return_status(str(source.get('Executado') or '').strip())=='Executado': continue
  if not program or not program['scheduled_date'] or not program['team_code']: kind=0
  elif status=='Reprogramar': kind=1
  elif status=='Não executado': kind=2
  else: continue
  rows.append({'order':order,'source':source,'kind':kind,'point':places[order],'recovered':recovered,'date':program['scheduled_date'] if program and kind else '','reason':str(result.get('reason') or '').strip()})
 return rows,places

def occurrence_keys(text):
 """'EMERGENCIAL 2026-11/ 40339' e '2026-11/040339' são a mesma ocorrência."""
 return {f'{year}-{int(month):02d}/{int(number)}' for year,month,number in re.findall(r'(20\d\d)\s*[-/]\s*(\d{1,2})\s*[-/]\s*0*(\d{3,})',str(text or ''))}

def same_place(points,limit):
 """O ponto do meio, se todos estiverem a até `limit` km do primeiro; senão, None."""
 if not points or any(route_distance(points[0],point)>limit for point in points): return None
 return sorted(points)[len(points)//2]

_equipment_points={'key':None,'points':{},'bounds':{}}
_equipment_points_lock=threading.Lock()
def equipment_points(c):
 """({número do equipamento: [(lat, lng)]}, {alimentador: limites}) da rede importada do KML."""
 with _equipment_points_lock:
  key=tuple(c.execute('SELECT COUNT(*),MAX(rowid),SUM(LENGTH(data)) FROM network_feeders').fetchone())
  if _equipment_points['key']!=key:
   points={}; bounds={}
   for row in c.execute('SELECT feeder,summary,data FROM network_feeders'):
    bounds[row['feeder']]=json.loads(row['summary']).get('bounds')
    for items in json.loads(row['data']).get('equipment',{}).values():
     for text,lat,lng in items:
      number=re.search(r'\d{5,}',str(text))
      if number: points.setdefault(number[0].lstrip('0'),[]).append((lat,lng))
   _equipment_points.update(key=key,points=points,bounds=bounds)
  return _equipment_points['points'],_equipment_points['bounds']

def extra_map(c,records):
 """Demandas extras com posição. place: sheet (acionamento na planilha), pole (poste ou ordem), near (só o equipamento), check (planilha e poste discordam)."""
 sheet={}
 for record in records:
  if record.get('gps'):
   for key in occurrence_keys(record['occurrence']): sheet.setdefault(key,[]).append(tuple(record['gps']))
 sources,places,_,_=base_orders(c); by_order={}; by_geo={}
 for order,source in sources:
  point=places[order]
  if not point: continue
  by_order[order]=tuple(point)
  for field in ('GEO NOVO','GEO ANTIGO'):
   geo=str(source.get(field) or '').strip().upper()
   if re.search(r'\d{4}',geo): by_geo.setdefault(geo,[]).append(tuple(point))
 poles={row['geo']:row for row in c.execute('SELECT geo,lat,lng,feeders FROM pole_positions')}
 equipment,bounds=equipment_points(c)
 def inside(point,feeder):
  box=bounds.get(feeder)
  return not box or (box[0][0]-.02<=point[0]<=box[1][0]+.02 and box[0][1]-.02<=point[1]<=box[1][1]+.02)
 items=[]
 for row in c.execute('SELECT * FROM extra_demands ORDER BY id DESC'):
  feeder=feeder_key(row['al']); geo=re.sub(r'^GEOS?\s*','',str(row['busbar'] or '').strip().upper())
  plain=re.fullmatch(r'0*(\d{5,})(?:\.\d+)?',geo); pole=poles.get(plain[1]) if plain else None
  spot=(float(pole['lat']),float(pole['lng'])) if pole else None
  if spot and feeder and feeder not in pole['feeders'].split(',') and not inside(spot,feeder): spot=None
  known=by_order.get(str(row['execution_order'] or '').strip()) or spot or same_place(by_geo.get(geo) or [],1)
  listed=next((point for key in sorted(occurrence_keys(row['occurrence'])|occurrence_keys(row['si'])) if (point:=same_place(sheet.get(key) or [],1))),None)
  if listed: point,place=listed,'check' if known and route_distance(listed,known)>2 else 'sheet'
  elif known: point,place=known,'pole'
  else:
   number=re.search(r'\d{5,}',str(row['component_no'] or '')); point=same_place(equipment.get(number[0].lstrip('0')) or [],.3) if number else None
   if point and feeder and not inside(point,feeder): point=None
   place='near' if point else ''
  items.append({**{key:str(row[key] or '').strip() for key in ('occurrence','team_code','al','component_no','busbar','anomaly_description','defect_qty','si','locality','status')},
   'id':row['id'],'date':row['scheduled_date'] or row['completion_date'] or '','lat':round(point[0],6) if point else None,'lng':round(point[1],6) if point else None,'place':place})
 return {'items':items,'saved_at':_sheet_saved.get('emergency',''),'sheet':bool(sheet)}

def unscheduled_map(c,user):
 """As ordens sem data para o mapa por área (CONJUNTO)."""
 mapped=set(); rows,_=unscheduled_orders(c,mapped)
 show_values=not user.get('profile') or user.get('can_view_values'); prices=service_prices(c) if show_values else {}
 names={'area':{},'type':{},'service':{}}; points=[]; cents_of={}; types=order_types(c); waiting,_=planner_handoffs(c); sides=shared_sides(c,types); owners=['VP','OT','']
 index=lambda kind,value: names[kind].setdefault(value,len(names[kind]))
 for row in rows:
  order,source,kind=row['order'],row['source'],row['kind']; lat,lng=row['point'] or (None,None)
  service=str(source.get('DESCRIÇÃO DA AÇÃO P/ DEF') or '').strip()
  if show_values and service not in cents_of: cents_of[service]=(price_for(prices,service) or {}).get('program_cents')
  points.append([order,index('area',' '.join(str(source.get('CONJUNTO') or '').split()).upper() or 'SEM ÁREA'),index('type',str(source.get('EQUIPE PEP') or '').strip().upper().strip('-') or 'Sem tipo'),kind,
   round(lat,6) if row['point'] else None,round(lng,6) if row['point'] else None,str(source.get('AL') or '').strip(),index('service',service),
   row['date'],cents_of.get(service),owners.index(order_group(types,waiting,order,sides)),pole_label(source,order in mapped)])
 return {'areas':list(names['area']),'types':list(names['type']),'services':list(names['service']),'values':bool(show_values),'planners':planner_names(c),'group':planner_group(user),'points':points}

def supervisor_schedule(c,user):
 """A mesma tabela, com o programador responsável por cada equipe."""
 result=planner_schedule(c,user); owners={}
 for row in c.execute("SELECT display_name,profile_teams FROM app_users WHERE profile='planner' AND status='active' ORDER BY display_name"):
  for team in json.loads(row['profile_teams']): owners.setdefault(team,[]).append(row['display_name'])
 for entry in result['schedule']: entry['planner']=' e '.join(owners.get(entry['team'],[]))
 if user['can_view_values']:
  days=result['days']; values=scheduled_values(c,days[0],days[-1],user['team_codes'])
  for entry in result['schedule']:
   for day,cell in zip(days,entry['days']): cell['cents'],cell['unpriced']=values.get((entry['team'],day),(0,0))
 result['schedule'].sort(key=lambda entry:(not entry['planner'],entry['planner']))
 return result

# Previsão do INMET para Osório, buscada pelo servidor e guardada em memória; a tela nunca espera por ela.
WEATHER_CITY=('4313508','Osório')
_weather={}

def fetch_weather():
 from urllib.request import Request, urlopen
 with urlopen(Request('https://apiprevmet3.inmet.gov.br/previsao/'+WEATHER_CITY[0],headers={'User-Agent':'weather-client/1.0'}),timeout=20) as response:
  days=json.loads(response.read(4*1024*1024))[WEATHER_CITY[0]]
 result={}
 for day,data in days.items():
  periods={name:data[name] for name in ('manha','tarde','noite') if isinstance(data.get(name),dict)} or {'dia':data}
  first=next(iter(periods.values()))
  result[datetime.datetime.strptime(day,'%d/%m/%Y').date().isoformat()]={'min':int(first['temp_min']),'max':int(first['temp_max']),'periods':{name:str(value['resumo'])[:120] for name,value in periods.items()}}
 _weather.update(days=result)

def weather_kind(text):
 text=service_price_key(text)
 for kind,words in (('storm',('TROVOADA','TEMPESTADE','GRANIZO')),('rain',('CHUVA','CHUVISCO','PANCADA','GAROA')),('cloud',('NUBLADO','ENCOBERTO','MUITAS NUVENS','NEVOEIRO','NEVOA')),('part',('NUVENS',))):
  if any(word in text for word in words): return kind
 return 'sun'

def weather_day(day,hour=0):
 """O pior tempo do que ainda resta do dia, e em que parte dele."""
 data=_weather.get('days',{}).get(day)
 if not data: return None
 left={name:text for name,text in data['periods'].items() if hour<{'manha':12,'tarde':18}.get(name,24)}
 kinds={name:weather_kind(text) for name,text in left.items()}; rank=['sun','part','cloud','rain','storm']; worst=max(kinds.values(),key=rank.index)
 where=[name for name,kind in kinds.items() if kind==worst]
 return {'min':data['min'],'max':data['max'],'kind':worst,'when':where if worst in ('rain','storm') and len(where)<len(kinds) else [],'periods':left}

def weather_summary():
 now=datetime.datetime.now(); today=weather_day(now.date().isoformat(),now.hour)
 return {'city':WEATHER_CITY[1],'today':today,'tomorrow':weather_day((now.date()+datetime.timedelta(days=1)).isoformat())} if today else None

def weather_loop():
 while True:
  try: fetch_weather(); wait=3600
  except Exception as error: LOGGER.warning('Previsão do tempo indisponível: %s',type(error).__name__); wait=600
  time.sleep(wait)

def my_day(c,user):
 """Tela inicial: o que precisa de ação hoje, dentro das equipes da conta."""
 if user.get('profile')=='planner': return {**planner_schedule(c,user),**team_overview(c,user),'efficiency':efficiency_month(c,user)}
 scoped=user.get('profile')=='supervisor'
 allowed=lambda team: not scoped or team in user['team_codes']
 today=datetime.date.today()
 following=today+datetime.timedelta(days=1)
 while following.weekday()>4: following+=datetime.timedelta(days=1)
 day,next_day=today.isoformat(),following.isoformat()
 missing=[item for item in missing_returns(c)['items'] if item['valid_date'] and allowed(item['team_code'])]
 teams={}; next_teams={}
 for row in c.execute("SELECT team_code,scheduled_date,TRIM(COALESCE(status,''))<>'' AS returned FROM program_services WHERE scheduled_date IN (?,?) AND TRIM(team_code)<>''",(day,next_day)):
  if not allowed(row['team_code']): continue
  if row['scheduled_date']==day:
   entry=teams.setdefault(row['team_code'],[0,0]); entry[0]+=1; entry[1]+=row['returned']
  else: next_teams[row['team_code']]=next_teams.get(row['team_code'],0)+1
 extra_today=0
 for (team,value),(total,returned) in extra_day_counts(c,day,next_day).items():
  if not allowed(team): continue
  if value==day: entry=teams.setdefault(team,[0,0]); entry[0]+=total; entry[1]+=returned; extra_today+=total
  elif value==next_day: next_teams[team]=next_teams.get(team,0)+total
 off={}
 for row in c.execute('SELECT team_code,type,start_date,end_date FROM unavailabilities WHERE start_date<=? AND end_date>=?',(next_day,day)):
  if not allowed(row['team_code']): continue
  for value in (day,next_day):
   if row['start_date']<=value<=row['end_date']: off.setdefault(value,{})[row['team_code']]=row['type']
 unscheduled=[row['team_code'] for row in c.execute('SELECT p.team_code FROM program_services p WHERE '+PENDING_FILTERS['unassigned'])]
 order={team:index for index,team in enumerate(PRIMARY_TEAMS)}
 next_shutdown={team for group in shutdown_groups(c,next_day,next_day,True) for team in group['teams']}
 sources=latest_service_payloads(c,(item['execution_order'] for item in missing[:7]))
 for item in missing[:7]: item['description']=(sources.get(item['execution_order']) or {}).get('DESCRIÇÃO DA AÇÃO P/ DEF') or ''
 overview=team_overview(c,user)
 return {**overview,**({'efficiency':efficiency_month(c,user)} if user.get('profile')!='finance' else {}),**({ 'review_count':c.execute("""SELECT COUNT(*) FROM program_services p WHERE p.scheduled_date BETWEEN ? AND ?
    AND TRIM(p.status)='' AND TRIM(p.team_code)<>'' AND EXISTS(SELECT 1 FROM program_services done WHERE done.execution_order=p.execution_order AND done.status='Executado')""",(day,(today+datetime.timedelta(days=6)).isoformat())).fetchone()[0],
    'login_ready':login_ready(),'backup_warning':backup_health()['warning'],'sheet_check':sheet_check_summary(c) if sheet_check_active() else None} if user.get('role')=='admin' else {}),'missing_since':min((item['scheduled_date'] for item in missing),default=''),
  'plan':supervisor_schedule(c,user) if scoped else None,'today':day,'missing_total':len(missing),'missing':missing[:7],
  'teams':[{'team':team,'total':values[0],'returned':values[1]} for team,values in sorted(teams.items(),key=lambda pair:(order.get(pair[0],999),pair[0]))],
  'extra_today':extra_today,'next_date':next_day,'next_total':sum(next_teams.values()),
  'next_empty':[team for team in PRIMARY_TEAMS if allowed(team) and team not in next_teams and team not in next_shutdown and team not in off.get(next_day,{})],
  'unscheduled':sum(allowed(team) for team in unscheduled),
  'unavailable':[{'team':team,'type':kind} for team,kind in sorted(off.get(day,{}).items())],
  'tickets':c.execute("SELECT COUNT(*) FROM user_feedback WHERE status<>'resolved'").fetchone()[0] if user.get('role')=='admin' else None}

def daily_returns_notice(c):
 """Uma vez por dia, a partir das 7h, o bot avisa no chat quantos retornos faltam."""
 now=datetime.datetime.now()
 if now.hour<7: return
 today=now.date().isoformat()
 if app_setting(c,'admin_chat_returns_day')==today: return
 # A própria gravação decide quem publica quando dois administradores abrem o chat juntos.
 if not c.execute("INSERT INTO app_settings(key,value) VALUES('admin_chat_returns_day',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value WHERE value<>excluded.value",(today,)).rowcount: return
 items=[item for item in missing_returns(c)['items'] if item['valid_date']]
 if not items: return
 teams={}
 for item in items: teams[item['team_code'] or 'Sem equipe']=teams.get(item['team_code'] or 'Sem equipe',0)+1
 top=', '.join(f'{team}: {total}' for team,total in sorted(teams.items(),key=lambda pair:(-pair[1],pair[0]))[:5])
 chat_notice(c,f"Retornos faltando: {len(items)}. Equipes com mais: {top}."+' Confira na aba Retornos.')

def map_services(c,start,end,team,user=None):
 first=datetime.date.fromisoformat(start); last=datetime.date.fromisoformat(end)
 if not 0<=(last-first).days<=31: raise InvalidRequest('Selecione um período de até 31 dias.')
 sql="SELECT id,execution_order,team_code,scheduled_date,status FROM program_services WHERE scheduled_date BETWEEN ? AND ? AND TRIM(team_code)<>''"
 params=[start,end]
 if team: sql+=' AND team_code=?'; params.append(team)
 if user and user.get('profile') in ('planner','supervisor'):
  sql+=' AND team_code IN (SELECT value FROM json_each(?))'; params.append(json.dumps(user['team_codes']))
 rows=c.execute(sql+' ORDER BY scheduled_date,team_code,sequence_no',params).fetchall()
 sources=latest_service_payloads(c,(row['execution_order'] for row in rows))
 points=[]; lost=[]; kml=kml_points(c,{order:source for order,source in sources.items() if not coordinates(source)})
 for row in rows:
  source=sources.get(row['execution_order']) or {}
  mapped=row['execution_order'] in kml; lat,lng=kml.get(row['execution_order']) or coordinates(source) or (None,None)
  if lat is None: lost.append({'order':row['execution_order'],'team':row['team_code'],'date':row['scheduled_date'],'geo':pole_label(source),'al':source.get('AL') or '','description':source.get('DESCRIÇÃO DA AÇÃO P/ DEF') or ''}); continue
  points.append({'id':row['id'],'order':row['execution_order'],'team':row['team_code'],'date':row['scheduled_date'],'status':row['status'] or '',
   'description':source.get('DESCRIÇÃO DA AÇÃO P/ DEF') or '','al':source.get('AL') or '','geo':pole_label(source,mapped),'lat':lat,'lng':lng})
 return {'start':start,'end':end,'points':points,'total':len(rows),'missing':len(lost),'no_gps':lost}

_network_labels={'key':None,'spots':{}}
_network_labels_lock=threading.Lock()
def network_labels(c):
 """Pontos fixos dos nomes: 'label' no tronco do alimentador e 'exit' onde ele sai da subestação. Só recalcula se a rede for importada de novo."""
 with _network_labels_lock:
  key=tuple(c.execute('SELECT COUNT(*),MAX(rowid),SUM(LENGTH(data)) FROM network_feeders').fetchone())
  if _network_labels['key']==key: return _network_labels['spots']
  rows=[(row['feeder'],json.loads(row['data']),json.loads(row['summary'])) for row in c.execute('SELECT feeder,data,summary FROM network_feeders ORDER BY feeder')]
  stations={name[:-1]:summary['center'] for name,_,summary in rows if name.endswith('-')}
  yards={name[:-1]:data['equipment'] for name,data,_ in rows if name.endswith('-')}
  spots={}; used={}
  def farthest(points,taken):
   # O ponto mais longe dos nomes já colocados na mesma região, para um não cobrir o outro.
   return max(points,key=lambda point:min((route_distance(point,other) for other in taken),default=0))
  for name,data,_ in rows:
   if name.endswith('-'): continue
   lines,equipment=data['lines'],data['equipment']
   path=next(([tuple(point) for line in lines[phase] for point in line[1]] for phase in ('tri','bi','mono') if lines.get(phase)),[])
   if not path: continue
   region=name.split('-')[0]; labels=used.setdefault(region,[])
   middle=tuple(sorted(point[axis] for point in path)[len(path)//2] for axis in (0,1))
   near=sorted(set(path),key=lambda point:(route_distance(point,middle),point)); near=near[:max(1,len(near)//4)]
   spot={'label':farthest(near[::max(1,len(near)//150)],labels) if labels else near[0]}; labels.append(spot['label'])
   station=stations.get(region)
   if station:
    # Saída: o religador da subestação com o nome do alimentador; linha de ligação não tem, e vale o ponto dela mais perto.
    breaker=next(((lat,lng) for source in (equipment,yards[region]) for text,lat,lng in source.get('religador',[]) if text.strip()==name),None)
    spot['exit']=breaker or min((tuple(point) for phase in lines.values() for line in phase for point in line[1]),key=lambda point:route_distance(point,station))
   spots[name]=spot
  _network_labels.update(key=key,spots=spots)
  return spots

def network_map(c,feeders):
 """Rede dos KMLs: sem alimentador, a lista com o resumo de cada um; com alimentadores, o traçado e os equipamentos deles."""
 if not feeders:
  spots=network_labels(c)
  return {'feeders':[{'name':row['feeder'],**json.loads(row['summary']),**spots.get(row['feeder'],{})} for row in c.execute('SELECT feeder,summary FROM network_feeders ORDER BY feeder')]}
 if len(feeders)>20: raise InvalidRequest('Peça até 20 alimentadores por vez.')
 return {'network':{row['feeder']:json.loads(row['data']) for row in c.execute('SELECT feeder,data FROM network_feeders WHERE feeder IN (SELECT value FROM json_each(?))',(json.dumps(feeders),))}}

def nearby_pending(c,user,team,date,radius):
 """Ordens prontas e sem data a até radius km (linha reta) dos serviços que a equipe já tem no dia."""
 if not 0<radius<=10: raise InvalidRequest('Informe uma distância de até 10 km.')
 items=planning_suggestions(c,user,date,[team],every=True); found=[]
 stops=[map_km(spot) for spot in dict.fromkeys((point['lat'],point['lng']) for point in map_services(c,date,date,team,user)['points'])]
 for item in items:
  x,y=map_km((item['lat'],item['lng'])); km=min((math.hypot(x-a,y-b) for a,b in stops),default=None)
  if km is not None and km<=radius: found.append({**{key:item[key] for key in ('order','lat','lng','geo','al','priority','description','kind','reason','last_date')},'meters':round(km*1000)})
 found.sort(key=lambda item:(item['meters'],-PLANNING_WEIGHT.get(item['priority'],1),item['order']))
 return {'team':team,'date':date,'stops':len(stops),'total':len(found),'items':found[:300]}

def siprog_export_key(start,end):
 return f'siprog_last_export:{start}:{end}'

def siprog_changes(c,start,end):
 raw=app_setting(c,siprog_export_key(start,end))
 if not raw:
  return {'last_export':None,'changes':[]}
 snapshot=json.loads(raw)
 previous=snapshot.pop('programs')
 current={str(row['id']):siprog_schedule_fields(row) for row in c.execute(
  'SELECT id,execution_order,scheduled_date,team_code FROM program_services WHERE scheduled_date BETWEEN ? AND ?',
  (start,end))}
 changes=[]
 removed=list(previous.keys()-current.keys())
 retained_elsewhere={}
 for offset in range(0,len(removed),500):
  chunk=removed[offset:offset+500]
  slots=','.join('?' for _ in chunk)
  for row in c.execute(f'SELECT id,execution_order,scheduled_date,team_code FROM program_services WHERE id IN ({slots})',chunk):
   retained_elsewhere[str(row['id'])]=siprog_schedule_fields(row)
 for key in previous.keys()|current.keys():
  before=previous.get(key)
  after=current.get(key)
  if before==after:
   continue
  kind='Incluída' if before is None else 'Removida da semana' if after is None else 'Alterada'
  changes.append({'id':int(key),'kind':kind,'before':before,'after':after or retained_elsewhere.get(key)})
 changes.sort(key=lambda item:((item['after'] or item['before'])['order'],item['id']))
 return {'last_export':snapshot,'changes':changes}

def siprog_date(value):
 text=str(value or '').strip()
 for pattern in ('%Y-%m-%d','%d/%m/%Y','%d/%m/%y'):
  try:
   return (datetime.datetime.strptime(text,pattern).date()-datetime.date(1899,12,30)).days
  except ValueError:
   continue
 return None

def siprog_cells(program,source):
 authorization=program['authorization'].strip()
 explicit_shutdown=program['shutdown_mode']=='with_shutdown'
 shutdown_si=re.search(r'\bdesligamento(?:\s+programado)?\s+(?:SI\s*)?(\d+)\b',authorization,re.I)
 shutdown=explicit_shutdown or (not program['shutdown_mode'] and bool(shutdown_si))
 si=shutdown_si[1] if shutdown and shutdown_si else authorization if explicit_shutdown and authorization.isdigit() else ''
 return {
  'I':siprog_date(source.get('DATA INSPEÇÃO')),
  'J':order_text(source.get('ORDEM DE INSPEÇÃO')),
  'K':source.get('PRIO DEF'),
  'L':source.get('CLASSE DO ALVO'),
  'M':source.get('DESCRIÇÃO DA AÇÃO P/ DEF'),
  'P':program['team_code'],
  'S':siprog_date(program['scheduled_date']),
  'V':program['execution_order'],
  'AM':order_text(source.get('BARRAMENTO')),
  'AN':'DESLIGAMENTO PROGRAMADO' if shutdown else '',
  'AO':si,
  'AS':program['observation'] or source.get('OBSERVAÇÕES'),
 }

def siprog_preflight(c,records):
 occurrences={}
 for program,_ in records:
  order=program['execution_order']
  occurrences[order]=occurrences.get(order,0)+1
 conflicts={}
 review=[]
 for program,source in records:
  order=program['execution_order']
  team=program['team_code']
  date=program['scheduled_date']
  issues=[]
  cells=siprog_cells(program,source)
  shutdown=cells['AN'] or (not program['shutdown_mode'] and re.search(
   r'\bdesligamentos?\b',' '.join(str(value or '') for value in
    (program['authorization'],program['observation'],program['reason'],source.get('OBSERVAÇÕES'),source.get('DESCRIÇÃO DA AÇÃO P/ DEF'),source.get('TEXTO ADICIONAL DEFEITO'))),re.I))
  if shutdown and not cells['AO']:
   issues.append('Desligamento sem SI reconhecido no modelo')
  if not team.strip():
   issues.append('Sem equipe definida')
  else:
   key=(team,date)
   if key not in conflicts:
    conflict=scheduling_conflict(c,team,date,None)
    conflicts[key]=conflict['conflicts'] if conflict else []
   for conflict in conflicts[key]:
    issues.append(' · '.join(filter(None,(conflict['type'],conflict['description'],conflict['observation']))))
  if occurrences[order]>1:
   issues.append('Ordem repetida na seleção')
  review.append({'id':program['id'],'order':order,'date':date,'team':team,'issues':issues})
 token=hashlib.sha256(json.dumps([review,[program['revision'] for program,_ in records]],ensure_ascii=False).encode()).hexdigest()
 return {'rows':review,'token':token}

def siprog_workbook(records):
 sheet_name='xl/worksheets/sheet1.xml'
 rows=[]
 for line,(program,source) in enumerate(records,2):
  cells=[]
  for column,value in siprog_cells(program,source).items():
   if value is None or value=='': continue
   address=f'{column}{line}'
   if isinstance(value,int):
    cells.append(f'<c r="{address}" s="2"><v>{value}</v></c>')
   else:
    text=escape(re.sub(r'[\x00-\x08\x0b\x0c\x0e-\x1f\ud800-\udfff\ufffe\uffff]','',str(value))[:32767])
    cells.append(f'<c r="{address}" s="1" t="inlineStr"><is><t xml:space="preserve">{text}</t></is></c>')
  rows.append(f'<row r="{line}">'+''.join(cells)+'</row>')
 output=BytesIO()
 with ZipFile(BASE/'siprog_modelo.xlsx') as template, ZipFile(output,'w',ZIP_DEFLATED) as workbook:
  for name in template.namelist():
   content=template.read(name)
   if name==sheet_name:
    sheet=content.decode('utf8').replace('ref="A1:AS1"',f'ref="A1:AS{len(rows)+1}"',1)
    content=sheet.replace('</sheetData>',''.join(rows)+'</sheetData>',1).encode('utf8')
   workbook.writestr(name,content)
 return output.getvalue()

def shutdown_mode(value):
 if value not in ('','with_shutdown','without_shutdown'):
  raise InvalidRequest('Selecione um tipo de intervenção válido.')
 return value

def bulk_support_teams(c, item, primary):
 codes=item.get('support_teams',[])
 if not isinstance(codes,list) or any(not isinstance(code,str) for code in codes):
  raise InvalidRequest('Selecione equipes de apoio válidas.')
 if not codes: return ''
 valid={row['code'] for row in c.execute('SELECT code FROM teams WHERE active=1')}
 if shutdown_mode(item.get('shutdown_mode',''))!='with_shutdown' or any(code==primary or code not in valid for code in codes):
  raise InvalidRequest('Selecione equipes de apoio ativas diferentes da equipe principal.')
 return ', '.join(dict.fromkeys(codes))

def plausible_schedule_date(value):
 """Data ISO real e com ano possível: barra erros de digitação como 0206 no lugar de 2026."""
 try: day=datetime.date.fromisoformat(value)
 except (TypeError,ValueError): return False
 return day.isoformat()==value and 2020<=day.year<=datetime.date.today().year+2

# Rotina real: equipes T também recebem ordens PO, então essa combinação não gera aviso.
ROUTINE_EXCEPTIONS={('PO','T')}
DAY_LOAD_WARNING=30

def schedule_warnings(c,orders,date):
 """Situações permitidas, mas incomuns: a tela pede confirmação antes de gravar. orders: pares (equipe, ordem)."""
 day=datetime.date.fromisoformat(date); found=[]; by_team={}
 warn=lambda team,kind,text: found.append({'id':0,'team_code':team,'type':kind,'description':text,'observation':''})
 if day<datetime.date.today(): warn('','Data que já passou','/'.join(reversed(date.split('-'))))
 if day.weekday()==6: warn('','Domingo','/'.join(reversed(date.split('-'))))
 for team,order in orders:
  if team: by_team.setdefault(team,[]).append(order)
 sources=latest_service_payloads(c,(order for _,order in orders))
 for team,items in sorted(by_team.items()):
  total=day_planning_load(c,team,date)+len(items)
  if total>DAY_LOAD_WARNING: warn(team,'Dia muito cheio',f'{total} ordens no dia')
  letter=re.fullmatch(r'RS-OSO-([A-Z])\d+M',team)
  if not letter: continue
  other={}
  for order in items:
   kind=str((sources.get(order) or {}).get('EQUIPE PEP') or '').strip().upper()
   if kind in SERVICE_TYPE_TEAMS and not team_accepts_service(team,kind) and (kind,letter[1]) not in ROUTINE_EXCEPTIONS: other.setdefault(kind,[]).append(order)
  if other and letter[1] in 'OT':
   # Ordem repassada ao programador desta equipe por causa do motivo do retorno: não é engano.
   passed=planner_handoffs(c)[0]; other={kind:left for kind,wrong in other.items() if (left:=[order for order in wrong if order not in passed])}
  for kind,wrong in sorted(other.items()):
   warn(team,f'Ordem do tipo {kind} em equipe {letter[1]}',', '.join(wrong[:5])+(f' e mais {len(wrong)-5}' if len(wrong)>5 else ''))
 return found

def return_refusal(c,user,program_id,date,status,reason):
 """Por que o retorno não pode ser gravado, ou '' quando pode."""
 if finance_locked(c,user,'program',program_id): return 'está fechada no Financeiro. Só um administrador pode mudar o retorno.'
 if status=='Executado' and plausible_schedule_date(date) and date>datetime.date.today().isoformat():
  return 'está programada para '+'/'.join(reversed(date.split('-')))+'. Se já foi executada, mude a data da programação antes de lançar o retorno.'
 if status=='Não executado' and not reason.strip(): return 'não foi executada: informe o motivo.'
 return ''

def finance_locked(c,user,kind,source_id):
 if user.get('role')=='admin' or not c.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='finance_closings'").fetchone(): return False
 return bool(c.execute("SELECT 1 FROM finance_closings WHERE kind=? AND source_id=? AND reopened_at=''",(kind,source_id)).fetchone())

def scheduling_conflict(c,team,date,acknowledgment,orders=None):
 if date and not plausible_schedule_date(date): raise InvalidRequest('Data de programação inválida. Confira o dia, o mês e o ano.')
 teams=[team] if isinstance(team,str) else sorted(set(team))
 if not teams or not date:
  return None
 conflicts=[]
 for code in filter(None,teams):
  rows=c.execute("""SELECT id,team_code,type,description,observation FROM unavailabilities
   WHERE team_code=? AND start_date<=? AND end_date>=? AND type<>'Sobreaviso'
   ORDER BY id""",(code,date,date)).fetchall()
  conflicts.extend(dict(row) for row in rows)
 unavailable=len(conflicts)
 if orders: conflicts.extend(schedule_warnings(c,orders,date))
 if not conflicts:
  return None
 token=hashlib.sha256(json.dumps([teams,date,conflicts]).encode()).hexdigest()
 if acknowledgment==token:
  return None
 message='Confira antes de programar:' if not unavailable else 'Há indisponibilidades na data escolhida.' if len(teams)>1 else 'A equipe tem indisponibilidade na data escolhida.'
 return {'code':'schedule_unavailability','error':message,'conflicts':conflicts,'acknowledgment':token}

def programming_items(p):
 items=p.get('items')
 if not isinstance(items,list) or not items:
  raise InvalidRequest('Selecione ao menos uma ordem.')
 revisions={}
 for item in items:
  if not isinstance(item,dict) or type(item.get('id')) is not int or type(item.get('revision')) is not int or item['id']<=0 or item['revision']<=0 or item['id'] in revisions:
   raise InvalidRequest('Seleção de ordens inválida.')
  revisions[item['id']]=item['revision']
 return revisions

def moves_conflict(c,moves,acknowledgment,helpers=()):
 """Avisos de várias mudanças juntas. moves: (equipe, data, ordem); helpers: (equipe, data) do desligamento. Uma confirmação vale para todas as datas."""
 by_date={}
 for team,date,order in moves: by_date.setdefault(date,[]).append((team,order))
 for _,date in helpers: by_date.setdefault(date,[])
 found=[]
 for date,orders in sorted(by_date.items()):
  conflict=scheduling_conflict(c,{team for team,_ in orders}|{team for team,day in helpers if day==date},date,None,orders)
  if not conflict: continue
  if len(by_date)>1:
   for item in conflict['conflicts']: item['description']='/'.join(reversed(date.split('-')))+': '+item['description']
  found.append(conflict)
 if not found: return None
 token=hashlib.sha256(json.dumps([item['acknowledgment'] for item in found]).encode()).hexdigest()
 if acknowledgment==token: return None
 return {**found[0],'conflicts':[x for item in found for x in item['conflicts']],'acknowledgment':token}

def programming_batch(p):
 revisions=programming_items(p)
 date=p.get('scheduled_date')
 try:
  if datetime.date.fromisoformat(date).isoformat()!=date: raise ValueError()
 except (TypeError,ValueError):
  raise InvalidRequest('Informe uma data de programação válida.') from None
 return revisions,date

def validate_extra_schedule(value):
 if value and not plausible_schedule_date(value): raise InvalidRequest('Data de programação inválida. Confira o dia, o mês e o ano.')

class InvalidRequest(ValueError):
 pass


# Presença breve, sem bloquear o colega. A revisão no banco decide a gravação.
_editing={}
_editing_lock=threading.Lock()
def editing_elsewhere(record,uid,now):
 with _editing_lock:
  for key,until in list(_editing.items()):
   if until<=now: _editing.pop(key)
  if len(_editing)<512: _editing[record,uid]=now+45
  return any(other!=uid and row==record for row,other in _editing)

class Handler(BaseHTTPRequestHandler):
 timeout=20
 def handle_one_request(self):
  self._request_started=time.monotonic()
  self._response_status=None; self._failure_cause=''
  try: return super().handle_one_request()
  finally:
   if self._response_status is not None:
    elapsed=(time.monotonic()-self._request_started)*1000
    with _runtime_lock:
     feature=getattr(self,'path','').partition('?')[0].split('/')[2:3]
     if feature and feature[0] in _feature_samples: _feature_samples[feature[0]].append(elapsed)
     _runtime_samples.append(elapsed); _runtime_totals['requests']+=1
     if self._response_status>=500: _runtime_totals['errors']+=1
 def send_response(self,code,message=None):
  self._response_status=code
  path=urlparse(getattr(self,'path','')).path
  # Anotado antes de responder: um chamado aberto logo em seguida já encontra a falha.
  if code>=400 and path.startswith('/api/') and not (code==401 and path=='/api/auth/me'):
   with _runtime_lock: _recent_failures.append({'at':datetime.datetime.now().isoformat(timespec='seconds'),'user':(getattr(self,'user',None) or {}).get('id'),
    'call':f"{self.command} {re.sub(r'/[0-9a-f]*[0-9][0-9a-f]*(?=/|$)','/N',path)}",'status':int(code),'cause':self._failure_cause})
  return super().send_response(code,message)
 def parse_request(self):
  return super().parse_request()
 def end_headers(self):
  self.send_header('Content-Security-Policy',"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob: https://*.tile.openstreetmap.org; font-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'")
  self.send_header('X-Frame-Options','DENY')
  self.send_header('Referrer-Policy','same-origin')
  self.send_header('Permissions-Policy','camera=(), microphone=(), geolocation=()')
  super().end_headers()

 def _valid_origin(self):
  origin=self.headers.get('Origin')
  if self.headers.get('Sec-Fetch-Site')=='cross-site':
   send(self,403,{'error':'Origem da requisição não autorizada.'}); return False
  if origin:
   parsed=urlparse(origin)
   if parsed.scheme not in ('http','https') or parsed.netloc.lower()!=self.headers.get('Host','').lower():
    send(self,403,{'error':'Origem da requisição não autorizada.'}); return False
  return True

 def _json(self):
  try:
   size=int(self.headers.get('Content-Length','0'))
   if size<0: raise ValueError
   limit=16384 if urlparse(self.path).path.startswith('/api/auth/') else 32*1024*1024
   if size>limit: raise InvalidRequest('A requisição excede o tamanho permitido.')
   data=json.loads(self.rfile.read(size).decode('utf-8')) if size else {}
  except ValueError:
   raise InvalidRequest('Envie um objeto JSON válido.') from None
  if not isinstance(data,dict):
   raise InvalidRequest('Envie um objeto JSON válido.')
  return data
 def _internal_error(self):
  if isinstance(sys.exc_info()[1],(BrokenPipeError,ConnectionResetError,ConnectionAbortedError)):
   LOGGER.debug('Cliente encerrou a conexão em %s %s',self.command,urlparse(self.path).path)
   return
  LOGGER.exception('Erro interno em %s %s',self.command,urlparse(self.path).path)
  kind,error,trace=sys.exc_info()
  while trace and trace.tb_next: trace=trace.tb_next
  if kind: self._failure_cause=f'{kind.__name__} em {trace.tb_frame.f_code.co_name}, linha {trace.tb_lineno}'
  if isinstance(error,sqlite3.OperationalError) and 'locked' in str(error): return send(self,503,{'error':'O sistema está ocupado com outra gravação. Nada foi perdido: espere alguns segundos e salve de novo.'})
  return send(self,500,{'error':'Erro interno no servidor. Tente novamente ou avise o administrador.'})
 def _cookie_token(self):
  try:
   cookies=SimpleCookie(); cookies.load(self.headers.get('Cookie',''))
   return cookies['sp_session'].value if 'sp_session' in cookies else ''
  except Exception: return ''
 def _set_session_cookie(self,token,max_age=SESSION_HOURS*3600):
  self._extra_headers=[('Set-Cookie',f'sp_session={token}; HttpOnly; SameSite=Strict; Path=/; Max-Age={max_age}'+('; Secure' if SECURE_COOKIES else ''))]
 def _clear_session_cookie(self):
  self._extra_headers=[('Set-Cookie','sp_session=; HttpOnly; SameSite=Strict; Path=/; Max-Age=0'+('; Secure' if SECURE_COOKIES else ''))]
 def _load_user(self):
  token=self._cookie_token()
  if not token: return None
  token_hash=hashlib.sha256(token.encode()).hexdigest()
  current=datetime.datetime.now(datetime.timezone.utc)
  now=current.isoformat(timespec='seconds')
  cutoff=(current-datetime.timedelta(minutes=1)).isoformat(timespec='seconds')
  with database() as c:
   row=c.execute('''SELECT u.id,u.display_name,u.username,u.role,u.profile,u.profile_teams,u.can_view_values,u.can_export,u.write_modules,u.status,u.is_primary,s.expires_at,s.last_seen_at
    FROM app_sessions s JOIN app_users u ON u.id=s.user_id WHERE s.token_hash=?''',(token_hash,)).fetchone()
   if not row: return None
   if row['status']!='active' or row['expires_at']<now or row['last_seen_at']<(current-datetime.timedelta(minutes=SESSION_IDLE_MINUTES)).isoformat(timespec='seconds'):
    c.execute('DELETE FROM app_sessions WHERE token_hash=?',(token_hash,)); return None
   if row['last_seen_at']<=cutoff:
    c.execute('PRAGMA busy_timeout=0')
    try:
     c.execute('UPDATE app_sessions SET last_seen_at=? WHERE token_hash=? AND last_seen_at<=?',(now,token_hash,cutoff))
    except sqlite3.OperationalError as error:
     if error.sqlite_errorcode & 0xff not in (sqlite3.SQLITE_BUSY,sqlite3.SQLITE_LOCKED): raise
   user=account_profile(row)
   self.session_token_hash=token_hash
   return user
 def _authorize(self):
  self.user=self._load_user()
  _request_context.user=self.user
  if self.user:
   LAST_SEEN[self.user['id']]=time.time()
   if ADMIN_ONLY_FLAG.is_file() and self.user['role']!='admin':
    send(self,403,{'error':ADMIN_ONLY_MESSAGE}); return False
   return True
  send(self,401,{'error':'Sessão não autenticada ou expirada. Entre novamente.'})
  return False
 def _profile_access(self, method, path):
  if path=='/api/works' or path.startswith('/api/works/'):
   send(self,404,{'error':'Módulo indisponível.'}); return False
  profile=self.user.get('profile')
  if not profile or self.user['role']=='admin': return True
  allowed=False
  if method=='GET':
   allowed=(path in PROFILE_READ or (profile=='finance' and path=='/api/finance/closing') or (profile in ('planner','supervisor') and 'planning' in self.user['write_modules'] and path in ('/api/planning/suggestions','/api/planning/route')) or (self.user['can_view_values'] and path in PROFILE_FINANCE_READ)
    or (profile=='supervisor' and path in PROFILE_SUPERVISOR_READ)
    or (profile in ('planner','supervisor') and path=='/api/efficiency')
    or (profile=='supervisor' and self.user['can_export'] and self.user['can_view_values'] and path=='/api/services/export')
    or bool(re.fullmatch(r'/api/program-services/[0-9]+',path)) or bool(re.fullmatch(r'/api/(avatars|report-images)/[0-9]{1,9}',path)))
  elif method=='POST':
   allowed=(path in ('/api/feedback','/api/feedback/message','/api/help/ask','/api/account/tutorial','/api/account/appearance','/api/account/avatar','/api/presence/offline','/api/auth/change-password','/api/program-services/selection')
    or (profile=='finance' and path in ('/api/finance/close','/api/finance/services','/api/finance/services/remove'))
    or (profile in ('planner','supervisor') and path in PROFILE_PLANNING_WRITE)
    or (profile=='supervisor' and path in ('/api/services/return','/api/services/return-bulk'))
    or (profile=='supervisor' and self.user['can_export'] and path=='/api/elisandro/export'))
  elif method=='PUT':
   allowed=profile in ('planner','supervisor') and bool(re.fullmatch(r'/api/((program-services|extra-demands)/[0-9]+|unavailabilities/[a-fA-F0-9]+)',path))
  elif method=='DELETE':
   allowed=profile in ('planner','supervisor') and bool(re.fullmatch(r'/api/(program-services/[0-9]+|unavailabilities/[a-fA-F0-9]+)',path))
  if allowed and method in ('POST','PUT','DELETE'):
   module=None
   if path in ('/api/services/return','/api/services/return-bulk'): module='returns'
   elif path.startswith('/api/program-services') and path!='/api/program-services/selection' or path in ('/api/calendar/reorder','/api/planner-handoffs/return'): module='planning'
   elif path.startswith('/api/unavailabilities'): module='unavailability'
   elif path.startswith('/api/extra-demands'): module='extra_demands'
   if module and module not in self.user['write_modules']: allowed=False
  if not allowed: send(self,403,{'error':'Seu perfil não permite esta ação.'})
  return allowed

 def _teams_allowed(self,*teams):
  if self.user.get('profile') not in ('planner','supervisor'): return True
  if teams and all(team in self.user['team_codes'] for team in teams): return True
  if not all(str(team or '').strip() for team in teams): send(self,403,{'error':'Selecione uma das equipes vinculadas à sua conta.'}); return False
  send(self,403,{'error':'A ação só pode ser realizada nas equipes vinculadas à sua conta.'})
  return False

 def _extra_allowed(self,current,new):
  """Demanda ainda sem equipe pode ser programada por quem cuida da equipe escolhida."""
  return self._teams_allowed(new) if not str(current or '').strip() else self._teams_allowed(current,new)

 def _finance_lines(self):
  try: return finance_sheet_lines()
  except ValueError as error:
   LOGGER.warning('Falha ao ler o previsto: %s',error)
   send(self,502,{'error':'Não foi possível ler o previsto na planilha de medição. Tente de novo em instantes.'})

 def _require_finance(self):
  if self.user.get('role')=='admin' or self.user.get('profile')=='finance' and self.user['can_view_values']: return True
  send(self,403,{'error':'Acesso restrito ao financeiro.'}); return False

 def _require_primary(self):
  if self.user and self.user.get('role')=='admin' and self.user.get('is_primary'): return True
  send(self,403,{'error':'Acesso restrito ao administrador principal.'}); return False

 def _require_admin(self):
  if not self.user or self.user.get('role')!='admin':
   send(self,403,{'error':'Acesso restrito aos administradores.'}); return False
  return True
 def _static(self):
  rel=unquote(urlparse(self.path).path).lstrip('/') or 'index.html'
  target=(WEB_DIR/rel).resolve()
  try: target.relative_to(WEB_DIR.resolve())
  except ValueError: self.send_error(403); return
  if target.is_dir(): target=target/'index.html'
  if not target.is_file(): target=WEB_DIR/'index.html'
  if not target.is_file(): self.send_error(503,'Interface não compilada. Execute npm run build.'); return
  ctype=mimetypes.guess_type(str(target))[0] or 'application/octet-stream'
  text=target.suffix in ('.js','.css','.svg','.html','.json','.webmanifest'); packed=text and accepts_gzip(self)
  data=packed_file(str(target),target.stat().st_mtime_ns) if packed else target.read_bytes()
  self.send_response(200); self.send_header('Content-Type',ctype);
  if text: self.send_header('Vary','Accept-Encoding')
  if packed: self.send_header('Content-Encoding','gzip')
  # O nome desses arquivos muda a cada versão; o aparelho pode guardar sem conferir.
  if target.parent==(WEB_DIR/'assets').resolve(): self.send_header('Cache-Control','public, max-age=31536000, immutable')
  self.send_header('Content-Length',str(len(data))); self.send_header('X-Content-Type-Options','nosniff')
  if target.suffix=='.html': self.send_header('Cache-Control','no-store')
  self.end_headers(); self.wfile.write(data)
 def do_OPTIONS(self): send(self,200,{'ok':True})
 def do_GET(self):
  try: self._get()
  except Exception: return self._internal_error()
 def _get(self):
  path=urlparse(self.path).path; q=parse_qs(urlparse(self.path).query)
  if not path.startswith('/api/'): return self._static()
  if path=='/api/version': return send(self,200,{'version':WEB_VERSION,'restart_in':restart_in()})
  if path=='/api/health':
   health={'ok':True,'login':login_ready(),'storage':'local','database':DB.name}
   if self.client_address[0] in ('127.0.0.1','::1') and q.get('monitor',[''])[0]=='1': health['runtime']=runtime_metrics()
   return send(self,200,health)
  if path=='/api/auth/status':
   with database() as c: count=c.execute('SELECT COUNT(*) n FROM app_users').fetchone()['n']
   return send(self,200,{'setup_required':count==0})
  if not self._authorize() or not self._profile_access('GET',path): return
  if path in ('/api/activities','/api/services/timeline'):
   return self._get_activities(path, q)
  if path=='/api/finance/closing':
   return self._get_finance_closing(q)
  if path=='/api/account/profile':
   with database() as c: return send(self,200,own_profile(c,self.user['id']))
  if path=='/api/account/tutorial':
   with database() as c: return send(self,200,tutorial_state(c,self.user['id'],self.session_token_hash))
  if path=='/api/account/appearance':
   with database() as c: row=c.execute('SELECT data FROM account_appearance WHERE user_id=?',(self.user['id'],)).fetchone()
   return send(self,200,{'appearance':json.loads(row['data']) if row else None})
  if path=='/api/sheet-check':
   if not self._require_admin(): return
   with database() as c: return send(self,200,{'active':sheet_check_active(),'result':saved_sheet_check(c)})
  if path=='/api/efficiency':
   with database() as c: return send(self,200,efficiency_month(c,self.user,(q.get('month') or [''])[0]))
  if path=='/api/my-day':
   with database() as c: return send(self,200,{**my_day(c,self.user),'weather':weather_summary()})
  if path=='/api/operations/pending':
   try:
    with database() as c:
     if q.get('category')==['counts']: return send(self,200,{'counts':pending_counts(c,self.user,q.get('team',[''])[0],q.get('q',[''])[0])})
     return send(self,200,pending_page(c,self.user,q.get('category',['overdue'])[0],q.get('team',[''])[0],q.get('q',[''])[0],int(q.get('limit',['25'])[0]),int(q.get('offset',['0'])[0])))
   except PermissionError as error: return send(self,403,{'error':str(error)})
   except ValueError as error: return send(self,400,{'error':str(error)})
  if path=='/api/calendar/route-preview':
   team=q.get('team',[''])[0]; date=q.get('date',[''])[0]
   if not self._teams_allowed(team): return
   try:
    with database() as c: return send(self,200,route_preview(c,team,date))
   except ValueError as error: return send(self,400,{'error':str(error)})
  if path=='/api/admin/chat/unread':
   if not self._require_admin(): return
   with database() as c: return send(self,200,chat_unread(c,self.user['id']))
  if path=='/api/admin/chat/returns':
   if not self._require_admin(): return
   with database() as c: return send(self,200,missing_returns(c))
  if path=='/api/admin/chat':
   return self._get_admin_chat(q)
  if path=='/api/admin/launch-review':
   if not self._require_admin(): return
   try:
    start=datetime.date.fromisoformat(q.get('start',[''])[0])
    if not 2000<=start.year<=2100: raise ValueError()
   except ValueError: return send(self,400,{'error':'Data inválida.'})
   with database() as c:
    c.execute('BEGIN')
    return send(self,200,launch_review(c,start.isoformat()),compress=True)
  if path=='/api/admin/operations':
   if not self._require_admin(): return
   with database() as c: return send(self,200,operational_dashboard(c))
  if path=='/api/assistant':
   if not self._require_primary(): return
   with database() as c: return send(self,200,assistant_state(c))
  if path=='/api/admin/agent':
   if not self._require_admin(): return
   return send(self,200,agent_status())
  if re.fullmatch(r'/api/report-images/[0-9]{1,9}',path):
   return self._get_report_images_by_id(path)
  if re.fullmatch(r'/api/avatars/[0-9]{1,9}',path):
   return self._get_avatars_by_id(path)
  if path=='/api/planner-handoffs':
   with database() as c:
    if q.get('count',[''])[0]=='1':
     waiting,returned=planner_handoffs(c)
     return send(self,200,{'waiting':len(waiting),'returned':len(returned)})
    return send(self,200,handoff_page(c,self.user))
  if path=='/api/map/unscheduled':
   with database() as c: return send(self,200,unscheduled_map(c,self.user),compress=True)
  if path=='/api/map/extras':
   # A planilha vem antes do banco: esperar o Google não pode segurar a leitura.
   try: records=emergency_records()[1]
   except ValueError: records=[]
   with database() as c: return send(self,200,extra_map(c,records),compress=True)
  if path=='/api/map/services':
   return self._get_map_services(q)
  if path=='/api/map/network':
   try:
    with database() as c: return send(self,200,network_map(c,q.get('feeder',[])))
   except ValueError as error: return send(self,400,{'error':str(error)})
  if path=='/api/map/nearby':
   return self._get_map_nearby(q)
  if path=='/api/intelligence':
   return self._get_intelligence(q)
  if path=='/api/planning/route':
   points=[(parse_coordinate(lat,90),parse_coordinate(lng,180)) for lat,_,lng in (text.partition(',') for text in q.get('points',[''])[0].split(';'))]
   if not 2<=len(points)<=300 or any(None in point for point in points): return send(self,400,{'error':'Percurso inválido.'})
   return send(self,200,road_route(points))
  if path=='/api/planning/suggestions':
   return self._get_planning_suggestions(q)
  if path=='/api/admin/notifications':
   if not self._require_admin(): return
   with database() as c:
    count=c.execute("SELECT COUNT(*) FROM user_feedback WHERE status<>'resolved'").fetchone()[0]
    online=online_users(c)
   return send(self,200,{'feedback':count,'online':online,'backup_warning':backup_health()['warning']})
  if path=='/api/feedback/mine':
   with database() as c:
    rows=c.execute('SELECT id,module,kind,title,description,status,created_at,assigned_to,resolution,updated_at,triage FROM user_feedback WHERE author_user_id=? ORDER BY id DESC LIMIT 100',(self.user['id'],)).fetchall()
    items=with_messages(c,with_images(c,rows))
   return send(self,200,{'items':items})
  if path=='/api/feedback':
   return self._get_feedback(q)
  if path=='/api/auth/me': return send(self,200,{'user':{**self.user,'avatar_version':avatar_versions().get(self.user['id'],0)}})
  if path in ('/api/measurement/production','/api/measurement/budget'):
   return self._get_measurement(path, q)
  if path=='/api/emergency-calendar':
   return self._get_emergency_calendar(q)
  if path=='/api/admin/users':
   if not self._require_admin(): return
   with database() as c: rows=c.execute("SELECT id,display_name,username,role,profile,profile_teams,can_view_values,can_export,write_modules,status,created_at,approved_at,is_primary,COALESCE((SELECT done FROM account_tutorial WHERE user_id=app_users.id),0) AS tutorial_done FROM app_users ORDER BY CASE status WHEN 'pending' THEN 0 WHEN 'active' THEN 1 ELSE 2 END,display_name COLLATE NOCASE").fetchall()
   return send(self,200,{'users':[public_user(x) for x in rows],'limits':{'admins':2,'users':5},'active_admins':sum(1 for x in rows if x['status']=='active' and x['role']=='admin'),'active_users':sum(1 for x in rows if x['status']=='active' and x['role']=='user')})
  if path=='/api/google-sheets/status':
   return self._get_google_sheets_status()
  with database() as c:
   if path=='/api/settings': send(self,200,{'operator_name':self.user['display_name'],'locked':True})
   elif path=='/api/service-prices':
    rows=c.execute('SELECT description_key,description,unit,codes,amount FROM service_price_catalog ORDER BY description_key')
    return send(self,200,{'services':[{'id':row['description_key'],'description':row['description'],
     'unit':row['unit'],'codes':row['codes'],'unit_cents':service_price_cents(row['amount']),
     'by_meter':'METRO' in row['unit'].upper()} for row in rows]},compress=True)
   elif path=='/api/teams': send(self,200,{'teams':[dict(x) for x in c.execute("SELECT * FROM teams WHERE active=1 AND code NOT LIKE 'EQ__' ORDER BY CASE category WHEN 'primaria' THEN 0 ELSE 1 END,id") ]})
   elif path=='/api/bulk-change-audit':
    try:
     c.execute('BEGIN')
     return send(self,200,list_bulk_changes(c,q))
    except InvalidRequest as error:
     return send(self,400,{'error':str(error)})
   elif path=='/api/extra-demands':
    rows=c.execute('SELECT * FROM extra_demands ORDER BY COALESCE(NULLIF(completion_date,\'\'),\'9999-99-99\'),id DESC').fetchall()
    prices=service_prices(c)
    send(self,200,{'items':[{**dict(x),'service_price':price_for(prices,x['anomaly_description'])} for x in rows]})
   elif path=='/api/extra-demands/cities':
    send(self,200,{'cities':[x['name'] for x in c.execute('SELECT name FROM extra_demand_cities ORDER BY name COLLATE NOCASE').fetchall()]})
   elif path=='/api/unavailabilities':
    rows=c.execute('SELECT * FROM unavailabilities ORDER BY start_date,end_date,group_id,team_code').fetchall(); send(self,200,{'items':[dict(x) for x in rows]})
   elif path=='/api/services':
    view=q.get('view',['base'])[0]
    predicate=EXECUTED_ORDER_PREDICATE if view=='executed' else f'NOT {EXECUTED_ORDER_PREDICATE}'
    n=c.execute(f"SELECT COUNT(DISTINCT s.execution_order) n FROM services s WHERE s.execution_order IS NOT NULL AND TRIM(s.execution_order)<>'' AND NOT EXISTS(SELECT 1 FROM service_base_exclusions e WHERE e.execution_order=TRIM(s.execution_order)) AND {predicate}").fetchone()['n']
    send(self,200,{'count':n,'view':view})
   elif path=='/api/services/schema':
    return self._get_services_schema(c)
   elif path=='/api/services/filter-options':
    return self._get_services_filter_options(c, q)
   elif path=='/api/services/excluded':
    return self._get_services_excluded(c, q)
   elif path=='/api/services/data':
    return self._get_services_data(c, q)
   elif path=='/api/services/export':
    return self._get_services_export(c, q)
   elif path=='/api/services/return-history':
    os=order_text(q.get('os',[''])[0]); send(self,200,{'history':service_order_audit_history(c,os)})
   elif path=='/api/program-services/points':
    try: return send(self,200,{'points':service_points(c,q.get('ids',[''])[0])})
    except InvalidRequest as error: return send(self,400,{'error':str(error)})
   elif path=='/api/program-services/page':
    return self._get_program_services_page(c, q)
   elif path=='/api/program-services':
    return self._get_program_services(c, q)
   elif re.fullmatch(r'/api/program-services/[0-9]+',path):
    sid=int(path.rsplit('/',1)[-1])
    row=c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone()
    if not row:
     return send(self,404,{'error':'Cadastro não encontrado.'})
    return send(self,200,out(c,row))
   elif path=='/api/reports/daily':
    return self._get_reports_daily(c, q)
   elif path=='/api/reports/reasons':
    try: first=datetime.date.fromisoformat(q.get('month',[''])[0]+'-01')
    except ValueError: return send(self,400,{'error':'Informe um mês válido.'})
    last=first.replace(day=monthrange(first.year,first.month)[1]); before=first-datetime.timedelta(days=1)
    try: packs=report_packs(q)
    except InvalidRequest as error: return send(self,400,{'error':str(error)})
    previous=reason_report(c,before.replace(day=1).isoformat(),before.isoformat(),packs)
    return send(self,200,{**reason_report(c,first.isoformat(),last.isoformat(),packs),'previous':{'lost':previous['lost'],'scheduled':previous['scheduled'],'reasons':{item['key']:item['total'] for item in previous['reasons']}}})
   elif path=='/api/reports/reason-orders':
    try: first,last=(datetime.date.fromisoformat(q.get(name,[''])[0]) for name in ('start','end'))
    except ValueError: return send(self,400,{'error':'Informe um período válido.'})
    try: packs=report_packs(q)
    except InvalidRequest as error: return send(self,400,{'error':str(error)})
    reasons=q.get('reason',[])
    if not 0<=(last-first).days<=92 or not 1<=len(reasons)<=300: return send(self,400,{'error':'Informe o motivo e um período de até 92 dias.'})
    return send(self,200,{'items':reason_orders(c,first.isoformat(),last.isoformat(),reasons,q.get('monthly',[''])[0]=='1',packs)})
   elif path=='/api/reports/weekly':
    return self._get_reports_weekly(c, q)
   elif path=='/api/overview':
    return self._get_overview(c, q)
   elif path=='/api/shutdowns/today': send(self,200,shutdowns_today(c,self.user))
   elif path=='/api/calendar':
    return self._get_calendar(c, q)
   elif path=='/api/elisandro/changes':
    return self._get_elisandro_changes(c, q)
   elif path=='/api/elisandro':
    return self._get_elisandro(c, q)
   elif path=='/api/program-services/lookup':
    os=order_text(q.get('os',[''])[0]); found=service_lookup(c,os); state=programming_state(c,os) if found else 'Não encontrada na Base de dados'; send(self,200,{'found':bool(found),'data':found,'state':state,'already_registered':state=='Já programada','open_past':open_past(c,self.user,os) if state=='Já programada' else None,'eligible':bool(found and state=='Encontrada e disponível')})
   elif path=='/api/program-services/bulk-preview':
    return self._get_program_services_bulk_preview(c, q)
   else: send(self,404,{'error':'Rota não encontrada.'})

 def _get_activities(self, path, q):
  try:
   order=q.get('os',[''])[0].strip() if path.endswith('/timeline') else ''
   if path.endswith('/timeline') and not order: raise InvalidRequest('Informe uma ordem.')
   with database() as c:
    return send(self,200,activity_page(c,self.user,order,q.get('category',[''])[0],q.get('team',[''])[0],q.get('start',[''])[0],q.get('end',[''])[0],int(q.get('limit',['25'])[0]),int(q.get('offset',['0'])[0])))
  except ValueError as error: return send(self,400,{'error':str(error)})

 def _get_finance_closing(self, q):
  if not self._require_finance(): return
  try:
   start,end=(datetime.date.fromisoformat(q.get(name,[''])[0]) for name in ('start','end'))
   if not 0<=(end-start).days<=92: raise ValueError
  except ValueError: return send(self,400,{'error':'Informe um período de até 3 meses.'})
  lines=self._finance_lines()
  if lines is None: return
  try: goals=finance_goals(start,end)
  except ValueError: goals={}
  with database() as c: result=finance_closing(c,lines,start.isoformat(),end.isoformat(),goals)
  return send(self,200,result)

 def _get_admin_chat(self, q):
  if not self._require_admin(): return
  try: after=max(0,int(q.get('after',['0'])[0] or 0))
  except ValueError: after=0
  with database() as c:
   ensure_admin_chat(c)
   daily_returns_notice(c)
   # 200 de cada canal: uma conversa longa não empurra os chamados para fora.
   rows=sorted((row for channel in CHAT_CHANNELS for row in c.execute('SELECT id,user_id,author,text,created_at,feedback_id,channel FROM admin_chat WHERE channel=? AND id>? ORDER BY id DESC LIMIT 200',(channel,after))),key=lambda row:row['id'])
   ids=sorted({r['feedback_id'] for r in rows if r['feedback_id']})
   tickets={r['id']:r for r in with_images(c,c.execute(f"SELECT {CHAT_TICKET_FIELDS} FROM user_feedback WHERE id IN ({','.join('?'*len(ids))})",ids).fetchall())} if ids else {}
   pictures=image_ids(c,'message_id',[r['id'] for r in rows])
   since=q.get('since',[''])[0]
   changed=with_images(c,c.execute(f'SELECT {CHAT_TICKET_FIELDS} FROM user_feedback WHERE updated_at>?',(since,)).fetchall()) if since else []
   primary=[r[0] for r in c.execute('SELECT id FROM app_users WHERE is_primary=1')]
   admins=[{'id':r[0],'name':r[1]} for r in c.execute("SELECT id,display_name FROM app_users WHERE role='admin' AND status='active' ORDER BY is_primary DESC,display_name")]
   state=chat_unread(c,self.user['id'])
   return send(self,200,{'me':self.user['id'],'me_name':self.user['display_name'],'primary':primary,'admins':admins,'online':online_users(c),'avatars':avatar_versions(),'epoch':app_setting(c,'admin_chat_epoch'),'now':datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
    'messages':[dict(r,feedback=tickets.get(r['feedback_id']),images=pictures.get(r['id'],[])) for r in rows],'tickets':changed,'unread':state['channels'],'ticket_unread':state['tickets'],'seen':state['seen'],
    'read_by':[dict(r) for r in c.execute("SELECT u.display_name AS name,COALESCE(s.last_id,0) AS last_id FROM app_users u LEFT JOIN admin_chat_seen s ON s.user_id=u.id AND s.channel='talk' WHERE u.role='admin' AND u.status='active' AND u.id<>?",(self.user['id'],))],'commands':[{'name':name,'sample':sample,'description':description} for name,sample,description in CHAT_COMMANDS]})

 def _get_report_images_by_id(self, path):
  # Administradores veem tudo; as outras contas, só as imagens dos próprios chamados.
  with database() as c:
   row=c.execute('SELECT i.data,f.author_user_id FROM report_images i LEFT JOIN user_feedback f ON f.id=i.feedback_id WHERE i.id=?',(int(path.rsplit('/',1)[1]),)).fetchone()
  if not row or (self.user['role']!='admin' and row['author_user_id']!=self.user['id']): return send(self,404,{'error':'Imagem não encontrada.'})
  image=bytes(row['data'])
  self.send_response(200)
  self.send_header('Content-Type','image/jpeg')
  self.send_header('X-Content-Type-Options','nosniff')
  self.send_header('Content-Length',str(len(image)))
  self.send_header('Cache-Control','private, max-age=3600')
  self.end_headers()
  self.wfile.write(image); return

 def _get_avatars_by_id(self, path):
  photo=AVATAR_DIR/(path.rsplit('/',1)[1]+'.jpg')
  if not photo.is_file(): return send(self,404,{'error':'Sem foto de perfil.'})
  image=photo.read_bytes()
  self.send_response(200)
  self.send_header('Content-Type','image/jpeg')
  self.send_header('Content-Length',str(len(image)))
  self.send_header('Cache-Control','private, max-age=604800')
  self.end_headers()
  self.wfile.write(image); return

 def _get_map_services(self, q):
  try:
   start=datetime.date.fromisoformat(q.get('start',[''])[0]).isoformat()
   end=datetime.date.fromisoformat(q.get('end',[''])[0]).isoformat()
   with database() as c:
    c.execute('BEGIN')
    return send(self,200,map_services(c,start,end,q.get('team',[''])[0].strip(),self.user))
  except ValueError as error: return send(self,400,{'error':str(error)})

 def _get_map_nearby(self, q):
  try:
   with _planning_lock,database() as c:
    c.execute('BEGIN')
    result=nearby_pending(c,self.user,q.get('team',[''])[0].strip(),q.get('date',[''])[0],float(q.get('radius',['1'])[0]))
   return send(self,200,result)
  except PermissionError as error: return send(self,403,{'error':str(error)})
  except ValueError as error: return send(self,400,{'error':str(error)})

 def _get_intelligence(self, q):
  try:
   start=datetime.date.fromisoformat(q.get('start',[''])[0]).isoformat()
   end=datetime.date.fromisoformat(q.get('end',[''])[0]).isoformat()
   with database() as c:
    c.execute('BEGIN')
    return send(self,200,intelligence_report(c,start,end))
  except ValueError as error: return send(self,400,{'error':str(error)})

 def _get_planning_suggestions(self, q):
  try:
   first=lambda key,value='':q.get(key,[value])[0]
   points=[(parse_coordinate(lat,90),parse_coordinate(lng,180)) for lat,_,lng in (text.partition(',') for text in (first('start'),*q.get('avoid',[])) if text)]
   if any(None in point for point in points): raise InvalidRequest('Ponto do mapa inválido.')
   start=points.pop(0) if first('start') else None
   # Um cálculo por vez: vários juntos deixariam as outras telas lentas.
   with _planning_lock,database() as c:
    c.execute('BEGIN')
    result=planning_suggestions(c,self.user,first('date') or datetime.date.today().isoformat(),q.get('team',[]),int(first('limit','0')),first('area'),first('package'),start,points,first('taken').split(','),first('blocked')=='1',q.get('defect',[]))
   return send(self,200,result)
  except PermissionError as error: return send(self,403,{'error':str(error)})
  except ValueError as error: return send(self,400,{'error':str(error)})

 def _get_feedback(self, q):
  if not self._require_admin(): return
  try: before=int(q.get('before',['0'])[0])
  except ValueError: return send(self,400,{'error':'Página inválida.'})
  if before<0 or before>=2**63: return send(self,400,{'error':'Página inválida.'})
  with database() as c:
   rows=c.execute('SELECT * FROM user_feedback WHERE id<? ORDER BY id DESC LIMIT 51' if before else
    'SELECT * FROM user_feedback ORDER BY id DESC LIMIT 51',(before,) if before else ()).fetchall()
   items=with_messages(c,with_images(c,rows[:50])); bot=triage_enabled(c)
  return send(self,200,{'items':items,'next':rows[49]['id'] if len(rows)>50 else None,'bot':bot})

 def _get_measurement(self, path, q):
  period=None
  if path.endswith('/production') and ('start' in q or 'end' in q):
   try:
    start=datetime.date.fromisoformat(q['start'][0])
    end=datetime.date.fromisoformat(q['end'][0])
    if end<start: raise ValueError()
    period=(start,end)
   except (KeyError,ValueError):
    return send(self,400,{'error':'Selecione um período de produção válido.'})
  try:
   result=measurement_production(period) if path.endswith('/production') else {'items':measurement_budget_items(),'saved_at':_sheet_saved.get('budget','')}
   if path.endswith('/production'):
    lines=finance_sheet_lines()
    with database() as c:
     ensure_finance(c); waiting=[item for item in finance_open(c,lines,result['start'],result['end']) if item['code'] in ('missing','blank')]
    known={row['team'] for row in result['teams']}
    # Equipe com serviço executado que ainda não existe na planilha também aparece.
    result['teams']+=[{'team':team,'last_date':'','entries':0,'produced_cents':0,'monthly_goal_cents':None,'period_goal_cents':None,'monthly_ratio':None,'period_ratio':None}
     for team in sorted({item['team'] for item in waiting}-known) if team]
    for row in result['teams']:
     row['waiting']=sum(item['team']==row['team'] for item in waiting)
     row['waiting_cents']=sum(item['catalog_cents'] or 0 for item in waiting if item['team']==row['team'])
  except ValueError as error:
   LOGGER.warning('Falha ao ler dados de medição: %s',error)
   return send(self,502,{'error':'Não foi possível carregar os dados da planilha de medição. Tente novamente.'})
  return send(self,200,result,compress=True)

 def _get_emergency_calendar(self, q):
  try:
   start,end=siprog_week(q.get('start',[None])[0],q.get('end',[None])[0])
   if datetime.date.fromisoformat(start).weekday()!=0: raise ValueError()
  except (InvalidRequest,ValueError):
   return send(self,400,{'error':'Selecione uma semana de segunda a domingo.'})
  try:
   return send(self,200,emergency_calendar(start,end),compress=True)
  except ValueError as error:
   LOGGER.warning('Falha na leitura da agenda de emergências: %s',error)
   return send(self,502,{'error':'Não foi possível consultar a aba de acionamentos no Google Sheets. Tente novamente.'})

 def _get_google_sheets_status(self):
  if not self._require_admin(): return
  with database() as c:
   cfg=google_sheet_config(c); last_sync=app_setting(c,'google_sheets_last_sync_at',''); last_actor=app_setting(c,'google_sheets_last_sync_by',''); last_counts=app_setting(c,'google_sheets_last_sync_counts','')
  email=''
  if GOOGLE_SERVICE_ACCOUNT_FILE.is_file():
   try: email=json.loads(GOOGLE_SERVICE_ACCOUNT_FILE.read_text(encoding='utf-8')).get('client_email','')
   except Exception: email=''
  return send(self,200,{'credential_found':GOOGLE_SERVICE_ACCOUNT_FILE.is_file(),'service_account_email':email,'spreadsheet_id':cfg['spreadsheet_id'],'gid':cfg['gid'],'last_sync_at':last_sync,'last_sync_by':last_actor,'last_sync_counts':json.loads(last_counts) if last_counts else None})

 def _get_services_schema(self, c):
  all_rows=c.execute('SELECT source_payload FROM services ORDER BY batch_id,source_row,id').fetchall()
  schema=[]
  for schema_row in all_rows:
   for key in payload(schema_row).keys():
    if not key.startswith('_') and key not in schema: schema.append(key)
  send(self,200,{'headers':schema})

 def _get_services_filter_options(self, c, q):
  view=q.get('view',['base'])[0]
  column=q.get('column',[None])[0]
  statuses=['Executado'] if view=='executed' else ['Não executado','Não programado','Programado','Reprogramar']
  if column=='Status': return send(self,200,{'options':{'Status':statuses},'view':view})
  predicate=EXECUTED_ORDER_PREDICATE if view=='executed' else f'NOT {EXECUTED_ORDER_PREDICATE}'
  rows=c.execute(f'SELECT s.source_payload FROM services s WHERE NOT EXISTS(SELECT 1 FROM service_base_exclusions e WHERE e.execution_order=TRIM(s.execution_order)) AND {predicate}')
  options={column:set()} if column is not None else {}
  for row in rows:
   values=payload(row)
   pairs=((column,values.get(column)),) if column is not None else values.items()
   for key,value in pairs:
    value=str(value or '').strip()
    if value: options.setdefault(key,set()).add(value)
  if column is None: options['Status']=set(statuses)
  send(self,200,{'options':{k:sorted(v,key=lambda x:x.casefold()) for k,v in options.items()},'view':view})

 def _get_services_excluded(self, c, q):
  if not self._require_admin(): return
  try: limit=max(10,min(250,int(q.get('limit',['100'])[0]))); offset=max(0,int(q.get('offset',['0'])[0]))
  except ValueError: limit,offset=100,0
  filters=json.loads(q.get('filters',['{}'])[0] or '{}')
  search=str(filters.get('_search','') or '').strip().casefold()
  all_rows=c.execute('''SELECT e.execution_order,e.excluded_by,e.excluded_at,e.reason,s.source_payload,s.source_row
      FROM service_base_exclusions e
      LEFT JOIN services s ON s.id=(SELECT s2.id FROM services s2 WHERE TRIM(s2.execution_order)=TRIM(e.execution_order) ORDER BY s2.id DESC LIMIT 1)
      ORDER BY e.excluded_at DESC,e.id DESC''').fetchall()
  matched=[]
  for item in all_rows:
   data=payload(item) if item['source_payload'] else {}
   os=order_text(item['execution_order'])
   haystack=' '.join([os,item['excluded_by'] or '',item['reason'] or '',json.dumps(data,ensure_ascii=False,default=str)]).casefold()
   if search and search not in haystack: continue
   data['_ordem_execucao']=os
   data['_exclusion']={'excluded_by':item['excluded_by'],'excluded_at':item['excluded_at'],'reason':item['reason']}
   matched.append(data)
  total=len(matched); page=matched[offset:offset+limit]
  prices=service_prices(c)
  for data in page:
   data['_valor_servico']=price_for(prices,data.get('DESCRIÇÃO DA AÇÃO P/ DEF'))
  send(self,200,{'rows':page,'total':total,'offset':offset,'limit':limit,'view':'excluded','diagnostics':{'excluded_orders':total,'returned_rows':len(page)}})

 def _get_services_data(self, c, q):
  limit,offset=page_bounds(q)
  filters=json.loads(q.get('filters',['{}'])[0] or '{}')
  if not isinstance(filters,dict): return send(self,400,{'error':'Filtros inválidos.'})
  view=q.get('view',['base'])[0]
  c.execute('BEGIN')
  c.create_function('normalized_order',1,order_text,deterministic=True)
  c.create_function('order_trim',1,lambda value:str(value or '').strip(),deterministic=True)
  executed_orders=executed_order_set(c)
  excluded_count=c.execute("SELECT COUNT(DISTINCT order_trim(execution_order)) FROM service_base_exclusions").fetchone()[0]
  stored_rows=c.execute('SELECT COUNT(*) n FROM services').fetchone()['n']
  stored_orders=c.execute("SELECT COUNT(DISTINCT TRIM(execution_order)) n FROM services WHERE execution_order IS NOT NULL AND TRIM(execution_order)<>''").fetchone()['n']
  execution='IN' if view=='executed' else 'NOT IN'
  visible=f'''FROM services s WHERE normalized_order(s.execution_order) NOT IN
     (SELECT order_trim(execution_order) FROM service_base_exclusions)
     AND normalized_order(s.execution_order) {execution}
     (SELECT normalized_order(execution_order) FROM service_returns WHERE status='Executado' AND normalized_order(execution_order)<>'')'''
  db_rows,db_orders=c.execute(f"SELECT COUNT(*),COUNT(DISTINCT NULLIF(normalized_order(s.execution_order),'')) {visible}").fetchone()
  selected_status=filters.get('_status',[])
  selected_status=selected_status if isinstance(selected_status,list) else ([selected_status] if selected_status else [])
  selected_status_norm={str(x).strip().lower() for x in selected_status if str(x).strip()}
  needle=str(filters.get('_search','') or '').strip().lower()
  selections={}
  for key,value in filters.items():
   if key in ('_search','_status'): continue
   selected=value if isinstance(value,list) else ([value] if value else [])
   wanted={str(x).strip().lower() for x in selected if str(x).strip()}
   if wanted: selections[key]=wanted
  state_cache={}; return_cache={}; program_cache={}
  if not needle and not selections and not selected_status_norm:
   total=db_rows
   rows=c.execute(f'''SELECT s.source_payload,s.source_row,normalized_order(s.execution_order) AS order_key
      {visible} ORDER BY s.batch_id,s.source_row,s.id LIMIT ? OFFSET ?''',(limit,min(offset,2**63-1)))
   page=[(r,payload(r),r['order_key']) for r in rows]
  else:
   columns='s.source_payload,' if needle or selections else ''
   rows=c.execute(f'''SELECT {columns}s.id,s.source_row,normalized_order(s.execution_order) AS order_key
      {visible} ORDER BY s.batch_id,s.source_row,s.id''')
   candidates=[]
   for r in rows:
    data=payload(r) if columns else None
    if needle and needle not in json.dumps(data,ensure_ascii=False,default=str).lower(): continue
    if any(str(data.get(key,'') or '').strip().lower() not in wanted for key,wanted in selections.items()): continue
    candidates.append((r,data,r['order_key']))
   if selected_status_norm and candidates:
    return_cache,program_cache=current_program_state_maps(c,[x[2] for x in candidates])
    filtered=[]
    for item in candidates:
     r,data,os=item; ret=return_cache.get(os); program=program_cache.get(os)
     state=ret['status'] if ret else ('Programado' if program and program.get('scheduled_date') else 'Não programado')
     if state.strip().lower() in selected_status_norm:
      filtered.append(item); state_cache[os]=state
    candidates=filtered
   total=len(candidates); page=candidates[offset:offset+limit]
   if page and not columns:
    details={row['id']:payload(row) for row in c.execute('''SELECT id,source_payload FROM services
       WHERE id IN (SELECT value FROM json_each(?))''',(json.dumps([r['id'] for r,_,_ in page]),))}
    page=[(r,details[r['id']],os) for r,_,os in page]
  if page:
   page_orders=[x[2] for x in page]
   if not return_cache:
    return_cache,program_cache=current_program_state_maps(c,page_orders)
   result_rows=[]
   prices=service_prices(c)
   for r,data,os in page:
    ret=return_cache.get(os); program=program_cache.get(os)
    state=state_cache.get(os) or (ret['status'] if ret else ('Programado' if program and program.get('scheduled_date') else 'Não programado'))
    data=dict(data)
    data['_valor_servico']=price_for(prices,data.get('DESCRIÇÃO DA AÇÃO P/ DEF'))
    data['_ordem_execucao']=os; data['_linha_fonte']=r['source_row']; data['_situacao_sistema']=state; data['_retorno']=ret
    result_rows.append(data)
  else:
   result_rows=[]
  headers=[]
  for page_row in result_rows:
   for key in page_row.keys():
    if not key.startswith('_') and key not in headers: headers.append(key)
  if not headers:
   sample=c.execute('SELECT source_payload FROM services ORDER BY id DESC LIMIT 1').fetchone()
   headers=[h for h in payload(sample).keys() if not h.startswith('_')] if sample else []
  send(self,200,{'rows':result_rows,'headers':headers,'total':total,'offset':offset,'limit':limit,'view':view,
   'diagnostics':{'database_rows':db_rows,'database_orders':db_orders,'stored_rows':stored_rows,'stored_orders':stored_orders,'excluded_orders':excluded_count,'executed_orders':len(executed_orders),'view':view,'filtered_rows':total,'returned_rows':len(result_rows)}})

 def _get_services_export(self, c, q):
  filters=json.loads(q.get('filters',['{}'])[0] or '{}')
  view=q.get('view',['base'])[0]
  executed_orders=executed_order_set(c)
  rows=c.execute('SELECT execution_order,source_payload,source_row FROM services ORDER BY batch_id,source_row,id').fetchall()
  excluded_orders={str(x['execution_order']).strip() for x in c.execute('SELECT execution_order FROM service_base_exclusions').fetchall()}
  programs={x['execution_order']:dict(x) for x in c.execute("SELECT ps.* FROM program_services ps WHERE ps.id=(SELECT MAX(p2.id) FROM program_services p2 WHERE p2.execution_order=ps.execution_order)").fetchall()}
  matched=[]
  for r in rows:
   data=payload(r); os=order_text(r['execution_order'] or '')
   if os in excluded_orders: continue
   if (view=='executed') != (os in executed_orders): continue
   bad=False
   for k,v in filters.items():
    if k=='_status': continue
    if k=='_search':
     needle=str(v or '').strip().lower()
     if needle and needle not in json.dumps(data,ensure_ascii=False,default=str).lower(): bad=True; break
    else:
     selected=v if isinstance(v,list) else ([v] if v else [])
     selected_norm={str(x).strip().lower() for x in selected if str(x).strip()}
     if selected_norm and str(data.get(k,'') or '').strip().lower() not in selected_norm: bad=True; break
   if bad: continue
   program=programs.get(os)
   program_ret=current_program_return(c,os)
   if program_ret: state=program_ret['status']
   elif program and program['scheduled_date']: state='Programado'
   else: state='Não programado'
   selected_status=filters.get('_status',[]); selected_status=selected_status if isinstance(selected_status,list) else ([selected_status] if selected_status else [])
   if selected_status and state.strip().lower() not in {str(x).strip().lower() for x in selected_status}: continue
   data['Situação no sistema']=state
   data['Já apareceu no cadastro']='Sim' if program else 'Não'
   matched.append(data)
  send(self,200,{'rows':matched,'total':len(matched)})

 def _get_program_services_page(self, c, q):
  try:
   c.execute('BEGIN')
   result=program_list_page(c,q,self.user)
  except ValueError:
   return send(self,400,{'error':'Filtros da programação inválidos.'})
  return send(self,200,result,compress=True)

 def _get_program_services(self, c, q):
  term=q.get('q',[''])[0].strip()
  summary=q.get('summary',[''])[0]=='1'
  count_only=q.get('count',[''])[0]=='1'
  columns=('p.execution_order,p.team_code' if count_only else 'p.*,EXISTS(SELECT 1 FROM service_return_history AS rh WHERE rh.program_service_id=p.id AND rh.execution_order=p.execution_order) AS has_program_return' if summary else '*')
  pending=' AND '+PROGRAM_PENDING if q.get('pending',['0'])[0]=='1' else ''
  rows=c.execute(f"SELECT {columns} FROM program_services p WHERE (?='' OR p.execution_order LIKE '%'||?||'%' OR p.team_code LIKE '%'||?||'%'){pending} ORDER BY {PROGRAM_LIST_ORDER}",(term,term,term)).fetchall()
  if pending and q.get('scope',[''])[0]=='mine' and planner_group(self.user):
   belongs=group_filter(c,planner_group(self.user)); rows=[row for row in rows if belongs(row['execution_order'],row['team_code'])]
  if count_only: return send(self,200,{'total':len(rows)})
  if summary:
   services=program_summaries(c,rows)
  else:
   services=[out(c,row) for row in rows]
  if pending:
   done=executed_order_set(c)
   for record in services: record['completed_elsewhere']=record['execution_order'] in done or record.get('status')=='Executado'
  return send(self,200,{'services':services},compress=summary)

 def _get_reports_daily(self, c, q):
  try:
   date=datetime.date.fromisoformat(q.get('date',[None])[0]).isoformat()
  except (TypeError,ValueError):
   return send(self,400,{'error':'Informe uma data válida para o resumo diário.'})
  try: packs=report_packs(q)
  except InvalidRequest as error: return send(self,400,{'error':str(error)})
  c.execute('BEGIN')
  return send(self,200,meeting_report(c,date,date,packs,True))

 def _get_reports_weekly(self, c, q):
  try:
   start,end=siprog_week(q.get('start',[None])[0],q.get('end',[None])[0])
   if datetime.date.fromisoformat(start).weekday()!=0:
    raise InvalidRequest('A semana do relatório deve iniciar na segunda-feira.')
   packs=report_packs(q)
  except InvalidRequest as error:
   return send(self,400,{'error':str(error)})
  c.execute('BEGIN')
  return send(self,200,meeting_report(c,start,end,packs))

 def _get_overview(self, c, q):
  try:
   day=datetime.date.fromisoformat(q.get('date',[datetime.date.today().isoformat()])[0])
   first=day-datetime.timedelta(days=day.weekday())
   dates=[(first+datetime.timedelta(days=i)).isoformat() for i in range(7)]
  except (ValueError,OverflowError):
   return send(self,400,{'error':'Informe uma data válida.'})
  today=datetime.date.today().isoformat()
  teams=','.join('?'*len(PRIMARY_TEAMS))
  programs=c.execute(f"""SELECT program.id,program.execution_order,program.scheduled_date,program.team_code,program.status
     FROM program_services AS program
     WHERE program.scheduled_date BETWEEN ? AND ? AND program.team_code IN ({teams})
     ORDER BY program.scheduled_date,program.team_code,
      CASE WHEN program.sequence_no=0 THEN 999999 ELSE program.sequence_no END,program.id""",
   (dates[0],dates[-1],*PRIMARY_TEAMS)).fetchall()
  sources=latest_service_payloads(c,(entry['execution_order'] for entry in programs))
  days={value:0 for value in dates}
  by_status={'Executado':0,'Não executado':0,'Reprogramar':0,'Sem retorno':0,'Outro':0}
  ups_by_team={team:{value:Decimal(0) for value in dates} for team in PRIMARY_TEAMS}
  cents_by_team={team:{value:0 for value in dates} for team in PRIMARY_TEAMS}
  executed_by_team={team:{value:{'count':0,'scheduled':0,'cents':0,'excluded':0,'ups':0} for value in dates} for team in PRIMARY_TEAMS}
  prices=service_prices(c)
  excluded_values=0
  selected=[]; overdue=0
  for entry in programs:
   scheduled=entry['scheduled_date']
   days[scheduled]+=1
   source=sources.get(entry['execution_order'],{})
   quantity=str(source.get('QTD UPS','') or '').strip()
   price=price_for(prices,source.get('DESCRIÇÃO DA AÇÃO P/ DEF'))
   if price and price['program_cents'] is not None:
    cents_by_team[entry['team_code']][scheduled]+=price['program_cents']
   else:
    excluded_values+=1
   if re.fullmatch(r'[0-9]+(?:[.,][0-9]+)?',quantity):
    ups_by_team[entry['team_code']][scheduled]+=Decimal(quantity.replace(',','.'))
   status=normalize_return_status(entry['status'])
   label=status if status in by_status else ('Outro' if status else 'Sem retorno')
   by_status[label]+=1
   progress=executed_by_team[entry['team_code']][scheduled]
   progress['scheduled']+=1
   if label=='Executado':
    progress['count']+=1
    if re.fullmatch(r'[0-9]+(?:[.,][0-9]+)?',quantity):
     progress['ups']+=float(Decimal(quantity.replace(',','.')))
    if price and price['program_cents'] is not None: progress['cents']+=price['program_cents']
    else: progress['excluded']+=1
   overdue+=not status and scheduled<today
   if scheduled==day.isoformat() and len(selected)<8:
    selected.append({'id':entry['id'],'order':entry['execution_order'],'team':entry['team_code'],'status':label})
  return send(self,200,{'today':today,'days':[{'date':value,'count':count} for value,count in days.items()],
   'scheduled':len(programs),'executed':by_status['Executado'],'overdue':overdue,'day_count':days[day.isoformat()],
   'status':by_status,'services':selected,
   'price_cents_by_team':cents_by_team,'excluded_values':excluded_values,'daily_goals':TEAM_DAILY_GOALS,'executed_by_team':executed_by_team,
   'ups_by_team':{team:{date:float(value) for date,value in totals.items()} for team,totals in ups_by_team.items()}})

 def _get_calendar(self, c, q):
  start=q.get('start',[''])[0]; end=q.get('end',['']); end=end[0] if end else ''
  c.execute("BEGIN")
  rows=c.execute("SELECT * FROM program_services WHERE scheduled_date<>'' AND scheduled_date>=? AND scheduled_date<=? AND team_code IN (%s) ORDER BY scheduled_date,team_code,CASE WHEN sequence_no=0 THEN 999999 ELSE sequence_no END,id" % ','.join('?'*len(CALENDAR_TEAMS)),[start,end,*CALENDAR_TEAMS]).fetchall()
  prices=service_prices(c)
  services=calendar_rows(c,rows)
  for service in services:
   service['service_price']=price_for(prices,(service['lookup'] or {}).get('descricao'))
  send(self,200,{'services':services,'teams':CALENDAR_TEAMS,'shutdowns':shutdown_groups(c,start,end),'daily_goals':TEAM_DAILY_GOALS,'goal_workdays':TEAM_GOAL_WORKDAYS})

 def _get_elisandro_changes(self, c, q):
  try:
   start,end=siprog_week(q.get('start',[None])[0],q.get('end',[None])[0])
  except InvalidRequest as error:
   return send(self,400,{'error':str(error)})
  c.execute('BEGIN')
  return send(self,200,siprog_changes(c,start,end))

 def _get_elisandro(self, c, q):
  start=q.get('start',[''])[0]; end=q.get('end',[''])[0]
  if not re.fullmatch(r'\d{4}-\d{2}-\d{2}',start) or not re.fullmatch(r'\d{4}-\d{2}-\d{2}',end) or start>end:
   send(self,400,{'error':'Informe um período semanal válido.'})
  else:
   c.execute('BEGIN')
   scheduled=c.execute("SELECT * FROM program_services WHERE scheduled_date>=? AND scheduled_date<=? AND scheduled_date<>'' ORDER BY scheduled_date,team_code,CASE WHEN sequence_no=0 THEN 999999 ELSE sequence_no END,id",(start,end)).fetchall()
   wanted={order_text(r['execution_order']) for r in scheduled}
   ids={}
   if wanted:
    for sr in c.execute("SELECT id,execution_order FROM services WHERE TRIM(execution_order)<>''"):
     key=order_text(sr['execution_order'])
     if key in wanted: ids[key]=max(sr['id'],ids.get(key,0))
   source={order_text(r['execution_order']):payload(r) for r in c.execute("SELECT execution_order,source_payload FROM services WHERE id IN (SELECT value FROM json_each(?))",(json.dumps(list(ids.values())),))}
   result=[]
   prices=service_prices(c)
   for program in scheduled:
    os=order_text(program['execution_order'])
    data=source.get(os,{})
    def date_br(value):
     try: return datetime.date.fromisoformat(value).strftime('%d/%m/%Y')
     except (TypeError,ValueError): return value or ''
    result.append({
     'id':program['id'],
     'PLANO_MES':data.get('Pacote_Mês',''),
     'Data de inspeção':data.get('DATA INSPEÇÃO',''),
     'Ordem de inspeção':order_text(data.get('ORDEM DE INSPEÇÃO','')),
     'Prio def':data.get('PRIO DEF','') or '',
     'Classe do alvo':data.get('CLASSE DO ALVO','') or '',
     'Ordem de serviço':os,
     'Data de programação':date_br(program['scheduled_date']),
     'Equipe':program['team_code'],
     'AL':data.get('AL','') or '',
     'N° Comp':order_text(data.get('Nº COMP INSPEÇÃO','')),
     'Descrição de anomalia':data.get('DESCRIÇÃO DA AÇÃO P/ DEF','') or '',
     '_valor_servico':price_for(prices,data.get('DESCRIÇÃO DA AÇÃO P/ DEF')),
     'Barramento':order_text(data.get('BARRAMENTO',''))
    })
   send(self,200,{'rows':result,'total':len(result),'start':start,'end':end})

 def _get_program_services_bulk_preview(self, c, q):
  raw=q.get('orders',[''])[0]; orders=[]; seen=set()
  for line in raw.splitlines():
   os=order_text(line)
   if os and os not in seen: seen.add(os); orders.append(os)
  results=[]
  prices=service_prices(c)
  for os in orders:
   data=service_lookup(c,os); state=programming_state(c,os) if data else 'Não encontrada na Base de dados'; registered=state=='Já programada'; eligible=bool(data and state=='Encontrada e disponível')
   results.append({'execution_order':os,'found':bool(data),'already_registered':registered,'eligible':eligible,'state':state,'data':data,'issue':state,'open_past':open_past(c,self.user,os) if registered else None,'service_price':price_for(prices,data.get('descricao')) if data else None})
  send(self,200,{'items':results,'total':len(results),'duplicates_in_paste':len(raw.splitlines())-len(orders)})

 def _commit_google_import(self,p):
  preview_id=str(p.get('preview_id','')).strip()
  approvals=p.get('approved_updates',[])
  if not preview_id or not isinstance(approvals,list) or any(not isinstance(x,str) for x in approvals):
   return send(self,400,{'error':'Informe a prévia e a lista de ordens aprovadas.'})
  approved={order_text(x) for x in approvals if x.strip()}
  approval_key=json.dumps(sorted(approved),ensure_ascii=False)
  now=datetime.datetime.now().isoformat(timespec='seconds'); inserted=updated=linked=0
  try:
   with database() as c:
    c.execute('BEGIN IMMEDIATE')
    receipt=c.execute('SELECT user_id,approved_orders,summary FROM google_import_receipts WHERE preview_id=?',(preview_id,)).fetchone()
    if receipt:
     if receipt['user_id']!=self.user['id']:
      return send(self,403,{'error':'Esta importação pertence a outra conta.'})
     if receipt['approved_orders']!=approval_key:
      return send(self,409,{'error':'Esta importação já foi confirmada com outra seleção de ordens.'})
     return send(self,200,{**json.loads(receipt['summary']),'replayed':True})
    with _google_previews_lock: preview=_google_previews.get(preview_id)
    cutoff=datetime.datetime.now(datetime.timezone.utc)-GOOGLE_PREVIEW_TTL
    if not preview or datetime.datetime.fromisoformat(preview['created_at'])<=cutoff:
     return send(self,410,{'error':'A prévia expirou ou não existe. Faça uma nova consulta ao Google Sheets.'})
    if preview['user_id']!=self.user['id']:
     return send(self,403,{'error':'Esta prévia foi criada por outra conta.'})
    available_updates={x['execution_order'] for x in preview['items'] if x['kind']=='update'}
    if not approved.issubset(available_updates):
     return send(self,400,{'error':'A lista de atualizações aprovadas não corresponde à prévia.'})
    selected=[x for x in preview['items'] if x['kind']=='new' or (x['kind']=='update' and x['execution_order'] in approved)]
    if not selected:
     return send(self,400,{'error':'Não há novas ordens ou alterações aprovadas para gravar.'})
    actor=require_operator(c)
    # Confere se nenhum registro foi alterado entre a prévia e a confirmação.
    for item in selected:
     current=c.execute('SELECT * FROM services WHERE TRIM(execution_order)=? ORDER BY id DESC LIMIT 1',(item['execution_order'],)).fetchone()
     if item['kind']=='new':
      if current: raise ValueError(f"A ordem {item['execution_order']} já entrou na base após esta prévia. Consulte novamente.")
      continue
     if item.get('replaces'):
      if current: raise ValueError(f"A ordem {item['execution_order']} já entrou na base após esta prévia. Consulte novamente.")
      current=latest_service(c,item['replaces'])
     if not current: raise ValueError(f"A ordem {item['execution_order']} mudou desde a prévia. Consulte novamente.")
     current_payload=payload(current)
     for key,expected in item.get('_old_snapshot',{}).items():
      if str(current_payload.get(key,'') or '')!=expected: raise ValueError(f"A ordem {item['execution_order']} foi alterada por outra pessoa após a prévia. Consulte novamente antes de gravar.")
    cur=c.execute('INSERT INTO import_batches(file_name,sheet_name,total_rows,created_at,imported_by) VALUES(?,?,?,?,?)',(f"Google Sheets — {preview['spreadsheet_id'][:12]}",preview['sheet_title'],len(selected),now,actor)); bid=cur.lastrowid
    for item in selected:
     data={str(k):str(v or '').strip() for k,v in item['data'].items()}; os=order_text(item['execution_order']); data['ORDEM DE EXECUÇÃO']=os
     if item.get('replaces'): replace_provisional_order(c,item['replaces'],os)
     oldrow=latest_service(c,os)
     if oldrow:
      old=payload(oldrow); merged=dict(old); merged.update({k:v for k,v in data.items() if v!=''})
      # QTD UPS é um campo quantitativo novo; não deve ser confundido com
      # o antigo STATUS EXECUÇÃO nem gravado no campo legado execution_status.
      c.execute('UPDATE services SET source_payload=?,execution_order=?,inspection_order=?,indexing=?,inspection_date=?,busbar=?,district=? WHERE id=?',(json.dumps(merged,ensure_ascii=False),os,str(merged.get('ORDEM DE INSPEÇÃO') or ''),str(merged.get('INDEXAÇÃO') or ''),str(merged.get('DATA INSPEÇÃO') or ''),str(merged.get('BARRAMENTO') or ''),str(merged.get('CONJUNTO') or ''),oldrow['id']))
      c.execute('INSERT INTO service_edit_history(execution_order,old_payload,new_payload,changed_by,changed_at,change_type) VALUES(?,?,?,?,?,?)',(os,json.dumps(old,ensure_ascii=False),json.dumps(merged,ensure_ascii=False),actor,now,'Atualização confirmada do Google Sheets')); updated+=1
     else:
      c.execute('INSERT INTO services(batch_id,source_row,source_payload,execution_order,inspection_order,indexing,inspection_date,busbar,district,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?)',(bid,inserted+1,json.dumps(data,ensure_ascii=False),os,str(data.get('ORDEM DE INSPEÇÃO') or ''),str(data.get('INDEXAÇÃO') or ''),str(data.get('DATA INSPEÇÃO') or ''),str(data.get('BARRAMENTO') or ''),str(data.get('CONJUNTO') or ''),now)); inserted+=1
     pkg=str(data.get('Pacote_Mês') or '').strip()
     if pkg:
      c.execute('INSERT OR IGNORE INTO service_plan_links(execution_order,package_month,created_at) VALUES(?,?,?)',(os,pkg,now)); linked+=c.execute('SELECT changes()').fetchone()[0]
    c.execute('UPDATE import_batches SET total_rows=? WHERE id=?',(inserted+updated,bid))
    counts={'inserted':inserted,'updated':updated,'same':preview['counts']['same_count'],'invalid':preview['counts']['invalid_count'],'duplicates':preview['counts']['duplicate_count'],'skipped_updates':preview['counts']['changed_count']-updated,'plan_links_added':linked}
    set_app_setting(c,'google_sheets_last_sync_at',now); set_app_setting(c,'google_sheets_last_sync_by',actor); set_app_setting(c,'google_sheets_last_sync_counts',json.dumps(counts,ensure_ascii=False))
    result={'ok':True,**counts,'batch_id':bid,'sheet_title':preview['sheet_title']}
    c.execute('''INSERT INTO google_import_receipts
     (preview_id,user_id,batch_id,approved_orders,applied_by,applied_at,summary)
     VALUES(?,?,?,?,?,?,?)''',
     (preview_id,self.user['id'],bid,approval_key,actor,now,json.dumps(result,ensure_ascii=False)))
  except ValueError as exc: return send(self,409,{'error':str(exc)})
  with _google_previews_lock: _google_previews.pop(preview_id,None)
  return send(self,200,result)

 def do_POST(self):
  path=urlparse(self.path).path
  if not self._valid_origin(): return
  try:
   p=self._json()
   if path=='/api/auth/setup':
    return self._post_auth_setup(p)
   if path=='/api/auth/register':
    return self._post_auth_register(p)
   if path=='/api/auth/login':
    return self._post_auth_login(p)
   if path=='/api/auth/logout':
    return self._post_auth_logout()
   if not self._authorize() or not self._profile_access('POST',path): return
   if path=='/api/presence/offline':
    LAST_SEEN.pop(self.user['id'],None); return send(self,200,{'ok':True})
   if path=='/api/finance/close':
    return self._post_finance_close(p)
   if path in ('/api/finance/services','/api/finance/services/remove'):
    return self._post_finance_services(path, p)
   if path=='/api/finance/reopen':
    return self._post_finance_reopen(p)
   if path=='/api/admin/recover-operation':
    if not self._require_admin(): return
    with database() as c:
     error=recover_change(c,self.user,p)
     if error:
      c.rollback()
      return send(self,409,{'error':error})
    return send(self,200,{'ok':True})
   if path=='/api/admin/restart-notice':
    return self._post_admin_restart_notice(p)
   if path=='/api/admin/chat/read':
    return self._post_admin_chat_read(p)
   if path=='/api/admin/chat/clear':
    return self._post_admin_chat_clear()
   if path=='/api/admin/tutorial/reset':
    if not self._require_admin(): return
    uid=p.get('user_id')
    if type(uid) is not int: raise InvalidRequest('Selecione uma conta.')
    with database() as c: c.execute('DELETE FROM account_tutorial WHERE user_id=?',(uid,))
    return send(self,200,{'ok':True})
   if path=='/api/admin/security/revoke':
    return self._post_admin_security_revoke(p)
   if path=='/api/admin/chat':
    return self._post_admin_chat(p)
   if path=='/api/assistant':
    return self._post_assistant(p)
   if path=='/api/admin/agent/run':
    if not self._require_admin(): return
    flag=DATA_DIR/'agent_request.flag'
    if not flag.exists(): flag.touch()
    return send(self,202,{'ok':True,'pending':True})

   if path=='/api/account/tutorial':
    return self._post_account_tutorial(p)
   if path=='/api/account/appearance':
    return self._post_account_appearance(p)
   if path=='/api/account/avatar':
    return self._post_account_avatar(p)
   if path=='/api/feedback':
    return self._post_feedback(p)
   if path=='/api/help/ask':
    text,team=p.get('text'),p.get('team','')
    if not isinstance(text,str) or not 1<=len(text.strip())<=300 or not isinstance(team,str) or not re.fullmatch(r'(RS-OSO-[PVTO][0-9]{3}M)?',team): raise InvalidRequest('Escreva a pergunta, com até 300 letras.')
    with database() as c: return send(self,200,help_answer(c,self.user,text.strip(),team))
   if path=='/api/feedback/message':
    return self._post_feedback_message(p)
   if path=='/api/admin/triage':
    if not self._require_admin(): return
    if type(p.get('enabled')) is not bool: raise InvalidRequest('Pedido inválido.')
    with database() as c: set_app_setting(c,'triage_enabled','1' if p['enabled'] else '0')
    return send(self,200,{'ok':True,'bot':p['enabled']})

   if path in ('/api/services/exclude','/api/services/restore') and not self._require_admin(): return
   if path=='/api/program-services/selection':
    return self._post_program_services_selection(p)
   if path=='/api/auth/change-password':
    return self._post_auth_change_password(p)
   if path.startswith('/api/admin/') and not self._require_admin(): return
   if path.startswith('/api/google-sheets/') and not self._require_admin(): return
   if path=='/api/services/geo-novo':
    return self._post_services_geo_novo(p)
   if path=='/api/services/exclude':
    return self._post_services_exclude(p)
   if path=='/api/services/restore':
    return self._post_services_restore(p)
   if path=='/api/google-sheets/configure':
    return self._post_google_sheets_configure(p)
   if path=='/api/google-sheets/ancillary/preview':
    return self._post_google_sheets_ancillary_preview()
   if path=='/api/google-sheets/ancillary/commit':
    return self._post_google_sheets_ancillary_commit(p)
   if path.startswith('/api/google-sheets/program-sync/') and datetime.date.today()>=PROGRAM_SHEET_END:
    return send(self,409,{'error':'A programação agora é feita só no sistema. A planilha não altera mais o Cadastro de Serviços.'})
   if path=='/api/google-sheets/program-sync/preview':
    return self._post_google_sheets_program_sync_preview()
   if path=='/api/google-sheets/program-sync/commit':
    return self._post_google_sheets_program_sync_commit(p)
   if path=='/api/google-sheets/preview':
    return self._post_google_sheets_preview()
   if path=='/api/google-sheets/commit': return self._commit_google_import(p)
   admin_match=re.match(r'^/api/admin/users/(\d+)/(approve|reject|status|role|reset-password)$',path)
   if admin_match:
    return self._post_admin_user_action(admin_match, p)
   if path=='/api/admin/users':
    return self._post_admin_users(p)
   if path=='/api/extra-demands/bulk':
    return self._post_extra_demands_bulk(p)
   if path=='/api/extra-demands':
    return self._post_extra_demands(p)
   if path=='/api/extra-demands/cities':
    return self._post_extra_demands_cities(p)
   if path in ('/api/efficiency/import','/api/efficiency/target'):
    return self._post_efficiency(path, p)
   if path=='/api/sheet-check':
    if not self._require_admin(): return
    if not sheet_check_active(): return send(self,409,{'error':'A conferência com a planilha terminou com o lançamento oficial.'})
    return send(self,200,{'active':True,'result':run_sheet_check()})
   if path=='/api/unavailabilities': return self._save_unavailability(p)
   if path=='/api/calendar/reorder':
    return self._post_calendar_reorder(p)
   if path=='/api/base/bulk-preview':
    return self._post_base_bulk_preview(p)
   if path=='/api/settings': return send(self,405,{'error':'A identificação agora vem da conta autenticada.'})
   if path=='/api/base/bulk-save':
    return self._post_base_bulk_save(p)
   if path=='/api/import':
    return self._post_import(p)
   if path=='/api/teams':
    return self._post_teams(p)
   if path=='/api/services/return':
    return self._post_services_return(p)
   if path=='/api/services/return-bulk':
    return self._post_services_return_bulk(p)
   if path=='/api/elisandro/export':
    return self._post_elisandro_export(p)
   if path=='/api/planner-handoffs/return':
    order=order_text(p.get('execution_order','')); note=str(p.get('note') or '').strip()[:500]
    with database() as c:
     c.execute('BEGIN IMMEDIATE'); give_back(c,self.user,order,note)
    return send(self,200,{'ok':True})
   if path=='/api/program-services/unschedule':
    if 'items' in p: return self._unschedule_programs(programming_items(p))
    sid=p.get('id'); revision=p.get('revision')
    if type(sid) is not int or type(revision) is not int:
     return send(self,400,{'error':'Informe a programação e sua revisão.'})
    return self._unschedule_programs({sid:revision})
   if path=='/api/program-services/bulk-edit':
    return self._post_program_services_bulk_edit(p)
   if path=='/api/program-services/change-dates':
    return self._post_program_services_change_dates(p)
   if path=='/api/program-services/schedule-pending':
    return self._post_program_services_schedule_pending(p)
   if path=='/api/program-services/bulk':
    return self._post_program_services_bulk(p)
   if path=='/api/program-services':
    return self._post_program_services(p)
   return send(self,404,{'error':'Rota não encontrada.'})
  except InvalidRequest as e: return send(self,400,{'error':str(e)})
  except Exception: return self._internal_error()

 def _post_auth_setup(self, p):
  if self.client_address[0] not in ('127.0.0.1','::1'): return send(self,403,{'error':'A criação do primeiro administrador só pode ser feita no próprio computador servidor, usando http://localhost:8766.'})
  name=str(p.get('display_name','')).strip(); username=str(p.get('username','')).strip(); password=str(p.get('password','')); confirm=str(p.get('confirm_password',''))
  try: valid_credentials(name,username,password)
  except ValueError as e: return send(self,400,{'error':str(e)})
  if password!=confirm: return send(self,400,{'error':'As senhas não conferem.'})
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   if c.execute('SELECT COUNT(*) n FROM app_users').fetchone()['n']:
    c.rollback(); return send(self,409,{'error':'A configuração inicial já foi concluída.'})
   cur=c.execute("INSERT INTO app_users(display_name,username,password_hash,role,status,created_at,approved_at,is_primary) VALUES(?,?,?,'admin','active',?,?,1)",(name,username,password_hash(password),datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')))
   user_id=cur.lastrowid; token,expires=create_session(c,user_id)
  self._set_session_cookie(token)
  return send(self,201,{'ok':True,'user':{'id':user_id,'display_name':name,'username':username,'role':'admin'}})

 def _post_auth_register(self, p):
  if not auth_attempt(('register',self.client_address[0]),10): return send(self,429,{'error':'Aguarde antes de solicitar outro cadastro.'})
  if ADMIN_ONLY_FLAG.is_file(): return send(self,403,{'error':'Solicitações de cadastro pausadas. Procure um administrador.'})
  name=str(p.get('display_name','')).strip(); username=str(p.get('username','')).strip(); password=str(p.get('password','')); confirm=str(p.get('confirm_password',''))
  try: valid_credentials(name,username,password)
  except ValueError as e: return send(self,400,{'error':str(e)})
  if password!=confirm: return send(self,400,{'error':'As senhas não conferem.'})
  with database() as c:
   if c.execute('SELECT COUNT(*) n FROM app_users').fetchone()['n']==0:
    return send(self,409,{'error':'O primeiro administrador ainda precisa ser configurado localmente no servidor.'})
   try: c.execute("INSERT INTO app_users(display_name,username,password_hash,role,status,created_at) VALUES(?,?,?,NULL,'pending',?)",(name,username,password_hash(password),datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')))
   except sqlite3.IntegrityError: return send(self,409,{'error':'Esse login já está cadastrado ou possui uma solicitação pendente.'})
  return send(self,201,{'ok':True,'pending':True,'message':'Solicitação enviada. Aguarde a aprovação de um administrador.'})

 def _post_auth_login(self, p):
  username=str(p.get('username','')).strip(); password=str(p.get('password',''))
  identity=('login',self.client_address[0],username.casefold()[:100])
  account_identity=('login-account',username.casefold()[:100])
  if not auth_attempt(('login-ip',self.client_address[0]),30) or not auth_attempt(identity,8) or not auth_attempt(account_identity,15):
   if auth_attempt(('login-block-log',self.client_address[0]),1):
    with database() as c: security_event(c,'login_bloqueado',self.client_address[0])
   return send(self,429,{'error':'Muitas tentativas. Aguarde cinco minutos e tente novamente.'})
  if not login_ready():
   LOGGER.critical('Conferência de senhas indisponível neste processo; o servidor precisa ser reiniciado.')
   return send(self,503,{'error':'O servidor não está conseguindo conferir senhas. A sua senha não mudou: avise o administrador e tente de novo em alguns minutos.'})
  with database() as c:
   row=c.execute('SELECT * FROM app_users WHERE username=? COLLATE NOCASE',(username,)).fetchone()
   if not row or not verify_password(password,row['password_hash']):
    security_event(c,'login_falhou',self.client_address[0],row['id'] if row else None)
    return send(self,401,{'error':'Login ou senha incorretos.'})
   if row['status']=='pending': return send(self,403,{'error':'Seu cadastro ainda está aguardando aprovação de um administrador.'})
   if row['status']!='active': return send(self,403,{'error':'Esta conta está desativada ou não foi aprovada. Procure um administrador.'})
   if ADMIN_ONLY_FLAG.is_file() and row['role']!='admin':
    return send(self,403,{'error':ADMIN_ONLY_MESSAGE})
   token,expires=create_session(c,row['id']); user={**account_profile(row),'avatar_version':avatar_versions().get(row['id'],0)}
   security_event(c,'login_sucesso',self.client_address[0],row['id'])
   with _auth_attempts_lock:
    _auth_attempts.pop(identity,None); _auth_attempts.pop(account_identity,None)
  self._set_session_cookie(token)
  return send(self,200,{'ok':True,'user':user})

 def _post_auth_logout(self):
  token_hash=getattr(self,'session_token_hash',None) or hashlib.sha256(self._cookie_token().encode()).hexdigest()
  with database() as c:
   session=c.execute('SELECT user_id FROM app_sessions WHERE token_hash=?',(token_hash,)).fetchone()
   c.execute('DELETE FROM app_sessions WHERE token_hash=?',(token_hash,))
   if session: security_event(c,'logout',self.client_address[0],session['user_id'])
  if session: LAST_SEEN.pop(session['user_id'],None)
  self._clear_session_cookie(); return send(self,200,{'ok':True})

 def _post_finance_close(self, p):
  if not self._require_finance(): return
  lines=self._finance_lines()
  if lines is None: return
  # Com a leitura guardada o valor pode estar velho: fechar espera a planilha voltar.
  if 'previsto' in _sheet_saved: return send(self,503,{'error':'O Google não está respondendo. Para não gravar um valor antigo, feche as ordens quando a planilha voltar.'})
  try:
   with database() as c:
    ensure_finance(c); c.commit(); c.execute('BEGIN IMMEDIATE')
    total=finance_close(c,p.get('items'),self.user['display_name'],lines)
  except FinanceConflict as error: return send(self,409,{'error':str(error)})
  return send(self,200,{'closed':total})

 def _post_finance_services(self, path, p):
  if not self._require_finance(): return
  lines=[] if path.endswith('/remove') else self._finance_lines()
  if lines is None: return
  try:
   with database() as c:
    ensure_finance(c); c.commit(); c.execute('BEGIN IMMEDIATE')
    if path.endswith('/remove'): finance_remove_service(c,p.get('id'),self.user['display_name'])
    else: finance_add_service(c,p,self.user['display_name'],lines)
  except FinanceConflict as error: return send(self,409,{'error':str(error)})
  return send(self,200,{'ok':True})

 def _post_finance_reopen(self, p):
  if not self._require_admin(): return
  reason=str(p.get('reason') or '').strip()[:300]
  if type(p.get('id')) is not int or not reason: raise InvalidRequest('Informe o motivo da reabertura.')
  with database() as c:
   ensure_finance(c)
   changed=c.execute("UPDATE finance_closings SET reopened_by=?,reopened_at=?,reopen_reason=? WHERE id=? AND reopened_at=''",(self.user['display_name'],datetime.datetime.now().isoformat(timespec='seconds'),reason,p['id'])).rowcount
  if not changed: return send(self,409,{'error':'Este fechamento já foi reaberto.'})
  return send(self,200,{'ok':True})

 def _post_admin_restart_notice(self, p):
  if not self._require_admin(): return
  minutes=p.get('minutes')
  if type(minutes) is not int or not 0<=minutes<=60: raise InvalidRequest('Informe de 1 a 60 minutos.')
  announce_restart(minutes)
  LOGGER.info('Aviso de reinício: %s min, por usuário %s',minutes,self.user['id'])
  return send(self,200,{'restart_in':restart_in()})

 def _post_admin_chat_read(self, p):
  if not self._require_admin(): return
  last_id=p.get('last_id')
  if type(last_id) is not int or last_id<0: raise InvalidRequest('Mensagem inválida.')
  ticket=p.get('ticket')
  if ticket is not None and (type(ticket) is not int or not 0<ticket<2**63): raise InvalidRequest('Chamado inválido.')
  with database() as c:
   ensure_chat_reads(c)
   # Nunca marca além da última mensagem existente nem volta para trás.
   for channel in [f'ticket:{ticket}'] if ticket else [p['channel']] if p.get('channel') in CHAT_CHANNELS else CHAT_CHANNELS:
    c.execute('''INSERT INTO admin_chat_seen(user_id,channel,last_id) VALUES(?,?,MIN(?,(SELECT COALESCE(MAX(id),0) FROM admin_chat)))
       ON CONFLICT(user_id,channel) DO UPDATE SET last_id=MAX(last_id,excluded.last_id)''',(self.user['id'],channel,last_id))
  return send(self,200,{'ok':True})

 def _post_admin_chat_clear(self):
  if not self._require_admin(): return
  with database() as c:
   ensure_admin_chat(c)
   c.execute("DELETE FROM report_images WHERE message_id IN (SELECT id FROM admin_chat WHERE channel='talk')")
   removed=c.execute("DELETE FROM admin_chat WHERE channel='talk'").rowcount
   set_app_setting(c,'admin_chat_epoch',datetime.datetime.now().isoformat(timespec='seconds'))
   chat_notice(c,f"{self.user['display_name']} limpou a conversa.")
  return send(self,200,{'removed':removed})

 def _post_admin_security_revoke(self, p):
  if not self._require_admin(): return
  uid=p.get('user_id')
  if type(uid) is not int or uid<=0 or uid==self.user['id']: raise InvalidRequest('Selecione outra conta ativa.')
  with database() as c:
   if not c.execute("SELECT 1 FROM app_users WHERE id=? AND status='active'",(uid,)).fetchone():
    return send(self,404,{'error':'Conta não encontrada.'})
   ended=c.execute('DELETE FROM app_sessions WHERE user_id=?',(uid,)).rowcount
   security_event(c,'sessoes_encerradas',self.client_address[0],uid)
  return send(self,200,{'ended':ended})

 def _post_admin_chat(self, p):
  if not self._require_admin(): return
  images=report_images(p.get('images')); text=str(p.get('text') or '').strip() or (IMAGE_ONLY if images else '')
  if not text or len(text)>2000: raise InvalidRequest('Escreva uma mensagem de até 2000 caracteres.')
  if images and text.startswith('/'): raise InvalidRequest('Comandos não aceitam imagem. Envie a imagem em uma mensagem.')
  channel=p.get('channel','talk')
  if channel not in CHAT_CHANNELS: raise InvalidRequest('Canal inválido.')
  with database() as c:
   ensure_admin_chat(c)
   # A resposta do comando vai só para quem pediu; o que muda num chamado aparece para todos no canal dele.
   if text.startswith('/'): result={'reply':chat_command(c,self.user,text),'at':datetime.datetime.now().isoformat(timespec='seconds')}
   else:
    about=re.match(r'#([0-9]{1,9})\b',text) if channel=='tickets' else None
    fid=int(about[1]) if about and c.execute('SELECT 1 FROM user_feedback WHERE id=?',(int(about[1]),)).fetchone() else None
    result={'id':c.execute('INSERT INTO admin_chat(user_id,author,text,created_at,feedback_id,channel) VALUES(?,?,?,?,?,?)',
     (self.user['id'],self.user['display_name'],text,datetime.datetime.now().isoformat(timespec='seconds'),fid,channel)).lastrowid}
    save_report_images(c,images,self.user['id'],message_id=result['id'])
  return send(self,200,result)

 def _post_assistant(self, p):
  if not self._require_primary(): return
  now=datetime.datetime.now().isoformat(timespec='seconds')
  with database() as c:
   if type(p.get('enabled')) is bool:
    set_app_setting(c,'assistant_enabled','1' if p['enabled'] else '0'); set_app_setting(c,'assistant_changed_at',now)
   elif type(p.get('entry')) is int and isinstance(p.get('note'),str):
    if not c.execute('UPDATE assistant_log SET note=?,noted_at=? WHERE id=?',(p['note'].strip()[:1000],now,p['entry'])).rowcount: return send(self,404,{'error':'Registro não encontrado.'})
   else: return send(self,400,{'error':'Pedido inválido.'})
   state=assistant_state(c)
  # Responde só depois de gravar: quem consultar em seguida já vê o botão como ficou.
  return send(self,200,state)

 def _post_account_tutorial(self, p):
  action=p.get('action')
  if action not in ('done','later','dismiss'): raise InvalidRequest('Pedido inválido.')
  with database() as c:
   # A mesma aula concluída duas vezes na mesma entrada, por clique repetido, conta uma.
   current=tutorial_state(c,self.user['id'],self.session_token_hash)
   c.execute('''INSERT INTO account_tutorial(user_id,done,dismissed,last_session,updated_at) VALUES(?,?,?,?,?)
      ON CONFLICT(user_id) DO UPDATE SET done=excluded.done,dismissed=MAX(dismissed,excluded.dismissed),last_session=excluded.last_session,updated_at=excluded.updated_at''',
    (self.user['id'],min(TUTORIAL_LESSONS,current['done']+(action=='done' and current['show'])),int(action=='dismiss'),self.session_token_hash,datetime.datetime.now().isoformat(timespec='seconds')))
   state=tutorial_state(c,self.user['id'],self.session_token_hash)
  return send(self,200,state)

 def _post_account_appearance(self, p):
  """Tema, cores e letra da própria conta. Só entram valores conhecidos."""
  data={key:p.get(key) for key in APPEARANCE_CHOICES}
  if any(not isinstance(value,str) or value not in APPEARANCE_CHOICES[key] for key,value in data.items()): raise InvalidRequest('Aparência inválida.')
  accent,contrast=p.get('accent'),p.get('contrast')
  if not isinstance(accent,str) or not re.fullmatch(r'(#[0-9a-f]{6})?',accent) or not isinstance(contrast,bool): raise InvalidRequest('Aparência inválida.')
  data.update(accent=accent,contrast=contrast)
  with database() as c:
   c.execute('INSERT INTO account_appearance(user_id,data,updated_at) VALUES(?,?,?) ON CONFLICT(user_id) DO UPDATE SET data=excluded.data,updated_at=excluded.updated_at',
    (self.user['id'],json.dumps(data),datetime.datetime.now().isoformat(timespec='seconds')))
  return send(self,200,{'ok':True})

 def _post_account_avatar(self, p):
  image=p.get('image')
  if not isinstance(image,str): raise InvalidRequest('Envie a foto.')
  target=AVATAR_DIR/f"{self.user['id']}.jpg"
  if not image:
   target.unlink(missing_ok=True); return send(self,200,{'ok':True})
  try: data=base64.b64decode(image.split(',',1)[-1],validate=True)
  except ValueError: raise InvalidRequest('Foto inválida.') from None
  if not data.startswith(b'\xff\xd8\xff') or len(data)>AVATAR_MAX: raise InvalidRequest('Use uma foto JPG de até 400 KB.')
  AVATAR_DIR.mkdir(parents=True,exist_ok=True)
  temp=target.with_suffix('.tmp'); temp.write_bytes(data); temp.replace(target)
  return send(self,200,{'ok':True})

 def _post_feedback(self, p):
  kind=p.get('kind')
  title=p.get('title')
  description=p.get('description')
  module=p.get('module')
  if (kind not in ('problem','improvement') or not isinstance(title,str)
   or not 1<=len(title.strip())<=120 or not isinstance(description,str)
   or not 1<=len(description.strip())<=4000 or not isinstance(module,str) or len(module)>80):
   return send(self,400,{'error':'Confira o tipo, o título e a descrição do relato.'})
  images=report_images(p.get('images'))
  with database() as c:
   fid=c.execute('INSERT INTO user_feedback(author,module,kind,title,description,created_at,author_user_id) VALUES(?,?,?,?,?,?,?)',
    (self.user['display_name'],module.strip(),kind,title.strip(),description.strip(),
     datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),self.user['id'])).lastrowid
   save_report_images(c,images,self.user['id'],feedback_id=fid)
   # O diagnóstico ajuda, mas nunca impede o chamado de ser aberto.
   try: c.execute('UPDATE user_feedback SET diagnostic=? WHERE id=?',(json.dumps(feedback_diagnostic(c,self.user,title,description,p.get('client')),ensure_ascii=False),fid))
   except Exception: LOGGER.exception('Falha ao montar o diagnóstico do relato %s',fid)
   summary=''; answer=[]
   # O bot também nunca impede: se ele falhar, o chamado segue como antes.
   if triage_enabled(c):
    try:
     c.execute('SAVEPOINT triage'); summary='\n'+triage_open(c,self.user,fid,len(images)); c.execute('RELEASE triage')
     answer=with_messages(c,[{'id':fid}])[0]['messages']
    except Exception: summary=''; c.execute('ROLLBACK TO triage'); LOGGER.exception('Falha na triagem do relato %s',fid)
   triage=c.execute('SELECT triage FROM user_feedback WHERE id=?',(fid,)).fetchone()['triage']
   chat_notice(c,f"Novo relato #{fid} ({'problema' if kind=='problem' else 'melhoria'}{' · '+module.strip() if module.strip() else ''}) de {self.user['display_name']}: {title.strip()}. Quem assume?{summary}",fid)
  return send(self,201,{'ok':True,'id':fid,'messages':answer,'triage':triage})

 def _post_feedback_message(self, p):
  fid,text,solved=p.get('id'),p.get('text'),p.get('solved',False)
  if type(fid) is not int or not 0<fid<2**63 or not isinstance(text,str) or not 1<=len(text.strip())<=2000 or type(solved) is not bool: raise InvalidRequest('Escreva a resposta, com até 2.000 letras.')
  images=report_images(p.get('images')); text=text.strip()
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   ticket=c.execute('SELECT * FROM user_feedback WHERE id=? AND author_user_id=?',(fid,self.user['id'])).fetchone()
   if not ticket: return send(self,404,{'error':'Relato não encontrado.'})
   if c.execute('SELECT COUNT(*) FROM feedback_messages WHERE feedback_id=? AND user_id<>0',(fid,)).fetchone()[0]>=30: return send(self,409,{'error':'Este chamado já tem muitas mensagens. Abra um novo.'})
   now=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
   c.execute('INSERT INTO feedback_messages(feedback_id,user_id,author,text,created_at) VALUES(?,?,?,?,?)',(fid,self.user['id'],self.user['display_name'],text,now))
   save_report_images(c,images,self.user['id'],feedback_id=fid); c.execute('UPDATE user_feedback SET updated_at=? WHERE id=?',(now,fid))
   notice=f"{self.user['display_name']} respondeu no relato #{fid}: {text[:300]}"
   if triage_enabled(c):
    try:
     c.execute('SAVEPOINT triage'); notice=triage_reply(c,self.user,ticket,text,solved,c.execute('SELECT COUNT(*) FROM report_images WHERE feedback_id=?',(fid,)).fetchone()[0]); c.execute('RELEASE triage')
    except Exception: c.execute('ROLLBACK TO triage'); LOGGER.exception('Falha na triagem da resposta ao relato %s',fid)
   chat_notice(c,notice,fid)
   item=with_messages(c,with_images(c,c.execute('SELECT id,triage FROM user_feedback WHERE id=?',(fid,)).fetchall()))[0]
  return send(self,201,{'ok':True,**item})

 def _post_program_services_selection(self, p):
  ids=p.get('ids')
  if not isinstance(ids,list) or not ids or any(type(value) is not int or not 0<value<2**63 for value in ids):
   return send(self,400,{'error':'Seleção de programações inválida.'})
  with database() as c:
   rows=c.execute('''SELECT p.id,p.execution_order,p.scheduled_date,p.revision,p.team_code,p.authorization,p.shutdown_mode,p.support_teams,p.status,p.reason,p.observation
      FROM json_each(?) selected JOIN program_services p ON p.id=selected.value ORDER BY selected.key''',(json.dumps(ids),)).fetchall()
  if len(rows)!=len(ids): return send(self,409,{'error':'A seleção mudou. Atualize a lista e tente novamente.'})
  if len(rows)==1 and p.get('watch') is True:
   row=rows[0]
   if not self._teams_allowed(row['team_code']): return
   if self.user.get('profile') and not {'returns','planning'}.intersection(self.user['write_modules']):
    return send(self,403,{'error':'Seu perfil não permite edição.'})
   return send(self,200,{'revision':row['revision'],'other':editing_elsewhere(row['id'],self.user['id'],time.monotonic())})
  return send(self,200,{'services':[dict(row) for row in rows]},compress=True)

 def _post_auth_change_password(self, p):
  current=str(p.get('current_password','')); new=str(p.get('new_password','')); confirm=str(p.get('confirm_password',''))
  if len(new)<12: return send(self,400,{'error':'A nova senha deve ter pelo menos 12 caracteres.'})
  if new!=confirm: return send(self,400,{'error':'As novas senhas não conferem.'})
  with database() as c:
   row=c.execute('SELECT password_hash FROM app_users WHERE id=?',(self.user['id'],)).fetchone()
   if not row or not verify_password(current,row['password_hash']): return send(self,400,{'error':'A senha atual está incorreta.'})
   c.execute('UPDATE app_users SET password_hash=? WHERE id=?',(password_hash(new),self.user['id']))
   c.execute('DELETE FROM app_sessions WHERE user_id=? AND token_hash<>?',(self.user['id'],getattr(self,'session_token_hash','')))
  return send(self,200,{'ok':True})

 def _post_services_geo_novo(self, p):
  os=order_text(p.get('execution_order',''))
  value=str(p.get('geo_novo','') or '').strip()
  if not os: return send(self,400,{'error':'Informe uma Ordem de Execução válida.'})
  try:
   with database() as c:
    actor=require_operator(c)
    source_rows=c.execute('SELECT id,source_payload FROM services WHERE TRIM(execution_order)=? ORDER BY id DESC',(os,)).fetchall()
    if not source_rows: return send(self,404,{'error':'Ordem não encontrada na Base de Dados.'})
    latest=payload(source_rows[0]); old_value=str(latest.get('GEO NOVO') or '').strip()
    if old_value==value:
     return send(self,200,{'ok':True,'execution_order':os,'geo_novo':value,'changed':False})
    old_snapshot={'GEO NOVO':old_value}; new_snapshot={'GEO NOVO':value}
    for source_row in source_rows:
     data=payload(source_row); data['GEO NOVO']=value
     c.execute('UPDATE services SET source_payload=? WHERE id=?',(json.dumps(data,ensure_ascii=False),source_row['id']))
    now=datetime.datetime.now().isoformat(timespec='seconds')
    c.execute('INSERT INTO service_edit_history(execution_order,old_payload,new_payload,changed_by,changed_at,change_type) VALUES(?,?,?,?,?,?)',(os,json.dumps(old_snapshot,ensure_ascii=False),json.dumps(new_snapshot,ensure_ascii=False),actor,now,'geo_novo'))
   return send(self,200,{'ok':True,'execution_order':os,'geo_novo':value,'changed':True,'changed_by':actor,'changed_at':now})
  except Exception as e:
   return self._internal_error()

 def _post_services_exclude(self, p):
  os=order_text(p.get('execution_order',''))
  if not os: return send(self,400,{'error':'Informe uma Ordem de Execução válida.'})
  try:
   with database() as c:
    actor=require_operator(c)
    exists=c.execute("SELECT 1 FROM services WHERE TRIM(execution_order)=? LIMIT 1",(os,)).fetchone()
    if not exists: return send(self,404,{'error':'Ordem não encontrada na Base de Dados.'})
    if c.execute('SELECT 1 FROM service_base_exclusions WHERE execution_order=?',(os,)).fetchone():
     return send(self,409,{'error':'Esta ordem já foi excluída da Base de Dados.'})
    now=datetime.datetime.now().isoformat(timespec='seconds')
    reason='Exclusão administrativa da listagem da Base de Dados. Cadastro de Serviços e Calendário preservados.'
    c.execute('INSERT INTO service_base_exclusions(execution_order,excluded_by,excluded_at,reason) VALUES(?,?,?,?)',(os,actor,now,reason))
   return send(self,200,{'ok':True,'execution_order':os,'excluded_by':actor,'excluded_at':now,'message':'Ordem excluída somente da Base de Dados. Cadastro de Serviços e Calendário foram preservados.'})
  except sqlite3.IntegrityError:
   return send(self,409,{'error':'Esta ordem já foi excluída da Base de Dados.'})
  except Exception as e:
   return self._internal_error()

 def _post_services_restore(self, p):
  os=order_text(p.get('execution_order',''))
  if not os: return send(self,400,{'error':'Informe uma Ordem de Execução válida.'})
  try:
   with database() as c:
    actor=require_operator(c)
    exclusion=c.execute('SELECT * FROM service_base_exclusions WHERE execution_order=?',(os,)).fetchone()
    if not exclusion: return send(self,404,{'error':'Esta ordem não consta entre as excluídas da Base de Dados.'})
    now=datetime.datetime.now().isoformat(timespec='seconds')
    old_snapshot={'base_status':'Excluída','reason':exclusion['reason']}
    new_snapshot={'base_status':'Ativa','reason':'Restaurada à Base de Dados'}
    # Preserve both sides of the administrative event in the permanent order history.
    c.execute('INSERT INTO service_edit_history(execution_order,old_payload,new_payload,changed_by,changed_at,change_type) VALUES(?,?,?,?,?,?)',(os,json.dumps({'base_status':'Ativa'},ensure_ascii=False),json.dumps(old_snapshot,ensure_ascii=False),exclusion['excluded_by'],exclusion['excluded_at'],'base_exclusion'))
    c.execute('INSERT INTO service_edit_history(execution_order,old_payload,new_payload,changed_by,changed_at,change_type) VALUES(?,?,?,?,?,?)',(os,json.dumps(old_snapshot,ensure_ascii=False),json.dumps(new_snapshot,ensure_ascii=False),actor,now,'base_restore'))
    c.execute('DELETE FROM service_base_exclusions WHERE execution_order=?',(os,))
   return send(self,200,{'ok':True,'execution_order':os,'restored_by':actor,'restored_at':now,'message':'Ordem restaurada à Base de Dados. Cadastro de Serviços e Calendário foram preservados.'})
  except Exception as e:
   return self._internal_error()

 def _post_google_sheets_configure(self, p):
  source=str(p.get('spreadsheet_url','')).strip(); gid=str(p.get('gid','0')).strip()
  match=re.search(r'/spreadsheets/d/([A-Za-z0-9_-]+)',source)
  sid=match.group(1) if match else (source if re.fullmatch(r'[A-Za-z0-9_-]{20,}',source) else '')
  if not sid: return send(self,400,{'error':'Informe o link completo do Google Sheets ou o ID da planilha.'})
  if not re.fullmatch(r'\d{1,12}',gid): return send(self,400,{'error':'O gid da aba deve ser numérico.'})
  with database() as c:
   set_app_setting(c,'google_sheets_spreadsheet_id',sid); set_app_setting(c,'google_sheets_gid',gid)
  return send(self,200,{'ok':True,'spreadsheet_id':sid,'gid':gid})

 def _post_google_sheets_ancillary_preview(self):
  with database() as c: sid=google_sheet_config(c)['spreadsheet_id']
  if not sid: raise InvalidRequest('Configure primeiro a origem da Base de Dados.')
  prepared,invalid=ancillary_source(sid)
  with database() as c: changes,issues,identical=ancillary_plan(c,prepared)
  token=secrets.token_urlsafe(24)
  with _google_previews_lock: _ancillary_previews[self.user['id']]=(token,datetime.datetime.now(datetime.timezone.utc),sid,prepared,changes)
  return send(self,200,{'token':token,'changes':changes,'issues':invalid+issues,'identical':identical},compress=True)

 def _post_google_sheets_ancillary_commit(self, p):
  with _google_previews_lock: preview=_ancillary_previews.get(self.user['id'])
  if not preview or preview[0]!=p.get('token') or datetime.datetime.now(datetime.timezone.utc)-preview[1]>GOOGLE_PREVIEW_TTL:
   return send(self,409,{'error':'A prévia venceu. Consulte novamente.'})
  token,_,sid,prepared,expected=preview
  approved=p.get('approved_updates',[])
  if not isinstance(approved,list) or any(not isinstance(item,str) for item in approved): raise InvalidRequest('Seleção inválida.')
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   if sid!=google_sheet_config(c)['spreadsheet_id']: return send(self,409,{'error':'Origem alterada.'})
   changes,issues,_=ancillary_plan(c,prepared)
   if changes!=expected: return send(self,409,{'error':'Os dados locais mudaram. Consulte novamente.'})
   inserted,updated=ancillary_apply(c,changes,set(approved),require_operator(c))
  with _google_previews_lock:
   if _ancillary_previews.get(self.user['id'],[None])[0]==token: _ancillary_previews.pop(self.user['id'],None)
  return send(self,200,{'inserted':inserted,'updated':updated,'review':len(issues)})

 def _post_google_sheets_program_sync_preview(self):
  with database() as c: sheet=google_sheet_config(c)['spreadsheet_id']
  prepared=program_sheet_rows(read_program_sheet(sheet))
  with database() as c:
   c.execute('BEGIN')
   changes,review,adopted,identical,duplicates=program_sync_plan(c,sheet,prepared)
  token=secrets.token_urlsafe(24)
  with _google_previews_lock:
   _program_sync_previews[self.user['id']]=(token,datetime.datetime.now(datetime.timezone.utc),sheet,prepared,changes)
  items=[]
  for item in changes:
   key=item['key']
   row=program_sync_issue(item['line'],key,'Novo cadastro' if item['kind']=='insert' else 'Atualização')
   items.append({**row,'kind':item['kind'],'before':item.get('before',{}),'after':item.get('changes',item['data'])})
  return send(self,200,{'token':token,'items':items,'review':review,'identical':identical,'duplicates':duplicates,'baseline':len(adopted)})

 def _post_google_sheets_program_sync_commit(self, p):
  with _google_previews_lock: preview=_program_sync_previews.get(self.user['id'])
  if not preview or preview[0]!=p.get('token') or datetime.datetime.now(datetime.timezone.utc)-preview[1]>GOOGLE_PREVIEW_TTL:
   return send(self,409,{'error':'A prévia venceu. Consulte a planilha novamente.'})
  token,_,sheet,prepared,expected=preview
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   if sheet!=google_sheet_config(c)['spreadsheet_id']:
    return send(self,409,{'error':'A origem mudou. Consulte a planilha novamente.'})
   changes,review,adopted,_,_=program_sync_plan(c,sheet,prepared)
   if changes!=expected:
    return send(self,409,{'error':'O cadastro mudou após a prévia. Consulte a planilha novamente.'})
   count=apply_program_sync(c,sheet,changes,adopted,require_operator(c))
  with _google_previews_lock:
   latest=_program_sync_previews.get(self.user['id'])
   if latest and latest[0]==token: _program_sync_previews.pop(self.user['id'],None)
  return send(self,200,{'inserted':count[0],'updated':count[1],'review':len(review)})

 def _post_google_sheets_preview(self):
  with database() as c: cfg=google_sheet_config(c)
  if not GOOGLE_SERVICE_ACCOUNT_FILE.is_file(): return send(self,400,{'error':'Credencial não encontrada. Coloque o JSON da Conta de Serviço em secrets\\google_sheets_service_account.json no computador servidor.'})
  try: title,headers,source_rows,email=google_sheet_rows(cfg['spreadsheet_id'],cfg['gid'])
  except ValueError as exc: return send(self,400,{'error':str(exc)})
  with database() as c: items,counts=build_google_preview(c,source_rows)
  token=secrets.token_urlsafe(24); now=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
  entry={'user_id':self.user['id'],'created_at':now,'sheet_title':title,'headers':headers,'items':items,'counts':counts,'spreadsheet_id':cfg['spreadsheet_id'],'gid':cfg['gid'],'service_account_email':email}
  with _google_previews_lock:
   cutoff=datetime.datetime.now(datetime.timezone.utc)-GOOGLE_PREVIEW_TTL
   for key,value in list(_google_previews.items()):
    try: created=datetime.datetime.fromisoformat(value['created_at'])
    except Exception: created=cutoff-datetime.timedelta(seconds=1)
    if created<cutoff: _google_previews.pop(key,None)
   _google_previews[token]=entry
  public_items=[{k:v for k,v in item.items() if not k.startswith('_')} for item in items]
  return send(self,200,{'ok':True,'preview_id':token,'sheet_title':title,'headers':headers,'total_rows':len(source_rows),'counts':counts,'items':public_items,'expires_in_minutes':45})

 def _post_admin_user_action(self, admin_match, p):
  uid=int(admin_match.group(1)); action=admin_match.group(2)
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   row=c.execute('SELECT * FROM app_users WHERE id=?',(uid,)).fetchone()
   if not row: return send(self,404,{'error':'Usuário não encontrado.'})
   if row['is_primary'] and action in ('reject','status','role'):
    if action=='role' and str(p.get('role',''))=='admin':
     return send(self,200,{'ok':True,'message':'A conta principal já possui perfil de administrador.'})
    return send(self,409,{'error':'Esta é a conta principal do sistema. Ela não pode ser desativada, recusada ou rebaixada de perfil.'})
   if action=='approve':
    requested=str(p.get('role','user'))
    role='user' if requested in SPECIAL_PROFILES else requested
    profile=requested if requested in SPECIAL_PROFILES else None
    if row['status']!='pending': return send(self,409,{'error':'Somente solicitações pendentes podem ser aprovadas.'})
    if role not in ('admin','user'): return send(self,400,{'error':'Perfil inválido.'})
    active=c.execute("SELECT COUNT(*) n FROM app_users WHERE status='active' AND role=?",(role,)).fetchone()['n']
    limit=2 if role=='admin' else 5
    if active>=limit: return send(self,409,{'error':f'Limite de {limit} contas ativas para esse perfil atingido.'})
    now=datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds')
    c.execute("UPDATE app_users SET role=?,profile=?,profile_teams=?,can_view_values=?,can_export=?,write_modules=?,status='active',approved_at=?,approved_by=? WHERE id=?",(role,profile,*account_profile_options(c,p,profile),now,self.user['id'],uid))
    c.commit()
    return send(self,200,{'ok':True,'message':'Usuário aprovado.'})
   if action=='reject':
    if row['status']!='pending': return send(self,409,{'error':'Somente solicitações pendentes podem ser recusadas.'})
    c.execute("UPDATE app_users SET status='rejected' WHERE id=?",(uid,)); return send(self,200,{'ok':True})
   if action=='status':
    active=bool(p.get('active'))
    if uid==self.user['id'] and not active: return send(self,400,{'error':'Você não pode desativar a própria conta.'})
    if not active and row['role']=='admin' and row['status']=='active':
     n=c.execute("SELECT COUNT(*) n FROM app_users WHERE status='active' AND role='admin'").fetchone()['n']
     if n<=1: return send(self,409,{'error':'Não é possível desativar o último administrador ativo.'})
    if active:
     role=row['role']; n=c.execute("SELECT COUNT(*) n FROM app_users WHERE status='active' AND role=? AND id<>?",(role,uid)).fetchone()['n']
     limit=2 if role=='admin' else 5
     if n>=limit: return send(self,409,{'error':f'Limite de {limit} contas ativas para esse perfil atingido.'})
     c.execute("UPDATE app_users SET status='active' WHERE id=?",(uid,))
    else:
     c.execute("UPDATE app_users SET status='inactive' WHERE id=?",(uid,)); c.execute('DELETE FROM app_sessions WHERE user_id=?',(uid,))
    c.commit()
    return send(self,200,{'ok':True})
   if action=='role':
    requested=str(p.get('role',''))
    role='user' if requested in SPECIAL_PROFILES else requested
    profile=requested if requested in SPECIAL_PROFILES else None
    if role not in ('admin','user') or row['status']!='active': return send(self,400,{'error':'Perfil inválido ou conta não ativa.'})
    if row['role']=='admin' and role=='user':
     n=c.execute("SELECT COUNT(*) n FROM app_users WHERE status='active' AND role='admin'").fetchone()['n']
     if n<=1: return send(self,409,{'error':'O sistema precisa manter ao menos um administrador ativo.'})
    n=c.execute("SELECT COUNT(*) n FROM app_users WHERE status='active' AND role=? AND id<>?",(role,uid)).fetchone()['n']; limit=2 if role=='admin' else 5
    if role!=row['role'] and n>=limit: return send(self,409,{'error':f'Limite de {limit} contas ativas para esse perfil atingido.'})
    options=account_profile_options(c,p,profile) if row['profile']!=profile or 'team_codes' in p or 'write_modules' in p else (row['profile_teams'],row['can_view_values'],row['can_export'],row['write_modules'])
    c.execute('UPDATE app_users SET role=?,profile=?,profile_teams=?,can_view_values=?,can_export=?,write_modules=? WHERE id=?',(role,profile,*options,uid))
    before={key:row[key] for key in ('role','profile','profile_teams','can_view_values','can_export','write_modules')}
    after=dict(zip(before,(role,profile,*options)))
    if before!=after:
     c.execute('INSERT INTO permission_audit(user_id,account,actor,changed_at,before_json,after_json) VALUES(?,?,?,?,?,?)',
      (uid,row['display_name'],self.user['display_name'],datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),json.dumps(before),json.dumps(after)))
    c.commit()
    return send(self,200,{'ok':True,'user':{'id':uid,'role':role,'profile':profile,
     'profile_teams':options[0],'can_view_values':options[1],'can_export':options[2],'write_modules':options[3]}})
   if action=='reset-password':
    new=str(p.get('new_password',''))
    if len(new)<12: return send(self,400,{'error':'A nova senha deve ter pelo menos 12 caracteres.'})
    c.execute('UPDATE app_users SET password_hash=? WHERE id=?',(password_hash(new),uid)); c.execute('DELETE FROM app_sessions WHERE user_id=?',(uid,))
    return send(self,200,{'ok':True,'message':'Senha redefinida. As sessões anteriores foram encerradas.'})

 def _post_admin_users(self, p):
  name=str(p.get('display_name','')).strip(); username=str(p.get('username','')).strip(); password=str(p.get('password','')); requested=str(p.get('role','user'))
  role='user' if requested in SPECIAL_PROFILES else requested
  profile=requested if requested in SPECIAL_PROFILES else None
  try: valid_credentials(name,username,password)
  except ValueError as e: return send(self,400,{'error':str(e)})
  if role not in ('admin','user'): return send(self,400,{'error':'Perfil inválido.'})
  with database() as c:
   count=c.execute("SELECT COUNT(*) n FROM app_users WHERE status='active' AND role=?",(role,)).fetchone()['n']; limit=2 if role=='admin' else 5
   if count>=limit: return send(self,409,{'error':f'Limite de {limit} contas ativas para esse perfil atingido.'})
   try: c.execute("INSERT INTO app_users(display_name,username,password_hash,role,profile,profile_teams,can_view_values,can_export,write_modules,status,created_at,approved_at,approved_by) VALUES(?,?,?,?,?,?,?,?,?,'active',?,?,?)",(name,username,password_hash(password),role,profile,*account_profile_options(c,p,profile),datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),self.user['id']))
   except sqlite3.IntegrityError: return send(self,409,{'error':'Esse login já está cadastrado.'})
  return send(self,201,{'ok':True})

 def _post_extra_demands_bulk(self, p):
  items=p.get('items')
  if not isinstance(items,list) or not items:
   return send(self,400,{'error':'Selecione ao menos uma demanda para alterar.'})
  fields={'team_code','scheduled_date','completion_date','status','si'}
  updates={}
  for item in items:
   if not isinstance(item,dict) or type(item.get('id')) is not int or item['id']<=0 or item['id'] in updates:
    return send(self,400,{'error':'Seleção de demandas inválida.'})
   changes=item.get('changes')
   if not isinstance(changes,dict) or not changes or set(changes)-fields or any(not isinstance(value,str) for value in changes.values()):
    return send(self,400,{'error':'Campos da alteração em massa inválidos.'})
   changes={key:value.strip() for key,value in changes.items()}
   if 'status' in changes and changes['status'] not in {'Executado','Pendente','Reprogramada','N/A'}:
    return send(self,400,{'error':'Status inválido.'})
   validate_extra_schedule(changes.get('scheduled_date'))
   if 'completion_date' in changes:
    value=changes['completion_date']
    if value:
     try:
      date=datetime.date.fromisoformat(value)
      if date.isoformat()!=value: raise ValueError()
     except ValueError:
      return send(self,400,{'error':'Data de conclusão inválida.'})
     changes['month']=('janeiro fevereiro março abril maio junho julho agosto setembro outubro novembro dezembro'.split())[date.month-1]
    else:
     changes['month']=''
   updates[item['id']]=changes
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   actor=require_operator(c)
   now=datetime.datetime.now().isoformat(timespec='seconds')
   batch=uuid.uuid4().hex
   updated=0; previous=[]
   for item_id,changes in updates.items():
    old=c.execute('SELECT * FROM extra_demands WHERE id=?',(item_id,)).fetchone()
    if not old:
     c.rollback()
     return send(self,404,{'error':'Uma demanda da seleção foi excluída. Atualize a lista e tente novamente.'})
    if not self._extra_allowed(old['team_code'],changes.get('team_code',old['team_code'])):
     c.rollback()
     return
    changes={field:value for field,value in changes.items() if value!=old[field]}
    if 'status' in changes and finance_locked(c,self.user,'extra',item_id):
     c.rollback()
     return send(self,409,{'error':'Uma das demandas está fechada no Financeiro. Só um administrador pode mudar o status.'})
    if not changes:
     continue
    assignments=','.join(key+'=?' for key in changes)
    c.execute(f'UPDATE extra_demands SET {assignments},updated_by=?,updated_at=? WHERE id=?',(*changes.values(),actor,now,item_id))
    record_bulk_change(c,batch,'Demandas extras',actor,now,old,changes)
    previous.append(old)
    updated+=1
   remember_change(c,'extra','Edição de demandas extras',previous,now,batch)
  return send(self,200,{'ok':True,'updated':updated})

 def _post_extra_demands(self, p):
  fields=['locality','occurrence','nds','team_code','completion_date','execution_order','al','component_no','busbar','anomaly_description','defect_qty','si','reason_observation','status','month']
  data={k:str(p.get(k,'') or '').strip() for k in fields}
  fields.append('scheduled_date')
  data['scheduled_date']=str(p.get('scheduled_date','') or '').strip()
  if not self._teams_allowed(data['team_code']): return
  validate_extra_schedule(data['scheduled_date'])
  allowed_status={'Executado','Pendente','Reprogramada','N/A'}
  if data['status'] not in allowed_status: data['status']='Pendente'
  if not data['anomaly_description']: raise InvalidRequest('Descreva a anomalia da demanda extra.')
  with database() as c:
   actor=require_operator(c); now=datetime.datetime.now().isoformat(timespec='seconds')
   if self.user.get('profile') in ('planner','supervisor') and self.command=='PUT':
    c.execute('BEGIN IMMEDIATE')
    existing=c.execute('SELECT team_code FROM extra_demands WHERE id=?',(int(em.group(1)),)).fetchone()
    if not existing: return send(self,404,{'error':'Demanda extra não encontrada.'})
    if not self._extra_allowed(existing['team_code'],data['team_code']): return
   if data['locality']: c.execute('INSERT OR IGNORE INTO extra_demand_cities(name) VALUES(?)',(data['locality'],))
   cur=c.execute('INSERT INTO extra_demands('+','.join(fields)+',created_by,created_at,updated_by,updated_at) VALUES('+','.join('?' for _ in range(len(fields)+4))+')',tuple(data[k] for k in fields)+(actor,now,actor,now))
   c.commit()
   return send(self,201,{'ok':True,'id':cur.lastrowid,'created_by':actor})

 def _post_extra_demands_cities(self, p):
  name=str(p.get('name','')).strip()
  if not name: return send(self,400,{'error':'Informe o nome da localidade.'})
  with database() as c:
   require_operator(c)
   try: c.execute('INSERT INTO extra_demand_cities(name) VALUES(?)',(name,))
   except sqlite3.IntegrityError: pass
   c.commit()
   return send(self,201,{'ok':True,'name':name})

 def _post_efficiency(self, path, p):
  if not self._require_admin(): return
  year=p.get('year')
  if path.endswith('import') and (isinstance(year,bool) or not isinstance(year,int) or not 2026<=year<=2100): raise InvalidRequest('Informe o ano da lista.')
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   result=update_efficiency_target(c,self.user,p) if path.endswith('target') else save_efficiency_list(c,self.user,p.get('text'),year)
  return send(self,200,result)

 def _post_calendar_reorder(self, p):
  team=str(p.get('team_code','')).strip(); date=str(p.get('scheduled_date','')).strip(); ids=p.get('ids',[])
  if not self._teams_allowed(team): return
  if not team or not date or not isinstance(ids,list) or not ids: return send(self,400,{'error':'Informe equipe, data e sequência dos serviços.'})
  try: ids=[int(x) for x in ids]
  except (TypeError,ValueError): return send(self,400,{'error':'A sequência contém identificadores inválidos.'})
  if len(ids)!=len(set(ids)): return send(self,400,{'error':'A sequência contém serviços repetidos.'})
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   actor=require_operator(c)
   rows=c.execute('SELECT id,revision FROM program_services WHERE team_code=? AND scheduled_date=? ORDER BY id',(team,date)).fetchall()
   current={int(x['id']) for x in rows}
   revisions=p.get('revisions')
   if revisions is not None and (not isinstance(revisions,dict) or any(revisions.get(str(row['id']))!=row['revision'] for row in rows)):
    return send(self,409,{'error':'A programação mudou. Atualize a rota antes de salvar.'})
   if current!=set(ids): return send(self,409,{'error':'A lista de serviços mudou. Atualize o calendário e tente organizar novamente.'})
   now=datetime.datetime.now().isoformat(timespec='seconds')
   for seq,sid in enumerate(ids,1): c.execute('UPDATE program_services SET sequence_no=?,updated_at=? WHERE id=?',(seq,now,sid))
  return send(self,200,{'ok':True,'count':len(ids),'changed_by':actor})

 def _post_base_bulk_preview(self, p):
  headers=p.get('headers',[]); rows=p.get('rows',[])
  if not isinstance(headers,list) or not isinstance(rows,list) or not rows: return send(self,400,{'error':'Cole ao menos uma linha com cabeçalho e dados.'})
  results=[]; seen=set(); replaced=set()
  with database() as c:
   index=orders_by_indexing(c); names=plan_aliases(c)
   for idx,raw in enumerate(rows,1):
    data={str(k):str(v or '').strip() for k,v in raw.items() if str(k) in headers}
    os=order_text(data.get('ORDEM DE EXECUÇÃO',''))
    if not os: results.append({'line':idx,'execution_order':'','kind':'invalid','issue':'ORDEM DE EXECUÇÃO vazia','data':data,'differences':{}}); continue
    if os in seen: results.append({'line':idx,'execution_order':os,'kind':'duplicate-paste','issue':'Ordem repetida na colagem','data':data,'differences':{}}); continue
    seen.add(os)
    oldrow=latest_service(c,os)
    provisional,numbered=same_indexing(index,data if data.get('INDEXAÇÃO') or not oldrow else payload(oldrow),os); issue=''; leftovers=[]
    if PROVISIONAL_ORDER.match(os):
     if os in replaced: results.append({'line':idx,'execution_order':os,'kind':'duplicate-paste','issue':'Mesma indexação de outra linha da colagem','data':data,'differences':{}}); continue
     if not oldrow and numbered: results.append({'line':idx,'execution_order':os,'kind':'same','issue':f'Mesma indexação da ordem {numbered[0]}, que já existe','data':data,'differences':{}}); continue
    elif os.isdigit():
     if any(x in replaced for x in provisional): results.append({'line':idx,'execution_order':os,'kind':'duplicate-paste','issue':'Mesma indexação de outra linha da colagem','data':data,'differences':{}}); continue
     if not oldrow and provisional: replaced.add(provisional[0]); oldrow=latest_service(c,provisional[0]); issue=f'Número novo de {provisional[0]} — requer confirmação'
     elif oldrow: leftovers=removable_provisional(c,provisional)
    use_plan_alias(names,data,payload(oldrow).get('Pacote_Mês') if oldrow else '')
    if not oldrow: results.append({'line':idx,'execution_order':os,'kind':'new','issue':f'Nova ordem — a indexação já aparece na ordem {numbered[0]}' if numbered else 'Nova ordem','data':data,'differences':{}}); continue
    old=payload(oldrow); diffs={k:{'old':str(old.get(k,'') or ''),'new':str(v or '')} for k,v in data.items() if str(old.get(k,'') or '').strip()!=str(v or '').strip()}
    if leftovers: diffs['Linha provisória']={'old':', '.join(leftovers),'new':'sai da Base'}
    results.append({'line':idx,'execution_order':os,'kind':'update' if diffs else 'same','issue':issue or 'Dados diferentes — requer confirmação' if diffs else 'Já existe e está igual','data':data,'differences':diffs})
  return send(self,200,{'items':results,'new_count':sum(x['kind']=='new' for x in results),'changed_count':sum(x['kind']=='update' for x in results),'same_count':sum(x['kind']=='same' for x in results),'invalid_count':sum(x['kind'] in ('invalid','duplicate-paste') for x in results)})

 def _post_base_bulk_save(self, p):
  items=p.get('items',[]); approved=set(order_text(x) for x in p.get('approved_updates',[])); month=str(p.get('package_month','')).strip()
  if not isinstance(items,list) or not items: return send(self,400,{'error':'Nenhuma linha para gravar.'})
  now=datetime.datetime.now().isoformat(timespec='seconds'); inserted=updated=linked=0
  with database() as c:
   actor=require_operator(c)
   cur=c.execute('INSERT INTO import_batches(file_name,sheet_name,total_rows,created_at,imported_by) VALUES(?,?,?,?,?)',('Cadastro manual em massa','Base de dados',len(items),now,actor)); bid=cur.lastrowid; index=orders_by_indexing(c); replaced=set(); names=plan_aliases(c)
   for item in items:
    data={str(k):str(v or '').strip() for k,v in item.items()}; os=order_text(data.get('ORDEM DE EXECUÇÃO',''))
    if not os: continue
    data['ORDEM DE EXECUÇÃO']=os
    oldrow=latest_service(c,os)
    provisional,numbered=same_indexing(index,data if data.get('INDEXAÇÃO') or not oldrow else payload(oldrow),os)
    provisional=[x for x in provisional if x not in replaced] if os.isdigit() else []; replaces=''
    if not oldrow and provisional: replaces=provisional[0]; oldrow=latest_service(c,replaces)
    elif not oldrow and numbered and PROVISIONAL_ORDER.match(os): continue
    use_plan_alias(names,data,payload(oldrow).get('Pacote_Mês') if oldrow else '')
    if oldrow:
     old=payload(oldrow)
     if os in approved:
      if replaces: replace_provisional_order(c,replaces,os); replaced.add(replaces)
      else:
       for extra in removable_provisional(c,provisional):
        c.execute('INSERT OR IGNORE INTO service_base_exclusions(execution_order,excluded_by,excluded_at,reason) VALUES(?,?,?,?)',(extra,actor,now,f'Mesma indexação da ordem {os}, que tem o número definitivo.')); replaced.add(extra)
      merged=dict(old); merged.update(data)
      c.execute('UPDATE services SET source_payload=?,execution_order=?,inspection_order=?,indexing=?,inspection_date=?,busbar=?,district=?,execution_status=?,executed_status=? WHERE id=?',(json.dumps(merged,ensure_ascii=False),os,str(merged.get('ORDEM DE INSPEÇÃO') or ''),str(merged.get('INDEXAÇÃO') or ''),str(merged.get('DATA INSPEÇÃO') or ''),str(merged.get('BARRAMENTO') or ''),str(merged.get('CONJUNTO') or ''),str(merged.get('STATUS EXECUÇÃO') or ''),str(merged.get('Executado') or ''),oldrow['id']))
      c.execute('INSERT INTO service_edit_history(execution_order,old_payload,new_payload,changed_by,changed_at,change_type) VALUES(?,?,?,?,?,?)',(os,json.dumps(old,ensure_ascii=False),json.dumps(merged,ensure_ascii=False),actor,now,'Atualização confirmada em massa')); updated+=1
    else:
     c.execute('INSERT INTO services(batch_id,source_row,source_payload,execution_order,inspection_order,indexing,inspection_date,busbar,district,execution_status,executed_status,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(bid,inserted+1,json.dumps(data,ensure_ascii=False),os,str(data.get('ORDEM DE INSPEÇÃO') or ''),str(data.get('INDEXAÇÃO') or ''),str(data.get('DATA INSPEÇÃO') or ''),str(data.get('BARRAMENTO') or ''),str(data.get('CONJUNTO') or ''),str(data.get('STATUS EXECUÇÃO') or ''),str(data.get('Executado') or ''),now)); inserted+=1
    pkg=str(data.get('Pacote_Mês') or month).strip()
    if pkg:
     c.execute('INSERT OR IGNORE INTO service_plan_links(execution_order,package_month,created_at) VALUES(?,?,?)',(os,pkg,now)); linked+=c.execute('SELECT changes()').fetchone()[0]
   c.execute('UPDATE import_batches SET total_rows=? WHERE id=?',(inserted,bid))
  return send(self,200,{'ok':True,'inserted':inserted,'updated':updated,'plan_links_added':linked,'skipped_existing':len(items)-inserted-updated})

 def _post_import(self, p):
  rows=p.get('rows',[])
  if not isinstance(rows,list) or not rows: return send(self,400,{'error':'Nenhum registro para importar.'})
  now=datetime.datetime.now().isoformat(timespec='seconds')
  with database() as c:
   actor=require_operator(c)
   cur=c.execute('INSERT INTO import_batches(file_name,sheet_name,total_rows,created_at,imported_by) VALUES(?,?,?,?,?)',(str(p.get('fileName','arquivo.xlsx'))[:255],str(p.get('sheetName','Planilha1'))[:120],len(rows),now,actor)); bid=cur.lastrowid
   for idx,r in enumerate(rows,2):
    get=lambda k: r.get(k)
    c.execute('INSERT INTO services(batch_id,source_row,source_payload,execution_order,inspection_order,indexing,inspection_date,busbar,district,execution_status,executed_status,imported_at) VALUES(?,?,?,?,?,?,?,?,?,?,?,?)',(bid,idx,json.dumps(r,ensure_ascii=False,default=str),order_text(get('ORDEM DE EXECUÇÃO')) or None,str(get('ORDEM DE INSPEÇÃO') or '') or None,str(get('INDEXAÇÃO') or '') or None,str(get('DATA INSPEÇÃO') or '') or None,str(get('BARRAMENTO') or '') or None,str(get('CONJUNTO') or '') or None,str(get('STATUS EXECUÇÃO') or '') or None,str(get('Executado') or '') or None,now))
  return send(self,200,{'ok':True,'batchId':bid,'imported':len(rows)})

 def _post_teams(self, p):
  code=str(p.get('code','')).strip().upper()
  if not code: return send(self,400,{'error':'Informe o código da equipe.'})
  with database() as c:
   actor=require_operator(c)
   c.execute("INSERT INTO teams(code,name,category,created_by,updated_by) VALUES(?,?,'retorno',?,?) ON CONFLICT(code) DO UPDATE SET active=1,updated_by=excluded.updated_by",(code,code,actor,actor))
  return send(self,200,{'ok':True,'code':code})

 def _post_services_return(self, p):
  os=order_text(p.get('execution_order','')); status=normalize_return_status(str(p.get('status','')).strip()); reason=str(p.get('reason','')).strip(); observation=str(p.get('observation','')).strip()
  try: program_id=int(p.get('program_service_id') or 0)
  except (TypeError,ValueError): program_id=0
  allowed={'Executado','Não executado','Reprogramar'}
  if not os or status not in allowed or not program_id: return send(self,400,{'error':'Informe a ordem, o agendamento e um status de retorno válido.'})
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   actor=require_operator(c)
   if not service_lookup(c,os): return send(self,404,{'error':'Ordem não encontrada na Base de dados.'})
   ps=c.execute('SELECT * FROM program_services WHERE id=? AND execution_order=?',(program_id,os)).fetchone()
   if not ps: return send(self,404,{'error':'Agendamento não encontrado. Atualize a tela e tente novamente.'})
   if not self._teams_allowed(ps['team_code']): return
   if 'revision' in p and ps['revision']!=p['revision']:
    return send(self,409,{'error':'A programação mudou desde a abertura. Confira o retorno atual antes de salvar.'})
   refusal=return_refusal(c,self.user,program_id,ps['scheduled_date'],status,reason)
   if refusal: return send(self,409,{'error':f'A ordem {os} {refusal}'})
   now=datetime.datetime.now().isoformat(timespec='seconds')
   cur=c.execute('INSERT INTO service_return_history(execution_order,status,reason,observation,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,?,?,?,?,?,?,?)',(os,status,reason,observation,actor,now,ps['team_code'],ps['scheduled_date'],program_id))
   history_id=cur.lastrowid
   c.execute('UPDATE program_services SET status=?,reason=?,observation=?,updated_at=? WHERE id=?',(status,reason,observation,now,program_id))
   add_history(c,program_id,ps['team_code'],ps['scheduled_date'],status,reason,actor,'Retorno de campo')
   refresh_current_return(c,os)
  return send(self,200,{'ok':True,'history_id':history_id,'program_service_id':program_id,'execution_order':os,'status':status,'changed_by':actor,'changed_at':now})

 def _post_services_return_bulk(self, p):
  items=p.get('items',[])
  allowed={'Executado','Não executado','Reprogramar'}
  if not isinstance(items,list) or not items: return send(self,400,{'error':'Selecione ao menos uma ordem e informe os retornos.'})
  now=datetime.datetime.now().isoformat(timespec='seconds')
  with database() as c:
   try:
    c.execute('BEGIN IMMEDIATE')
    actor=require_operator(c)
    prepared=[]
    seen=set()
    for item in items:
     os=order_text(item.get('execution_order',''))
     try: program_id=int(item.get('program_service_id') or 0)
     except (TypeError,ValueError): program_id=0
     status=normalize_return_status(str(item.get('status','')).strip())
     reason=str(item.get('reason','')).strip(); observation=str(item.get('observation','')).strip()
     if not os or not program_id or status not in allowed: raise ValueError('Há uma linha com Ordem, agendamento ou Status inválido. Nenhum retorno foi gravado.')
     if program_id in seen: raise ValueError(f'A ordem {os} foi selecionada mais de uma vez. Nenhum retorno foi gravado.')
     seen.add(program_id)
     if not service_lookup(c,os): raise ValueError(f'Ordem {os} não encontrada na Base de Dados. Nenhum retorno foi gravado.')
     ps=c.execute('SELECT * FROM program_services WHERE id=? AND execution_order=?',(program_id,os)).fetchone()
     if not ps: raise ValueError(f'Agendamento da ordem {os} não encontrado. Atualize a tela. Nenhum retorno foi gravado.')
     if not self._teams_allowed(ps['team_code']): return
     if 'revision' in item and ps['revision']!=item['revision']:
      return send(self,409,{'error':f'A ordem {os} mudou. Nenhum retorno foi gravado. Atualize a seleção.'})
     refusal=return_refusal(c,self.user,program_id,ps['scheduled_date'],status,reason)
     if refusal: raise ValueError(f'A ordem {os} {refusal} Nenhum retorno foi gravado.')
     prepared.append((os,program_id,status,reason,observation,ps))
    for os,program_id,status,reason,observation,ps in prepared:
     c.execute('INSERT INTO service_return_history(execution_order,status,reason,observation,changed_by,changed_at,team_code,scheduled_date,program_service_id) VALUES(?,?,?,?,?,?,?,?,?)',(os,status,reason,observation,actor,now,ps['team_code'],ps['scheduled_date'],program_id))
     c.execute('UPDATE program_services SET status=?,reason=?,observation=?,updated_at=? WHERE id=?',(status,reason,observation,now,program_id))
     add_history(c,program_id,ps['team_code'],ps['scheduled_date'],status,reason,actor,'Retorno de campo em massa')
     refresh_current_return(c,os)
   except Exception as e:
    c.rollback()
    if isinstance(e,ValueError): return send(self,400,{'error':str(e)})
    raise
  return send(self,200,{'ok':True,'updated':len(items),'changed_by':actor,'changed_at':now})

 def _post_elisandro_export(self, p):
  ids=p.get('ids')
  if not isinstance(ids,list) or not ids or any(type(item) is not int or item<=0 for item in ids) or len(ids)!=len(set(ids)):
   raise InvalidRequest('Seleção de serviços inválida.')
  try:
   start=datetime.date.fromisoformat(p.get('start')).isoformat()
   end=datetime.date.fromisoformat(p.get('end')).isoformat()
   if start>end: raise ValueError()
  except (TypeError,ValueError):
   raise InvalidRequest('Informe o período da exportação.') from None
  with database() as c:
   preview=p.get('preview') is True
   c.execute('BEGIN' if preview else 'BEGIN IMMEDIATE')
   rows=c.execute("""SELECT program.*,base.source_payload
      FROM program_services AS program
      LEFT JOIN services AS base ON base.id=(
       SELECT id FROM services WHERE TRIM(execution_order)=program.execution_order ORDER BY id DESC LIMIT 1
      )
      WHERE program.scheduled_date BETWEEN ? AND ?""",(start,end)).fetchall()
   by_id={row['id']:row for row in rows}
   if any(item not in by_id for item in ids):
    return send(self,409,{'error':'A programação mudou. Consulte novamente a semana antes de exportar.'})
   records=[(by_id[item],payload(by_id[item])) for item in ids]
   if preview:
    return send(self,200,siprog_preflight(c,records))
   if 'review_token' in p and p['review_token']!=siprog_preflight(c,records)['token']:
    return send(self,409,{'error':'A programação ou os avisos mudaram. Abra uma nova conferência antes de exportar.'})
   workbook=siprog_workbook(records)
   if (datetime.date.fromisoformat(end)-datetime.date.fromisoformat(start)).days==6:
    snapshot={
     'at':datetime.datetime.now(datetime.timezone.utc).isoformat(timespec='seconds'),
     'by':require_operator(c),'exported_count':len(ids),'week_count':len(rows),
     'programs':{str(row['id']):siprog_schedule_fields(row) for row in rows},
    }
    set_app_setting(c,siprog_export_key(start,end),json.dumps(snapshot,ensure_ascii=False))
  self.send_response(200)
  self.send_header('Content-Type','application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
  self.send_header('Content-Disposition','attachment; filename="SIPROG.xlsx"')
  self.send_header('Content-Length',str(len(workbook)))
  self.send_header('Cache-Control','no-store')
  self.end_headers()
  self.wfile.write(workbook)
  return

 def _post_program_services_bulk_edit(self, p):
  revisions=programming_items(p)
  # Só os campos enviados mudam; data e equipe não podem ficar vazias por aqui (para isso existe a desprogramação).
  changes={field:p[field].strip() if isinstance(p[field],str) else None for field in ('scheduled_date','team_code','authorization') if field in p}
  mode=shutdown_mode(p['shutdown_mode']) if 'shutdown_mode' in p else None; chosen=p.get('support_teams')
  if not changes and mode is None and chosen is None: raise InvalidRequest('Informe a data, a equipe, a SI ou o desligamento.')
  if chosen is not None and (not isinstance(chosen,list) or any(not isinstance(code,str) for code in chosen)): raise InvalidRequest('Selecione equipes de apoio válidas.')
  if None in changes.values() or len(changes.get('authorization',''))>500: raise InvalidRequest('Confira os campos informados.')
  if 'scheduled_date' in changes and not plausible_schedule_date(changes['scheduled_date']): raise InvalidRequest('Informe uma data de programação válida.')
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   actor=require_operator(c)
   if 'team_code' in changes and not c.execute('SELECT 1 FROM teams WHERE active=1 AND code=?',(changes['team_code'],)).fetchone():
    raise InvalidRequest('Selecione uma equipe ativa.')
   changed=[]
   for sid,revision in revisions.items():
    row=c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone()
    if not row or row['revision']!=revision:
     return send(self,409,{'code':'program_version_conflict','error':'Uma ordem da seleção mudou. Atualize o cadastro e revise antes de salvar.'})
    if not self._teams_allowed(row['team_code'],changes.get('team_code',row['team_code'])): return
    row_mode=row['shutdown_mode'] if mode is None else mode; row_team=changes.get('team_code',row['team_code'])
    codes=team_list(row['support_teams']) if chosen is None else chosen
    support=bulk_support_teams(c,{'shutdown_mode':row_mode,'support_teams':[code for code in codes if code!=row_team]},row_team) if row_mode=='with_shutdown' else ''
    diff={field:value for field,value in {**changes,'shutdown_mode':row_mode,'support_teams':support}.items() if value!=(row[field] or '')}
    if diff: changed.append((row,diff))
   moved=[(row,diff) for row,diff in changed if 'scheduled_date' in diff or 'team_code' in diff]
   returns,_=current_program_state_maps(c,[row['execution_order'] for row,_ in moved])
   blocked=list(dict.fromkeys(row['execution_order'] for row,_ in moved if (returns.get(row['execution_order']) or {}).get('status')=='Executado'))
   if blocked:
    suffix=f' e mais {len(blocked)-8}' if len(blocked)>8 else ''
    return send(self,409,{'error':f"Ordens já executadas não mudam de data nem de equipe: {', '.join(blocked[:8])}{suffix}. Nada foi gravado."})
   conflict=moves_conflict(c,[(diff.get('team_code',row['team_code']),diff.get('scheduled_date',row['scheduled_date']),row['execution_order']) for row,diff in moved if diff.get('scheduled_date',row['scheduled_date'])],p.get('unavailability_ack'),
    [(code,diff.get('scheduled_date',row['scheduled_date'])) for row,diff in changed if diff.get('scheduled_date',row['scheduled_date']) and {'scheduled_date','team_code','support_teams'}&diff.keys() for code in team_list(diff.get('support_teams',row['support_teams']))])
   if conflict: return send(self,409,conflict)
   now=datetime.datetime.now().isoformat(timespec='seconds'); batch=uuid.uuid4().hex
   for row,diff in changed:
    team=diff.get('team_code',row['team_code']); date=diff.get('scheduled_date',row['scheduled_date']); sequence=row['sequence_no']
    if 'team_code' in diff or 'scheduled_date' in diff:
     sequence=c.execute('SELECT COALESCE(MAX(sequence_no),0)+1 FROM program_services WHERE team_code=? AND scheduled_date=? AND id<>?',(team,date,row['id'])).fetchone()[0]
     add_history(c,row['id'],team,date,row['status'],row['reason'],actor,'Alteração de planejamento')
    elif 'shutdown_mode' in diff or 'support_teams' in diff: add_history(c,row['id'],team,date,row['status'],row['reason'],actor,'Alteração do desligamento')
    c.execute('UPDATE program_services SET team_code=?,scheduled_date=?,authorization=?,sequence_no=?,shutdown_mode=?,support_teams=?,updated_at=? WHERE id=?',(team,date,diff.get('authorization',row['authorization']),sequence,diff.get('shutdown_mode',row['shutdown_mode']),diff.get('support_teams',row['support_teams']),now,row['id']))
    record_bulk_change(c,batch,'Edição de serviços',actor,now,row,diff)
   if len(revisions)>1: remember_change(c,'schedule','Edição de serviços',[r for r,_ in changed],now,batch)
   for order in dict.fromkeys(row['execution_order'] for row,_ in moved): refresh_current_return(c,order)
   undo=None
   if len(revisions)==1 and len(changed)==1:
    old,diff=changed[0]
    # Desfazer é uma nova edição, sujeita a versão, escopo, conflitos e auditoria.
    if all(old[key] for key in ('team_code','scheduled_date') if key in diff):
     revision=c.execute('SELECT revision FROM program_services WHERE id=?',(old['id'],)).fetchone()[0]
     fields={key:old[key] or '' for key in diff}
     if 'support_teams' in fields: fields['support_teams']=team_list(fields['support_teams'])
     undo={'items':[{'id':old['id'],'revision':revision}],**fields}
  return send(self,200,{'ok':True,'updated':len(changed),'undo':undo})

 def _post_program_services_change_dates(self, p):
  revisions,date=programming_batch(p)
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   actor=require_operator(c)
   changed=[]
   for sid,revision in revisions.items():
    row=c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone()
    if not row or row['revision']!=revision:
     return send(self,409,{'code':'program_version_conflict','error':'Uma ordem da seleção mudou. Atualize o cadastro e revise o lote.'})
    if row['scheduled_date']!=date:
     changed.append(row)
   returns,_=current_program_state_maps(c,[row['execution_order'] for row in changed])
   blocked=list(dict.fromkeys(row['execution_order'] for row in changed
    if (returns.get(row['execution_order']) or {}).get('status')=='Executado'))
   if blocked:
    orders=', '.join(blocked[:8])
    suffix=f' e mais {len(blocked)-8}' if len(blocked)>8 else ''
    return send(self,409,{'error':f'Retire as ordens executadas da seleção: {orders}{suffix}. Nenhuma data foi gravada.'})
   teams={row['team_code'] for row in changed}
   if teams and not self._teams_allowed(*teams): return
   conflict=scheduling_conflict(c,teams,date,p.get('unavailability_ack'),[(row['team_code'],row['execution_order']) for row in changed])
   if conflict: return send(self,409,conflict)
   sequence={team:c.execute('SELECT COALESCE(MAX(sequence_no),0) FROM program_services WHERE team_code=? AND scheduled_date=?',(team,date)).fetchone()[0] for team in teams}
   now=datetime.datetime.now().isoformat(timespec='seconds')
   batch=uuid.uuid4().hex
   for row in changed:
    team=row['team_code']
    sequence[team]+=1
    c.execute('UPDATE program_services SET scheduled_date=?,sequence_no=?,updated_at=? WHERE id=?',(date,sequence[team],now,row['id']))
    add_history(c,row['id'],team,date,row['status'],row['reason'],actor,'Alteração de data em massa')
    record_bulk_change(c,batch,'Troca de data',actor,now,row,{'scheduled_date':date})
   remember_change(c,'schedule','Troca de data',changed,now,batch)
   for order in dict.fromkeys(row['execution_order'] for row in changed):
    refresh_current_return(c,order)
  return send(self,200,{'ok':True,'updated':len(changed)})

 def _post_program_services_schedule_pending(self, p):
  revisions,date=programming_batch(p)
  team=p.get('team_code')
  if not self._teams_allowed(team): return
  if team not in PRIMARY_TEAMS:
   raise InvalidRequest('Selecione uma equipe do calendário.')
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   actor=require_operator(c)
   if not c.execute('SELECT 1 FROM teams WHERE active=1 AND code=?',(team,)).fetchone():
    raise InvalidRequest('A equipe selecionada está inativa.')
   rows=[]; orders=set()
   for sid,revision in revisions.items():
    row=c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone()
    if not row or row['revision']!=revision or (row['scheduled_date'].strip() and row['team_code'].strip()):
     return send(self,409,{'code':'program_version_conflict','error':'Uma ordem da seleção mudou. Atualize a fila e revise o lote.'})
    if row['team_code'] and not self._teams_allowed(row['team_code']): return
    order=row['execution_order']
    if order in orders:
     raise InvalidRequest(f'Ordem {order} aparece mais de uma vez na seleção. Selecione apenas um cadastro por ordem.')
    orders.add(order)
    state=programming_state(c,order)
    if state!='Encontrada e disponível':
     return send(self,409,{'error':f'Ordem {order}: {state}. Revise a seleção.'})
    rows.append(row)
   conflict=scheduling_conflict(c,team,date,p.get('unavailability_ack'),[(team,row['execution_order']) for row in rows])
   if conflict: return send(self,409,conflict)
   sequence=c.execute('SELECT COALESCE(MAX(sequence_no),0) FROM program_services WHERE team_code=? AND scheduled_date=?',(team,date)).fetchone()[0]
   now=datetime.datetime.now().isoformat(timespec='seconds')
   for offset,row in enumerate(rows,1):
    c.execute('UPDATE program_services SET team_code=?,scheduled_date=?,sequence_no=?,updated_at=? WHERE id=?',(team,date,sequence+offset,now,row['id']))
    add_history(c,row['id'],team,date,row['status'],row['reason'],actor,'Programação em lote da fila')
    refresh_current_return(c,row['execution_order'])
   remember_change(c,'schedule','Programação da fila',rows,now)
  return send(self,200,{'ok':True,'scheduled':len(rows)})

 def _post_program_services_bulk(self, p):
  items=p.get('items',[]); team=str(p.get('team_code','')); date=str(p.get('scheduled_date',''))
  if not self._teams_allowed(team): return
  if not isinstance(items,list) or not items: return send(self,400,{'error':'Nenhuma ordem válida para lançar.'})
  now=datetime.datetime.now().isoformat(timespec='seconds'); created=[]; prior={}
  with database() as c:
   try:
    c.execute('BEGIN IMMEDIATE')
    actor=require_operator(c)
    helpers={code for item in items if isinstance(item,dict) for code in team_list(bulk_support_teams(c,item,team))}
    conflict=scheduling_conflict(c,{team,*helpers},date,p.get('unavailability_ack'),[(team,order_text(item.get('execution_order',''))) for item in items])
    if conflict: return send(self,409,conflict)
    for idx,item in enumerate(items,1):
     if self.user.get('profile')=='planner' or self.user.get('profile')=='supervisor' and 'returns' not in self.user['write_modules']: item={**item,'status':'','reason':'','observation':''}
     os=order_text(item.get('execution_order','')); found=service_lookup(c,os)
     if not found: raise ValueError(f'Ordem {os}: não encontrada na Base de dados.')
     if item.get('previous'): close_open_past(c,self.user,os,item['previous'],actor,now)
     state=programming_state(c,os)
     if state!='Encontrada e disponível': raise ValueError(f'Ordem {os}: {state}.')
     refusal=return_refusal(c,self.user,0,date,normalize_return_status(str(item.get('status',''))),str(item.get('reason','')))
     if refusal: raise ValueError(f'A ordem {os} {refusal}')
     next_seq=c.execute('SELECT COALESCE(MAX(sequence_no),0)+1 AS n FROM program_services WHERE team_code=? AND scheduled_date=?',(team,date)).fetchone()['n']
     queued=c.execute("SELECT * FROM program_services WHERE execution_order=? AND TRIM(COALESCE(status,''))='' AND (TRIM(scheduled_date)='' OR TRIM(team_code)='') AND TRIM(team_code) IN ('',?) ORDER BY id DESC LIMIT 1",(os,team)).fetchone()
     if queued:
      # A ordem já esperava na fila sem data: completa esse cadastro em vez de criar outro.
      prior[queued['id']]=dict(queued)
      sid=queued['id']; c.execute('UPDATE program_services SET team_code=?,scheduled_date=?,authorization=?,status=?,reason=?,observation=?,updated_at=?,sequence_no=?,shutdown_mode=?,support_teams=? WHERE id=?',(team,date,str(item.get('authorization','')),str(item.get('status','')),str(item.get('reason','')),str(item.get('observation','')),now,next_seq,shutdown_mode(item.get('shutdown_mode','')),bulk_support_teams(c,item,team),sid))
     else:
      cur=c.execute('INSERT INTO program_services(execution_order,origin,team_code,scheduled_date,authorization,status,reason,observation,created_at,updated_at,sequence_no,shutdown_mode,support_teams) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',(os,'PLANO DE MANUTENÇÃO',team,date,str(item.get('authorization','')),str(item.get('status','')),str(item.get('reason','')),str(item.get('observation','')),now,now,next_seq,shutdown_mode(item.get('shutdown_mode','')),bulk_support_teams(c,item,team)))
      sid=cur.lastrowid
     if date and team: add_history(c,sid,team,date,str(item.get('status','')),str(item.get('reason','')),actor,'Cadastro')
     refresh_current_return(c,os)
     created.append(sid)
    placed=c.execute("SELECT * FROM program_services WHERE id IN (SELECT value FROM json_each(?)) ORDER BY id",(json.dumps(created),)).fetchall()
    # Novas ordens ficam na fila, sem apagar histórico. As que já estavam na fila recuperam sua alocação original.
    if team and date and not any(row['status'] for row in placed):
     restore=[prior.get(row['id'],{**dict(row),'team_code':'','scheduled_date':'','sequence_no':0,'support_teams':''}) for row in placed]
     remember_change(c,'schedule','Lançamento em massa · devolver à fila',restore,now)
    rows=[out(c,c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone()) for sid in created]
    c.commit()
    return send(self,201,{'ok':True,'created':len(rows),'services':rows})
   except (ValueError,sqlite3.IntegrityError) as e:
    c.rollback(); return send(self,409,{'error':str(e),'created':0})

 def _post_program_services(self, p):
  if self.user.get('profile')=='planner' or self.user.get('profile')=='supervisor' and 'returns' not in self.user['write_modules']: p.update(status='',reason='',observation='')
  os=order_text(p.get('execution_order',''))
  if not os: return send(self,400,{'error':'Informe a Ordem de Serviço.'})
  now=datetime.datetime.now().isoformat(timespec='seconds')
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   actor=require_operator(c)
   found=service_lookup(c,os)
   if not found: return send(self,404,{'error':'Ordem não encontrada na Base de dados. Confira o número informado.'})
   state=programming_state(c,os)
   if state!='Encontrada e disponível': return send(self,409,{'error':f'{state}. Esta ordem só poderá ser programada novamente após retorno de campo, exceto quando já finalizada.'})
   try:
    team=str(p.get('team_code','')); date=str(p.get('scheduled_date',''))
    if not self._teams_allowed(team): return
    refusal=return_refusal(c,self.user,0,date,normalize_return_status(str(p.get('status',''))),str(p.get('reason','')))
    if refusal: return send(self,409,{'error':f'A ordem {os} {refusal}'})
    support=bulk_support_teams(c,p,team)
    conflict=scheduling_conflict(c,{team,*team_list(support)},date,p.get('unavailability_ack'),[(team,os)])
    if conflict: return send(self,409,conflict)
    next_seq=c.execute('SELECT COALESCE(MAX(sequence_no),0)+1 AS n FROM program_services WHERE team_code=? AND scheduled_date=?',(team,date)).fetchone()['n']
    cur=c.execute('INSERT INTO program_services(execution_order,origin,team_code,scheduled_date,authorization,status,reason,observation,created_at,updated_at,sequence_no,shutdown_mode,support_teams) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',(os,'PLANO DE MANUTENÇÃO',team,date,str(p.get('authorization','')),str(p.get('status','')),str(p.get('reason','')),str(p.get('observation','')),now,now,next_seq,shutdown_mode(p.get('shutdown_mode','')),support))
   except sqlite3.IntegrityError: return send(self,409,{'error':'Esta Ordem de Serviço já está cadastrada. Edite o cadastro existente para reprogramar.'})
   sid=cur.lastrowid
   if p.get('scheduled_date') and p.get('team_code'): add_history(c,sid,p['team_code'],p['scheduled_date'],p.get('status',''),p.get('reason',''),actor,'Cadastro')
   refresh_current_return(c,os)
   created=out(c,c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone())
   c.commit()
   return send(self,201,created)

 def _save_unavailability(self,p,group_id=None):
  """Cadastra uma indisponibilidade ou, com group_id, altera a que já existe."""
  start=str(p.get('start_date','')).strip(); end=str(p.get('end_date','')).strip()
  teams=p.get('teams',[]); kind=str(p.get('type','')).strip(); description=str(p.get('description','')).strip(); observation=str(p.get('observation','')).strip()
  if not plausible_schedule_date(start) or not plausible_schedule_date(end) or end<start: return send(self,400,{'error':'Informe um período válido: a data final não pode ser anterior à inicial.'})
  if not isinstance(teams,list) or not teams: return send(self,400,{'error':'Selecione ao menos uma equipe.'})
  if kind not in {'Folga','Sobreaviso','Férias','Afastamento','Indisponível'} or description not in {'Turno Inteiro','Meio Turno'}: return send(self,400,{'error':'Selecione um tipo e uma descrição válidos.'})
  teams=list(dict.fromkeys(str(t).strip() for t in teams if str(t).strip()))
  if not teams: return send(self,400,{'error':'Selecione ao menos uma equipe.'})
  if not self._teams_allowed(*teams): return
  now=datetime.datetime.now().isoformat(timespec='microseconds')
  with database() as c:
   actor=require_operator(c)
   if group_id: c.execute('BEGIN IMMEDIATE')
   old={r['team_code']:dict(r) for r in c.execute('SELECT * FROM unavailabilities WHERE group_id=?',(group_id,))} if group_id else {}
   if group_id and not old: return send(self,404,{'error':'Indisponibilidade não encontrada ou já excluída.'})
   if old and not self._teams_allowed(*old): return
   if old and 'versions' in p and p['versions']!={str(r['id']):r['updated_at'] for r in old.values()}:
    return send(self,409,{'error':'A indisponibilidade mudou. Reabra o lançamento para conferir.'})
   known={r['code'] for r in c.execute('SELECT code FROM teams WHERE active=1').fetchall()}|set(old)
   invalid=[t for t in teams if t not in known]
   if invalid: return send(self,400,{'error':'Equipe(s) inválida(s): '+', '.join(invalid)})
   marks=json.dumps(teams)
   repeated=[r[0] for r in c.execute('SELECT DISTINCT team_code FROM unavailabilities WHERE start_date=? AND end_date=? AND type=? AND group_id<>? AND team_code IN (SELECT value FROM json_each(?)) ORDER BY team_code',(start,end,kind,group_id or '',marks))]
   if repeated: return send(self,409,{'error':f"{kind} já lançada nesse período para: {', '.join(repeated)}."})
   planned=[] if kind=='Sobreaviso' else [dict(r) for r in c.execute('''SELECT 0 AS id,team_code,scheduled_date,GROUP_CONCAT(execution_order,', ') AS orders,COUNT(*) AS total FROM program_services
    WHERE scheduled_date BETWEEN ? AND ? AND TRIM(COALESCE(status,''))='' AND team_code IN (SELECT value FROM json_each(?)) GROUP BY team_code,scheduled_date ORDER BY scheduled_date,team_code''',(start,end,marks))]
   # Na edição, só avisa dos dias que ainda não estavam bloqueados por este lançamento.
   covered=lambda r:(o:=old.get(r['team_code'])) and o['type']!='Sobreaviso' and o['start_date']<=r['scheduled_date']<=o['end_date']
   planned=[r for r in planned if not covered(r)]
   if planned:
    token=hashlib.sha256(json.dumps([start,end,kind,planned]).encode()).hexdigest()
    if p.get('unavailability_ack')!=token:
     return send(self,409,{'code':'schedule_unavailability','error':'Já existem ordens programadas nesse período:','question':'Deseja lançar mesmo assim? As ordens continuam programadas.','acknowledgment':token,
      'conflicts':[{'team_code':r['team_code'],'type':'/'.join(reversed(r['scheduled_date'].split('-'))),'description':f"{r['total']} {'ordem' if r['total']==1 else 'ordens'}",'observation':r['orders'] if r['total']<=5 else ', '.join(r['orders'].split(', ')[:5])+'…'} for r in planned[:15]]})
   if old:
    first=next(iter(old.values()))
    c.execute('DELETE FROM unavailabilities WHERE group_id=? AND team_code NOT IN (SELECT value FROM json_each(?))',(group_id,marks))
    c.execute('UPDATE unavailabilities SET start_date=?,end_date=?,type=?,description=?,observation=?,updated_by=?,updated_at=? WHERE group_id=?',(start,end,kind,description,observation,actor,now,group_id))
    author,created,editor,edited=first['created_by'],first['created_at'],actor,now
   else: group_id,author,created,editor,edited=uuid.uuid4().hex,actor,now,'',''
   for team in teams:
    if team not in old: c.execute('INSERT INTO unavailabilities(group_id,start_date,end_date,team_code,type,description,observation,created_by,created_at,updated_by,updated_at) VALUES(?,?,?,?,?,?,?,?,?,?,?)',(group_id,start,end,team,kind,description,observation,author,created,editor,edited))
  return send(self,200 if old else 201,{'ok':True,'group_id':group_id,'teams':teams,'created_by':author})

 def do_PUT(self):
  if not self._valid_origin(): return
  if not self._authorize() or not self._profile_access('PUT',urlparse(self.path).path): return
  feedback=re.fullmatch(r'/api/feedback/([0-9]{1,18})',urlparse(self.path).path)
  if feedback:
   if not self._require_admin(): return
   try: payload=self._json(); status=payload.get('status')
   except InvalidRequest as error: return send(self,400,{'error':str(error)})
   if status not in ('open','in_progress','resolved'): return send(self,400,{'error':'Status inválido.'})
   resolution=payload.get('resolution')
   claim=payload.get('claim',False)
   assign=payload.get('assign_to')
   if (resolution is not None and (not isinstance(resolution,str) or len(resolution)>4000)) or type(claim) is not bool or (assign is not None and type(assign) is not int):
    return send(self,400,{'error':'Informe uma resposta válida.'})
   try:
    with database() as c: changed=change_ticket(c,self.user,int(feedback[1]),status,claim,assign,resolution)
   except InvalidRequest as error: return send(self,400,{'error':str(error)})
   return send(self,200,{'ok':True}) if changed else send(self,404,{'error':'Relato não encontrado.'})
  off=re.fullmatch(r'/api/unavailabilities/([a-fA-F0-9]+)',urlparse(self.path).path)
  if off:
   try: return self._save_unavailability(self._json(),off[1])
   except InvalidRequest as error: return send(self,400,{'error':str(error)})
   except Exception: return self._internal_error()
  em=re.match(r'^/api/extra-demands/(\d+)$',urlparse(self.path).path)
  if em:
   try:
    p=self._json(); fields=['locality','occurrence','nds','team_code','completion_date','execution_order','al','component_no','busbar','anomaly_description','defect_qty','si','reason_observation','status','month']
    data={k:str(p.get(k,'') or '').strip() for k in fields}
    if 'scheduled_date' in p:
     fields.append('scheduled_date')
     data['scheduled_date']=str(p['scheduled_date'] or '').strip()
     validate_extra_schedule(data['scheduled_date'])
    if data['status'] not in {'Executado','Pendente','Reprogramada','N/A'}: return send(self,400,{'error':'Status inválido.'})
    with database() as c:
     actor=require_operator(c); now=datetime.datetime.now().isoformat(timespec='microseconds')
     c.execute('BEGIN IMMEDIATE')
     if self.user.get('profile') in ('planner','supervisor') and self.command=='PUT':
      existing=c.execute('SELECT team_code FROM extra_demands WHERE id=?',(int(em.group(1)),)).fetchone()
      if not existing: return send(self,404,{'error':'Demanda extra não encontrada.'})
      if not self._extra_allowed(existing['team_code'],data['team_code']): return
     current=c.execute('SELECT status,updated_at FROM extra_demands WHERE id=?',(int(em.group(1)),)).fetchone()
     if current and 'updated_at' in p and current['updated_at']!=p['updated_at']:
      return send(self,409,{'error':'A demanda mudou. Reabra o lançamento para conferir.'})
     if current and current['status']!=data['status'] and finance_locked(c,self.user,'extra',int(em.group(1))): return send(self,409,{'error':'Esta demanda está fechada no Financeiro. Só um administrador pode mudar o status.'})
     if data['locality']: c.execute('INSERT OR IGNORE INTO extra_demand_cities(name) VALUES(?)',(data['locality'],))
     cur=c.execute('UPDATE extra_demands SET '+','.join(k+'=?' for k in fields)+',updated_by=?,updated_at=? WHERE id=?',tuple(data[k] for k in fields)+(actor,now,int(em.group(1))))
     if not cur.rowcount: return send(self,404,{'error':'Demanda extra não encontrada.'})
    return send(self,200,{'ok':True,'id':int(em.group(1)),'updated_by':actor})
   except InvalidRequest as e: return send(self,400,{'error':str(e)})
   except Exception: return self._internal_error()
  m=re.match(r'^/api/program-services/(\d+)$',urlparse(self.path).path)
  if not m: return send(self,404,{'error':'Rota não encontrada.'})
  try:
   p=self._json(); sid=int(m.group(1)); now=datetime.datetime.now().isoformat(timespec='seconds')
   with database() as c:
    c.execute('BEGIN IMMEDIATE')
    actor=require_operator(c)
    old=c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone()
    if not old: return send(self,404,{'error':'Cadastro não encontrado.'})
    revision=p.get('revision')
    if type(revision) is not int or revision!=old['revision']:
     return send(self,409,{'code':'program_version_conflict','error':'Esta programação mudou ou foi aberta em uma versão anterior do sistema. Recarregue o cadastro e revise antes de salvar.'})
    team=str(p.get('team_code',old['team_code'])); date=str(p.get('scheduled_date',old['scheduled_date']))
    if not self._teams_allowed(old['team_code'],team): return
    if p.get('calendar_move') is True and (program_sheet_date(date)!=date or not c.execute('SELECT 1 FROM teams WHERE code=? AND active=1',(team,)).fetchone()):
     raise InvalidRequest('Selecione uma equipe ativa e uma data válida.')
    if self.user.get('profile')=='planner' or self.user.get('profile')=='supervisor' and 'returns' not in self.user['write_modules']:
     p.update({field:old[field] for field in ('status','reason','observation')})
    ret=current_program_return(c,old['execution_order'])
    if ret and ret['status']=='Executado' and (date!=old['scheduled_date'] or team!=old['team_code']):
     return send(self,409,{'error':'Este serviço já recebeu retorno Executado. A programação está bloqueada definitivamente.'})
    status,reason=(str(p.get(field,old[field])) for field in ('status','reason'))
    refusal=return_refusal(c,self.user,sid,date,normalize_return_status(status),reason) if status!=old['status'] else ''
    if refusal: return send(self,409,{'error':f"A ordem {old['execution_order']} {refusal}"})
    sequence_no=old['sequence_no']; moved=team!=old['team_code'] or date!=old['scheduled_date']
    mode=shutdown_mode(p.get('shutdown_mode',old['shutdown_mode']))
    support=bulk_support_teams(c,{**p,'shutdown_mode':mode},team) if 'support_teams' in p else ', '.join(code for code in team_list(old['support_teams']) if code!=team) if mode=='with_shutdown' else ''
    if moved or support!=old['support_teams']:
     conflict=scheduling_conflict(c,{team,*team_list(support)},date,p.get('unavailability_ack'),[(team,old['execution_order'])] if moved else None)
     if conflict: return send(self,409,conflict)
    if moved:
     sequence_no=c.execute('SELECT COALESCE(MAX(sequence_no),0)+1 AS n FROM program_services WHERE team_code=? AND scheduled_date=? AND id<>?',(team,date,sid)).fetchone()['n']
    c.execute('UPDATE program_services SET team_code=?,scheduled_date=?,sequence_no=?,authorization=?,status=?,reason=?,observation=?,updated_at=?,shutdown_mode=?,support_teams=? WHERE id=?',(team,date,sequence_no,str(p.get('authorization',old['authorization'])),str(p.get('status',old['status'])),str(p.get('reason',old['reason'])),str(p.get('observation',old['observation'])),now,mode,support,sid))
    new_status=str(p.get('status',old['status'])); new_reason=str(p.get('reason',old['reason']))
    if date!=old['scheduled_date'] or team!=old['team_code'] or new_status!=old['status'] or new_reason!=old['reason']:
     change_type='Alteração de planejamento' if date!=old['scheduled_date'] or team!=old['team_code'] else 'Atualização de status/motivo'
     add_history(c,sid,team,date,new_status,new_reason,actor,change_type)
    elif mode!=old['shutdown_mode'] or support!=old['support_teams']: add_history(c,sid,team,date,new_status,new_reason,actor,'Alteração do desligamento')
    refresh_current_return(c,old['execution_order'])
    result=out(c,c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone())
   return send(self,200,result)
  except InvalidRequest as e: return send(self,400,{'error':str(e)})
  except Exception: return self._internal_error()

 def _unschedule_programs(self,items):
  """Devolve programações à fila, todas ou nenhuma. items: id -> revisão esperada (None aceita qualquer uma)."""
  with database() as c:
   c.execute('BEGIN IMMEDIATE')
   rows=[]; returned=[]
   for sid,revision in items.items():
    old=c.execute('SELECT * FROM program_services WHERE id=?',(sid,)).fetchone()
    if not old: return send(self,404,{'error':'Programação não encontrada.'})
    if not old['scheduled_date'] and not old['team_code'] and len(items)>1: continue
    if not self._teams_allowed(old['team_code']): return
    if revision is not None and old['revision']!=revision: return send(self,409,{'error':'A programação mudou. Atualize a tela.'})
    if old['status'] or c.execute('SELECT 1 FROM service_return_history WHERE program_service_id=? LIMIT 1',(sid,)).fetchone(): returned.append(old['execution_order'])
    rows.append(old)
   if returned:
    if len(items)==1: return send(self,409,{'error':'Programação com retorno registrado. Utilize a reprogramação ou solicite revisão administrativa.'})
    suffix=f' e mais {len(returned)-8}' if len(returned)>8 else ''
    return send(self,409,{'error':f"Retire da seleção as ordens com retorno registrado: {', '.join(returned[:8])}{suffix}. Nada foi removido."})
   if not any(row['scheduled_date'] or row['team_code'] for row in rows): return send(self,409,{'error':'A ordem já está na fila a programar.' if len(items)==1 else 'As ordens selecionadas já estão na fila a programar.'})
   actor=require_operator(c); now=datetime.datetime.now().isoformat(timespec='seconds'); batch=uuid.uuid4().hex
   for old in rows:
    add_history(c,old['id'],old['team_code'],old['scheduled_date'],old['status'],'',actor,'Desprogramação')
    c.execute("UPDATE program_services SET scheduled_date='',team_code='',sequence_no=0,support_teams='',updated_at=? WHERE id=?",(now,old['id']))
    if len(items)>1: record_bulk_change(c,batch,'Remoção da programação',actor,now,old,{'scheduled_date':'','team_code':''})
   remember_change(c,'schedule','Desprogramação',rows,now,batch)
   for order in dict.fromkeys(row['execution_order'] for row in rows): refresh_current_return(c,order)
  return send(self,200,{'ok':True,'updated':len(rows)})
 def do_DELETE(self):
  if not self._valid_origin(): return
  if not self._authorize() or not self._profile_access('DELETE',urlparse(self.path).path): return
  # Exclusão definitiva de contas antigas: somente contas inativas ou recusadas.
  # O login fica liberado para reutilização; os registros históricos de operação
  # permanecem preservados como texto (nome/login), sem vínculo com a conta removida.
  user_match=re.match(r'^/api/admin/users/(\d+)$',urlparse(self.path).path)
  if user_match:
   if not self._require_admin(): return
   uid=int(user_match.group(1))
   try:
    with database() as c:
     row=c.execute('SELECT id,display_name,username,status,is_primary FROM app_users WHERE id=?',(uid,)).fetchone()
     if not row: return send(self,404,{'error':'Conta não encontrada ou já excluída.'})
     if row['is_primary']:
      return send(self,409,{'error':'A conta principal do sistema é protegida e não pode ser excluída.'})
     if row['status'] not in ('inactive','rejected'):
      return send(self,409,{'error':'Por segurança, somente contas desativadas ou solicitações recusadas podem ser excluídas. Desative a conta primeiro.'})
     # approved_by referencia app_users sem ON DELETE SET NULL.
     # Limpa apenas a referência administrativa; trilhas de auditoria textuais são mantidas.
     c.execute('UPDATE app_users SET approved_by=NULL WHERE approved_by=?',(uid,))
     c.execute('DELETE FROM app_sessions WHERE user_id=?',(uid,))
     cur=c.execute('DELETE FROM app_users WHERE id=? AND is_primary=0',(uid,))
     if not cur.rowcount: return send(self,409,{'error':'A conta não pôde ser excluída.'})
    return send(self,200,{'ok':True,'deleted_user':{'id':uid,'display_name':row['display_name'],'username':row['username']},'message':'Conta excluída. O login está liberado para reutilização.'})
   except sqlite3.IntegrityError:
    return send(self,409,{'error':'Esta conta possui vínculos que impedem a exclusão. Nenhum registro operacional foi removido.'})
   except Exception as e:
    return self._internal_error()
  em=re.match(r'^/api/extra-demands/(\d+)$',urlparse(self.path).path)
  if em:
   try:
    with database() as c:
     c.execute('BEGIN IMMEDIATE')
     actor=require_operator(c)
     row=c.execute('SELECT * FROM extra_demands WHERE id=?',(int(em.group(1)),)).fetchone()
     if row:
      remember_change(c,'deleted_extra','Exclusão de demanda extra',[row],datetime.datetime.now().isoformat(timespec='seconds'))
     cur=c.execute('DELETE FROM extra_demands WHERE id=?',(int(em.group(1)),))
     if not cur.rowcount: return send(self,404,{'error':'Demanda extra não encontrada.'})
    return send(self,200,{'ok':True,'deleted_by':actor})
   except Exception: return self._internal_error()
  um=re.match(r'^/api/unavailabilities/([a-fA-F0-9]+)$',urlparse(self.path).path)
  if um:
   group_id=um.group(1)
   try:
    with database() as c:
     c.execute('BEGIN IMMEDIATE')
     actor=require_operator(c)
     rows=c.execute('SELECT * FROM unavailabilities WHERE group_id=? ORDER BY team_code',(group_id,)).fetchall()
     if not rows: return send(self,404,{'error':'Indisponibilidade não encontrada ou já excluída.'})
     if not self._teams_allowed(*(row['team_code'] for row in rows)): return
     remember_change(c,'absence','Exclusão de indisponibilidade',rows,datetime.datetime.now().isoformat(timespec='seconds'))
     c.execute('DELETE FROM unavailabilities WHERE group_id=?',(group_id,))
     LOGGER.info('Indisponibilidade excluída por %s: %s, %s a %s, %s',actor,rows[0]['type'],rows[0]['start_date'],rows[0]['end_date'],', '.join(row['team_code'] for row in rows))
    return send(self,200,{'ok':True,'group_id':group_id,'deleted_by':actor})
   except Exception: return self._internal_error()
  m=re.fullmatch(r'/api/program-services/(\d+)',urlparse(self.path).path)
  if not m: return send(self,404,{'error':'Rota não encontrada.'})
  try: return self._unschedule_programs({int(m.group(1)):None})
  except Exception: return self._internal_error()
 def log_request(self,code='-',size='-'):
  path=urlparse(self.path).path
  # Consultas automáticas de poucos segundos não enchem o registro.
  if path in ('/api/version','/api/admin/chat/unread') and str(code)=='200': return
  LOGGER.info('%s %s %s',self.command,path,code)

 def log_message(self,fmt,*args):
  LOGGER.warning('Falha no processamento HTTP')

class Server(ThreadingHTTPServer):
 # O padrão aceita só 5 conexões na fila; cada tela abre várias, e o excesso esperava até 1 s ou era recusado.
 request_queue_size=128

if __name__=='__main__':
 if MAINTENANCE_FLAG.is_file():
  print('Servidor em manutenção. Use o controle do sistema para retomar.')
  raise SystemExit(0)
 log_handler=RotatingFileHandler(DATA_DIR/'servidor.log',maxBytes=2*1024*1024,backupCount=3,encoding='utf-8')
 log_handler.setFormatter(logging.Formatter('%(asctime)s %(levelname)s %(message)s'))
 LOGGER.addHandler(log_handler)
 LOGGER.setLevel(logging.INFO)
 init_db()
 backfill_current_return_summaries()
 print(f'Sistema de Planejamento - servidor em http://localhost:{PORT}')
 print(f'Acesso pela rede: http://IP-DESTE-COMPUTADOR:{PORT}')
 print(f'Banco SQLite: {DB}')
 print('Autenticacao individual por sessao habilitada; o primeiro administrador deve ser configurado em localhost.')
 if not login_ready(): LOGGER.critical('O servidor subiu sem conseguir conferir senhas; o login não vai funcionar neste processo.')
 threading.Thread(target=sheet_check_loop,daemon=True).start()
 threading.Thread(target=sheet_copy_loop,daemon=True).start()
 threading.Thread(target=weather_loop,daemon=True).start()
 threading.Thread(target=road_loop,daemon=True).start()
 Server((HOST,PORT),Handler).serve_forever()
