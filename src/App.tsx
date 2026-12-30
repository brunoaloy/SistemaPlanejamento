import { EditorStatus, FormDraft, forgetForm } from './planning/EditorSafety';
import { lazy, Suspense } from 'react';
import ServiceFilters from './ServiceFilters';
import HeaderSlot from './HeaderSlot';
import {
  Activity,
  AlertCircle,
  BarChart3,
  Bell,
  Bot,
  Calculator,
  CalendarDays,
  CalendarX,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  CirclePlus,
  ClipboardList,
  Clock3,
  Copy,
  Database,
  Download,
  FileSpreadsheet,
  FileText,
  FolderOpen,
  HardDrive,
  Layers,
  LayoutDashboard,
  type LucideIcon,
  MapPinned,
  MessageSquare,
  Pencil,
  Pin,
  Plus,
  Presentation,
  RefreshCw,
  Rows3,
  Save,
  Search,
  Settings,
  Sparkles,
  Sun,
  Trash2,
  TrendingUp,
  Users,
  Wallet,
  X,
  Zap,
} from 'lucide-react';
import ServiceFocus from './ServiceFocus';
import Fold from './mobile/Fold';
import MobileAgenda, { type AgendaCell } from './mobile/MobileAgenda';
import { calendarDay } from './planning/calendarDay';
import WeekBoard, { WeekSwitch, type WeekView } from './planning/WeekBoard';
import MobileNav from './mobile/MobileNav';
import { PoleLink, usePoints } from './mobile/PoleLink';
import QuickReturn from './mobile/QuickReturn';
import { useMobile } from './mobile/useMobile';
import NavRail from './NavRail';
import NetworkLogin from './NetworkLogin';
import SyncCenter from './SyncCenter';
import { useAccountPreference, isStringArray, AccountPreferenceContext } from './accountPreferences';
import PendingCenter from './PendingCenter';
import { OperationalIntelligence, AgentPanel } from './Intelligence';
import SmartPlanning from './SmartPlanning';
import { ConfigurableTable } from './TablePreferences';
import { WorkspaceTools, AccountMenu } from './WorkspaceTools';
const OperationsCenter=lazy(()=>import('./OperationsCenter'));
import { ActivityCenter, OrderTimeline } from './ActivityCenter';
import AdminChat from './AdminChat';
import { claimPoint, keptValue, restoreScroll, savePoint, useKeep, useKept } from './shared/keep';
import UpdateWatcher, { savedScreen, saveScreen, isUpdating } from './UpdateWatcher';
import { programSheetActive } from './launch';
import MyDay, { greeting, todayLabel } from './MyDay';
import Guide from './Guide';
import MoreMenu from './MoreMenu';
import Landscape from './Landscape';
import MapSection from './MapSection';
import Handoffs from './Handoffs';
import { plannerGroup, teamKind, RETURN_REASONS } from './teamKinds';
import ShutdownNotice, { type Shutdown, siLabel, ShutdownTeams } from './Shutdowns';
import { type BulkDraft, isBulkDraft, type ReturnDraft, isReturnDraft, draftTime } from './drafts';
import ChatNotifier from './ChatNotifier';
import { FeedbackButton, FeedbackAdmin, MyFeedback } from './Feedback';
import { useState, useEffect, useRef, useMemo, Fragment } from 'react';
import {
  insertObservation,
  parseReturnBulkGrid,
  pasteReturnGrid,
  serializeReturnBulkGrid,
  normalizeReturnBulkStatus,
  RETURN_BULK_STATUSES,
} from './returnBulkGrid';
import { ImportedRow, readWorkbook } from './importWorkbook';
import { goalPercent } from './teamGoals';
const WeeklyReports=lazy(()=>import('./WeeklyReports'));
import Assistant from './Assistant';
import Overview, { TransitionCountdown } from './Overview';
import PresentationMode from './PresentationMode';
import EmergencyCalendar from './EmergencyCalendar';
import ServiceValues from './ServiceValues';
const ProductionSheet=lazy(()=>import('./ProductionSheet'));
const ServiceBudget=lazy(()=>import('./ServiceBudget'));
const FinanceClosing=lazy(()=>import('./FinanceClosing'));
import { monday, iso, isoWeekInfo, br, todayISO, DAYS } from './calendarDates';
import {
  type AuthMode,
  type AuthUser,
  profileSectionAllowed,
  sectionLabel,
  profileNames,
} from './accounts/permissions';
import {
  useAppearancePreference,
  type TableDensity,
  ThemeSelect,
} from './shared/appearance';
import {
  type Program,
  type Team,
  type Unavailability,
  type ExtraDemand,
  type CadastroPageData,
  type BulkProgramTarget,
  type BulkLaunchItem,
  type ShutdownMode,
  bulkReady,
  shutdownLabels,
} from './planning/models';
import {
  PRIMARY,
  EMPTY_PROGRAMS,
  calendarServiceTotal,
  calendarExecutionGoal,
  upsNumber,
  monthTitle,
  dayTitle,
  atNoon,
  rangeTitle,
  brlRound,
} from './planning/calendarSummary';
import { API } from './shared/api';
import { copyTextCompat, CopyIcon, SpreadsheetCopyArea } from './shared/clipboard';
import { splitTeams, needsSchedule, extraNeedsShutdown, programNeedsShutdown } from './planning/intervention';
import { submitProgramming } from './planning/submitProgramming';
import { useTableWindow } from './shared/useTableWindow';
import ExtraTeamOptions, { calendarRows, outsideTeams } from './planning/ExtraTeams';
import FieldReturn from './planning/FieldReturn';
import UpsSummary from './planning/UpsSummary';
import UnavailabilityFilters from './planning/UnavailabilityFilters';
import { matchesUnavailability, noUnavailabilityFilter } from './planning/unavailabilityFilter';
import { AuthScreen } from './accounts/AuthScreen';
import { SearchableMultiFilter, SearchableSelect, HeaderColumnFilter } from './shared/Filters';
import { brlPrice, ServicePriceCell } from './shared/ServicePriceCell';
import { shareText } from './planning/shareText';
import { PendingSchedule } from './planning/PendingSchedule';
import { RecordsPagination } from './shared/Pagination';
import { DatabaseView } from './database/DatabaseView';
import { SiprogExportChanges } from './planning/SiprogExportChanges';
import { UserAdminPanel } from './accounts/UserAdminPanel';
import { ProfilePage } from './accounts/ProfilePage';
import { useLook } from './theme/useLook';
import { LookPanel } from './theme/LookPanel';
import { ShutdownSelect, OpenPastAll, GpsCell, ShutdownOptions, OpenPastCell } from './planning/LaunchFields';
import { ProgramSheetSync } from './planning/ProgramSheetSync';
import { BulkAuditDialog } from './planning/BulkAuditDialog';


export default function App(){
 const [authMode,setAuthMode]=useState<AuthMode>('loading'),[currentUser,setCurrentUser]=useState<AuthUser|null>(null);
 const accountId=currentUser?.id??null;
 const [cadastroView,setCadastroView]=useKept<'todos'|'pendentes'|'repasses'>('cadastro.aba','todos');
 const [bulkAuditOpen,setBulkAuditOpen]=useState(false);
 const [timelineOrder,setTimelineOrder]=useState('');
 const [programSheetSyncOpen,setProgramSheetSyncOpen]=useState(false);
 const [density,setDensity]=useAppearancePreference<TableDensity>('planejamento.table-density','comfortable',['comfortable','compact'],accountId);
 const appearance=useLook(accountId);
 const [lookOpen,setLookOpen]=useState(false);
 useEffect(()=>{if(!accountId)setLookOpen(false)},[accountId]);
 const themeControl=<ThemeSelect value={appearance.mode} onChange={mode=>appearance.change({mode})}/>;
 const [saved]=useState(savedScreen);
 const [modalDirty,setModalDirty]=useState(false); const [section,setSectionState]=useState(saved.section||'Meu dia'),[week,setWeek]=useState(()=>saved.week?new Date(saved.week):monday(new Date())),[online,setOnline]=useState(true),[notice,setNotice]=useState(''),[busy,setBusy]=useState(false),[search,setSearch]=useState(saved.search||'');
 const [calendarData,setCalendarData]=useState<{start:string;end?:string;services:Program[];teams?:string[];dailyGoals?:Record<string,number>;goalWorkdays?:number;shutdowns?:Shutdown[]}>({start:'',services:[]});
 const refreshRequest=useRef<AbortController|null>(null);
 const [pendingPrograms,setPendingPrograms]=useState<Program[]>([]),[teams,setTeams]=useState<Team[]>([]),[unavailabilities,setUnavailabilities]=useState<Unavailability[]>([]),[extraDemands,setExtraDemands]=useState<ExtraDemand[]>([]),[extraCities,setExtraCities]=useState<string[]>([]),[showAdd,setShowAdd]=useState(false),[editing,setEditing]=useState<Program|null>(null);
 const [cadastroPage,setCadastroPage]=useState(0);
 const mobile=useMobile();
 const [serviceLayout,setServiceLayout]=useAppearancePreference('planejamento.service-layout','focus',['focus','table'] as const,accountId);
 const [allColumns,setAllColumns]=useAccountPreference('planejamento.cadastro-all-columns',false,(value):value is boolean=>typeof value==='boolean',accountId);
 const [cadastroPageSize,setCadastroPageSize]=useAccountPreference('planejamento.cadastro-page-size',25,(value):value is number=>typeof value==='number'&&[10,25,50,100].includes(value),accountId);
 const [cadastroResult,setCadastroResult]=useState<{key:string;criteria:string;data:CadastroPageData}|null>(null);
 const [cadastroRevision,setCadastroRevision]=useState(0);
 const [cadastroLoading,setCadastroLoading]=useState(false);
 const [cadastroError,setCadastroError]=useState('');
 const [returnBulkTargets,setReturnBulkTargets]=useState<BulkProgramTarget[]>([]);
 const [returnBulkGridFeedback,setReturnBulkGridFeedback]=useState('');
 const [operatorName,setOperatorName]=useState(''),[teamFilter,setTeamFilter]=useState<string[]>(saved.team||[]),[dateFilter,setDateFilter]=useState<string[]>(saved.date||[]),[statusFilter,setStatusFilter]=useState<string[]>(saved.status||[]),[originFilter,setOriginFilter]=useState<string[]>(saved.origin||[]);
 type CadastroFilters={search:string;team:string[];date:string[];status:string[];origin:string[]};
 const [savedCadastroFilters,setSavedCadastroFilters]=useAccountPreference<CadastroFilters|null>('planejamento.cadastro-filters',null,(value):value is CadastroFilters|null=>{
  if(value===null)return true;
  if(!value||typeof value!=='object')return false;
  const item=value as Record<string,unknown>;
  return typeof item.search==='string'&&[item.team,item.date,item.status,item.origin].every(isStringArray);
 },accountId);
 function applySavedFilters(){if(!savedCadastroFilters)return;setSearch(savedCadastroFilters.search);setTeamFilter(savedCadastroFilters.team);setDateFilter(savedCadastroFilters.date);setStatusFilter(savedCadastroFilters.status);setOriginFilter(savedCadastroFilters.origin);setCadastroPage(0);}
 // Limpa os filtros quando entra outra conta; a mesma conta mantém os seus ao recarregar.
 const filterOwner=useRef(saved.user??null);
 useEffect(()=>{if(!accountId||filterOwner.current===accountId)return;filterOwner.current=accountId;setTeamFilter([]);setDateFilter([]);setStatusFilter([]);setOriginFilter([]);setSearch('');setReturnBulkSelectedIds([]);
  setCadastroView('todos');setPlannerScope('mine');setPlannerFilter('');setExtraToSchedule(false);setExtraSearch('');setExtraLocalityFilter('');setExtraTeamFilter('');setExtraStatusFilter('');setExtraMonthFilter('');setExtraDateFilter('');setUnavailFilter(noUnavailabilityFilter);setMapSelection(undefined)},[accountId]);

 const [draggedProgram,setDraggedProgram]=useState<number|null>(null);
 const [routeRevisions,setRouteRevisions]=useState<Record<string,number>>({});
 const [routeBusy,setRouteBusy]=useState(false);
 const canReturn=!!currentUser&&(!currentUser.profile||currentUser.profile==='supervisor'&&!!currentUser.write_modules?.includes('returns'));
 const ownGroup=plannerGroup(currentUser);
 // O Calendário do programador abre só com as equipes dele; "Todas" vale até sair da conta.
 const [calendarAll,setCalendarAll]=useKept('calendario.todas',false),ownTeams=currentUser?.team_codes||[];
 useEffect(()=>{if(accountId&&saved.user!==accountId)setCalendarAll(false)},[accountId]);
 const [plannerScope,setPlannerScope]=useKept<'mine'|'all'>('cadastro.equipes','mine'),[plannerFilter,setPlannerFilter]=useKept('cadastro.programador','');
 const [cadastroCounts,setCadastroCounts]=useState<{owner:number;scope:string;pending?:number;waiting?:number;returned?:number}|null>(null);
 const counts=cadastroCounts?.owner===currentUser?.id&&cadastroCounts?.scope===plannerScope?cadastroCounts:null;
 const canExtra=!!currentUser&&(!currentUser.profile||['planner','supervisor'].includes(currentUser.profile)&&!!currentUser.write_modules?.includes('extra_demands'));
 const canUnavail=!!currentUser&&(!currentUser.profile||['planner','supervisor'].includes(currentUser.profile)&&!!currentUser.write_modules?.includes('unavailability'));
 // Programador e supervisor só mexem nas equipes vinculadas à conta; o servidor confere de novo.
 const ownsTeam=(code:string)=>!currentUser?.profile||!!currentUser.team_codes?.includes(code);
 const extraTeams=PRIMARY.filter(code=>!currentUser?.profile||currentUser.team_codes?.includes(code));
 const [extraToSchedule,setExtraToSchedule]=useKept('extras.programar',false);
 const canPlan=!!currentUser&&(!currentUser.profile||['planner','supervisor'].includes(currentUser.profile)&&!!currentUser.write_modules?.includes('planning'));
 const [calendarCell,setCalendarCell]=useState<{team:string;date:string}|null>(null); const [calendarOrder,setCalendarOrder]=useState<number[]>([]); const [routePositionDraft,setRoutePositionDraft]=useState<Record<number,string>>({}); const [orderSaving,setOrderSaving]=useState(false); const [copyNotice,setCopyNotice]=useState(''),[manualCopyText,setManualCopyText]=useState('');
 const calendarPanelRef=useRef<HTMLElement>(null);
 const [routeDirty,setRouteDirty]=useState(false);
 const [calendarPeriod,setCalendarPeriod]=useAppearancePreference<'week'|'month'|'day'>('planejamento.calendar-period','week',['week','month','day'],accountId);
 const [calendarAnchor,setCalendarAnchor]=useState(()=>saved.anchor?new Date(saved.anchor):new Date());
 const [onlyBusyTeams,setOnlyBusyTeams]=useState(false);
 const [calendarTeamFilter,setCalendarTeamFilter]=useAccountPreference<string[]>('planejamento.calendar-teams',[],isStringArray,accountId);
 const [capacityLimit,setCapacityLimit]=useAccountPreference('planejamento.capacity-limit',10,(value):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=100,accountId);
 const [showCapacity,setShowCapacity]=useAccountPreference('planejamento.calendar-capacity',true,(value):value is boolean=>typeof value==='boolean',accountId);
 const [goalFloor,setGoalFloor]=useAccountPreference('planejamento.goal-floor',80,(value):value is number=>typeof value==='number'&&Number.isInteger(value)&&value>=1&&value<=100,accountId);
 const [mapSelection,setMapSelection]=useKept<{date:string;team:string}|undefined>('mapa.escolha',undefined);
 useEffect(()=>{
  if(calendarCell)calendarPanelRef.current?.focus({preventScroll:window.innerWidth>1100});
 },[calendarCell]);
 function allowCalendarClose(){return !orderSaving&&!routeBusy&&(!routeDirty||window.confirm('Descartar a sequência ainda não salva?'))}
 function setSection(next:string){
  if(next!==section&&calendarCell){if(!allowCalendarClose())return;setCalendarCell(null);setRouteDirty(false);}
  if(next==='Mapa'&&next!==section)setMapSelection(undefined);
  setSectionState(next);
 }
 // Ao recarregar (pela atualização ou F5), a pessoa volta para a mesma tela e filtros.
 const screenNow=useRef<Parameters<typeof saveScreen>[0]>(null);
 screenNow.current=currentUser?{user:currentUser.id,section,search,team:teamFilter,date:dateFilter,status:statusFilter,origin:originFilter,week:week.toISOString(),anchor:calendarAnchor.toISOString()}:null;
 useEffect(()=>{const keep=()=>{saveScreen(screenNow.current);if(screenNow.current)savePoint(screenNow.current.user)};window.addEventListener('pagehide',keep);return ()=>window.removeEventListener('pagehide',keep)},[]);
 function openCalendarDay(day:string){const selected=new Date(`${day}T12:00:00`);setWeek(monday(selected));setCalendarAnchor(selected);setCalendarPeriod('week');setSection('Calendário')}
 function openMapForDay(date:string,teamCode=''){
  if(!allowCalendarClose())return;
  setCalendarCell(null);setRouteDirty(false);setMapSelection({date,team:teamCode});setSectionState('Mapa');
 }
 function changeCalendarPeriod(period:'week'|'month'|'day'){
  if(!allowCalendarClose())return;
  setCalendarCell(null);setRouteDirty(false);
  if(calendarPeriod==='week'){
   const today=new Date();
   setCalendarAnchor(iso(monday(today))===iso(week)?today:week);
  }
  if(period==='week'&&calendarPeriod!=='week')setWeek(monday(calendarAnchor));
  setCalendarPeriod(period);
 }
 function focusCalendarDay(offset:number){
  if(!allowCalendarClose())return;
  const day=new Date();day.setDate(day.getDate()+offset);
  setCalendarCell(null);setRouteDirty(false);setWeek(monday(day));setCalendarAnchor(day);setCalendarPeriod('day');
 }
 function moveCalendarPeriod(direction:number){
  if(!allowCalendarClose())return;
  setCalendarCell(null);setRouteDirty(false);
  if(direction===0){setWeek(monday(new Date()));setCalendarAnchor(new Date());return;}
  if(calendarPeriod==='week')setWeek(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+direction*7,12));
  else if(calendarPeriod==='month')setCalendarAnchor(d=>new Date(d.getFullYear(),d.getMonth()+direction,1,12));
  else setCalendarAnchor(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+direction,12));
 }
 const [bulkPreviewText,setBulkPreviewText]=useState<string|null>(null);
 const [bulkOpen,setBulkOpen]=useState(false),[bulkTeam,setBulkTeam]=useState(PRIMARY[0]),[bulkDate,setBulkDate]=useState(''),[bulkText,setBulkText]=useState(''),[bulkItems,setBulkItems]=useState<BulkLaunchItem[]>([]),[bulkDuplicates,setBulkDuplicates]=useState(0);
 const [intervention,setIntervention]=useState<ShutdownMode>(''),[bulkIntervention,setBulkIntervention]=useState<ShutdownMode>('');
 const [supportTeams,setSupportTeams]=useState<string[]>([]);
 const [bulkSupportTeams,setBulkSupportTeams]=useState<string[]>([]);
 const [os,setOs]=useState(''),[team,setTeam]=useState(PRIMARY[0]),[date,setDate]=useState(''),[auth,setAuth]=useState(''),[status,setStatus]=useState(''),[reason,setReason]=useState(''),[obs,setObs]=useState(''),[lookup,setLookup]=useState<any>(null),[lookupMsg,setLookupMsg]=useState('');
 const [extraEditing,setExtraEditing]=useState<ExtraDemand|null>(null),[extraSearch,setExtraSearch]=useKept('extras.busca',''),[extraLocalityFilter,setExtraLocalityFilter]=useKept('extras.cidade',''),[extraTeamFilter,setExtraTeamFilter]=useKept('extras.equipe',''),[extraStatusFilter,setExtraStatusFilter]=useKept('extras.status',''),[extraMonthFilter,setExtraMonthFilter]=useKept('extras.mes',''),[extraDateFilter,setExtraDateFilter]=useKept('extras.data',''),[extraSelectedIds,setExtraSelectedIds]=useState<number[]>([]),[extraBulkTeam,setExtraBulkTeam]=useState(''),[extraBulkDate,setExtraBulkDate]=useState(''),[extraBulkSchedule,setExtraBulkSchedule]=useState(''),[extraBulkStatus,setExtraBulkStatus]=useState(''),[extraBulkSI,setExtraBulkSI]=useState(''),[extraBulkOpen,setExtraBulkOpen]=useState(false),[extraBulkOccurrence,setExtraBulkOccurrence]=useState(''),[extraBulkRows,setExtraBulkRows]=useState<any[]>([]),[extraBulkBusy,setExtraBulkBusy]=useState(false),[extraForm,setExtraForm]=useState<any>({locality:'',occurrence:'',nds:'',team_code:'',scheduled_date:'',completion_date:'',execution_order:'',al:'',component_no:'',busbar:'',anomaly_description:'',defect_qty:'',si:'',reason_observation:'ACIONAMENTO EMERGENCIAL',status:'Pendente',month:''}),[extraCityDraft,setExtraCityDraft]=useState(''); const [extraOpen,setExtraOpen]=useState(false); const [unavailOpen,setUnavailOpen]=useState(false),[unavailEditing,setUnavailEditing]=useState<Unavailability[]|null>(null),[unavailStart,setUnavailStart]=useState(''),[unavailEnd,setUnavailEnd]=useState(''),[unavailTeams,setUnavailTeams]=useState<string[]>([]),[unavailType,setUnavailType]=useState('Folga'),[unavailDescription,setUnavailDescription]=useState('Turno Inteiro'),[unavailObservation,setUnavailObservation]=useState('');
 const [returning,setReturning]=useState<Program|null>(null),[returnStatus,setReturnStatus]=useState(''),[returnReason,setReturnReason]=useState(''),[returnObs,setReturnObs]=useState('');
 const [returnBulkOpen,setReturnBulkOpen]=useState(false),[returnBulkSelectedIds,setReturnBulkSelectedIds]=useKept<number[]>('cadastro.marcadas',[]),[returnBulkPaste,setReturnBulkPaste]=useState(''),[returnBulkStart,setReturnBulkStart]=useState(''),[returnBulkBusy,setReturnBulkBusy]=useState(false);
 const [importData,setImportData]=useState<{name:string;sheet:string;rows:ImportedRow[];headers:string[];count:number}|null>(null); const fileRef=useRef<HTMLInputElement>(null);
 const dates=useMemo(()=>Array.from({length:7},(_,i)=>{const d=new Date(week);d.setDate(d.getDate()+i);return d}),[week]);
 const calendarDates=useMemo(()=>{
  if(calendarPeriod==='week')return dates;
  if(calendarPeriod==='day')return [calendarAnchor];
  const year=calendarAnchor.getFullYear(),month=calendarAnchor.getMonth();
  return Array.from({length:new Date(year,month+1,0).getDate()},(_,i)=>new Date(year,month,i+1,12));
 },[calendarPeriod,dates,calendarAnchor]);
 const calendarStart=iso(calendarDates[0]),calendarEnd=iso(calendarDates[calendarDates.length-1]);
 const [elisandroRows,setElisandroRows]=useState<any[]>([]),[elisandroLoading,setElisandroLoading]=useState(false),[elisandroLoaded,setElisandroLoaded]=useState(false),[elisandroFilters,setElisandroFilters]=useState<Record<string,string[]>>({});
 const reportWeek=isoWeekInfo(week);
 const reportStart=iso(week), reportEnd=iso(dates[6]);
 const refreshScope=useRef({section,reportStart,calendarStart,calendarEnd,cadastroView});
 refreshScope.current={section,reportStart,calendarStart,calendarEnd,cadastroView};
 const calendarPrograms=calendarData.start===calendarStart&&calendarData.end===calendarEnd?calendarData.services:EMPTY_PROGRAMS;
 const programsByCell=useMemo(()=>{
  const cells=new Map<string,Program[]>();
  for(const program of calendarPrograms){
   const key=program.team_code+'|'+program.scheduled_date;
   const items=cells.get(key)??[];
   items.push(program);cells.set(key,items);
  }
  return cells;
 },[calendarPrograms]);
 const shutdownsByCell=useMemo(()=>{
  const cells=new Map<string,Shutdown[]>();
  for(const shutdown of calendarData.start===calendarStart&&calendarData.end===calendarEnd?calendarData.shutdowns||[]:[])for(const code of shutdown.teams){
   const key=code+'|'+shutdown.date;cells.set(key,[...(cells.get(key)??[]),shutdown]);
  }
  return cells;
 },[calendarData,calendarStart,calendarEnd]);
 const extraCalendarDays=useMemo(()=>{
  const days=new Map<string,Map<string,ExtraDemand[]>>();
  for(const demand of extraDemands){
   const day=demand.scheduled_date||demand.completion_date;
   if(!day||day<calendarStart||day>calendarEnd)continue;
   const teamDays=days.get(demand.team_code)??new Map<string,ExtraDemand[]>();
   const entries=teamDays.get(day)??[];
   entries.push(demand);
   teamDays.set(day,entries);
   days.set(demand.team_code,teamDays);
  }
  return days;
 },[extraDemands,calendarStart,calendarEnd]);
 const allCalendarTeams=calendarRows(calendarData.teams??PRIMARY,extraCalendarDays.keys());
 const helpTeams=useMemo(()=>currentUser?.profile?[]:outsideTeams(PRIMARY,teams,extraDemands.map(item=>item.team_code)),[currentUser,teams,extraDemands]);
 const calendarTeams=ownGroup&&!calendarAll?allCalendarTeams.filter(team=>ownTeams.includes(team)):allCalendarTeams;
 const shownTeamFilter=calendarTeamFilter.filter(team=>calendarTeams.includes(team));
 const canViewCalendarValues=!currentUser?.profile||!!currentUser.can_view_values;
 const calendarGoals=calendarData.dailyGoals??{};
 const calendarScroll=useRef<HTMLDivElement>(null);
 // No mês, a grade já abre no dia de hoje.
 useEffect(()=>{
  const grid=calendarScroll.current,today=grid?.querySelector<HTMLElement>('.cal-day[aria-current]');
  if(grid)grid.scrollLeft=calendarPeriod==='month'&&today?Math.max(0,today.offsetLeft-280):0;
 },[section,calendarPeriod,calendarStart]);
 const goalWorkdays=calendarData.goalWorkdays;
 const calendarScope=section==='Calendário'?calendarStart+'|'+calendarEnd:'';
 const elisandroCols=['PLANO_MES','Data de inspeção','Ordem de inspeção','Prio def','Classe do alvo','Ordem de serviço','Data de programação','Equipe','AL','N° Comp','Descrição de anomalia','Barramento'];
 const filteredElisandroRows=elisandroRows.filter(row=>elisandroCols.every(col=>!(elisandroFilters[col]||[]).length||(elisandroFilters[col]||[]).includes(String(row[col]??'—'))));
 async function loadElisandro(){setElisandroLoading(true);try{const r=await fetch(`${API}/api/elisandro?start=${reportStart}&end=${reportEnd}`);const d=await r.json();if(!r.ok)throw Error(d.error||'Falha ao montar a relação do supervisor.');setElisandroRows(d.rows||[]);setElisandroLoaded(true);setNotice(`${(d.rows||[]).length} serviço(s) encontrado(s) na semana ${reportWeek.week}.`)}catch(e){setNotice(e instanceof Error?e.message:'Falha ao consultar programação do supervisor.')}finally{setElisandroLoading(false)}}
 const [exportingSiprog,setExportingSiprog]=useState(false);
 const [siprogExportVersion,setSiprogExportVersion]=useState(0);
 const [siprogReview,setSiprogReview]=useState<{
  selection:{start:string;end:string;ids:number[]}; filename:string;token:string;
  rows:{id:number;order:string;date:string;team:string;issues:string[]}[];
 }|null>(null);
 const [siprogReviewError,setSiprogReviewError]=useState('');
 async function requestSiprogExport(){
  if(!filteredElisandroRows.length||exportingSiprog)return;
  const selection={start:reportStart,end:reportEnd,ids:filteredElisandroRows.map(row=>row.id)};
  const filename=`SIPROG_Semana_${String(reportWeek.week).padStart(2,'0')}_${reportWeek.year}.xlsx`;
  setExportingSiprog(true);
  setSiprogReviewError('');
  try{
   const response=await fetch(`${API}/api/elisandro/export`,{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...selection,preview:true}),
   });
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'Falha ao conferir a exportação.');
   if(refreshScope.current.section==='Elisandro'&&refreshScope.current.reportStart===selection.start)
    setSiprogReview({selection,filename,token:data.token,rows:data.rows});
  }catch(error){setNotice(error instanceof Error?error.message:'Falha ao conferir a exportação.');}
  finally{setExportingSiprog(false);}
 }
 async function exportElisandro(){
  if(currentUser?.profile&&!currentUser.can_export){setNotice('Seu perfil não permite exportar.');return}
  if(!siprogReview||exportingSiprog)return;
  setExportingSiprog(true);
  setSiprogReviewError('');
  try{
   const response=await fetch(`${API}/api/elisandro/export`,{
    method:'POST',headers:{'Content-Type':'application/json'},
    body:JSON.stringify({...siprogReview.selection,review_token:siprogReview.token}),
   });
   if(!response.ok){const data=await response.json();throw Error(data.error||'Falha ao exportar o SIPROG.');}
   const url=URL.createObjectURL(await response.blob());
   const link=document.createElement('a');
   link.href=url;
   link.download=siprogReview.filename;
   link.click();
   window.setTimeout(()=>URL.revokeObjectURL(url),1000);
   setSiprogReview(null);
   setSiprogExportVersion(value=>value+1);
   setNotice(`${siprogReview.rows.length} serviço(s) exportado(s) para Excel.`);
  }catch(error){setSiprogReviewError(error instanceof Error?error.message:'Falha ao exportar o SIPROG.');}
  finally{setExportingSiprog(false);}
 }
 async function copyElisandro(){if(!filteredElisandroRows.length){setNotice('Não há serviços com os filtros atuais para copiar.');return}const cols=elisandroCols;const text=[cols.join('\t'),...filteredElisandroRows.map(x=>cols.map(k=>String(x[k]??'')).join('\t'))].join('\n');const copied=await copyTextCompat(text);setNotice(copied?'Tabela copiada. Pode colar diretamente no Excel.':'O navegador bloqueou a cópia automática. Use Exportar Excel para obter a tabela.')}

 const [reportRevision,setReportRevision]=useState(0);
 async function refresh(){
  refreshRequest.current?.abort();
  const request=new AbortController();
  refreshRequest.current=request;
  const scope=refreshScope.current;
  async function read(path:string){
   const response=await fetch(`${API}${path}`,{signal:request.signal});
   if(!response.ok){
    if((response.status===401||response.status===403)&&!request.signal.aborted){
     setCurrentUser(null);setOperatorName('');setAuthMode('login');
    }
    throw Error('Falha ao atualizar os dados.');
   }
   return response.json();
  }
  function load(path:string,apply:(data:any)=>void){
   return read(path).then(data=>{if(!request.signal.aborted)apply(data)});
  }
  try{
   const me=await read('/api/auth/me');
   if(request.signal.aborted)return;
   setCurrentUser(me.user);
   setOperatorName(me.user?.display_name||'');
   const tasks=[load('/api/teams',data=>setTeams(data.teams||[]))];
   if(scope.section==='Calendário'){
    const range=new URLSearchParams({start:scope.calendarStart,end:scope.calendarEnd});
    tasks.push(load(`/api/calendar?${range}`,data=>setCalendarData({start:scope.calendarStart,end:scope.calendarEnd,services:data.services||[],teams:data.teams,dailyGoals:data.daily_goals,goalWorkdays:data.goal_workdays,shutdowns:data.shutdowns})));
   }
   if(scope.section==='Cadastro de serviços'){
    const pendingPath='/api/program-services?pending=1'+(plannerScope==='mine'?'&scope=mine':'');
    const identity={owner:Number(me.user.id),scope:plannerScope};
    const updateCounts=(change:{pending?:number;waiting?:number;returned?:number})=>setCadastroCounts(previous=>({...((previous&&previous.owner===identity.owner&&previous.scope===identity.scope)?previous:{}),...identity,...change}));
    if(scope.cadastroView==='pendentes'){
     tasks.push(load(pendingPath+'&summary=1',data=>{setPendingPrograms(data.services||[]);updateCounts({pending:data.services?.length||0})}));
    }else tasks.push(load(pendingPath+'&count=1',data=>updateCounts({pending:data.total})));
    if(!me.user.profile||['planner','supervisor'].includes(me.user.profile)){
     tasks.push(load('/api/planner-handoffs?count=1',data=>updateCounts({waiting:data.waiting,returned:data.returned})));
    }
   }
   if(scope.section==='Calendário'||scope.section==='Indisponibilidades')tasks.push(load('/api/unavailabilities',data=>setUnavailabilities(data.items||[])));
   if(scope.section==='Calendário'||scope.section==='Demandas Extras')tasks.push(load('/api/extra-demands',data=>setExtraDemands(data.items||[])));
   if(scope.section==='Demandas Extras')tasks.push(load('/api/extra-demands/cities',data=>setExtraCities(data.cities||[])));
   await Promise.all(tasks);
   if(!request.signal.aborted){
    setOnline(true);
    if(scope.section==='Relatórios')setReportRevision(value=>value+1);
    if(scope.section==='Cadastro de serviços'&&scope.cadastroView==='todos')setCadastroRevision(value=>value+1);
   }
  }catch{
   if(!request.signal.aborted)setOnline(false);
  }finally{
   if(refreshRequest.current===request)refreshRequest.current=null;
  }
 }
 useEffect(()=>{(async()=>{try{const r=await fetch(`${API}/api/auth/status`);const d=await r.json();if(!r.ok)throw Error();if(d.setup_required){setAuthMode('setup');return}const me=await fetch(`${API}/api/auth/me`);if(me.ok){const data=await me.json();setCurrentUser(data.user);setOperatorName(data.user?.display_name||'');setAuthMode('app')}else setAuthMode('login')}catch{setOnline(false);setAuthMode('login')}})()},[]);
 useEffect(()=>{
  if(authMode!=='app')return;
  let stopped=false;
  let timer:number|undefined;
  const interval=section==='Calendário'?5000:30000;
  async function poll(force=false){
   if(force||!refreshRequest.current)await refresh();
   if(!stopped)timer=window.setTimeout(poll,interval);
  }
  void poll(true);
  return ()=>{stopped=true;window.clearTimeout(timer);refreshRequest.current?.abort();};
 },[authMode,section,calendarScope,cadastroView,plannerScope]);
 async function handleAuthenticated(user:AuthUser){setCurrentUser(user);setOperatorName(user.display_name);setAuthMode('app');setSection(user.profile==='finance'&&user.can_view_values?'Fechamento':'Meu dia')}
 async function logout(){if(!allowCalendarClose())return;setCalendarCell(null);setRouteDirty(false);try{await fetch(`${API}/api/auth/logout`,{method:'POST'})}finally{setCurrentUser(null);setTimelineOrder('');setOperatorName('');setPendingPrograms([]);setCadastroResult(null);setReturnBulkSelectedIds([]);setReturnBulkTargets([]);setCalendarData({start:'',services:[]});setAuthMode('login');setSection('Meu dia')}}
 async function lookupOS(){setLookup(null);setLookupMsg('');if(!os.trim())return;try{const r=await fetch(`${API}/api/program-services/lookup?os=${encodeURIComponent(os.trim())}`);const d=await r.json();if(!r.ok)throw Error(d.error);setLookup(d);setLookupMsg(!d.found?'Ordem não encontrada na Base de dados.':d.state==='Já finalizada'?'Já finalizada':d.state==='Já programada'?'Já programada':'Encontrada e disponível. Campos E até J serão preenchidos automaticamente.')}catch(e){setLookupMsg(e instanceof Error?e.message:'Falha na consulta.')}}
 function openNew(){setModalDirty(false);if(!operatorName){setSection('Configurações');setNotice('Configure primeiro o nome do programador.');return}setEditing(null);setOs('');setTeam(extraTeams[0]||PRIMARY[0]);setDate('');setAuth('');setIntervention('');setSupportTeams([]);setStatus('');setReason('');setObs('');setLookup(null);setLookupMsg('');setShowAdd(true)}
 async function openProgramById(id:number){
   setBusy(true);
   try{
    const response=await fetch(`${API}/api/program-services/${id}`);
    const data=await response.json();
    if(!response.ok)throw Error(data.error||'Falha ao carregar os detalhes.');
    openEdit(data);
   }catch(error){setNotice(error instanceof Error?error.message:'Falha ao carregar os detalhes.');}
   finally{setBusy(false);}
 }
 async function openEdit(p:Program){
  if(p.summary)return openProgramById(p.id);
setProgramConflict(false);setModalDirty(false);setEditing(p);setOs(p.execution_order);setTeam(p.team_code||PRIMARY[0]);setDate(p.scheduled_date||'');setAuth(p.authorization||'');setIntervention(p.shutdown_mode||'');setSupportTeams(splitTeams(p.support_teams));setStatus(p.status||'');setReason(p.reason||'');setObs(p.observation||'');setLookup({found:true,data:p.lookup,eligible:true,already_registered:true});setLookupMsg('Cadastro carregado.');setShowAdd(true)}
 const unavailVersions=unavailEditing?Object.fromEntries(unavailEditing.map(x=>[String(x.id),x.updated_at??''])):undefined;
 const draftKind=showAdd?'program.'+(editing?editing.id+'.'+editing.revision:'new'):returning?'return.'+returning.id+'.'+returning.revision:extraOpen?'extra.'+(extraEditing?extraEditing.id+'.'+extraEditing.updated_at:'new'):unavailOpen?'absence.'+JSON.stringify(unavailVersions||'new'):'';
 const formKey='planejamento.session.'+accountId+'.'+draftKind;
 const draftProps={name:formKey,dirty:modalDirty};
 const extraFields=Object.fromEntries(['locality','occurrence','nds','team_code','scheduled_date','completion_date','execution_order','al','component_no','busbar','anomaly_description','defect_qty','si','reason_observation','status','month'].map(k=>[k,String(extraForm[k]??'')]));
 // Rascunhos: ficam neste navegador, por conta, e são apagados quando o lançamento é gravado.
 const [bulkDraft,setBulkDraft]=useAccountPreference<BulkDraft|null>('planejamento.draft.bulk',null,isBulkDraft,accountId);
 const [returnDraft,setReturnDraft]=useAccountPreference<ReturnDraft|null>('planejamento.draft.return',null,isReturnDraft,accountId);
 const [bulkRestoredAt,setBulkRestoredAt]=useState(0);
 useEffect(()=>{
  if(!bulkOpen)return;
  if(!bulkText.trim()&&!bulkItems.length){setBulkDraft(null);return}
  setBulkDraft({at:Date.now(),team:bulkTeam,date:bulkDate,intervention:bulkIntervention,supportTeams:bulkSupportTeams,text:bulkText,previewed:bulkPreviewText,
   items:bulkItems.map(item=>({order:item.execution_order,si:item.authorization||'',shutdown:item.shutdownModeOverride??null}))});
 },[bulkOpen,bulkText,bulkItems,bulkTeam,bulkDate,bulkIntervention,bulkSupportTeams,bulkPreviewText]);
 useEffect(()=>{
  if(!returnBulkOpen)return;
  const ids=returnBulkTargets.map(target=>target.id).join();
  if(returnBulkPaste.trim()&&returnBulkPaste!==returnBulkStart)setReturnDraft({at:Date.now(),targets:returnBulkTargets.map(({id,revision})=>({id,revision})),paste:returnBulkPaste});
  else setReturnDraft(old=>old&&old.targets.map(target=>target.id).join()===ids?null:old);
 },[returnBulkOpen,returnBulkPaste,returnBulkStart,returnBulkTargets]);
 function openBulkLaunch(draft:BulkDraft|null){
  setBulkRestoredAt(draft?.at||0);setBulkDuplicates(0);
  setBulkTeam(draft&&teams.some(item=>item.code===draft.team)?draft.team:extraTeams[0]||PRIMARY[0]);setBulkDate(draft?.date||'');
  setBulkIntervention((draft?.intervention||'') as ShutdownMode);setBulkSupportTeams(draft?.supportTeams||[]);
  setBulkText(draft?.text||'');setBulkPreviewText(draft?.previewed??null);
  // Até a nova consulta, nada do rascunho pode ser lançado: a situação das ordens pode ter mudado.
  setBulkItems((draft?.items||[]).map(item=>({execution_order:item.order,found:false,eligible:false,already_registered:false,issue:'Consulte novamente',authorization:item.si,shutdownModeOverride:(item.shutdown??undefined) as ShutdownMode|undefined})));
  setBulkOpen(true);
  if(draft?.items.length&&draft.previewed===draft.text)void previewBulk(draft.text,true);
 }
 function scheduleFromMap(orders:string[],team='',date=''){
  if(bulkDraft&&!window.confirm('Há um rascunho no Lançamento em massa. Descartar e começar com as ordens escolhidas?'))return;
  openBulkLaunch({at:0,team,date,intervention:'',supportTeams:[],text:orders.join('\n'),previewed:null,items:[]});
  void previewBulk(orders.join('\n'));
 }
 async function previewBulk(text=bulkText,keepOrder=bulkPreviewText===bulkText){setBusy(true);try{const r=await fetch(`${API}/api/program-services/bulk-preview?orders=${encodeURIComponent(text)}`);const d=await r.json();if(!r.ok)throw Error(d.error);setBulkItems(previous=>{
   const drafts=new Map(previous.map(item=>[item.execution_order,item])),position=new Map(previous.map((item,index)=>[item.execution_order,index]));
   const next:BulkLaunchItem[]=(d.items||[]).map((item:BulkLaunchItem)=>{
    const draft=drafts.get(item.execution_order);
    return {...item,authorization:draft?.authorization||'',shutdownModeOverride:draft?.shutdownModeOverride,previousStatus:draft?.previousStatus,previousReason:draft?.previousReason};
   });
   return keepOrder?next.sort((a,b)=>(position.get(a.execution_order)??Infinity)-(position.get(b.execution_order)??Infinity)||0):next;
  });setBulkPreviewText(text);setBulkDuplicates(d.duplicates_in_paste||0);if(!d.items?.length)setNotice('Cole pelo menos uma Ordem de Serviço.')}catch(e){setNotice(e instanceof Error?e.message:'Falha ao consultar ordens')}finally{setBusy(false)}}
 function moveBulk(index:number,delta:number){if(index+delta<0||index+delta>=bulkItems.length)return;setBulkItems(items=>{const next=[...items],to=index+delta;if(to<0||to>=next.length)return items;[next[index],next[to]]=[next[to],next[index]];return next})}
 async function saveBulk(){if(bulkPreviewText!==bulkText){setNotice('Consulte a Base de dados novamente para atualizar a prévia.');return}if(!operatorName){setSection('Configurações');setNotice('Configure primeiro o nome do programador.');return}const valid=bulkItems.filter(bulkReady),closing=valid.filter(x=>!x.eligible).length;if(!valid.length){setNotice('Não há ordens válidas para lançar.');return}if(!bulkTeam||!bulkDate){setNotice('Selecione a equipe e a data.');return}if(!window.confirm(`Confirmar lançamento de ${valid.length} serviço(s) para ${bulkTeam} em ${br(bulkDate)}? A ordem exibida será preservada.${closing?`\n\nTambém será registrado o retorno da data anterior de ${closing} ordem(ns).`:''}`))return;setBusy(true);try{const d=await submitProgramming(`${API}/api/program-services/bulk`,'POST',{team_code:bulkTeam,scheduled_date:bulkDate,items:valid.map(x=>({execution_order:x.execution_order,authorization:x.authorization?.trim()||'',shutdown_mode:x.shutdownModeOverride??bulkIntervention,support_teams:(x.shutdownModeOverride??bulkIntervention)==='with_shutdown'?bulkSupportTeams:[],...(!x.eligible&&x.open_past?{previous:{program_service_id:x.open_past.id,status:x.previousStatus||'Reprogramar',reason:x.previousReason}}:{})}))});if(!d)return;setNotice(`${d.created} serviço(s) lançados com sucesso, na sequência definida.`);setBulkDraft(null);setBulkOpen(false);setBulkItems([]);setBulkText('');await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Erro no lançamento em massa')}finally{setBusy(false)}}
 async function removeProgramming(programs:BulkProgramTarget[]){
  const scheduled=programs.filter(p=>p.scheduled_date||p.team_code);
  if(!scheduled.length){setNotice('Os serviços selecionados já estão sem programação.');return false}
  const one=scheduled.length===1;
  if(!window.confirm(`Remover a programação ${one?`da ordem ${scheduled[0].execution_order}`:`de ${scheduled.length} serviços`}?\n\n${one?'Ela sai':'Eles saem'} do calendário e ${one?'volta':'voltam'} para a lista A programar, sem data e sem equipe.`))return false;
  setBusy(true);
  try{
   const response=await fetch('/api/program-services/unschedule',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items:scheduled.map(({id,revision})=>({id,revision}))})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error);
   setReturnBulkSelectedIds([]);
   setNotice(one?`Programação da ordem ${scheduled[0].execution_order} removida.`:`Programação removida de ${result.updated} serviços.`);await refresh();
   return true;
  }catch(error){setNotice(error instanceof Error?error.message:'Falha ao remover a programação.');return false}
  finally{setBusy(false)}
 }

 const [programConflict,setProgramConflict]=useState(false);
 // Edição rápida de data, equipe e SI. Em vários serviços, campo vazio mantém o valor de cada um.
 const [undoEdit,setUndoEdit]=useState<{payload:Record<string,unknown>;order:string;owner:number;expires:number}|null>(null);
 useEffect(()=>{setUndoEdit(null)},[accountId]);
 useEffect(()=>{
  if(!undoEdit)return;
  const timer=window.setTimeout(()=>setUndoEdit(null),Math.max(0,undoEdit.expires-Date.now()));
  return ()=>window.clearTimeout(timer);
 },[undoEdit]);
 async function revertQuickEdit(){
  if(!undoEdit||undoEdit.owner!==accountId||busy||Date.now()>=undoEdit.expires)return;
  if(!window.confirm('Restaurar os campos alterados da OS '+undoEdit.order+'? Se a equipe ou data mudar, a ordem volta ao fim da rota.'))return;
  setBusy(true);
  try{
   const result=await submitProgramming(API+'/api/program-services/bulk-edit','POST',undoEdit.payload);
   if(!result)return;
   setUndoEdit(null);
   setNotice(result.code==='program_version_conflict'?'A ordem mudou desde a edição. Nada foi desfeito.':'Edição desfeita e registrada no histórico.');
   await refresh();
  }catch(error){setNotice(error instanceof Error?error.message:'Falha ao desfazer a edição.')}
  finally{setBusy(false)}
 }
 const [quickEdit,setQuickEdit]=useState<BulkProgramTarget[]|null>(null);
 const [quickDraft,setQuickDraft]=useState({scheduled_date:'',team_code:'',authorization:''});
 const [quickError,setQuickError]=useState('');
 const [quickMode,setQuickMode]=useState<ShutdownMode|'keep'>('keep'),[quickSupport,setQuickSupport]=useState<string[]>([]);
 const quickBase=quickEdit?.length===1?{scheduled_date:quickEdit[0].scheduled_date||'',team_code:quickEdit[0].team_code||'',authorization:quickEdit[0].authorization||''}:{scheduled_date:'',team_code:'',authorization:''};
 const quickModeBase:ShutdownMode|'keep'=quickEdit?.length===1?quickEdit[0].shutdown_mode||'':'keep';
 const quickSupportBase=quickEdit?.length===1?splitTeams(quickEdit[0].support_teams):[];
 const quickChanges:Record<string,unknown>={
  ...Object.fromEntries(Object.entries(quickDraft).filter(([field,value])=>value.trim()!==quickBase[field as keyof typeof quickBase])),
  ...(quickMode!==quickModeBase?{shutdown_mode:quickMode}:{}),
  ...(quickMode==='with_shutdown'&&(quickMode!==quickModeBase||[...quickSupport].sort().join()!==[...quickSupportBase].sort().join())?{support_teams:quickSupport}:{}),
 };
 const quickDirty=Object.keys(quickChanges).length>0;
 const quickMissing=quickChanges.scheduled_date===''||quickChanges.team_code==='';
 function openQuickEdit(programs:BulkProgramTarget[]){
  const only=programs.length===1?programs[0]:null;
  setQuickDraft({scheduled_date:only?.scheduled_date||'',team_code:only?.team_code||'',authorization:only?.authorization||''});
  setQuickMode(only?only.shutdown_mode||'':'keep');setQuickSupport(splitTeams(only?.support_teams));
  setQuickError('');setQuickEdit(programs);
 }
 function closeQuickEdit(){if(quickEdit)closeDraft(busy,quickDirty,()=>setQuickEdit(null));}
 async function saveQuickEdit(){
  if(!quickEdit||busy||!quickDirty||quickMissing)return;
  setBusy(true);setQuickError('');
  try{
   const updated=await submitProgramming(`${API}/api/program-services/bulk-edit`,'POST',{...quickChanges,items:quickEdit.map(({id,revision})=>({id,revision}))});
   if(!updated)return;
   if(updated.code==='program_version_conflict'){setQuickError('Alguém alterou este cadastro agora há pouco. Feche esta janela e abra a edição novamente.');await refresh();return}
   setUndoEdit(updated.undo&&accountId?{payload:updated.undo,order:quickEdit[0].execution_order,owner:accountId,expires:Date.now()+60000}:null);
   setNotice(quickEdit.length===1?`Ordem ${quickEdit[0].execution_order} atualizada.`:`${updated.updated} serviço(s) atualizado(s).`);
   setQuickEdit(null);setReturnBulkSelectedIds([]);
   await refresh();
  }catch(error){setQuickError(error instanceof Error?error.message:'Não foi possível salvar.')}
  finally{setBusy(false);}
 }
 async function saveProgram(){if(!operatorName){setSection('Configurações');setNotice('Configure primeiro o nome do programador.');return}setBusy(true);try{const payload={execution_order:os.trim(),team_code:team,scheduled_date:date,authorization:auth,status,reason,observation:obs,revision:editing?.revision,shutdown_mode:intervention,support_teams:intervention==='with_shutdown'?supportTeams.filter(code=>code!==team):[]};const d=await submitProgramming(editing?`${API}/api/program-services/${editing.id}`:`${API}/api/program-services`,editing?'PUT':'POST',payload);if(!d)return;if(d.code==='program_version_conflict'){setProgramConflict(true);return}setNotice(editing?'Cadastro atualizado.':'Serviço cadastrado com sucesso.');forgetForm(formKey);setModalDirty(false);setShowAdd(false);await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Erro ao salvar')}finally{setBusy(false)}}
 function openCalendarCell(teamCode:string,day:string){if(!allowCalendarClose())return;setRouteDirty(false);const items=calendarPrograms.filter(p=>p.team_code===teamCode&&p.scheduled_date===day).sort((a,b)=>(a.sequence_no||999999)-(b.sequence_no||999999)||a.id-b.id);setCalendarCell({team:teamCode,date:day});setCalendarOrder(items.map(p=>p.id));setRouteRevisions(Object.fromEntries(items.map(p=>[String(p.id),p.revision])));setRoutePositionDraft(Object.fromEntries(items.map((p,i)=>[p.id,String(i+1)])));setCopyNotice('');setManualCopyText('')}
 function moveCalendarItem(index:number,delta:number){setRouteDirty(true);setCalendarOrder(old=>{const next=[...old],to=index+delta;if(to<0||to>=next.length)return old;[next[index],next[to]]=[next[to],next[index]];return next})} function moveCalendarItemTo(index:number,position:number){setCalendarOrder(old=>{const to=Math.max(0,Math.min(old.length-1,position-1));if(to===index)return old;const next=[...old];const [item]=next.splice(index,1);next.splice(to,0,item);setRoutePositionDraft(Object.fromEntries(next.map((id,i)=>[id,String(i+1)])));setRouteDirty(true);return next})}
 async function saveCalendarOrder(){if(!calendarCell||!operatorName)return;setOrderSaving(true);try{const r=await fetch(`${API}/api/calendar/reorder`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({team_code:calendarCell.team,scheduled_date:calendarCell.date,ids:calendarOrder,revisions:routeRevisions})});const d=await r.json();if(!r.ok)throw Error(d.error||'Não foi possível salvar a sequência.');setNotice(`Sequência da equipe ${calendarCell.team} salva. ${d.count} serviço(s) organizados.`);setRouteDirty(false);await refresh();setCalendarCell(null)}catch(e){setNotice(e instanceof Error?e.message:'Falha ao salvar sequência')}finally{setOrderSaving(false)}}
 async function suggestRoute(){
  if(!calendarCell||!canPlanCell)return;
  setRouteBusy(true);setCopyNotice('');
  try{
   const response=await fetch('/api/calendar/route-preview?'+new URLSearchParams({team:calendarCell.team,date:calendarCell.date}));
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao calcular a rota.');
   if(result.ids.length!==calendarOrder.length||result.ids.some((id:number)=>!calendarOrder.includes(id)))throw Error('A lista mudou. Feche e abra novamente o dia.');
   if(result.located<2){setCopyNotice('São necessárias pelo menos duas ordens com coordenadas.');return}
   setCalendarOrder(result.ids);setRouteRevisions(result.revisions);setRoutePositionDraft(Object.fromEntries(result.ids.map((id:number,index:number)=>[id,String(index+1)])));
   setRouteDirty(true);setCopyNotice('Distância estimada em linha reta: '+result.before_km+' km → '+result.after_km+' km. '+result.missing+' sem coordenadas mantidas na posição original. Revise e salve a sequência.');
  }catch(error){setCopyNotice(error instanceof Error?error.message:'Falha ao calcular a rota.')}
  finally{setRouteBusy(false)}
 }
 async function dropProgram(id:number,teamCode:string,day:string){
  setDraggedProgram(null);
  const program=calendarPrograms.find(item=>item.id===id);
  if(!canPlan||!ownsTeam(teamCode)||!program||program.status==='Executado'||(program.team_code===teamCode&&program.scheduled_date===day)||!allowCalendarClose())return;
  if(!window.confirm('Mover a ordem '+program.execution_order+' para '+teamCode+' em '+br(day)+'?'))return;
  setBusy(true);
  try{
   const result=await submitProgramming('/api/program-services/'+program.id,'PUT',{team_code:teamCode,scheduled_date:day,revision:program.revision,calendar_move:true});
   if(!result)return;
   if(result.code==='program_version_conflict')throw Error('A programação foi alterada. Atualize o calendário.');
   setNotice('Ordem '+program.execution_order+' reprogramada.');setCalendarCell(null);setRouteDirty(false);await refresh();
  }catch(error){setNotice(error instanceof Error?error.message:'Falha ao mover o serviço.')}
  finally{setBusy(false)}
 }
 const calendarDayExtras=calendarCell?extraCalendarDays.get(calendarCell.team)?.get(calendarCell.date)??[]:[];
 const calendarExtraOrders=new Set(calendarDayExtras.map(demand=>demand.execution_order.trim()).filter(Boolean));
 const calendarItems=calendarCell?calendarOrder.map(id=>calendarPrograms.find(p=>p.id===id)).filter((p):p is Program=>Boolean(p)):[];
 const dayPoints=usePoints(calendarItems.map(item=>item.id),mobile&&!!calendarCell);
 const calendarTotal=calendarServiceTotal(calendarItems);
 const canPlanCell=canPlan&&!!calendarCell&&ownsTeam(calendarCell.team);
 const selectedGoal=calendarCell?calendarGoals[calendarCell.team]:undefined;
 const selectedGoalStatus=calendarExecutionGoal(selectedGoal,calendarTotal);
 const selectedAvailabilityConflict=!!calendarCell&&(calendarItems.length>0||calendarDayExtras.length>0)&&unavailabilities.some(item=>item.team_code===calendarCell.team&&item.start_date<=calendarCell.date&&item.end_date>=calendarCell.date&&(item.description==='Turno Inteiro'||item.type.toLocaleLowerCase('pt-BR')==='folga'));
 async function openReturnById(id:number){
  setBusy(true);
  try{const response=await fetch(`${API}/api/program-services/${id}`);const data=await response.json();if(!response.ok)throw Error(data.error||'Falha ao carregar a ordem.');await openReturnForProgram(data)}
  catch(error){setNotice(error instanceof Error?error.message:'Falha ao carregar a ordem.')}finally{setBusy(false)}
 }
 async function openReturnForProgram(p:Program){setModalDirty(false);if(!operatorName){setSection('Configurações');setNotice('Configure o responsável antes de registrar retornos.');return}setReturning(p);setReturnStatus(p.status||'');setReturnReason(p.reason||'');setReturnObs(p.observation||'')}
 function parseReturnBulkPaste(raw:string){
  return parseReturnBulkGrid(raw).map(([status='',reason='',observation=''])=>({status,reason,observation}));
 }
 function buildReturnBulkMatrix(){
  return Array.from({length:returnBulkTargets.length},(_,ri)=>{
   const x=returnBulkParsed[ri]||{status:'',reason:'',observation:''};
   return [x.status,x.reason,x.observation];
  });
 }
 function handleReturnBulkGridPaste(e:React.ClipboardEvent<HTMLDivElement>){
  const target=e.target as HTMLElement;
  const cell=target.closest<HTMLElement>('[data-grid-row][data-grid-col]');
  if(!cell)return;
  const text=e.clipboardData.getData('text/plain');
  if(text==='')return;
  e.preventDefault();
  const startRow=Number(cell.dataset.gridRow||0),startCol=Number(cell.dataset.gridCol||0);
  const matrix=buildReturnBulkMatrix();
  const cells=parseReturnBulkGrid(text);
  if(!cells.length)return;
  if(startCol===2&&cells.length===1&&cells[0].length===1){
   const input=target as HTMLInputElement,old=matrix[startRow][2];
   const {value,caret}=insertObservation(old,cells[0][0],input.selectionStart??old.length,input.selectionEnd??old.length);
   updateReturnBulkCell(startRow,2,value);
   requestAnimationFrame(()=>input.setSelectionRange(caret,caret));
   return;
  }
  if(cells.length>matrix.length-startRow||cells.some(row=>row.length>3-startCol)){
   setReturnBulkGridFeedback('A colagem não cabe a partir desta célula. No Excel, copie apenas as linhas das ordens selecionadas e as colunas correspondentes.');
   return;
  }
  const pasted=pasteReturnGrid(matrix,cells,startRow,startCol);
  setReturnBulkGridFeedback(pasted.kept?`${pasted.kept} ${pasted.kept===1?'observação já tinha texto e foi mantida':'observações já tinham texto e foram mantidas'}; o que você colou entrou depois.`:'');
  setReturnBulkPaste(serializeReturnBulkGrid(pasted.matrix));
 }
 function updateReturnBulkCell(row:number,col:number,value:string){
  const matrix=buildReturnBulkMatrix();
  if(row>=0&&row<matrix.length&&col>=0&&col<3){
   matrix[row][col]=value;
   setReturnBulkGridFeedback('');
   setReturnBulkPaste(serializeReturnBulkGrid(matrix));
  }
 }
 function handleReturnBulkCellKeyDown(e:React.KeyboardEvent<HTMLInputElement>,row:number,col:number){
  const input=e.currentTarget;
  const atStart=input.selectionStart===0&&input.selectionEnd===0;
  const atEnd=input.selectionStart===input.value.length&&input.selectionEnd===input.value.length;
  const horizontal=(e.key==='ArrowLeft'&&atStart)||(e.key==='ArrowRight'&&atEnd);
  if(e.key!=='Enter'&&e.key!=='Tab'&&e.key!=='ArrowUp'&&e.key!=='ArrowDown'&&!horizontal)return;
  let nextRow=row,nextCol=col;
  if(e.key==='Enter'||e.key==='Tab'){
   const step=e.shiftKey?-1:1;
   const flat=row*3+col+step;
   nextRow=Math.floor(flat/3);nextCol=flat%3;
  }else if(e.key==='ArrowUp'||e.key==='ArrowDown'){
   nextRow=row+(e.key==='ArrowDown'?1:-1);
  }else{
   nextCol=col+(e.key==='ArrowRight'?1:-1);
   if(nextCol<0){nextRow=row-1;nextCol=2}
   if(nextCol>2){nextRow=row+1;nextCol=0}
  }
  if(nextRow<0||nextRow>=returnBulkTargets.length||nextCol<0||nextCol>2)return;
  e.preventDefault();
  const selector=`[data-grid-row="${nextRow}"][data-grid-col="${nextCol}"]`;
  const next=e.currentTarget.closest('.return-bulk-grid-wrap')?.querySelector<HTMLInputElement>(selector);
  next?.focus();
  // Na observação o cursor vai para o fim: com o texto selecionado, digitar ou colar apagaria tudo.
  if(nextCol===2)next?.setSelectionRange(next.value.length,next.value.length);else next?.select();
 }
 async function saveReturnBulk(){
  if(!operatorName){setSection('Configurações');setNotice('Configure primeiro o nome do programador.');return}
  if(!returnBulkTargets.length){setNotice('Selecione as ordens que receberão retorno.');return}
  if(returnBulkParsed.length!==returnBulkTargets.length){setNotice(`A colagem possui ${returnBulkParsed.length} linha(s), mas há ${returnBulkTargets.length} ordem(ns) selecionada(s). Ajuste as seleções ou a colagem.`);return}
  const invalid=returnBulkParsed.findIndex(x=>!normalizeReturnBulkStatus(x.status));
  if(invalid>=0){setNotice(`Status inválido na linha ${invalid+1}. Use Executado, Não executado ou Reprogramar.`);return}
  if(!window.confirm(`Aplicar retorno em ${returnBulkTargets.length} serviço(s), seguindo a ordem exibida na tabela?`))return;
  setReturnBulkBusy(true);
  try{
   const items=returnBulkTargets.map((program,i)=>({program_service_id:program.id,revision:program.revision,execution_order:program.execution_order,...returnBulkParsed[i],status:normalizeReturnBulkStatus(returnBulkParsed[i].status)}));
   const r=await fetch(`${API}/api/services/return-bulk`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items})});
   const d=await r.json();if(!r.ok)throw Error(d.error||'Falha ao registrar os retornos em massa.');
   setNotice(`${d.updated||items.length} retorno(s) registrado(s) com sucesso.`);setReturnDraft(null);setReturnBulkOpen(false);setReturnBulkPaste('');setReturnBulkSelectedIds([]);await refresh();
  }catch(e){setNotice(e instanceof Error?e.message:'Falha ao registrar retornos em massa.')}finally{setReturnBulkBusy(false)}
 }
 async function saveReturnForProgram(){if(!returning||!returnStatus)return;setBusy(true);try{const r=await fetch(`${API}/api/services/return`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({program_service_id:returning.id,revision:returning.revision,execution_order:returning.execution_order,status:returnStatus,reason:returnReason,observation:returnObs})});const d=await r.json();if(!r.ok)throw Error(d.error);setNotice(`Retorno da ordem ${returning.execution_order} registrado: ${returnStatus}.`);forgetForm(formKey);setModalDirty(false);setReturning(null);await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Falha ao registrar retorno')}finally{setBusy(false)}}
 function openExtraNew(){setModalDirty(false);if(!operatorName){setSection('Configurações');setNotice('Configure o responsável antes de cadastrar demandas extras.');return}if(!extraCities.length)void fetch(`${API}/api/extra-demands/cities`).then(response=>response.ok?response.json():null).then(data=>{if(data)setExtraCities(data.cities||[])}).catch(()=>{});setExtraEditing(null);setExtraCityDraft('');setExtraForm({locality:'',occurrence:'',nds:'',team_code:'',scheduled_date:'',completion_date:'',execution_order:'',al:'',component_no:'',busbar:'',anomaly_description:'',defect_qty:'',si:'',reason_observation:'ACIONAMENTO EMERGENCIAL',status:'Pendente',month:''});setExtraOpen(true)}
 function openExtraEdit(item:ExtraDemand){setModalDirty(false);setExtraEditing(item);setExtraCityDraft('');setExtraForm({...item});setExtraOpen(true)}
 async function saveExtra(){if(!operatorName)return;setBusy(true);try{const url=extraEditing?`${API}/api/extra-demands/${extraEditing.id}`:`${API}/api/extra-demands`;const r=await fetch(url,{method:extraEditing?'PUT':'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(extraForm)});const d=await r.json();if(!r.ok)throw Error(d.error||'Falha ao salvar demanda extra');{const day=extraForm.scheduled_date||extraForm.completion_date;setNotice((extraEditing?'Demanda extra atualizada. ':'Demanda extra cadastrada. ')+(extraForm.team_code&&!PRIMARY.includes(extraForm.team_code)?`Ela fica em Demandas Extras, na equipe ${extraForm.team_code}.`:day&&extraForm.team_code?`Ela está no calendário da ${extraForm.team_code} em ${br(day)}.`:'Sem equipe e data, ela ainda não aparece no calendário.'))}forgetForm(formKey);setModalDirty(false);setExtraOpen(false);await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Falha ao salvar demanda extra')}finally{setBusy(false)}}
 async function addExtraCity(){const name=extraCityDraft.trim();if(!name)return;try{const r=await fetch(`${API}/api/extra-demands/cities`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({name})});const d=await r.json();if(!r.ok)throw Error(d.error);setExtraCities(old=>Array.from(new Set([...old,name])).sort((a,b)=>a.localeCompare(b,'pt-BR')));setExtraForm((f:any)=>({...f,locality:name}));setExtraCityDraft('')}catch(e){setNotice(e instanceof Error?e.message:'Falha ao cadastrar localidade')}}
 async function deleteExtra(id:number){if(!window.confirm('Excluir definitivamente esta demanda extra?'))return;try{const r=await fetch(`${API}/api/extra-demands/${id}`,{method:'DELETE'});const d=await r.json();if(!r.ok)throw Error(d.error);setNotice('Demanda extra excluída.');await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Falha ao excluir demanda extra')}}
 function openUnavailability(){setModalDirty(false);if(!operatorName){setSection('Configurações');setNotice('Configure o responsável antes de cadastrar indisponibilidades.');return}setUnavailEditing(null);setUnavailStart('');setUnavailEnd('');setUnavailTeams([]);setUnavailType('Folga');setUnavailDescription('Turno Inteiro');setUnavailObservation('');setUnavailOpen(true)}
 function editUnavailability(group:Unavailability[]){const first=group[0];setModalDirty(false);setUnavailEditing(group);setUnavailStart(first.start_date);setUnavailEnd(first.end_date);setUnavailTeams(group.map(item=>item.team_code));setUnavailType(first.type);setUnavailDescription(first.description);setUnavailObservation(first.observation||'');setUnavailOpen(true)}
 async function saveUnavailability(){if(!unavailStart||!unavailEnd||unavailEnd<unavailStart||!unavailTeams.length){setNotice('Informe o período e selecione ao menos uma equipe.');return}setBusy(true);try{const d=await submitProgramming(`${API}/api/unavailabilities${unavailEditing?'/'+unavailEditing[0].group_id:''}`,unavailEditing?'PUT':'POST',{versions:unavailVersions,start_date:unavailStart,end_date:unavailEnd,teams:unavailTeams,type:unavailType,description:unavailDescription,observation:unavailObservation});if(!d)return;setNotice(unavailEditing?'Indisponibilidade alterada. O calendário já mostra a mudança.':`Indisponibilidade cadastrada para ${d.teams.length} equipe(s). Ela já aparece no calendário.`);forgetForm(formKey);setModalDirty(false);setUnavailOpen(false);await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Falha ao cadastrar indisponibilidade')}finally{setBusy(false)}}
 async function deleteUnavailability(groupId:string){if(!operatorName)return;if(!window.confirm('Excluir definitivamente esta indisponibilidade de todas as equipes selecionadas?'))return;setBusy(true);try{const r=await fetch(`${API}/api/unavailabilities/${groupId}`,{method:'DELETE'});const d=await r.json();if(!r.ok)throw Error(d.error);setNotice('Indisponibilidade excluída.');await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Falha ao excluir indisponibilidade')}finally{setBusy(false)}}
 async function addTeam(){const code=window.prompt('Código da nova equipe de retorno:');if(!code?.trim())return;const r=await fetch(`${API}/api/teams`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({code})});const d=await r.json();if(!r.ok){setNotice(d.error);return}await refresh();setNotice(`Equipe ${d.code} adicionada ao cadastro. Ela não altera o calendário principal.`)}
 async function onFile(file?:File){if(!file)return;setBusy(true);try{const r=await readWorkbook(file);setImportData({name:file.name,sheet:r.sheetName,rows:r.rows,headers:r.headers,count:r.nonEmptyRows});setNotice(`Prévia pronta: ${r.nonEmptyRows.toLocaleString('pt-BR')} registros.`)}catch(e){setNotice(e instanceof Error?e.message:'Erro ao ler arquivo')}finally{setBusy(false)}}
 async function confirmImport(){if(!importData)return;if(!online){setNotice('API local desconectada.');return}if(!window.confirm(`Importar ${importData.count.toLocaleString('pt-BR')} registros em novo lote? A planilha original não será alterada.`))return;setBusy(true);try{const r=await fetch(`${API}/api/import`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({fileName:importData.name,sheetName:importData.sheet,rows:importData.rows})});const d=await r.json();if(!r.ok)throw Error(d.error);setNotice(`${d.imported.toLocaleString('pt-BR')} registros importados no lote ${d.batchId}.`);setImportData(null);await refresh()}catch(e){setNotice(e instanceof Error?e.message:'Erro na importação')}finally{setBusy(false)}}
 const filteredExtraDemands=useMemo(()=>extraDemands.filter(x=>{if(extraToSchedule&&!needsSchedule(x))return false;const q=extraSearch.trim().toLocaleLowerCase('pt-BR');return (!q||[x.locality,x.occurrence,x.nds,x.team_code,x.execution_order,x.al,x.component_no,x.busbar,x.anomaly_description,x.si].some(v=>String(v||'').toLocaleLowerCase('pt-BR').includes(q)))&&(!extraLocalityFilter||x.locality===extraLocalityFilter)&&(!extraTeamFilter||x.team_code===extraTeamFilter)&&(!extraStatusFilter||x.status===extraStatusFilter)&&(!extraMonthFilter||(x.month||'').toLocaleLowerCase('pt-BR')===extraMonthFilter.toLocaleLowerCase('pt-BR'))&&(!extraDateFilter||x.completion_date===extraDateFilter)}),[extraToSchedule,extraDemands,extraSearch,extraLocalityFilter,extraTeamFilter,extraStatusFilter,extraMonthFilter,extraDateFilter]);
 const groupedUnavailabilities=useMemo(()=>{
  const groups=new Map<string,Unavailability[]>();
  for(const row of unavailabilities){
   const group=groups.get(row.group_id);
   if(group)group.push(row);
   else groups.set(row.group_id,[row]);
  }
  // Primeiro o que vale hoje ou ainda vem, da data mais próxima em diante; depois o que já passou, do mais recente ao mais antigo.
  const today=todayISO(),past=(group:Unavailability[])=>group[0].end_date<today;
  return Array.from(groups.values()).sort((a,b)=>Number(past(a))-Number(past(b))||(past(a)?b[0].end_date.localeCompare(a[0].end_date):a[0].start_date.localeCompare(b[0].start_date)));
 },[unavailabilities]);
 const [unavailFilter,setUnavailFilter]=useKept('indisponibilidades',noUnavailabilityFilter);
 const shownUnavailabilities=useMemo(()=>groupedUnavailabilities.filter(group=>matchesUnavailability(group,unavailFilter,todayISO())),[groupedUnavailabilities,unavailFilter]);
 const unavailabilityWindow=useTableWindow(shownUnavailabilities,JSON.stringify(unavailFilter),'indisponibilidades');
 const extraWindow=useTableWindow(filteredExtraDemands,JSON.stringify([extraToSchedule,extraSearch,extraLocalityFilter,extraTeamFilter,extraStatusFilter,extraMonthFilter,extraDateFilter]),'extras');
 const extraMonths:string[]=Array.from(new Set<string>(extraDemands.map(x=>x.month).filter((v):v is string=>Boolean(v)))).sort((a,b)=>a.localeCompare(b,'pt-BR'));
 async function exportExtraExcel(){if(currentUser?.profile&&!currentUser.can_export){setNotice('Seu perfil não permite exportar.');return}try{const rows=filteredExtraDemands.map(({id,created_by,created_at,updated_at,...x})=>({'Localidade':x.locality,'Ocorrência':x.occurrence,'NDS':x.nds,'Nome Equipe':x.team_code,'Data de Programação':x.scheduled_date?br(x.scheduled_date):'','Data de Conclusão':x.completion_date?br(x.completion_date):'','Ordem Serviço':x.execution_order,'AL':x.al,'Nº Comp':x.component_no,'Barramento':x.busbar,'Descrição Anomalia':x.anomaly_description,'Qtd_def':x.defect_qty,'SI':x.si,'Motivo / Observação':x.reason_observation,'Status':x.status,'Mês':x.month}));if(!rows.length){setNotice('Não há demandas para exportar com os filtros atuais.');return}const XLSX=await import('xlsx');const ws=XLSX.utils.json_to_sheet(rows);const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Demandas Extras');XLSX.writeFile(wb,`Demandas_Extras_${new Date().toISOString().slice(0,10)}.xlsx`);setNotice(`${rows.length} demanda(s) extra(s) exportada(s) para Excel.`)}catch(error){setNotice(error instanceof Error?error.message:'Falha ao exportar demandas.')}}
 const extraBulkOriginals=useRef(new Map<number, ExtraDemand>());
 function findExtraBulk(){setModalDirty(false);const occ=extraBulkOccurrence.trim().toLocaleLowerCase('pt-BR');if(!occ){setNotice('Informe a Ocorrência para localizar os registros.');return}const found=extraDemands.filter(x=>String(x.occurrence||'').trim().toLocaleLowerCase('pt-BR')===occ);if(!found.length){setNotice('Nenhuma demanda encontrada para essa Ocorrência. Os registros já adicionados foram mantidos.');return}for(const item of found){if(!extraBulkOriginals.current.has(item.id))extraBulkOriginals.current.set(item.id,item)}setExtraBulkRows(old=>{const byId=new Map(old.map(r=>[Number(r.id),r]));for(const item of found){if(!byId.has(Number(item.id)))byId.set(Number(item.id),{...item})}return Array.from(byId.values())});setExtraSelectedIds(old=>[...new Set([...old,...found.map(x=>Number(x.id))])]);setExtraBulkTeam('');setExtraBulkDate('');setExtraBulkSchedule('');setExtraBulkStatus('');setExtraBulkSI('');setNotice(`${found.length} registro(s) localizado(s). Os registros anteriores continuam na lista e selecionados.`)}
 function closeCalendarDialog(){if(allowCalendarClose()){setCalendarCell(null);setCopyNotice('');setRouteDirty(false)}}
 function closeDraft(saving:boolean,changed:boolean,close:()=>void){
  if(!saving&&(!changed||window.confirm('Existem alterações não salvas. Deseja sair sem salvar?')))close();
 }
 function closeBulkLaunch(){
  if(busy)return;
  setBulkOpen(false);
  if(bulkText.trim()||bulkItems.length)setNotice('Rascunho guardado. Para continuar, abra o Lançamento em massa.');
 }
 function closeBulkReturn(){
  if(returnBulkBusy)return;
  setReturnBulkOpen(false);
  if(returnBulkPaste.trim()&&returnBulkPaste!==returnBulkStart)setNotice('Rascunho guardado. Para continuar, clique em Continuar retorno.');
 }
 function requestModalClose(close:()=>void){if(modalDirty&&!window.confirm('Existem alterações não salvas. Deseja sair sem salvar?'))return;if(modalDirty&&draftKind)forgetForm(formKey);setModalDirty(false);close()}
 function toggleExtraBulkSelection(id:number,checked:boolean){setExtraSelectedIds(old=>checked?[...new Set([...old,id])]:old.filter(x=>x!==id))}
 function applyExtraBulkValues(){if(!extraSelectedIds.length){setNotice('Selecione ao menos um registro para alterar.');return}if(!extraBulkTeam&&!extraBulkDate&&!extraBulkSchedule&&!extraBulkStatus&&!extraBulkSI.trim()){setNotice('Informe equipe, data, status ou SI para aplicar aos registros selecionados.');return}setExtraBulkRows(old=>old.map(r=>extraSelectedIds.includes(Number(r.id))?({...r,team_code:extraBulkTeam||r.team_code,scheduled_date:extraBulkSchedule||r.scheduled_date,completion_date:extraBulkDate||r.completion_date,status:extraBulkStatus||r.status,si:extraBulkSI.trim()||r.si,month:extraBulkDate?new Date(extraBulkDate+'T12:00:00').toLocaleDateString('pt-BR',{month:'long'}):r.month}):r));setNotice(`Dados aplicados a ${extraSelectedIds.length} registro(s) selecionado(s). Confira a lista e salve.`)}
 async function saveExtraBulk(){
  const fields = ['team_code','scheduled_date','completion_date','status','si'] as const;
  const originals = extraBulkOriginals.current;
  const items = extraBulkRows.filter(row => extraSelectedIds.includes(row.id)).flatMap(row => {
   const original = originals.get(row.id);
   const changes = Object.fromEntries(fields.filter(field => original && row[field] !== original[field]).map(field => [field, row[field]]));
   return Object.keys(changes).length ? [{id: row.id, changes}] : [];
  });
  if(!items.length){setNotice('Altere pelo menos um campo dos registros selecionados antes de salvar.');return}
  setExtraBulkBusy(true);
  try{
   const response = await fetch(`${API}/api/extra-demands/bulk`,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({items})});
   const data = await response.json();
   if(!response.ok) throw Error(data.error || 'Falha na alteração em massa');
   setNotice(`${data.updated} demanda(s) atualizada(s).`);
   setModalDirty(false);
   setExtraBulkOpen(false);
   setExtraBulkRows([]);
   setExtraSelectedIds([]);
   await refresh();
  }catch(error){setNotice(error instanceof Error ? error.message : 'Falha na alteração em massa')}
  finally{setExtraBulkBusy(false)}
 }
 const [favorites,setFavorites]=useState<string[]>([]);
 useEffect(()=>{try{const stored=JSON.parse(localStorage.getItem('planejamento.favorites.'+(currentUser?.id||0))||'[]');setFavorites(Array.isArray(stored)?stored.filter(value=>typeof value==='string'):[])}catch{setFavorites([])}},[currentUser?.id]);
 function toggleFavorite(name:string){setFavorites(previous=>{const next=previous.includes(name)?previous.filter(item=>item!==name):[...previous,name];try{localStorage.setItem('planejamento.favorites.'+(currentUser?.id||0),JSON.stringify(next))}catch{}return next})}
 // O que se usa todo dia fica sempre à vista; o resto, em grupos por assunto.
 const dailyItems=[['Meu dia',Sun],['Calendário',CalendarDays],['Cadastro de serviços',ClipboardList],['Pendências',AlertCircle],['Mapa',MapPinned],...(currentUser?.role==='admin'?[['Chat dos admins',MessageSquare] as const]:[])] as const;
 const navigationGroups=[
  {id:'planejar',label:'Planejar',icon:Layers,items:[['Planejamento inteligente',Sparkles],['Demandas Extras',FileSpreadsheet],['Agenda de emergências',Bell],['Indisponibilidades',CalendarX],['Elisandro',FileSpreadsheet]]},
  {id:'resultados',label:'Resultados',icon:LayoutDashboard,items:[['Visão Geral',LayoutDashboard],['Relatórios',FileText],['Inteligência operacional',TrendingUp],['Apresentação',Presentation]]},
  {id:'financeiro',label:'Financeiro',icon:Wallet,items:[['Fechamento',CheckCircle2],['Orçamento',ClipboardList],['Valores',Calculator],['Produção',BarChart3]]},
  {id:'consultas',label:'Consultas',icon:FolderOpen,items:[['Base de dados',Database],['Equipes',Users],['Atividades',Clock3]]},
  ...(currentUser?.role==='admin'?[{id:'administracao',label:'Administração',icon:Settings,items:[['Usuários',Users],['Relatos',ClipboardList],['Atualizar sistema',RefreshCw],['Central operacional',Activity],['Agente moderador',Settings],...(currentUser.is_primary?[['Assistente de IA',Bot] as const]:[])]} as const]:[]),
 ] as const;
 useEffect(()=>{
  if(currentUser&&!profileSectionAllowed(currentUser,section)){setCalendarCell(null);setRouteDirty(false);setSectionState('Calendário');}
 },[currentUser,section]);
 const [workspaceExpanded,setWorkspaceExpanded]=useState(false);
 async function toggleWorkspace(){
  if(workspaceExpanded){
   setWorkspaceExpanded(false);
   if(document.fullscreenElement)await document.exitFullscreen().catch(()=>{});
  }else{
   setWorkspaceExpanded(true);
   if(document.documentElement.requestFullscreen)await document.documentElement.requestFullscreen().catch(()=>{});
  }
 }
 useEffect(()=>{
  const onFullscreenChange=()=>{if(!document.fullscreenElement)setWorkspaceExpanded(false)};
  document.addEventListener('fullscreenchange',onFullscreenChange);
  return ()=>document.removeEventListener('fullscreenchange',onFullscreenChange);
 },[]);

 const [pinnedTeams,setPinnedTeams]=useAccountPreference<string[]>('planejamento.calendar-pinned',[],isStringArray,accountId);
 const [weekView,setWeekView]=useAppearancePreference<WeekView>(
  mobile?'planejamento.week-layout-mobile':'planejamento.week-layout', 'coast', ['coast','lines','heat','classic'], accountId
 );
 const weekBoard=calendarPeriod==='week'&&weekView!=='classic';
 const [calendarSize,setCalendarSize]=useAppearancePreference('planejamento.calendar-size','comfortable',['compact','comfortable'] as const,accountId);
 const [calendarMetric,setCalendarMetric]=useAppearancePreference('planejamento.calendar-metric','services',['services','values'] as const,accountId);
 const showMoney=canViewCalendarValues&&calendarMetric==='values';
 const [calendarDisplay,setCalendarDisplay]=useAppearancePreference<'summary'|'detail'>('planejamento.calendar-first-order','summary',['summary','detail'],accountId);
 useEffect(()=>{
  const onEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!document.querySelector('dialog[open],.overlay'))setWorkspaceExpanded(false)};
  window.addEventListener('keydown',onEscape);return ()=>window.removeEventListener('keydown',onEscape);
 },[]);
 const [openReportsCount,setOpenReportsCount]=useState(0);
 const [chatUnread,setChatUnread]=useState(0),[chatLatest,setChatLatest]=useState('');
 const [chatSound,setChatSound]=useAppearancePreference('planejamento.chat-sound','on',['on','off'] as const,accountId);
 const [onlineUsers,setOnlineUsers]=useState<{id:number;name:string;role:string}[]>([]);
 const lastOnline=useRef(new Map<number,number>());
 const openedAt=useRef(Date.now());
 // Avisa os administradores quando alguém entra no sistema (não avisa na primeira consulta nem sobre si mesmo).
 function announceOnline(list:{id:number;name:string;role:string}[]){
  setOnlineUsers(list);
  // Recarregar a página ou reiniciar o servidor não conta como entrada: só quem ficou 3 minutos fora.
  const now=Date.now(),seen=lastOnline.current;
  const arrived=now-openedAt.current<90000?[]:list.filter(person=>person.id!==currentUser?.id&&now-(seen.get(person.id)??0)>180000);
  list.forEach(person=>seen.set(person.id,now));
  if(!arrived.length)return;
  const text=arrived.map(person=>`${person.name} (${person.role})`).join(', ')+(arrived.length>1?' entraram no sistema.':' entrou no sistema.');
  setNotice(text);window.setTimeout(()=>setNotice(current=>current===text?'':current),5000);
  if('Notification' in window&&Notification.permission==='granted')try{new Notification('Sistema de Planejamento',{body:text})}catch{/* navegador sem suporte */}
 }
 const backupAlert=useRef('');
 // Mantém a presença de todos os usuários atualizada enquanto a página estiver aberta.
 useEffect(()=>{
  if(!currentUser)return;
  const timer=window.setInterval(()=>{if(!document.hidden)void fetch('/api/auth/me').catch(()=>undefined)},20000);
  // Ao fechar a aba, avisa o servidor para sair da lista de online na hora.
  const leave=()=>{if(isUpdating())return;try{navigator.sendBeacon('/api/presence/offline')}catch{/* sem suporte */}};
  window.addEventListener('pagehide',leave);
  return ()=>{window.clearInterval(timer);window.removeEventListener('pagehide',leave)};
 },[currentUser?.id]);
 useEffect(()=>{
  if(currentUser?.role!=='admin'){setOpenReportsCount(0);return;}
  const controller=new AbortController();
  const poll=async()=>{
   if(document.hidden)return;
   try{const response=await fetch('/api/admin/notifications',{signal:controller.signal});if(response.ok){const data=await response.json();setOpenReportsCount(data.feedback||0);announceOnline(data.online||[])
    if(data.backup_warning && backupAlert.current!==data.backup_warning){setNotice(data.backup_warning);window.setTimeout(()=>setNotice(current=>current===data.backup_warning?'':current),12000)}
    backupAlert.current=data.backup_warning||'';}}catch{/* A próxima consulta tenta novamente. */}
  };
  void poll();const timer=window.setInterval(poll,15000);
  return ()=>{controller.abort();window.clearInterval(timer)};
 },[currentUser?.id,currentUser?.role,section]);
 const activeNavigationSection=['Serviços Executados','Ordens excluídas'].includes(section)?'Base de dados':section;
 const currentDay=todayISO();
 const visible=useMemo(()=>{
  const term=search.toLowerCase();
  return calendarPrograms.filter(p=>[p.execution_order,p.team_code,p.lookup?.descricao,p.lookup?.geo_novo].join(' ').toLowerCase().includes(term));
 },[calendarPrograms,search]);
 const filterCount=[teamFilter,dateFilter,statusFilter,originFilter].filter(list=>list.length>0).length+Number(!!plannerFilter);
 const eligibleTeams=calendarTeams
  .filter(team=>mobile||!shownTeamFilter.length||shownTeamFilter.includes(team))
  .sort((a,b)=>Number(pinnedTeams.includes(b))-Number(pinnedTeams.includes(a)));
 function togglePin(team:string){
  setPinnedTeams(old=>old.includes(team)?old.filter(item=>item!==team):[...old,team]);
 }
 const readDay=(team:string,day:string)=>calendarDay({
  team,day,today:currentDay,
  programs:programsByCell.get(team+'|'+day)??EMPTY_PROGRAMS,
  extras:extraCalendarDays.get(team)?.get(day)??[],
  unavailable:unavailabilities.filter(u=>u.team_code===team&&u.start_date<=day&&u.end_date>=day),
  shutdowns:shutdownsByCell.get(team+'|'+day)??[],
  // Quem vê valores é avisado pela meta; os demais, pela quantidade de serviços.
  limit:showCapacity&&!canViewCalendarValues?capacityLimit:undefined,
  goalFloor:showCapacity&&canViewCalendarValues?goalFloor:undefined,
  target:canViewCalendarValues?calendarGoals[team]:undefined,
 });
 const calendarReady=section==='Calendário'&&calendarData.start===calendarStart&&calendarData.end===calendarEnd;
 const displayedTeams=onlyBusyTeams&&calendarReady?eligibleTeams.filter(team=>calendarDates.some(date=>readDay(team,iso(date)).filled)):eligibleTeams;
 const focusDay=calendarPeriod==='day'?calendarStart:currentDay;
 const idleTeams=calendarReady&&focusDay>=calendarStart&&focusDay<=calendarEnd?eligibleTeams.filter(team=>PRIMARY.includes(team)&&!readDay(team,focusDay).filled):[];
 const agendaCell=(team:string,day:string):AgendaCell=>{
  const {total,shutdowns,extras,off,alerts}=readDay(team,day);
  return {services:total.programmed,done:total.executed,ups:total.upsLabel,upsTotal:total.ups,cents:canViewCalendarValues&&total.programmed>total.excluded?brlRound.format(total.cents/100):'',
   shutdown:shutdowns.length>0,extras:extras.length,off,alert:alerts[0]||''};
 };
 const visibleIds=useMemo(()=>new Set(visible.map(p=>p.id)),[visible]);
 const otherMatches=ownGroup&&!calendarAll&&search.trim()?visible.filter(p=>!ownTeams.includes(p.team_code)).length:0;
 function chooseCalendarTeams(all:boolean){
  if(!all&&calendarCell&&!ownTeams.includes(calendarCell.team)){if(!allowCalendarClose())return;setCalendarCell(null);setRouteDirty(false)}
  setCalendarAll(all);
 }
 const teamScope=ownGroup?<div className="calendar-view-switch team-scope" role="group" aria-label="Equipes no calendário">
  <button type="button" aria-pressed={!calendarAll} onClick={()=>chooseCalendarTeams(false)}>Minhas equipes</button>
  <button type="button" aria-pressed={calendarAll} onClick={()=>chooseCalendarTeams(true)}>Todas</button>
 </div>:null;
 const cadastroCriteria=new URLSearchParams({q:search,filters:JSON.stringify({
  team_code:teamFilter,scheduled_date:dateFilter,status:statusFilter,origin:originFilter,planner:ownGroup?(plannerScope==='mine'?'mine':''):plannerFilter,
 })}).toString();
 const orderSearch=useRef<HTMLInputElement>(null);
 useEffect(()=>{
  if(section!=='Cadastro de serviços'||cadastroView!=='todos'||!accountId)return;
  function shortcut(event:KeyboardEvent){
   if(!event.altKey||event.ctrlKey||event.metaKey||event.repeat||document.querySelector('dialog[open],.overlay,[aria-modal=true]'))return;
   if(event.code==='KeyB'){event.preventDefault();orderSearch.current?.focus();orderSearch.current?.select()}
   if(event.code==='KeyV'){event.preventDefault();setServiceLayout(serviceLayout==='focus'?'table':'focus')}
  }
  document.addEventListener('keydown',shortcut);
  return ()=>document.removeEventListener('keydown',shortcut);
 },[section,cadastroView,accountId,serviceLayout,setServiceLayout]);
 const cadastroQuery=cadastroCriteria+'&limit='+cadastroPageSize+'&offset='+cadastroPage*cadastroPageSize;
 const cadastroActive=authMode==='app'&&section==='Cadastro de serviços'&&cadastroView==='todos';
 const cadastroData=cadastroResult?.key===cadastroQuery?cadastroResult.data:null;
 const matchingCadastroIds=cadastroResult?.criteria===cadastroCriteria?cadastroResult.data.matched_ids:[];
 const cadastroRows=cadastroData?.services??[];
 const cellShutdowns=calendarCell?shutdownsByCell.get(calendarCell.team+'|'+calendarCell.date)??[]:[];
 const cadastroTotal=cadastroData?.total??matchingCadastroIds.length;
 const selectedReturns=useMemo(()=>new Set(returnBulkSelectedIds),[returnBulkSelectedIds]);
 const selectedCadastroIds=matchingCadastroIds.filter(id=>selectedReturns.has(id));
 const returnBulkParsed=parseReturnBulkPaste(returnBulkPaste);
 const returnBulkInvalidRows=returnBulkTargets.filter((_,i)=>!normalizeReturnBulkStatus(returnBulkParsed[i]?.status||''));
 const uniqueDates=cadastroResult?.data.options.scheduled_date??[];
 const uniqueOrigins=cadastroResult?.data.options.origin??[];
 const uniqueTeams=cadastroResult?.data.options.team_code??[];

 const pagePoint=useRef(keptValue<{criteria:string;page:number}>('cadastro.pagina'));
 useKeep('cadastro.pagina',{criteria:cadastroCriteria,page:cadastroPage});
 useEffect(()=>{const kept=pagePoint.current;if(kept?.criteria===cadastroCriteria){pagePoint.current=undefined;setCadastroPage(kept.page)}else setCadastroPage(0)},[cadastroCriteria]);
 // Janela que estava aberta quando a página se atualizou: abre de novo, com os dados atuais.
 const openPoint=useRef(keptValue<{user:number;cell:{team:string;date:string}|null;program:number|null;returning:number|null}>('janela'));
 useKeep('janela',currentUser&&{user:currentUser.id,cell:calendarCell,program:showAdd&&editing?editing.id:null,returning:returning?.id??null});
 useEffect(()=>{
  const open=openPoint.current;
  if(!open||authMode!=='app'||!currentUser||!operatorName)return;
  if(open.user!==currentUser.id){openPoint.current=undefined;return}
  if(open.cell&&section==='Calendário'){
   if(calendarData.start!==calendarStart||calendarData.end!==calendarEnd)return;
   openCalendarCell(open.cell.team,open.cell.date);
  }
  openPoint.current=undefined;
  if(open.returning)void openReturnById(open.returning);
  else if(open.program)void openProgramById(open.program);
 },[authMode,currentUser,operatorName,section,calendarData,calendarStart,calendarEnd]);
 useEffect(()=>{if(authMode==='app'&&accountId)return restoreScroll()},[authMode,accountId]);
 useEffect(()=>{
  if(!cadastroActive)return;
  const request=new AbortController();
  setCadastroLoading(true);
  setCadastroError('');
  const delay=window.setTimeout(async()=>{
   try{
    const response=await fetch(API+'/api/program-services/page?'+cadastroQuery,{signal:request.signal});
    const data:CadastroPageData&{error?:string}=await response.json();
    if(!response.ok)throw Error(data.error||'Falha ao carregar o Cadastro.');
    if(request.signal.aborted)return;
    const actualPage=Math.floor(data.offset/cadastroPageSize);
    const key=cadastroCriteria+'&limit='+cadastroPageSize+'&offset='+data.offset;
    setCadastroResult({key,criteria:cadastroCriteria,data});
    if(actualPage!==cadastroPage)setCadastroPage(actualPage);
   }catch(error){
    if(!request.signal.aborted)setCadastroError(error instanceof Error?error.message:'Falha ao carregar o Cadastro.');
   }finally{
    if(!request.signal.aborted)setCadastroLoading(false);
   }
  },120);
  return ()=>{window.clearTimeout(delay);request.abort();};
 },[cadastroActive,cadastroQuery,cadastroCriteria,cadastroPage,cadastroPageSize,cadastroRevision]);

 async function openReturnBulk(ids:number[],draft:ReturnDraft|null){
  if(busy)return;
  setBusy(true);
  try{
   const response=await fetch(API+'/api/program-services/selection',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids})});
   const data=await response.json();
   if(!response.ok)throw Error(draft?'Alguma ordem deste rascunho não existe mais. Descarte o rascunho e selecione as ordens de novo.':data.error||'Falha ao consultar as programações selecionadas.');
   const targets:BulkProgramTarget[]=data.services,before=new Map(draft?.targets.map(target=>[target.id,target.revision]));
   const changed=draft?targets.filter(target=>before.get(target.id)!==target.revision).map(target=>target.execution_order):[];
   setReturnBulkTargets(targets);   // Ordem que já tem retorno ou observação abre com o que está gravado, para confirmar sem apagar.
   const recorded=targets.some(target=>target.status||target.reason||target.observation)?serializeReturnBulkGrid(targets.map(target=>[target.status||'',target.reason||'',target.observation||''])):'';
   setReturnBulkStart(recorded);setReturnBulkPaste(draft?.paste??recorded);
   setReturnBulkGridFeedback(draft?`Rascunho de ${draftTime(draft.at)} recuperado.${changed.length?` Mudaram desde então, confira antes de confirmar: ${changed.slice(0,8).join(', ')}${changed.length>8?` e mais ${changed.length-8}`:''}.`:''}`:'');
   setReturnBulkOpen(true);
  }catch(error){setNotice(error instanceof Error?error.message:'Falha ao abrir o retorno em massa.')}
  finally{setBusy(false)}
 }
 async function openCadastroBulk(action:'return'|'edit'|'remove'){
  if(busy||!selectedCadastroIds.length)return;
  if(action==='return'){
   const same=returnDraft&&returnDraft.targets.length===selectedCadastroIds.length&&returnDraft.targets.every(target=>selectedReturns.has(target.id));
   if(returnDraft&&!same&&!window.confirm(`Há um retorno em andamento com ${returnDraft.targets.length} ordem(ns). Descartar esse rascunho e começar outro?`))return;
   if(!same)setReturnDraft(null);
   return openReturnBulk(same?returnDraft.targets.map(target=>target.id):selectedCadastroIds,same?returnDraft:null);
  }
  let removing:BulkProgramTarget[]|null=null;
  setBusy(true);
  try{
   const response=await fetch(API+'/api/program-services/selection',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({ids:selectedCadastroIds}),
   });
   const data=await response.json();
   if(!response.ok)throw Error(data.error||'Falha ao consultar as programações selecionadas.');
   if(action==='edit')openQuickEdit(data.services);
   else removing=data.services;
  }catch(error){setNotice(error instanceof Error?error.message:'Falha ao preparar a alteração em massa.');}
  finally{setBusy(false);}
  if(removing)await removeProgramming(removing);
 }
 if(currentUser)claimPoint(currentUser.id);
 const updateWatcher=<UpdateWatcher section={section} busy={busy||modalDirty||routeDirty||orderSaving||returnBulkOpen||!!importData} onBack={()=>{if(currentUser)void refresh()}}/>;
 if(authMode!=='app'||!currentUser)return <>{updateWatcher}<NetworkLogin themeControl={themeControl}><AuthScreen mode={authMode} setMode={setAuthMode} onAuthenticated={handleAuthenticated}/></NetworkLogin></>;
 const navigation={
  section:section,
  active:activeNavigationSection,
  onNavigate:setSection,
  daily:dailyItems.filter(([name])=>profileSectionAllowed(currentUser,name)),
  favorites:navigationGroups.flatMap<readonly [string,LucideIcon]>(group=>group.items).filter(([name])=>favorites.includes(name)&&profileSectionAllowed(currentUser,name)),
  groups:navigationGroups.map(group=>({...group,items:(group.items as readonly (readonly [string,LucideIcon])[]).filter(([name])=>profileSectionAllowed(currentUser,name))})).filter(group=>group.items.length>0),
  badges:{'Relatos':{count:openReportsCount,label:'relatos pendentes'},'Chat dos admins':{count:chatUnread,label:'mensagens não lidas'}},
 };
 return <AccountPreferenceContext.Provider value={accountId}>{updateWatcher}<div className="shell" data-screen={section} data-density={density} data-expanded={workspaceExpanded} data-presentation={section==='Apresentação'}>
 {mobile?<MobileNav {...navigation}/>:<NavRail {...navigation}/>}
 <main>
 <div className="topbar"><WorkspaceTools destinations={[...dailyItems.map(([name])=>name as string),...navigationGroups.flatMap(group=>group.items.map(([name])=>name as string)),'Meus relatos','Versões','Configurações'].filter(name=>profileSectionAllowed(currentUser,name)).map(name=>({section:name,label:sectionLabel(name)}))} onNavigate={setSection} onOpenOrder={openProgramById} admin={currentUser.role==='admin'} feedbackCount={openReportsCount} chatUnread={chatUnread} chatLatest={chatLatest} expanded={workspaceExpanded} onExpand={()=>void toggleWorkspace()}/><Guide key={currentUser.id} onOrder={setTimelineOrder} role={currentUser.role==='admin'?'admin':currentUser.profile||'viewer'} canPlan={canPlan} canReturn={canReturn} quiet={section==='Apresentação'||showAdd||bulkOpen||!!returning||!!calendarCell||!!quickEdit} isAllowed={name=>profileSectionAllowed(currentUser,name)} onNavigate={setSection}/><div className="connection-controls">
    {!online&&<span className="connection-status" role="status" data-online={false}><i aria-hidden="true"/>Sem conexão com o servidor</span>}
    <button className="connection-refresh" type="button" title="Atualizar dados" aria-label="Atualizar dados" onClick={refresh}><RefreshCw size={16}/></button>
   </div><div className="page-feedback">
   <FeedbackButton module={section==='Elisandro'?'SIPROG':section==='Demandas Extras'?'Demandas extras':section}/>
  </div><AccountMenu name={operatorName||'Responsável não configurado'} role={currentUser.is_primary?'Administrador principal':profileNames[currentUser.profile||currentUser.role]} photo={currentUser.avatar_version?`/api/avatars/${currentUser.id}?v=${currentUser.avatar_version}`:''} onNavigate={setSection} onLogout={()=>void logout()} onAppearance={()=>setLookOpen(true)}>{themeControl}</AccountMenu></div><header className="page-header" data-section={section}><div className="page-heading"><h1>{section==='Meu dia'?greeting(currentUser.display_name):sectionLabel(section)}{navigationGroups.some(group=>group.items.some(([name])=>name===section))&&<button className="favorite-toggle" type="button" aria-pressed={favorites.includes(section)} onClick={()=>toggleFavorite(section)} title={favorites.includes(section)?'Remover dos favoritos':'Adicionar aos favoritos'} aria-label={favorites.includes(section)?'Remover dos favoritos':'Adicionar aos favoritos'}>{favorites.includes(section)?'★':'☆'}</button>}</h1>{section==='Meu dia'&&<p className="page-date">{todayLabel()}</p>}{section==='Calendário'&&<p className="page-date">{calendarPeriod==='month'?monthTitle(calendarStart):calendarPeriod==='day'?dayTitle(calendarStart):'Semana '+isoWeekInfo(atNoon(calendarStart)).week+' · '+rangeTitle(calendarStart,calendarEnd)}</p>}{section==='Visão Geral'&&<><p className="page-date">Manutenção · Litoral Norte</p><TransitionCountdown/></>}{section==='Indisponibilidades'&&<p className="page-subtitle">Cadastre folgas, feriados, férias, afastamentos e outras indisponibilidades. Um mesmo lançamento pode abranger várias equipes.</p>}</div>{['Meu dia','Visão Geral','Calendário'].includes(section)&&<Landscape/>}{['Cadastro de serviços','Mapa','Pendências'].includes(section)&&<div id="page-header-slot" className="page-header-slot"/>}<div className="header-controls">
   
    
   {['Demandas Extras','Indisponibilidades','Elisandro'].includes(section)&&
    <label className="appearance-control">Densidade
     <select value={density} onChange={event=>setDensity(event.target.value as TableDensity)}>
      <option value="comfortable">Confortável</option><option value="compact">Compacto</option>
     </select>
    </label>}
   
   {section==='Visão Geral'&&<button type="button" className="presentation-launch" onClick={()=>{setSection('Apresentação');if(!workspaceExpanded)void toggleWorkspace()}}><LayoutDashboard size={15}/> Apresentação</button>}
   {section==='Meu dia'&&canPlan&&<button className="primary" disabled={!operatorName} onClick={openNew}><Plus size={16}/> Novo serviço</button>}
   {section==='Meu dia'&&canExtra&&currentUser.profile&&<button type="button" className="extra-shortcut" disabled={!operatorName} onClick={openExtraNew}><Plus size={16}/> Demanda extra</button>}
   {section==='Demandas Extras'&&canExtra?<button className="primary" disabled={!operatorName} onClick={openExtraNew}><Plus size={16}/> Nova demanda extra</button>:section==='Indisponibilidades'&&canUnavail?<button className="primary" disabled={!operatorName} onClick={openUnavailability}><Plus size={16}/> Nova indisponibilidade</button>:null}
  </div>
  
 </header>
 {notice&&<div className="notice"><CheckCircle2 size={16}/>{notice}<button onClick={()=>setNotice('')}><X size={15}/></button></div>}
 {['planner','supervisor'].includes(currentUser.profile||'')&&section!=='Apresentação'&&<ShutdownNotice key={currentUser.id} mine={currentUser.team_codes||[]} pinned={section==='Meu dia'} onOpenDay={openCalendarDay}/>}
 {section==='Relatórios'&&<Suspense fallback={<p role="status">Carregando…</p>}><WeeklyReports allowExport={!currentUser.profile||!!currentUser.can_export} initialWeek={reportStart} revision={reportRevision} onOpenOrder={openProgramById}/></Suspense> }
 {section==='Meu dia'&&<MyDay canPlan={canPlan} canReturn={canReturn} chatUnread={chatUnread} editorOpen={showAdd||!!returning} onNavigate={setSection} onOpenOrder={id=>void openProgramById(id)} onReturn={id=>void openReturnById(id)} onOpenDay={openCalendarDay} onHistory={setTimelineOrder} onProgram={scheduleFromMap} admin={currentUser?.role==='admin'} onHandoffs={()=>{setCadastroView('repasses');setSection('Cadastro de serviços')}}/>}
 {section==='Visão Geral'&&profileSectionAllowed(currentUser,section)&&<Overview onTeam={(team,days)=>{
    setSearch('');setTeamFilter([team]);setDateFilter(days);setStatusFilter([]);setOriginFilter([]);setPlannerFilter('');
    setCadastroView('todos');setCadastroPage(0);setSection('Cadastro de serviços');
  }} onOpenCalendar={openCalendarDay} onOpenPending={()=>setSection('Pendências')} onOpenReports={day=>{setWeek(monday(new Date(`${day}T12:00:00`)));setSection('Relatórios')}}/>}
 {section==='Agenda de emergências'&&<EmergencyCalendar/>}
 {section==='Fechamento'&&profileSectionAllowed(currentUser,section)&&<Suspense fallback={<p role="status">Carregando…</p>}><FinanceClosing admin={currentUser.role==='admin'} allowExport={!currentUser.profile||!!currentUser.can_export} onNotice={setNotice}/></Suspense>}
 {section==='Valores'&&<ServiceValues/>}
 {section==='Produção'&&<Suspense fallback={<p role="status">Carregando…</p>}><ProductionSheet calendarTeams={teams.map(team=>team.code)}/></Suspense>}
 {section==='Orçamento'&&<Suspense fallback={<p role="status">Carregando…</p>}><ServiceBudget allowExport={!currentUser.profile||!!currentUser.can_export} teamCodes={teams.map(team=>team.code)}/></Suspense>}
 {section==='Calendário'?<><div className="cal-head">
  <div className="cal-nav"><button type="button" aria-label="Período anterior" onClick={()=>moveCalendarPeriod(-1)}><ChevronLeft/></button><button type="button" aria-label="Próximo período" onClick={()=>moveCalendarPeriod(1)}><ChevronRight/></button>
   <h2>{monthTitle(calendarStart)}</h2><span>{calendarPeriod==='month'?`${calendarDates.length} dias`:calendarPeriod==='day'?dayTitle(calendarStart):rangeTitle(calendarStart,calendarEnd)}</span>
   <button type="button" className="cal-today" onClick={()=>focusCalendarDay(0)}>Hoje</button>
   <button type="button" className="cal-today" onClick={()=>focusCalendarDay(1)}>Amanhã</button></div>
  <div className="calendar-view-switch calendar-period-switch" aria-label="Período do calendário">{([['week','Semana'],['month','Mês'],['day','Dia']] as const).map(([period,label])=><button key={period} type="button" aria-pressed={calendarPeriod===period} onClick={()=>changeCalendarPeriod(period)}>{label}</button>)}</div>
  <div className="cal-bar-actions"><button type="button" className="calendar-map-button" onClick={()=>openMapForDay(calendarCell?.date||(currentDay>=calendarStart&&currentDay<=calendarEnd?currentDay:calendarStart),calendarCell?.team||(shownTeamFilter.length===1?shownTeamFilter[0]:''))}><MapPinned size={15}/> Mapa do dia</button> {canExtra&&<button type="button" className="calendar-new-service" disabled={!operatorName} onClick={openExtraNew}><Plus size={16}/> Demanda extra</button>} {canPlan&&<button type="button" className="primary calendar-new-service" onClick={openNew}><Plus size={16}/> Novo serviço</button>}</div>
 </div><div className="cal-tools"><label className="search"><Search size={16}/><input value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar ordem ou equipe" aria-label="Buscar ordem ou equipe"/></label> {teamScope}<SearchableMultiFilter compact label="Equipes" value={shownTeamFilter} options={calendarTeams} onChange={setCalendarTeamFilter}/>
  <label className="cal-busy"><input type="checkbox" checked={onlyBusyTeams} onChange={e=>setOnlyBusyTeams(e.target.checked)}/> Ocultar vazias</label>
  {idleTeams.length>0&&<details className="cal-idle"><summary>{idleTeams.length} sem agenda {focusDay===currentDay?'hoje':'em '+br(focusDay)}</summary><span>{idleTeams.join(' · ')}</span></details>}
  {calendarPeriod==='week'&&!mobile&&<WeekSwitch view={weekView} change={setWeekView} mobile={false}/>}
  {!weekBoard&&<div className="calendar-view-switch cal-density-switch" role="group" aria-label="Conteúdo dos cartões">
   <button type="button" aria-pressed={!showMoney&&calendarDisplay==='summary'} onClick={()=>{setCalendarMetric('services');setCalendarDisplay('summary')}}>Serviços</button>
   {canViewCalendarValues&&<button type="button" aria-pressed={showMoney&&calendarDisplay==='summary'} onClick={()=>{setCalendarMetric('values');setCalendarDisplay('summary')}}>Valores</button>}
   <button type="button" aria-pressed={calendarDisplay==='detail'} onClick={()=>setCalendarDisplay('detail')}>Detalhado</button>
  </div>}
  <button className="calendar-size" type="button" aria-pressed={calendarSize==='compact'} title="Alternar entre altura confortável e compacta" onClick={()=>setCalendarSize(calendarSize==='compact'?'comfortable':'compact')}><Rows3 size={15}/> Compacto</button>
  {otherMatches>0&&<button type="button" className="svc-clear" onClick={()=>setCalendarAll(true)}>{otherMatches===1?'1 ordem encontrada em outra equipe':`${otherMatches} ordens encontradas em outras equipes`}. Mostrar</button>}{(search||shownTeamFilter.length>0)&&<button type="button" className="svc-clear" onClick={()=>{setSearch('');setCalendarTeamFilter([])}}><X size={15}/> Limpar filtros</button>}<MoreMenu><label className="calendar-capacity-control"><input type="checkbox" checked={showCapacity} onChange={e=>setShowCapacity(e.target.checked)}/> {canViewCalendarValues?<>Avisar programado abaixo de <input type="number" min="1" max="100" aria-label="Porcentagem mínima da meta" value={goalFloor} onChange={e=>{const value=Number(e.target.value);if(Number.isInteger(value)&&value>=1&&value<=100)setGoalFloor(value)}}/> % da meta</>:<>Avisar acima de <input type="number" min="1" max="100" aria-label="Limite diário de serviços por equipe" value={capacityLimit} onChange={e=>{const value=Number(e.target.value);if(Number.isInteger(value)&&value>=1&&value<=100)setCapacityLimit(value)}}/> serviços/dia</>}</label></MoreMenu></div>
 {mobile&&<div className="cal-mobile-focus">
  <button type="button" onClick={()=>focusCalendarDay(0)}>Hoje</button>
  <button type="button" onClick={()=>focusCalendarDay(1)}>Amanhã</button>
  <button type="button" onClick={()=>changeCalendarPeriod('week')}>Semana</button>
 </div>}
 {calendarPeriod==='week'&&mobile&&<WeekSwitch view={weekView} change={setWeekView} mobile/>}
 {!weekBoard&&<div className="week-key">
  <span data-color="planned">Programado</span><span data-color="done">Executado</span>
  <span data-color="alert">Atenção</span><span data-color="off">Indisponível</span>
  <span><Zap size={14}/> Desligamento</span><span><CirclePlus size={14}/> Extra</span>
  {canViewCalendarValues&&(showMoney||calendarDisplay==='detail')&&<small>Valores em reais, arredondados · * Soma parcial</small>}
 </div>}
 <div className="calendar-workspace" data-detail-open={!!calendarCell}>
 {calendarReady&&onlyBusyTeams&&!displayedTeams.length?<p role="status">Nenhuma equipe com agenda no período. <button type="button" onClick={()=>setOnlyBusyTeams(false)}>Ver equipes vazias</button></p>:weekBoard?<WeekBoard view={weekView} dates={calendarDates.map(iso)} today={currentDay}
   teams={displayedTeams}
   pinned={pinnedTeams} togglePin={togglePin} readDay={readDay} selected={calendarCell}
   onOpen={openCalendarCell} onMove={moveCalendarPeriod} scope={teamScope} mobile={mobile}
   onDropOrder={draggedProgram!==null&&canPlan&&!busy?(team,date)=>void dropProgram(draggedProgram,team,date):undefined}
   matches={visibleIds} search={mobile?'':search} canViewValues={canViewCalendarValues}
   compact={calendarSize==='compact'} accountId={accountId} goalWorkdays={goalWorkdays}
 />:mobile?<MobileAgenda scope={teamScope} dates={calendarDates.map(iso)} today={currentDay} teams={displayedTeams} pinned={pinnedTeams} loading={!Object.keys(calendarData).length} cell={agendaCell} onMove={moveCalendarPeriod} onToday={()=>moveCalendarPeriod(0)} onOpen={openCalendarCell} onMap={day=>openMapForDay(day)}/>:<div ref={calendarScroll} className="cal-scroll" tabIndex={0} role="region" aria-label="Grade de programação por equipe"><div className="cal-grid" data-size={calendarSize} data-period={calendarPeriod} data-display={calendarDisplay} style={{'--calendar-days':calendarDates.length} as React.CSSProperties}>
   <div className="cal-corner">Equipe</div>{calendarDates.map(d=><div className="cal-day" key={iso(d)} aria-current={iso(d)===currentDay?'date':undefined}>{DAYS[(d.getDay()+6)%7].slice(0,3)}<b>{String(d.getDate()).padStart(2,'0')}</b></div>)}
   {displayedTeams.map(t=><Fragment key={t}><div className="cal-team">
    <button className="calendar-pin" type="button" aria-pressed={pinnedTeams.includes(t)} aria-label={'Fixar equipe '+(t||'Sem equipe')} title={pinnedTeams.includes(t)?'Desafixar equipe':'Fixar no início da lista'} onClick={()=>togglePin(t)}><b>{t||'Sem equipe'}</b><Pin size={13}/></button><small>{teamKind(t)}</small>{canViewCalendarValues&&calendarGoals[t]!==undefined&&<small title={goalWorkdays?`Referência do mês em ${goalWorkdays} dias trabalhados: ${brlPrice.format(calendarGoals[t]*goalWorkdays/100)}`:undefined}>Meta {brlRound.format(calendarGoals[t]/100)}</small>}</div>
    {calendarDates.map(d=>{
     const day=iso(d);
     const {programs:dayPrograms,overdue,unavailable,extras,total,overCapacity,belowGoal,goalNote,target,conflict,
       shutdowns:dayShutdowns,shutdownTeams,filled}=readDay(t,day);
     const items=dayPrograms.filter(p=>visibleIds.has(p.id)).sort((a,b)=>(a.sequence_no||999999)-(b.sequence_no||999999));
     const share=dayPrograms.length?Math.round(total.executed/dayPrograms.length*100):0;
     const goal=calendarExecutionGoal(target,total);
     return <div key={day} className="cal-cell" data-today={day===currentDay||undefined} data-drop-target={draggedProgram!==null&&canPlan||undefined}
      onDragOver={event=>{if(draggedProgram!==null&&canPlan&&!busy){event.preventDefault();event.dataTransfer.dropEffect='move'}}} onDrop={event=>{event.preventDefault();if(draggedProgram!==null&&!busy)void dropProgram(draggedProgram,t,day)}}>
      {filled&&<button type="button" className="cal-card" data-state={conflict||overdue||overCapacity||belowGoal?'alert':!dayPrograms.length&&unavailable.length?'off':total.executed>0?'done':'planned'} data-kind={!dayPrograms.length?(unavailable.length?'off':extras.length?'extra':'shutdown'):undefined} data-shutdown={dayShutdowns.length>0||undefined} data-dim={!!search.trim()&&!items.length||undefined}
       aria-pressed={calendarCell?.team===t&&calendarCell?.date===day} onClick={()=>openCalendarCell(t,day)} aria-label={`Detalhes de ${t||'Sem equipe'} em ${br(day)}${dayShutdowns.length?', com desligamento':''}`}>
       {dayShutdowns.length>0&&<span className="cal-flag" title={dayShutdowns.map(item=>item.teams.join(', ')).join(' | ')}><Zap size={13} aria-hidden="true"/>Desligamento{shutdownTeams>1&&<small>{shutdownTeams} equipes</small>}</span>}
       {dayPrograms.length>0&&(!showMoney||calendarDisplay==='detail')&&<b className="cal-service-count">{dayPrograms.length} {dayPrograms.length===1?'serviço':'serviços'}{day<=currentDay&&<small title={`${total.executed} de ${dayPrograms.length} executados (${share}%)`}>{total.executed}/{dayPrograms.length} exec.</small>}</b>}
       {dayPrograms.length>0&&<span className="cal-ups" title={total.noUps?`${total.noUps} sem UPS na Base de Dados, fora da soma`:undefined}><b>{total.upsLabel}</b> UPS{day<=currentDay&&total.noUps<dayPrograms.length&&<small>{upsNumber.format(total.executedUps)} exec.</small>}</span>}
       {canViewCalendarValues&&(showMoney||calendarDisplay==='detail')&&dayPrograms.length>0&&<div className="cal-financial">
        <span title={total.excluded?`${total.label} · ${total.excluded} sem valor ou por metro, fora da soma`:total.label}><small>Prog.</small><b>{total.excluded===dayPrograms.length?'—':brlRound.format(total.cents/100)}{total.excluded>0&&total.excluded<dayPrograms.length&&'*'}</b></span>
        {day<=currentDay&&<><span title={total.executedLabel}><small>Prod.</small><b>{total.executedPriced?brlRound.format(total.executedCents/100):'—'}{total.executedPriced&&total.executedExcluded>0&&'*'}</b></span>
         {total.cents>0&&total.executedPriced&&<span title="Valor produzido dividido pelo programado, considerando apenas ordens com valor"><small>Prod./prog.</small><b>{Math.round(total.executedCents*100/total.cents)}%{total.excluded>0&&'*'}</b></span>}
         {target!==undefined&&<span className="cal-goal" data-tone={goal.tone} title={`Meta diária ${brlPrice.format(target/100)} · ${goal.label}${total.executedExcluded?' · Há ordens sem valor':''}`}><small>Meta</small><b>{total.executedPriced?goalPercent(total.executedCents,target):'—'}{total.executedExcluded>0&&total.executedPriced&&'*'}</b></span>}</>}
       </div>}
       {dayPrograms.length>0&&day<=currentDay&&calendarDisplay==='detail'&&<span className="cal-progress" title={`${total.executed} de ${dayPrograms.length} serviços executados`}><i><b style={{width:share+'%'}}/></i>{share}% dos serviços</span>}
       {conflict&&<span className="cal-note" data-tone="warning">Conflito de disponibilidade</span>}
       {overdue&&<span className="cal-note" data-tone="warning">Falta retorno</span>}
       {belowGoal&&<span className="cal-note" data-tone="warning">{goalNote}</span>}
       {overCapacity&&<span className="cal-note" data-tone="warning">Acima de {capacityLimit}</span>}
       {extras.length>0&&<span className="cal-note" data-tone="extra"><CirclePlus size={13} aria-hidden="true"/> {extras.length} {extras.length===1?'extra':'extras'}</span>}
       {unavailable.length>0&&<span className="cal-note" data-tone="off" title={unavailable.map(item=>item.description).join(', ')}>{Array.from(new Set(unavailable.map(item=>item.type))).join(', ')}</span>}
      </button>}
      {calendarDisplay==='detail'&&items.length>0&&<button type="button" className="cal-first" draggable={canPlan&&!busy&&!routeBusy&&!orderSaving&&items[0].status!=='Executado'} onDragStart={event=>{if(!canPlan)return;setDraggedProgram(items[0].id);event.dataTransfer.effectAllowed='move';event.dataTransfer.setData('text/plain',String(items[0].id))}} onDragEnd={()=>setDraggedProgram(null)} onClick={()=>openCalendarCell(t,day)}><b>{items[0].execution_order}</b>{items[0].lookup?.descricao||'Serviço cadastrado'}</button>}
     </div>})}</Fragment>)}
  </div></div>} {calendarCell&&<aside ref={calendarPanelRef} tabIndex={-1} className="cal-panel" aria-labelledby="calendar-dialog-title" onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();closeCalendarDialog()}}}><header><div><h2 id="calendar-dialog-title">{dayTitle(calendarCell.date)} · {calendarCell.team||'Sem equipe'}</h2><p>{teamKind(calendarCell.team)} <button type="button" className="day-link" onClick={()=>openMapForDay(calendarCell.date,calendarCell.team)}><MapPinned size={14}/> Ver no mapa</button></p></div><button type="button" className="cal-close" aria-label="Fechar detalhes do dia" onClick={closeCalendarDialog}><X size={18}/></button>
   {calendarItems.length>0&&<div className="cal-total"><p><span>Serviços do dia</span><b>{calendarTotal.executed}/{calendarItems.length} executados</b></p>
    <div className="cal-progress"><i><b style={{width:calendarTotal.executed/calendarItems.length*100+'%'}}/></i>{Math.round(calendarTotal.executed/calendarItems.length*100)}% executado</div>
    <p title={calendarTotal.noUps?`${calendarTotal.noUps} sem UPS na Base de Dados, fora da soma`:undefined}><span>UPS do dia</span><b>{calendarTotal.noUps<calendarItems.length?`${upsNumber.format(calendarTotal.executedUps)} de ${calendarTotal.upsLabel} executadas`:'—'}</b></p>
    {canViewCalendarValues&&<><dl className="cal-totals-grid"><div><dt>Programado</dt><dd>{calendarTotal.label}</dd></div><div><dt>Produzido</dt><dd>{calendarTotal.executedLabel}</dd></div>{selectedGoal!==undefined&&<div><dt>Meta diária · {brlPrice.format(selectedGoal/100)}</dt><dd data-tone={selectedGoalStatus.tone}>{calendarTotal.executedPriced?goalPercent(calendarTotal.executedCents,selectedGoal):'—'} · {selectedGoalStatus.label}</dd></div>}</dl>{calendarTotal.excluded>0&&<small>{calendarTotal.excluded} programada(s) e {calendarTotal.executedExcluded} executada(s) sem valor total ou por metro, fora da soma.</small>}</>}</div>}</header>
   <div className="calendar-modal-body">{selectedAvailabilityConflict&&<p className="cal-conflict" role="status">Há serviços ou demandas extras no mesmo dia de folga ou indisponibilidade de turno inteiro. Confira a disponibilidade da equipe.</p>}{cellShutdowns.map((item,index)=><section key={index} className="shutdown-panel"><h3>Desligamento · {item.teams.length} {item.teams.length===1?'equipe':'equipes'}</h3><ul>{item.teams.map(code=><li key={code} data-current={code===calendarCell.team||undefined}>{code}</li>)}</ul>{item.orders.length>0&&<small>{item.orders.length===1?'Ordem':'Ordens'}: {item.orders.join(', ')}</small>}{item.si&&<small>{siLabel(item.si)}</small>}</section>)}{calendarDayExtras.length>0&&<div className="day-extra-list"><h3>Demandas extras do dia</h3>{calendarDayExtras.map(x=><div className="day-extra-item" key={x.id}>
   <div className="day-extra-heading">
    <b>{x.locality||'Localidade não informada'} · {x.status||'Sem status'}</b>
    <div className="calendar-entry-badges"><span className="extra-demand-badge">Demanda extra</span>{extraNeedsShutdown(x)&&<span className="shutdown-badge">Desligamento</span>}</div>
   </div><span>{x.occurrence||x.anomaly_description||'Ocorrência não informada'}</span><small>Programação: {x.scheduled_date?br(x.scheduled_date):'—'} · Conclusão: {x.completion_date?br(x.completion_date):'—'}</small><small>Ordem: {x.execution_order||'—'} · NDS: {x.nds||'—'} · Barramento: {x.busbar||'—'}</small><small>Motivo: {x.reason_observation||'—'} · SI: {x.si||'—'}</small></div>)}</div>}{unavailabilities.filter(u=>u.team_code===calendarCell.team&&u.start_date<=calendarCell.date&&u.end_date>=calendarCell.date).length>0&&<div className="day-unavailability-list"><h3>Indisponibilidade do dia</h3>{unavailabilities.filter(u=>u.team_code===calendarCell.team&&u.start_date<=calendarCell.date&&u.end_date>=calendarCell.date).map(u=><div className="day-unavailability-item" key={u.id}><b>{u.type}</b><span>{u.description}</span>{u.observation&&<small>{u.observation}</small>}<small>Responsável: {u.created_by||'—'}</small></div>)}</div>}{(calendarItems.length>0||calendarDayExtras.length>0)&&<>{manualCopyText&&<div className="copy-manual-fallback"><label>Texto para copiar manualmente<textarea readOnly rows={8} value={manualCopyText} onFocus={e=>e.currentTarget.select()} onClick={e=>e.currentTarget.select()}/></label></div>}<h3>Serviços programados</h3><ol className="cal-orders">{calendarItems.map((p,i)=><li key={p.id}><div className="cal-order"><b>{p.execution_order}</b><span className="svc-status" data-status={p.status||'Programado'}>{p.status||'Programado'}</span>{canViewCalendarValues&&<em><ServicePriceCell price={p.service_price}/></em>}</div>
    {p.completed_elsewhere&&<strong role="note">Já executada em outra programação. Confira antes de dar retorno.</strong>}
    <p>{p.lookup?.descricao||'Sem descrição'}</p>{(p.authorization||calendarExtraOrders.has(p.execution_order.trim())||programNeedsShutdown(p))&&<small>{[p.authorization&&siLabel(p.authorization),programNeedsShutdown(p)&&!/deslig/i.test(p.authorization||'')&&'Desligamento',p.support_teams&&`Apoio: ${p.support_teams}`,calendarExtraOrders.has(p.execution_order.trim())&&'Também em demandas extras'].filter(Boolean).join(' · ')}</small>}
    <FieldReturn program={p}/>
    {mobile&&<div className="field-actions">{canReturn&&ownsTeam(p.team_code)&&<button type="button" className="primary" disabled={busy||!operatorName} onClick={()=>void openReturnForProgram(p)}><ClipboardList size={18}/> {p.status?'Corrigir retorno':'Dar retorno'}</button>}<PoleLink point={dayPoints[p.id]} order={p.execution_order}/></div>}
    <div className="cal-order-actions">{canPlanCell&&<button onClick={()=>{if(!allowCalendarClose())return;setRouteDirty(false);setCalendarCell(null);void openProgramById(p.id)}}>Editar</button>} <button type="button" onClick={()=>setTimelineOrder(p.execution_order)}><Clock3 size={14}/> Histórico</button> <button onClick={async()=>{const txt=shareText(p);const copied=await copyTextCompat(txt);if(copied){setManualCopyText('');setCopyNotice(`Ordem ${p.execution_order} copiada.`)}else{setManualCopyText(txt);setCopyNotice(`O navegador bloqueou a cópia automática da ordem ${p.execution_order}. Use o campo abaixo com Ctrl+A e Ctrl+C.`)}}}><CopyIcon/> Copiar</button><details><summary>Mais</summary><div>{canPlanCell&&!busy&&!routeBusy&&!orderSaving&&p.status!=='Executado'&&<button type="button" className="calendar-drag-handle" draggable onDragStart={e=>{setDraggedProgram(p.id);e.dataTransfer.effectAllowed='move';e.dataTransfer.setData('text/plain',String(p.id))}} onDragEnd={()=>setDraggedProgram(null)} title="Arraste esta ordem para outra equipe ou dia" aria-label={`Arrastar ordem ${p.execution_order}`}><Layers size={14}/> Arrastar ordem</button>} {canPlanCell&&<><label className="route-position">Posição <input type="number" min="1" max={calendarItems.length} value={routePositionDraft[p.id]??String(i+1)} onChange={e=>{setRouteDirty(true);setRoutePositionDraft(v=>({...v,[p.id]:e.target.value}))}}/></label><button disabled={orderSaving||!routePositionDraft[p.id]||Number(routePositionDraft[p.id])<1||Number(routePositionDraft[p.id])>calendarItems.length} onClick={()=>moveCalendarItemTo(i,Number(routePositionDraft[p.id]))}>Mudar</button></>}<pre>{shareText(p)}</pre></div></details></div></li>)}</ol></>}{!cellShutdowns.length&&calendarItems.length===0&&calendarDayExtras.length===0&&unavailabilities.filter(u=>u.team_code===calendarCell.team&&u.start_date<=calendarCell.date&&u.end_date>=calendarCell.date).length===0&&<p>Não há registros neste dia.</p>}</div>
  {(calendarItems.length>0||calendarDayExtras.length>0)&&<footer className="calendar-modal-footer">{copyNotice&&<div className="notice" role="status">{copyNotice}</div>}<div className="calendar-modal-actions">{calendarItems.length>0&&canPlanCell&&<button disabled={routeBusy||orderSaving} onClick={()=>void suggestRoute()}>{routeBusy?'Calculando…':'Sugerir sequência'}</button>}{calendarItems.length>0&&canPlanCell&&<button disabled={orderSaving||!operatorName||routeBusy} onClick={saveCalendarOrder}><Save size={14}/> {orderSaving?'Salvando sequência...':'Salvar ordem da rota'}</button>}<button type="button" className="primary" onClick={async()=>{const extraTxt=calendarDayExtras.map(x=>[`DEMANDA EXTRA`, `Localidade: ${x.locality||''}`, `Ocorrência: ${x.occurrence||''}`, `NDS: ${x.nds||''}`, `Equipe: ${x.team_code||''}`, `Data de programação: ${x.scheduled_date?br(x.scheduled_date):''}`, `Data de conclusão: ${x.completion_date?br(x.completion_date):''}`, `Ordem: ${x.execution_order||''}`, `AL: ${x.al||''}`, `Nº Comp: ${x.component_no||''}`, `Barramento: ${x.busbar||''}`, `Descrição: ${x.anomaly_description||''}`, `Qtd_def: ${x.defect_qty||''}`, `SI: ${x.si||''}`, `Motivo: ${x.reason_observation||''}`, `Status: ${x.status||''}`].join('\n')).join('\n\n');const txt=[calendarItems.map(p=>shareText(p)).join('\n\n'),extraTxt].filter(Boolean).join('\n\n');const copied=await copyTextCompat(txt);if(copied){setManualCopyText('');setCopyNotice('Programação do dia copiada. Pronta para colar no WhatsApp.')}else{setManualCopyText(txt);setCopyNotice('O navegador bloqueou a cópia automática. O texto está no campo abaixo: clique nele, pressione Ctrl+A e depois Ctrl+C.')}}}><CopyIcon/> Copiar todos para WhatsApp</button></div></footer>}
 </aside>}</div></>:null}
 {section==='Cadastro de serviços'&&<HeaderSlot key="cadastro"><div className="svc-head">
  <nav className="svc-tabs" aria-label="Exibição do Cadastro de serviços">
   <button type="button" aria-pressed={cadastroView==='todos'} onClick={()=>setCadastroView('todos')}>{ownGroup&&plannerScope==='mine'?'Meus serviços':'Todos os serviços'}</button>
   <button type="button" aria-pressed={cadastroView==='pendentes'} onClick={()=>setCadastroView('pendentes')}>A programar{counts?.pending!==undefined&&<span className="svc-tab-count">{counts.pending}</span>}</button>
   {(!currentUser.profile||['planner','supervisor'].includes(currentUser.profile))&&<button type="button" aria-pressed={cadastroView==='repasses'} onClick={()=>setCadastroView('repasses')}>{ownGroup==='OT'?'Recebidos':ownGroup==='VP'?'Devolvidos':'Repasses'}{counts?.waiting!==undefined&&counts.returned!==undefined&&<span className="svc-tab-count">{ownGroup==='OT'?counts.waiting:ownGroup==='VP'?counts.returned:counts.waiting+counts.returned}</span>}</button>}
  </nav>
  {cadastroView==='todos'&&<div className="calendar-view-switch layout-switch" role="group" aria-label="Visualização dos serviços">
    <button type="button" aria-pressed={serviceLayout==='focus'} onClick={()=>setServiceLayout('focus')}>Ordem em foco</button>
    <button type="button" aria-pressed={serviceLayout==='table'} onClick={()=>setServiceLayout('table')}>Tabela</button>
  </div>}
  <div className="svc-head-actions">
   {returnDraft&&canReturn&&<span className="draft-resume"><button type="button" disabled={!operatorName||busy} onClick={()=>void openReturnBulk(returnDraft.targets.map(target=>target.id),returnDraft)}><ClipboardList size={16}/> Continuar retorno ({returnDraft.targets.length})</button><button type="button" title="Descartar rascunho do retorno" aria-label="Descartar rascunho do retorno" onClick={()=>{if(window.confirm('Descartar o rascunho do retorno em massa?'))setReturnDraft(null)}}><X size={14}/></button></span>}
   {canPlan&&<button type="button" disabled={!operatorName} onClick={()=>openBulkLaunch(bulkDraft)}><ClipboardList size={16}/> Lançamento em massa{bulkDraft&&<span className="draft-tag">Rascunho</span>}</button>}
   {canPlan&&<button type="button" className="primary" disabled={!operatorName} onClick={openNew}><Plus size={16}/> Novo cadastro</button>}
   <MoreMenu>
    {ownGroup&&<label><input type="checkbox" checked={plannerScope==='all'} onChange={event=>setPlannerScope(event.target.checked?'all':'mine')}/> Ver também os do outro programador</label>}
    {cadastroView==='todos'&&<label><input type="checkbox" checked={allColumns} onChange={event=>{setAllColumns(event.target.checked);setServiceLayout('table')}}/> Mostrar todas as colunas</label>}
    <label><input type="checkbox" checked={density==='compact'} onChange={event=>setDensity(event.target.checked?'compact':'comfortable')}/> Linhas mais juntas</label>
    <hr/>
    <button type="button" onClick={()=>{setSavedCadastroFilters({search,team:teamFilter,date:dateFilter,status:statusFilter,origin:originFilter});setNotice('Filtros salvos para sua conta neste navegador.')}}><Save size={16}/> Salvar filtros atuais</button>
    <button type="button" disabled={!savedCadastroFilters} onClick={applySavedFilters}><Search size={16}/> Usar filtros salvos</button>
    <hr/>
    <button type="button" onClick={()=>setBulkAuditOpen(true)}><Clock3 size={16}/> Histórico de alterações</button>
    {currentUser.role==='admin'&&programSheetActive()&&<button type="button" onClick={()=>setProgramSheetSyncOpen(true)}><RefreshCw size={16}/> Sincronizar planilha</button>}
   </MoreMenu>
  </div>
 </div></HeaderSlot>}
 {section==='Cadastro de serviços'&&cadastroView==='repasses'&&<Handoffs admin={!ownGroup} canPlan={canPlan} editorOpen={bulkOpen} onProgram={scheduleFromMap} onHistory={setTimelineOrder} onNotice={message=>{setNotice(message);void refresh()}}/>}
 {section==='Cadastro de serviços'&&cadastroView==='pendentes'&&
  <PendingSchedule rows={pendingPrograms} teams={teams} canSchedule={Boolean(operatorName)}
   onOpen={openEdit} onRefresh={refresh} onScheduled={async count=>{setNotice(`${count} ordem(ns) programada(s). Veja os serviços no calendário.`);await refresh();}}/>}
 {section==='Cadastro de serviços'&&cadastroView==='todos'?<section className="panel svc-panel" data-density={density}>{!operatorName&&<p className="cadastro-account-note">Configure o responsável em Configurações para liberar novos cadastros e alterações.</p>}
  {undoEdit&&undoEdit.owner===accountId&&canPlan&&<div className="svc-saved" role="status"><b>OS {undoEdit.order} atualizada</b><button disabled={busy} type="button" onClick={()=>void revertQuickEdit()}>Desfazer edição</button><small>Disponível por 1 minuto</small></div>}
  <div className="svc-filters filterbar">
   <label className="search"><Search size={16}/><input ref={orderSearch} value={search} onChange={e=>setSearch(e.target.value)} placeholder="Buscar ordem ou equipe" aria-label="Buscar ordem ou equipe"/></label>
   <Fold title={filterCount?`Filtros (${filterCount})`:'Filtros'}>
   <SearchableMultiFilter compact label="Equipe" value={teamFilter} options={uniqueTeams} onChange={setTeamFilter}/>
   <SearchableMultiFilter compact label="Data" value={dateFilter} options={['__blank__',...uniqueDates]} onChange={setDateFilter}/>
   <SearchableMultiFilter compact label="Situação" value={statusFilter} options={['__blank__','Executado','Não executado','Reprogramar']} onChange={setStatusFilter}/>
   <SearchableMultiFilter compact label="Origem" value={originFilter} options={uniqueOrigins} onChange={setOriginFilter}/>
   {!ownGroup&&<select className="planner-filter" data-active={!!plannerFilter||undefined} aria-label="Programador" value={plannerFilter} onChange={event=>setPlannerFilter(event.target.value)}><option value="">Programador</option><option value="VP">{cadastroData?.planners?.VP||'Linha viva e poda'}</option><option value="OT">{cadastroData?.planners?.OT||'Linha morta e TAT'}</option></select>}
   </Fold>
   {(!!search||!!plannerFilter||[teamFilter,dateFilter,statusFilter,originFilter].some(list=>list.length>0))&&<button type="button" className="svc-clear" onClick={()=>{setSearch('');setTeamFilter([]);setDateFilter([]);setStatusFilter([]);setOriginFilter([]);setPlannerFilter('');setReturnBulkSelectedIds([])}}><X size={15}/> Limpar filtros</button>}
  </div>
  {!mobile&&<ServiceFilters current={{search,teams:teamFilter,dates:dateFilter,statuses:statusFilter,origins:originFilter,planner:plannerFilter,mine:plannerScope==='mine'}} onApply={v=>{
    setSearch(v.search);setTeamFilter(v.teams);setDateFilter(v.dates);setStatusFilter(v.statuses);setOriginFilter(v.origins);
    setPlannerFilter(ownGroup?'':v.planner);setPlannerScope(v.mine?'mine':'all');setReturnBulkSelectedIds([]);setCadastroPage(0);
  }}/>}
  {cadastroData&&cadastroTotal>0&&<UpsSummary days={cadastroData.ups_days}/>}
  {serviceLayout==='focus'||mobile?<ServiceFocus key={cadastroQuery} rows={cadastroRows}
    selected={selectedReturns} allSelected={matchingCadastroIds.length>0&&selectedCadastroIds.length===matchingCadastroIds.length}
    busy={busy||!operatorName} showValues={canViewCalendarValues} ownsTeam={ownsTeam} canPlan={canPlan} canReturn={canReturn}
    onSelect={(id,checked)=>setReturnBulkSelectedIds(old=>checked?[...old,id]:old.filter(value=>value!==id))}
    onSelectAll={checked=>setReturnBulkSelectedIds(checked?matchingCadastroIds:[])}
    onDetails={p=>void openEdit(p)} onHistory={setTimelineOrder} onEdit={p=>openQuickEdit([p])}
    onReturn={p=>void openReturnForProgram(p)} onRemove={p=>void removeProgramming([p])}
  />:<SpreadsheetCopyArea key={cadastroQuery} className={'tablewrap excel-copy-area svc-table'+(allColumns?' svc-table-all':'')} loading={cadastroLoading}><table>
   <thead><tr><th className="svc-check"><input type="checkbox" aria-label="Selecionar todos os serviços filtrados" title="Seleciona os serviços filtrados de todas as páginas" checked={matchingCadastroIds.length>0&&selectedCadastroIds.length===matchingCadastroIds.length} disabled={!matchingCadastroIds.length} onChange={e=>setReturnBulkSelectedIds(e.target.checked?matchingCadastroIds:[])}/></th>
    {['Ordem','Serviço','Equipe','Data','SI','Situação','Retorno de campo','UPS','Valor',...(allColumns?['Origem','AL','Nº Comp','GEO antigo','GEO novo','Qtd. defeito','Motivo','Observação']:[])].map(name=><th key={name}>{name}</th>)}<th data-column-label="Ações"><span className="sr-only">Ações</span></th></tr></thead>
   <tbody>{cadastroRows.map(p=>{const situation=p.status||(p.scheduled_date?'Programado':'A programar');return <tr key={p.id} data-selected={selectedReturns.has(p.id)||undefined}>
    <td className="svc-check"><input type="checkbox" aria-label={`Selecionar ordem ${p.execution_order}`} checked={selectedReturns.has(p.id)} onChange={e=>setReturnBulkSelectedIds(old=>e.target.checked?[...old,p.id]:old.filter(id=>id!==p.id))}/></td>
    <td><button type="button" className="order-detail-link" onClick={()=>openEdit(p)} title="Abrir os dados e o histórico da ordem"><b>{p.execution_order}</b></button></td>
    <td className="svc-name">{p.lookup?.descricao||'Sem descrição'}</td>
    <td className="svc-nowrap">{p.team_code}</td>
    <td className="svc-nowrap">{p.scheduled_date?br(p.scheduled_date):''}</td>
    <td className="svc-si">{p.authorization}</td>
    <td className="svc-nowrap"><span className="svc-status" data-status={situation}>{situation}</span></td>
    <td className="svc-return"><FieldReturn program={p} compact/></td>
    <td className="svc-nowrap">{p.lookup?.qtd_ups==null?'—':Number(p.lookup.qtd_ups).toLocaleString('pt-BR',{maximumFractionDigits:4})}</td>
    <td className="svc-price" title={p.service_price?`Preço por ${p.service_price.unit||'unidade'}`:undefined}>{p.service_price&&<>{brlPrice.format(Number(p.service_price.amount))}{/METRO/i.test(p.service_price.unit||'')&&' / m'}</>}</td>
    {allColumns&&[p.origin,p.lookup?.al,p.lookup?.comp,p.lookup?.geo_antigo,p.lookup?.geo_novo,p.lookup?.qtd_defeito,p.reason,p.observation].map((value,index)=><td key={index}>{value||''}</td>)}
    <td className="svc-actions"><select className="svc-row-menu" title="Ações" aria-label={`Ações da ordem ${p.execution_order}`} value="" onChange={e=>{const action=e.target.value;if(action==='edit')openQuickEdit([p]);if(action==='return')void openReturnForProgram(p);if(action==='unschedule')void removeProgramming([p]);if(action==='history')setTimelineOrder(p.execution_order)}}><option value="">⋯</option><option value="history">Histórico da ordem</option>{canPlan&&<option value="edit" disabled={!operatorName||busy}>Editar programação</option>}{canReturn&&<option value="return" disabled={!operatorName}>{p.has_program_return||p.program_return_history?.length||p.status?'Corrigir retorno':'Registrar retorno'}</option>}{canPlan&&p.scheduled_date&&!p.status&&<option value="unschedule" disabled={busy}>Remover programação</option>}</select></td>
   </tr>})}</tbody></table></SpreadsheetCopyArea>}
  <RecordsPagination label="Paginação do Cadastro de serviços" page={cadastroPage} pageSize={cadastroPageSize} total={cadastroTotal}
  visibleCount={cadastroRows.length} loading={cadastroLoading} onPage={setCadastroPage} onPageSize={size=>{setCadastroPageSize(size);setCadastroPage(0)}}/>
  {cadastroLoading&&!cadastroData&&serviceLayout==='focus'&&<p role="status">Carregando serviços…</p>}
  {cadastroError&&<p role="alert">{cadastroError} <button type="button" onClick={()=>setCadastroRevision(value=>value+1)}>Tentar novamente</button></p>}
  {!cadastroLoading&&cadastroData&&!cadastroTotal&&<p>Nenhum cadastro encontrado com esses filtros.</p>}
  {selectedCadastroIds.length>0&&<div className="svc-selection" role="toolbar" aria-label="Ações dos serviços selecionados">
   <b title="A seleção continua ao trocar de página">{selectedCadastroIds.length} {selectedCadastroIds.length===1?'selecionado':'selecionados'}</b>
   {canPlan&&<button type="button" className="primary" disabled={!operatorName||busy} onClick={()=>openCadastroBulk('edit')}><Pencil size={15}/> Editar</button>}
   {canReturn&&<button type="button" disabled={!operatorName||busy} onClick={()=>openCadastroBulk('return')}><ClipboardList size={15}/> Registrar retorno</button>}
   {canPlan&&<button type="button" className="danger" disabled={!operatorName||busy} onClick={()=>openCadastroBulk('remove')}><Trash2 size={15}/> Remover</button>}
   <button type="button" className="svc-selection-close" title="Limpar seleção" aria-label="Limpar seleção" onClick={()=>setReturnBulkSelectedIds([])}><X size={16}/></button>
  </div>}</section>:null}
 {section==='Indisponibilidades'?<section className="panel unavailability-panel"><UnavailabilityFilters value={unavailFilter} onChange={setUnavailFilter} teams={Array.from(new Set(unavailabilities.map(item=>item.team_code))).sort()} types={Array.from(new Set(unavailabilities.map(item=>item.type))).sort((a,b)=>a.localeCompare(b,'pt-BR'))}/><ConfigurableTable className="tablewrap" storageKey="unavailability"><table><thead><tr><th>Data Início</th><th>Data Fim</th><th>Equipe(s)</th><th>Tipo</th><th>Descrição</th><th>Observação</th><th>Responsável</th><th>Ação</th></tr></thead><tbody>{unavailabilityWindow.visible.map(group=>{const u=group[0];return <tr key={u.group_id}><td>{br(u.start_date)}</td><td>{br(u.end_date)}</td><td>{group.map((x,i)=><Fragment key={x.team_code}>{i>0&&', '}<span className="team-code">{x.team_code}</span></Fragment>)}</td><td>{u.type}</td><td>{u.description}</td><td>{u.observation||'—'}</td><td>{u.created_by}{u.updated_by&&<small className="unavail-edited">Alterado por {u.updated_by}</small>}</td><td><div className="unavail-actions">{canUnavail&&group.every(item=>ownsTeam(item.team_code))&&<button type="button" className="return-btn" disabled={!operatorName||busy} onClick={()=>editUnavailability(group)}><Pencil size={14}/> Editar</button>}{canUnavail&&group.every(item=>ownsTeam(item.team_code))&&<button className="return-btn danger" disabled={!operatorName||busy} onClick={()=>deleteUnavailability(u.group_id)}><Trash2 size={14}/> Excluir</button>}</div></td></tr>})}</tbody></table></ConfigurableTable>{!shownUnavailabilities.length&&groupedUnavailabilities.length>0&&<p role="status" className="unavail-empty">Nenhuma indisponibilidade com esses filtros.</p>}<RecordsPagination label="Paginação das Indisponibilidades" {...unavailabilityWindow.pagination}/><p>{shownUnavailabilities.length<groupedUnavailabilities.length?shownUnavailabilities.length+' de ':''}{groupedUnavailabilities.length} lançamento(s) · {shownUnavailabilities.reduce((total,group)=>total+group.length,0)} vínculo(s) de equipe.</p></section>:null}
 {section==='Demandas Extras'?<section className="panel extra-panel"><div className="extra-filters"><label className="search"><Search size={15}/><input value={extraSearch} onChange={e=>setExtraSearch(e.target.value)} placeholder="Pesquisar ocorrência, equipe, ordem, cidade..."/></label><SearchableSelect value={extraLocalityFilter} options={Array.from(new Set(extraDemands.map(x=>x.locality).filter(Boolean))).sort((a,b)=>a.localeCompare(b,'pt-BR'))} onChange={setExtraLocalityFilter} placeholder="Localidade"/><select value={extraTeamFilter} onChange={e=>setExtraTeamFilter(e.target.value)}><option value="">Equipe</option><ExtraTeamOptions primary={PRIMARY} outside={outsideTeams(PRIMARY,teams,extraDemands.map(item=>item.team_code))} current={extraTeamFilter}/></select><select value={extraStatusFilter} onChange={e=>setExtraStatusFilter(e.target.value)}><option value="">Status</option>{Array.from(new Set(extraDemands.map(x=>x.status).filter(Boolean))).sort().map(x=><option key={x}>{x}</option>)}</select><select value={extraMonthFilter} onChange={e=>setExtraMonthFilter(e.target.value)}><option value="">Mês</option>{extraMonths.map(x=><option key={x}>{x}</option>)}</select><input aria-label="Data de conclusão" title="Data de conclusão" type="date" value={extraDateFilter} onChange={e=>setExtraDateFilter(e.target.value)}/><button onClick={()=>{setExtraSearch('');setExtraLocalityFilter('');setExtraTeamFilter('');setExtraStatusFilter('');setExtraMonthFilter('');setExtraDateFilter('');setExtraToSchedule(false)}}>Limpar filtros</button></div><div className="extra-toolbar-actions"><button type="button" className="extra-toggle" aria-pressed={extraToSchedule} onClick={()=>setExtraToSchedule(value=>!value)}><CalendarDays size={15}/> A programar ({extraDemands.filter(needsSchedule).length})</button>{(!currentUser.profile||currentUser.profile==='supervisor')&&<button type="button" onClick={()=>setBulkAuditOpen(true)}><Clock3 size={15}/> Histórico de alterações</button>}<button onClick={exportExtraExcel}><Download size={15}/> Exportar Excel</button><button onClick={()=>{setModalDirty(false);setExtraBulkOpen(true);extraBulkOriginals.current.clear();setExtraBulkRows([]);setExtraSelectedIds([]);setExtraBulkOccurrence('');setExtraBulkTeam('');setExtraBulkDate('');setExtraBulkSchedule('');setExtraBulkStatus('');setExtraBulkSI('')}}><ClipboardList size={15}/> Alteração em massa</button></div><ConfigurableTable className="tablewrap" storageKey="extra-demands"><table><thead><tr><th>Descrição Anomalia</th><th>Localidade</th><th>Nome Equipe</th><th>Data de Programação</th><th>Status</th><th>Ação</th><th>Ocorrência</th><th>Ordem Serviço</th><th>SI</th><th>Data de Conclusão</th><th>Valor de referência</th><th>NDS</th><th>AL</th><th>Nº Comp</th><th>Barramento</th><th>Qtd_def</th><th>Motivo / Observação</th><th>Mês</th></tr></thead><tbody>{extraWindow.visible.map(x=><tr key={x.id}><td>{x.anomaly_description||'—'}</td><td>{x.locality||'—'}</td><td>{x.team_code||'—'}</td><td>{x.scheduled_date?br(x.scheduled_date):'—'}</td><td><span className={`extra-status ${x.status==='Executado'?'done':x.status==='Pendente'?'pending':''}`}>{x.status}</span></td><td><div className="extra-actions">{canExtra&&(!currentUser.profile||!x.team_code||currentUser.team_codes?.includes(x.team_code))&&<button onClick={()=>openExtraEdit(x)}>{needsSchedule(x)?'Programar':'Editar'}</button>}{!currentUser.profile&&<button className="danger" onClick={()=>deleteExtra(x.id)}><Trash2 size={13}/> Excluir</button>}</div></td><td>{x.occurrence||'—'}</td><td>{x.execution_order||'—'}</td><td>{x.si||'—'}</td><td>{x.completion_date?br(x.completion_date):'—'}</td><td><ServicePriceCell price={x.service_price}/></td><td>{x.nds||'—'}</td><td>{x.al||'—'}</td><td>{x.component_no||'—'}</td><td>{x.busbar||'—'}</td><td>{x.defect_qty||'—'}</td><td>{x.reason_observation||'—'}</td><td>{x.month||'—'}</td></tr>)}</tbody></table></ConfigurableTable><RecordsPagination label="Paginação das Demandas Extras" {...extraWindow.pagination}/><p>{filteredExtraDemands.length} de {extraDemands.length} demanda(s) extra(s). O calendário usa a data de programação. Se ela estiver vazia, usa a data de conclusão.</p></section>:null}
 {(section==='Base de dados'||section==='Serviços Executados'||section==='Ordens excluídas')?<DatabaseView allowEdit={!currentUser.profile} allowExport={!currentUser.profile||!!(currentUser.can_export&&currentUser.can_view_values)} density={density} setDensity={setDensity} section={section} operatorName={operatorName} isAdmin={currentUser.role==='admin'} onNotice={setNotice} onNavigate={setSection}/>:null}
 {section==='Elisandro'?<section className="panel"><div className="panelhead"><div><h2>Relação da semana SIPROG</h2><p>Serviços programados na semana selecionada, cruzados com a Base de Dados.</p></div><div className="buttons"><button onClick={copyElisandro} disabled={!filteredElisandroRows.length}><Copy size={15}/> Copiar para Excel</button><button onClick={requestSiprogExport} disabled={!filteredElisandroRows.length||exportingSiprog}><Download size={15}/> {exportingSiprog?'Exportando…':'Exportar Excel'}</button></div></div><div className="toolbar"><div className="week"><button title="Semana anterior" onClick={()=>{setWeek(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()-7,12));setElisandroLoaded(false);setElisandroRows([]);setElisandroFilters({})}}><ChevronLeft/></button><button onClick={()=>{setWeek(monday(new Date()));setElisandroLoaded(false);setElisandroRows([]);setElisandroFilters({})}}>Semana atual</button><button title="Próxima semana" onClick={()=>{setWeek(d=>new Date(d.getFullYear(),d.getMonth(),d.getDate()+7,12));setElisandroLoaded(false);setElisandroRows([]);setElisandroFilters({})}}><ChevronRight/></button><b>Semana {reportWeek.week} / {reportWeek.year}</b></div><b>{br(reportStart)} — {br(reportEnd)}</b><button className="primary" onClick={loadElisandro} disabled={elisandroLoading}>{elisandroLoading?'Consultando...':'Consultar serviços da semana'}</button></div><SiprogExportChanges start={reportStart} end={reportEnd} refreshVersion={siprogExportVersion}/>{elisandroLoaded?<><div className="dbstatus"><HardDrive size={17}/><div><b>{filteredElisandroRows.length.toLocaleString('pt-BR')} de {elisandroRows.length.toLocaleString('pt-BR')} serviço(s)</b><small>Use a seta em cada coluna para filtrar. Os filtros combinam entre si.</small></div><span className="ok">Semana {reportWeek.week}</span></div><ConfigurableTable className="tablewrap siprog-table" storageKey="siprog" loading={elisandroLoading}><table><thead><tr>{elisandroCols.map(h=><Fragment key={h}><th><HeaderColumnFilter label={h} values={Array.from(new Set(elisandroRows.map(r=>String(r[h]??'—')))).sort((a,b)=>a.localeCompare(b,'pt-BR'))} selected={elisandroFilters[h]||[]} onChange={v=>setElisandroFilters(old=>({...old,[h]:v}))}/></th>{h==='Descrição de anomalia'&&<th>Valor de referência</th>}</Fragment>)}</tr></thead><tbody>{filteredElisandroRows.map((r,i)=><tr key={`${r['Ordem de serviço']}-${r['Data de programação']}-${i}`}>{elisandroCols.map(h=><Fragment key={h}><td>{r[h]||'—'}</td>{h==='Descrição de anomalia'&&<td><ServicePriceCell price={r._valor_servico}/></td>}</Fragment>)}</tr>)}</tbody></table></ConfigurableTable>{!filteredElisandroRows.length&&<div className="empty">Nenhum serviço encontrado com os filtros selecionados.</div>}</>:<div className="empty"><FileSpreadsheet/><b>Selecione a semana e consulte</b><span>A relação será montada somente com os serviços programados no período.</span></div>}</section>:null}
 {section==='Equipes'?<section className="panel"><div className="panelhead"><div><p>As equipes primárias são fixas no calendário. As de retorno aparecem nas Demandas Extras e não criam linhas nele.</p></div>{!currentUser.profile&&<button onClick={addTeam}><Plus size={16}/> Adicionar retorno</button>}</div><div className="tablewrap"><table><thead><tr><th>Equipe</th><th>Categoria</th><th>Calendário</th></tr></thead><tbody>{teams.map(t=><tr key={t.code}><td>{t.code}</td><td>{t.category}</td><td>{t.category==='primaria'?'Sim':'Não'}</td></tr>)}</tbody></table></div></section>:null}
 {section==='Relatos'&&currentUser.role==='admin'&&<FeedbackAdmin onCopy={copyTextCompat} pendingCount={openReportsCount} onChanged={()=>{fetch('/api/admin/notifications').then(response=>response.ok?response.json():null).then(data=>{if(data)setOpenReportsCount(data.feedback||0)}).catch(()=>{})}}/>}
 {section==='Meus relatos'&&<MyFeedback/>}
 {section==='Versões'&&<section className="panel"><h2>Histórico de versões</h2><h3>V1.3.0</h3><ul><li>Aparência por conta: temas prontos, cor principal, menu, fundo, letra, tamanho do texto e cantos.</li><li>Inteligência operacional com produtividade, metas e comparação entre períodos</li><li>Planejamento inteligente com sugestão de distribuição por capacidade e disponibilidade das equipes</li><li>Agente moderador com análise local por IA (Ollama), sem envio de dados para fora da empresa</li></ul><h3>V1.2.0</h3><ul><li>Central operacional e indicador de relatos</li><li>Desprogramação com histórico e permissões de supervisor</li><li>Proteções adicionais de autenticação e atualização da biblioteca Excel</li></ul><h3>V1.1.44</h3><p>Calendário, produção, orçamento, relatórios, SIPROG, integração com planilhas e perfis de acesso.</p></section>}
 {section==='Atualizar sistema'&&currentUser.role==='admin'&&<SyncCenter onSynced={async()=>{await refresh();setReportRevision(value=>value+1)}}/>}
 {section==='Pendências'&&<PendingCenter userId={currentUser.id} canViewValues={!currentUser.profile||!!currentUser.can_view_values} teams={teams.map(team=>team.code)} onOpenOrder={openProgramById} onReturn={canReturn?id=>void openReturnById(id):undefined} editorOpen={showAdd||!!returning}/>}
 {section==='Central operacional'&&currentUser.role==='admin'&&<Suspense fallback={<p role="status">Carregando…</p>}><OperationsCenter onOpenOrder={openProgramById}/></Suspense>}
{section==='Chat dos admins'&&currentUser.role==='admin'&&<AdminChat onPhoto={()=>setCurrentUser(user=>user&&{...user,avatar_version:Math.floor(Date.now()/1000)})} online={onlineUsers} sound={chatSound==='on'} onSound={on=>setChatSound(on?'on':'off')} editorOpen={showAdd||!!returning} onReturn={id=>void openReturnById(id)} onOpenOrder={id=>void openProgramById(id)} onOrder={setTimelineOrder} onOpenReports={()=>setSection('Relatos')}/>}
 {section==='Inteligência operacional'&&profileSectionAllowed(currentUser,section)&&<OperationalIntelligence onOpenOrder={id=>void openProgramById(id)}/>}
 {section==='Planejamento inteligente'&&profileSectionAllowed(currentUser,section)&&<SmartPlanning teams={teams.filter(team=>team.category==='primaria'&&(!currentUser.profile||currentUser.team_codes?.includes(team.code))).map(team=>team.code)} submit={submitProgramming} onAdjust={scheduleFromMap} onChanged={()=>void refresh()}/>}
 {section==='Apresentação'&&profileSectionAllowed(currentUser,section)&&<PresentationMode capacityLimit={capacityLimit} onExit={()=>{setSection('Visão Geral');setWorkspaceExpanded(false);if(document.fullscreenElement)void document.exitFullscreen().catch(()=>{})}}/>}
 {section==='Atividades'&&<ActivityCenter teams={teams.map(team=>team.code)} onOpenOrder={id=>void openProgramById(id)} onOpenTimeline={setTimelineOrder}/>}
 {section==='Mapa'&&<MapSection teams={Array.from(new Set([...teams.filter(team=>team.category==='primaria').map(team=>team.code),...(mapSelection?.team?[mapSelection.team]:[])]))} initialDate={mapSelection?.date} initialTeam={mapSelection?.team} canPlan={canPlan} submit={submitProgramming} onChanged={()=>void refresh()} onSchedule={scheduleFromMap}/>}
 {section==='Agente moderador'&&currentUser.role==='admin'&&<AgentPanel/>}
 {section==='Assistente de IA'&&profileSectionAllowed(currentUser,section)&&<Assistant/>}
 {section==='Usuários'&&currentUser.role==='admin'?<UserAdminPanel onNotice={setNotice} teams={teams}/>:null}
 {section==='Configurações'?<ProfilePage user={currentUser} onAppearance={()=>setLookOpen(true)} onLogout={logout} onNotice={setNotice} onPhoto={version=>setCurrentUser(user=>user&&{...user,avatar_version:version})}
  screens={[{label:'Dia a dia',names:dailyItems.map(([name])=>name as string)},...navigationGroups.map(group=>({label:group.label as string,names:group.items.map(([name])=>name as string)}))].map(group=>({...group,names:group.names.filter(name=>profileSectionAllowed(currentUser,name))})).filter(group=>group.names.length>0)}/>:null}
 {!['Meu dia','Apresentação','Atividades','Atualizar sistema','Pendências','Visão Geral','Calendário','Agenda de emergências','Indisponibilidades','Demandas Extras','Cadastro de serviços','Base de dados','Serviços Executados','Ordens excluídas','Equipes','Configurações','Elisandro','Usuários','Relatos','Meus relatos','Versões','Chat dos admins','Central operacional','Inteligência operacional','Planejamento inteligente','Agente moderador','Assistente de IA','Mapa','Relatórios','Valores','Produção','Orçamento','Fechamento'].includes(section)?<section className="panel empty"><Settings/><b>{section}</b><span>Área prevista para etapa futura.</span></section>:null}
 <footer>
  <div>© 2026 Sistema de Planejamento V1.3.0. Todos os direitos reservados.</div>
  <div>Desenvolvido por Gilmar Armichi e Bruno Aloy.</div>
 </footer></main>
 {extraBulkOpen&&<div className="overlay" onChangeCapture={(e:any)=>{if(e.target.type!=='checkbox')setModalDirty(true)}} onClick={()=>requestModalClose(()=>setExtraBulkOpen(false))}><div className="modal extra-bulk-modal" onClick={e=>e.stopPropagation()}><div className="modalhead"><div><h2>Alteração em massa — Demandas Extras</h2><small>Pesquise somente pela Ocorrência. Selecione os registros que deseja alterar.</small></div><button onClick={()=>requestModalClose(()=>setExtraBulkOpen(false))}><X/></button></div><div className="extra-bulk-search"><label>Ocorrência<input value={extraBulkOccurrence} onChange={e=>setExtraBulkOccurrence(e.target.value)} placeholder="Digite a ocorrência" onKeyDown={e=>{if(e.key==='Enter')findExtraBulk()}}/></label><button className="primary" onClick={findExtraBulk}><Search size={15}/> Pesquisar</button></div>{extraBulkRows.length>0&&<><p>{extraBulkRows.length} registro(s) encontrado(s). {extraSelectedIds.length} selecionado(s). Aplique equipe, data, status ou SI aos selecionados, ou edite cada linha.</p><div className="extra-bulk-apply"><label>Aplicar equipe aos selecionados<select value={extraBulkTeam} onChange={e=>setExtraBulkTeam(e.target.value)}><option value="">Manter equipe atual</option><ExtraTeamOptions primary={PRIMARY} outside={helpTeams}/></select></label><label>Aplicar programação aos selecionados<input type="date" value={extraBulkSchedule} onChange={e=>setExtraBulkSchedule(e.target.value)}/></label><label>Aplicar conclusão aos selecionados<input type="date" value={extraBulkDate} onChange={e=>setExtraBulkDate(e.target.value)}/></label><label>Aplicar status aos selecionados<select value={extraBulkStatus} onChange={e=>setExtraBulkStatus(e.target.value)}><option value="">Manter status atual</option>{['Executado','Pendente','Reprogramada','N/A'].map(v=><option key={v}>{v}</option>)}</select></label><label>Aplicar SI aos selecionados<input value={extraBulkSI} onChange={e=>setExtraBulkSI(e.target.value)} placeholder="Manter SI atual"/></label><button type="button" onClick={applyExtraBulkValues}>Aplicar aos selecionados</button><button type="button" onClick={()=>setExtraSelectedIds(extraBulkRows.map(r=>Number(r.id)))}>Selecionar todos</button><button type="button" onClick={()=>setExtraSelectedIds([])}>Limpar seleção</button></div><div className="tablewrap"><table><thead><tr><th>Selecionar</th><th>Localidade</th><th>Ocorrência</th><th>Ordem</th><th>Equipe</th><th>Data de programação</th><th>Data de conclusão</th><th>Status</th><th>SI</th></tr></thead><tbody>{extraBulkRows.map((r,i)=><tr key={r.id}><td><input type="checkbox" checked={extraSelectedIds.includes(Number(r.id))} onChange={e=>toggleExtraBulkSelection(Number(r.id),e.target.checked)}/></td><td>{r.locality||'—'}</td><td>{r.occurrence}</td><td>{r.execution_order||'—'}</td><td><select value={r.team_code} onChange={e=>setExtraBulkRows(old=>old.map((v,j)=>j===i?{...v,team_code:e.target.value}:v))}><option value="">Selecione</option><ExtraTeamOptions primary={PRIMARY} outside={helpTeams} current={r.team_code}/></select></td><td><input type="date" value={r.scheduled_date||''} onChange={e=>setExtraBulkRows(old=>old.map(v=>v.id===r.id?{...v,scheduled_date:e.target.value}:v))}/></td><td><input type="date" value={r.completion_date} onChange={e=>setExtraBulkRows(old=>old.map((v,j)=>j===i?{...v,completion_date:e.target.value,month:e.target.value?new Date(e.target.value+'T12:00:00').toLocaleDateString('pt-BR',{month:'long'}):v.month}:v))}/></td><td><select value={r.status||'Pendente'} onChange={e=>setExtraBulkRows(old=>old.map((v,j)=>j===i?{...v,status:e.target.value}:v))}>{['Executado','Pendente','Reprogramada','N/A'].map(v=><option key={v}>{v}</option>)}</select></td><td><input aria-label={`SI da ordem ${r.execution_order || r.id}`} value={r.si} onChange={e=>setExtraBulkRows(old=>old.map(v=>v.id===r.id?{...v,si:e.target.value}:v))}/></td></tr>)}</tbody></table></div><div className="confirmrow"><button onClick={()=>requestModalClose(()=>setExtraBulkOpen(false))}>Cancelar</button><button className="primary" disabled={extraBulkBusy||!extraSelectedIds.length} onClick={saveExtraBulk}>{extraBulkBusy?'Salvando...':'Salvar alterações selecionadas'}</button></div></>}</div></div>}
 {extraOpen&&<div className="overlay" onChangeCapture={()=>setModalDirty(true)} onClick={()=>requestModalClose(()=>setExtraOpen(false))}><div className="modal extra-modal" onClick={e=>e.stopPropagation()}><div className="modalhead"><div><h2>{extraEditing?'Editar demanda extra':'Nova demanda extra'}</h2><small>Preencha o que estiver disponível. O restante pode ser informado depois.</small></div><button onClick={()=>requestModalClose(()=>setExtraOpen(false))}><X/></button></div>
 <FormDraft key={formKey} {...draftProps} fields={{...extraFields,extraCityDraft}} restore={({extraCityDraft:city,...v})=>{setExtraCityDraft(city);setExtraForm({...extraForm,...v});setModalDirty(true)}}/>
 <div className="extra-form-grid">
 <label>Localidade<select value={extraForm.locality} onChange={e=>setExtraForm((f:any)=>({...f,locality:e.target.value}))}><option value="">Selecione</option>{extraCities.map(c=><option key={c}>{c}</option>)}</select></label>
 <label>Nova localidade<div className="inline-add"><input value={extraCityDraft} onChange={e=>setExtraCityDraft(e.target.value)} placeholder="Digite uma cidade"/><button onClick={addExtraCity} disabled={!extraCityDraft.trim()}>Adicionar</button></div></label>
 <label>Ocorrência<input value={extraForm.occurrence} onChange={e=>setExtraForm((f:any)=>({...f,occurrence:e.target.value}))}/></label>
 <label>NDS<input value={extraForm.nds} onChange={e=>setExtraForm((f:any)=>({...f,nds:e.target.value}))}/></label>
 <label>Nome Equipe<select value={extraForm.team_code} onChange={e=>setExtraForm((f:any)=>({...f,team_code:e.target.value}))}><option value="">Selecione</option><ExtraTeamOptions primary={extraTeams} outside={helpTeams} current={extraForm.team_code}/></select></label>
 <label>Data de Programação<input type="date" value={extraForm.scheduled_date||''} onChange={e=>setExtraForm((f:any)=>({...f,scheduled_date:e.target.value}))}/></label>
 <label>Data de Conclusão<input type="date" value={extraForm.completion_date} onChange={e=>setExtraForm((f:any)=>({...f,completion_date:e.target.value,month:e.target.value?new Date(e.target.value+'T12:00:00').toLocaleDateString('pt-BR',{month:'long'}):f.month}))}/></label>
 <label>Ordem Serviço<input value={extraForm.execution_order} onChange={e=>setExtraForm((f:any)=>({...f,execution_order:e.target.value}))}/></label>
 <label>AL<input value={extraForm.al} onChange={e=>setExtraForm((f:any)=>({...f,al:e.target.value}))}/></label>
 <label>Nº Comp<input value={extraForm.component_no} onChange={e=>setExtraForm((f:any)=>({...f,component_no:e.target.value}))}/></label>
 <label>Barramento<input value={extraForm.busbar} onChange={e=>setExtraForm((f:any)=>({...f,busbar:e.target.value}))}/></label>
 <label>Descrição Anomalia (obrigatória)<input value={extraForm.anomaly_description} onChange={e=>setExtraForm((f:any)=>({...f,anomaly_description:e.target.value}))}/></label>
 <label>Qtd_def<input value={extraForm.defect_qty} onChange={e=>setExtraForm((f:any)=>({...f,defect_qty:e.target.value}))}/></label>
 <label>SI<input value={extraForm.si} onChange={e=>setExtraForm((f:any)=>({...f,si:e.target.value}))}/></label>
 <label>Motivo / Observação<select value={extraForm.reason_observation} onChange={e=>setExtraForm((f:any)=>({...f,reason_observation:e.target.value}))}><option>ACIONAMENTO EMERGENCIAL</option></select></label>
 <label>Status<select value={extraForm.status} onChange={e=>setExtraForm((f:any)=>({...f,status:e.target.value}))}>{['Executado','Pendente','Reprogramada','N/A'].map(v=><option key={v}>{v}</option>)}</select></label>
 <label>Mês<input value={extraForm.month} onChange={e=>setExtraForm((f:any)=>({...f,month:e.target.value}))} placeholder="Ex.: novembro"/></label>
 </div>{extraForm.team_code&&!PRIMARY.includes(extraForm.team_code)?<p className="draft-note" role="status">A {extraForm.team_code} não tem linha no calendário. A demanda fica em Demandas Extras e conta nos relatórios.</p>:extraForm.team_code&&(extraForm.scheduled_date||extraForm.completion_date)?<p className="draft-note" role="status">Vai aparecer em azul no calendário da {extraForm.team_code} em {br(extraForm.scheduled_date||extraForm.completion_date)}.</p>:<div className="warning" role="status">Para aparecer no calendário, escolha a equipe e a data de programação.</div>}<div className="confirmrow"><button onClick={()=>requestModalClose(()=>setExtraOpen(false))}>Cancelar</button><button className="primary" disabled={busy||(!extraEditing&&!String(extraForm.anomaly_description||'').trim())} onClick={saveExtra}>{busy?'Salvando...':'Salvar demanda extra'}</button></div></div></div>}
 {unavailOpen&&<div className="overlay" onChangeCapture={()=>setModalDirty(true)} onClick={()=>requestModalClose(()=>setUnavailOpen(false))}><div className="modal" style={{width:'min(760px,100%)',maxHeight:'92vh',overflow:'auto'}} onClick={e=>e.stopPropagation()}><div className="modalhead"><div><h2>{unavailEditing?'Editar indisponibilidade':'Nova indisponibilidade'}</h2><small>{unavailEditing?'A mudança vale para todas as equipes marcadas.':'O lançamento será refletido automaticamente no calendário.'}</small></div><button onClick={()=>requestModalClose(()=>setUnavailOpen(false))}><X/></button></div>
 <FormDraft key={formKey} {...draftProps} fields={{unavailStart,unavailEnd,unavailTeams,unavailType,unavailDescription,unavailObservation}} restore={v=>{setUnavailStart(v.unavailStart);setUnavailEnd(v.unavailEnd);setUnavailTeams(v.unavailTeams);setUnavailType(v.unavailType);setUnavailDescription(v.unavailDescription);setUnavailObservation(v.unavailObservation);setModalDirty(true)}}/>
 <div className="twocol"><label>Data Início<input type="date" value={unavailStart} onChange={e=>setUnavailStart(e.target.value)}/></label><label>Data Fim<input type="date" min={unavailStart||undefined} value={unavailEnd} onChange={e=>setUnavailEnd(e.target.value)}/></label></div><label>Equipe(s) — selecione uma ou várias</label><div className="team-check-grid">{[...PRIMARY.filter(ownsTeam),...(unavailEditing||[]).map(item=>item.team_code).filter(code=>!PRIMARY.includes(code))].map(code=><label className="team-check" key={code}><input type="checkbox" checked={unavailTeams.includes(code)} onChange={e=>setUnavailTeams(old=>e.target.checked?[...old,code]:old.filter(x=>x!==code))}/>{code}</label>)}</div><div className="twocol"><label>Tipo<select value={unavailType} onChange={e=>setUnavailType(e.target.value)}>{['Folga','Sobreaviso','Férias','Afastamento','Indisponível'].map(x=><option key={x}>{x}</option>)}</select></label><label>Descrição<select value={unavailDescription} onChange={e=>setUnavailDescription(e.target.value)}>{['Turno Inteiro','Meio Turno'].map(x=><option key={x}>{x}</option>)}</select></label></div><label>Observação<textarea rows={3} value={unavailObservation} onChange={e=>setUnavailObservation(e.target.value)} placeholder="Ex.: EQUIPE COM FALTA DE COLABORADOR"/></label><div className="confirmrow"><span>{unavailTeams.length} equipe(s) selecionada(s)</span><button onClick={()=>requestModalClose(()=>setUnavailOpen(false))}>Cancelar</button><button className="primary" disabled={busy||!unavailStart||!unavailEnd||!unavailTeams.length} onClick={saveUnavailability}>{busy?'Salvando...':unavailEditing?'Salvar alterações':'Salvar indisponibilidade'}</button></div></div></div>}

 {bulkOpen&&<div className="overlay" onClick={closeBulkLaunch}><div className="modal bulk-launch-modal" role="dialog" aria-modal="true" aria-labelledby="bulk-launch-title" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();closeBulkLaunch();}}}><div className="modalhead"><h2 id="bulk-launch-title">Lançamento em massa</h2><button type="button" disabled={busy} aria-label="Fechar lançamento em massa" onClick={closeBulkLaunch}><X/></button></div><div className="bulk-launch-body">{bulkRestoredAt>0&&<p className="draft-note" role="status">Rascunho de {draftTime(bulkRestoredAt)} recuperado. <button type="button" disabled={busy} onClick={()=>{if(window.confirm('Descartar o rascunho e começar do zero?'))openBulkLaunch(null)}}>Começar do zero</button></p>}<div className="twocol"><label>Equipe<select value={bulkTeam} onChange={e=>{setBulkTeam(e.target.value);setBulkSupportTeams(previous=>previous.filter(code=>code!==e.target.value))}}>{teams.filter(t=>(t.category==='primaria'||t.category==='retorno'||t.category==='especial')&&ownsTeam(t.code)).map(t=><option key={t.code} value={t.code}>{t.code}</option>)}</select></label><label>Data de programação<input type="date" value={bulkDate} onChange={e=>setBulkDate(e.target.value)}/></label><ShutdownSelect label="Tipo de intervenção padrão" value={bulkIntervention} onChange={setBulkIntervention}/></div>{(bulkIntervention==='with_shutdown'||bulkItems.some(item=>item.shutdownModeOverride==='with_shutdown'))&&<ShutdownTeams teams={teams.map(item=>item.code)} primary={bulkTeam} value={bulkSupportTeams} onChange={setBulkSupportTeams}/>}<label>Ordens de Serviço — cole uma por linha ou uma coluna do Excel<textarea autoFocus rows={bulkItems.length?3:5} value={bulkText} onChange={e=>setBulkText(e.target.value)} placeholder={'6001501396\n6001501377\n6001483964'} /></label><div className="confirmrow"><span>{bulkItems.length===0?'Cole as ordens para consultar os dados.':`${bulkItems.length} ${bulkItems.length===1?'ordem consultada':'ordens consultadas'}${bulkDuplicates?` · ${bulkDuplicates} ${bulkDuplicates===1?'duplicada removida':'duplicadas removidas'}`:''}`}</span><button className="primary" disabled={busy||!bulkText.trim()} onClick={()=>void previewBulk()}>{busy?'Consultando...':'Consultar Base de dados'}</button></div>{bulkItems.length>0&&<>{bulkItems.filter(item=>item.open_past?.can_return).length>1&&<OpenPastAll total={bulkItems.filter(item=>item.open_past?.can_return).length} busy={busy} onApply={(previousStatus,previousReason)=>setBulkItems(items=>items.map(item=>item.open_past?.can_return?{...item,previousStatus,previousReason}:item))}/>}<div className="tablewrap bulk-launch-preview" tabIndex={0} aria-label="Prévia das ordens consultadas"><table><thead><tr><th>Seq.</th><th>Ordem de Serviço</th><th>Descrição</th><th>GPS</th><th>Valor de referência</th><th>SI</th><th>Tipo de intervenção</th><th>Resultado</th><th>Organizar</th></tr></thead><tbody>{bulkItems.map((it,i)=><tr key={it.execution_order}><td>{i+1}</td><td><b>{it.execution_order}</b></td><td>{it.data?.descricao||'—'}</td><td><GpsCell order={it.execution_order} data={it.data}/></td><td><ServicePriceCell price={it.service_price}/></td><td><input aria-label={`SI da ordem ${it.execution_order}`} value={it.authorization||''} disabled={!bulkReady(it)||busy} onChange={e=>setBulkItems(items=>items.map(item=>item.execution_order===it.execution_order?{...item,authorization:e.target.value}:item))}/></td><td><select aria-label={`Tipo de intervenção da ordem ${it.execution_order}`} value={it.shutdownModeOverride??'inherit'} disabled={!bulkReady(it)||busy} onChange={event=>{
 const value=event.target.value;
 setBulkItems(items=>items.map(item=>item.execution_order===it.execution_order
  ? {...item,shutdownModeOverride:value==='inherit'?undefined:value as ShutdownMode}
  : item));
 }}><option value="inherit">Usar padrão ({shutdownLabels[bulkIntervention]})</option><ShutdownOptions/></select></td><td>{it.open_past?<OpenPastCell item={it} busy={busy} onChange={change=>setBulkItems(items=>items.map(item=>item.execution_order===it.execution_order?{...item,...change}:item))}/>:it.issue==='Encontrada e disponível'?<span style={{color:'var(--positive-text)'}}>Encontrada e disponível</span>:<span style={{color:it.issue==='Já finalizada'?'var(--negative-text)':'var(--warning-text)'}}>{it.issue||'—'}</span>}</td><td><button disabled={i===0} onClick={()=>moveBulk(i,-1)}>↑</button> <button disabled={i===bulkItems.length-1} onClick={()=>moveBulk(i,1)}>↓</button></td></tr>)}</tbody></table></div><small>A ordem da colagem é preservada. Use as setas para ajustar a sequência antes de gravar. Entram as ordens disponíveis e as que ficaram abertas em data antiga, depois de informado o motivo.</small></>}</div>{bulkItems.length>0&&<div className="confirmrow bulk-launch-footer"><span>{bulkPreviewText!==bulkText?'Consulte novamente para atualizar a prévia.':null}{bulkPreviewText===bulkText&&<>{bulkItems.filter(bulkReady).length} ordem(ns) apta(s) para lançamento</>}</span><button className="primary" disabled={busy||bulkPreviewText!==bulkText||!bulkDate||!bulkTeam||!bulkItems.some(bulkReady)} onClick={saveBulk}>{busy?'Gravando...':'Confirmar lançamento'}</button></div>}</div></div>}
 {currentUser.role==='admin'&&programSheetSyncOpen&&<ProgramSheetSync onClose={()=>setProgramSheetSyncOpen(false)}
  onSynced={async message=>{setProgramSheetSyncOpen(false);setNotice(message);await refresh();}}/>}
 {bulkAuditOpen&&<BulkAuditDialog onClose={()=>setBulkAuditOpen(false)}/>}
 {siprogReview&&<div className="overlay" onClick={()=>{if(!exportingSiprog)setSiprogReview(null)}}>
  <section className="modal siprog-review-modal" role="dialog" aria-modal="true" aria-labelledby="siprog-review-title"
   onClick={event=>event.stopPropagation()} onKeyDown={event=>{if(event.key==='Escape'&&!exportingSiprog)setSiprogReview(null)}}>
   <div className="modalhead"><div><h2 id="siprog-review-title">Conferir exportação do SIPROG</h2>
    <small>{siprogReview.rows.length} serviço(s) no arquivo · {siprogReview.rows.filter(row=>row.issues.length).length} com aviso(s)</small></div>
    <button type="button" aria-label="Fechar conferência" autoFocus disabled={exportingSiprog} onClick={()=>setSiprogReview(null)}><X/></button>
   </div>
   {siprogReviewError&&<div className="warning" role="alert">{siprogReviewError}</div>}
   <div className="tablewrap"><table>
    <thead><tr><th scope="col">Ordem</th><th scope="col">Data</th><th scope="col">Equipe</th><th scope="col">Conferência</th></tr></thead>
    <tbody>{siprogReview.rows.map(row=><tr key={row.id}>
     <td><button className="order-detail-link" type="button" disabled={exportingSiprog} onClick={()=>{
      setSiprogReview(null);setCadastroView('todos');setTeamFilter([]);setDateFilter([]);setStatusFilter([]);setOriginFilter([]);setSearch(row.order);setSection('Cadastro de serviços');
     }}>{row.order}</button></td>
     <td>{br(row.date)}</td><td>{row.team||'Sem equipe'}</td>
     <td>{row.issues.length?<ul>{row.issues.map((issue,index)=><li key={index}>{issue}</li>)}</ul>:'—'}</td>
    </tr>)}</tbody>
   </table></div>
   <div className="confirmrow">
    <button type="button" disabled={exportingSiprog} onClick={()=>setSiprogReview(null)}>Cancelar</button>
    <button className="primary" type="button" disabled={exportingSiprog} onClick={exportElisandro}><Download size={15}/>{exportingSiprog?'Exportando…':siprogReview.rows.some(row=>row.issues.length)?'Exportar mesmo assim':'Exportar Excel'}</button>
   </div>
  </section>
 </div>}
 {quickEdit&&<div className="overlay" onClick={closeQuickEdit}>
  <form className="modal service-editor" aria-labelledby="quick-edit-title" role="dialog" aria-modal="true"
   onClick={event=>event.stopPropagation()} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();closeQuickEdit();}}}
   onSubmit={event=>{event.preventDefault();void saveQuickEdit();}}>
   <div className="modalhead"><div><h2 id="quick-edit-title">{quickEdit.length===1?`Editar ordem ${quickEdit[0].execution_order}`:`Editar ${quickEdit.length} serviços`}</h2>
    {quickEdit.length>1&&<small>Preencha só o que quer mudar. Campo vazio mantém o valor de cada serviço.</small>}</div>
    <button type="button" aria-label="Fechar edição" disabled={busy} onClick={closeQuickEdit}><X/></button>
   </div>
   <div className="twocol">
    <label>Data de programação<input type="date" value={quickDraft.scheduled_date} autoFocus disabled={busy} onChange={event=>setQuickDraft({...quickDraft,scheduled_date:event.target.value})}/></label>
    <label>Equipe<select value={quickDraft.team_code} disabled={busy} onChange={event=>setQuickDraft({...quickDraft,team_code:event.target.value})}>
     <option value="">{quickEdit.length===1?'Selecione':'Manter a equipe atual'}</option>
     {Array.from(new Set([...(quickBase.team_code?[quickBase.team_code]:[]),...teams.filter(item=>!currentUser.profile||currentUser.team_codes?.includes(item.code)).map(item=>item.code)])).map(code=><option key={code}>{code}</option>)}
    </select></label>
   </div>
   <label>SI<input value={quickDraft.authorization} maxLength={500} disabled={busy} placeholder={quickEdit.length===1?'Números, letras ou texto':'Manter a SI atual'} onChange={event=>setQuickDraft({...quickDraft,authorization:event.target.value})}/></label>
   <label>Tipo de intervenção<select value={quickMode} disabled={busy} onChange={event=>setQuickMode(event.target.value as ShutdownMode|'keep')}>
    {quickEdit.length>1&&<option value="keep">Manter o tipo atual</option>}<ShutdownOptions/>
   </select></label>
   {quickMode==='with_shutdown'&&<ShutdownTeams teams={teams.map(item=>item.code)} primary={quickDraft.team_code} value={quickSupport.filter(code=>code!==quickDraft.team_code)} onChange={setQuickSupport}/>}
   {quickMissing&&<small>Para deixar o serviço sem data e sem equipe, use Remover programação.</small>}
   {quickError&&<div className="warning" role="alert">{quickError}</div>}
   <div className="confirmrow">
    <button type="button" disabled={busy} onClick={closeQuickEdit}>Cancelar</button>
    <button type="submit" className="primary" disabled={busy||!quickDirty||quickMissing}><Save size={16}/>{busy?'Salvando…':'Salvar'}</button>
   </div>
  </form>
 </div>}
 {showAdd&&<div className="overlay" onChangeCapture={()=>setModalDirty(true)} onClick={()=>requestModalClose(()=>setShowAdd(false))}><div className="modal service-editor" style={{width:'min(760px,100%)',maxHeight:'92vh',overflow:'auto'}} onClick={e=>e.stopPropagation()}><div className="modalhead"><div><h2>{editing?'Editar / reprogramar serviço':'Novo serviço'}</h2>{editing&&<button type="button" className="order-history-button" onClick={()=>setTimelineOrder(editing.execution_order)}><Clock3 size={14}/> Histórico completo</button>}</div><button type="button" aria-label="Fechar edição" onClick={()=>requestModalClose(()=>setShowAdd(false))}><X/></button></div>
 {editing&&<EditorStatus id={editing.id} revision={editing.revision}/>}
 <FormDraft key={formKey} {...draftProps} fields={{os,team,date,auth,status,reason,obs,intervention,supportTeams}} restore={v=>{if(!editing){setOs(v.os);setLookup(null);setLookupMsg('Consulte a ordem para conferir os dados do rascunho.')}setTeam(v.team);setDate(v.date);setAuth(v.auth);setStatus(v.status);setReason(v.reason);setObs(v.obs);setIntervention(v.intervention);setSupportTeams(v.supportTeams);setModalDirty(true)}}/>
 <fieldset><legend>Ordem</legend><div className="service-order-fields"><label>Ordem de Serviço<input value={os} onChange={e=>{setOs(e.target.value);setLookup(null);setLookupMsg('')}} onBlur={()=>{if(!editing&&os.trim())lookupOS()}} placeholder="Digite a Ordem de Execução" disabled={!!editing}/></label>{!editing&&<button onClick={lookupOS}>Consultar Base de dados</button>}</div>{lookupMsg&&<small style={{color:lookup?.found?'var(--positive-text)':'var(--warning-text)'}}>{lookupMsg}</small>}{!editing&&lookup?.open_past&&<div className="warning open-past-hint">Ficou aberta em {br(lookup.open_past.scheduled_date)}, na {lookup.open_past.team_code}, sem retorno. {lookup.open_past.can_return?<button type="button" onClick={()=>{const order=os.trim();setModalDirty(false);setShowAdd(false);scheduleFromMap([order])}}>Informar o que houve e reprogramar</button>:'Peça ao supervisor para lançar o retorno.'}</div>}{lookup?.data&&<div className="warning">AL: {lookup.data.al??'—'} · Nº Comp: {lookup.data.comp??'—'} · GEO ANTIGO: {lookup.data.geo_antigo??'—'} · GEO NOVO: {lookup.data.geo_novo??'—'} · Descrição da ação p/ def: {lookup.data.descricao??'—'} · Texto adicional defeito: {lookup.data.texto_adicional_defeito??'—'} · QTD Defeito: {lookup.data.qtd_defeito??'—'}</div>}</fieldset><fieldset><legend>Programação</legend><div className="twocol"><label>Equipe<select value={team} onChange={e=>setTeam(e.target.value)}>{teams.filter(t=>ownsTeam(t.code)||t.code===team).map(t=><option key={t.code} value={t.code}>{t.code}</option>)}</select></label><label>Data Programação<input type="date" value={date} onChange={e=>setDate(e.target.value)}/></label></div></fieldset><fieldset><legend>Intervenção e SI</legend><div className="twocol"><label>SI (texto livre)<input value={auth} onChange={e=>setAuth(e.target.value)} placeholder="Números, letras ou texto"/></label><ShutdownSelect value={intervention} onChange={setIntervention}/></div>{intervention==='with_shutdown'&&<ShutdownTeams teams={teams.map(item=>item.code)} primary={team} value={supportTeams.filter(code=>code!==team)} onChange={setSupportTeams}/>}</fieldset><small>{date?'A ordem ficará programada e aguardará o retorno da equipe.':'Defina a data para programar a ordem.'} {editing?'Consulte os retornos anteriores no histórico.':''}</small>{editing?.return_history && editing.return_history.length>0 &&<div className="history-panel"><b>Histórico completo de eventos da ordem</b>{editing.return_history.map((h,i)=><div className={`history-entry ${h.event_type==='base_exclusion'?'history-entry-admin-event':''}`} key={h.id||i}><b>{h.event_type==='base_exclusion'?'Exclusão da Base de Dados':h.event_type==='geo_update'?'GEO NOVO atualizado':`Retorno: ${h.status}`}</b>{h.team_code&&h.scheduled_date&&<small>Agendado: {h.team_code} · {br(h.scheduled_date)}</small>}<small>Registrado por: {h.changed_by||'Responsável não informado'} · {h.changed_at?new Date(h.changed_at).toLocaleString('pt-BR'):'—'}</small>{h.reason&&<small>Motivo: {h.reason}</small>}{h.observation&&<small>{h.observation}</small>}</div>)}</div>}{editing&&programConflict&&<div className="warning" role="alert">A programação mudou desde que você abriu o cadastro. Copie as alterações que quiser guardar. <button type="button" disabled={busy} onClick={async()=>{setBusy(true);try{const response=await fetch(`${API}/api/program-services/${editing.id}`);if(response.status===404){setNotice("Este cadastro foi excluído.");forgetForm(formKey);setModalDirty(false);setShowAdd(false);await refresh();return}if(!response.ok)throw Error();openEdit(await response.json())}catch{setNotice("Não foi possível recarregar o cadastro. Tente novamente.")}finally{setBusy(false)}}}>Recarregar cadastro</button></div>}<div className="confirmrow">{editing&&canPlan&&editing.scheduled_date&&!editing.status&&<button type="button" className="return-btn danger remove-programming" disabled={busy||programConflict} onClick={async()=>{if(await removeProgramming([editing]))setShowAdd(false)}}><Trash2 size={16}/> Remover programação</button>}<button onClick={()=>requestModalClose(()=>setShowAdd(false))}>Cancelar</button><button className="primary" disabled={busy||(!!editing&&programConflict)||(!editing&&(!lookup?.found||!lookup?.eligible))} onClick={saveProgram}><Save size={16}/>{busy?'Salvando...':'Salvar cadastro'}</button></div></div></div>}
 {returnBulkOpen&&<div className="overlay" onClick={closeBulkReturn}><div className="modal return-bulk-modal" role="dialog" aria-modal="true" aria-labelledby="return-bulk-title" onClick={e=>e.stopPropagation()} onKeyDown={e=>{if(e.key==='Escape'){e.preventDefault();closeBulkReturn();}}}><div className="modalhead"><div><h2 id="return-bulk-title">Retorno de campo em massa</h2><small>Copie as células do Excel, clique na célula inicial da grade e pressione Ctrl+V.</small></div><button type="button" autoFocus disabled={returnBulkBusy} aria-label="Fechar retorno em massa" onClick={closeBulkReturn}><X/></button></div><datalist id="return-reasons-bulk">{RETURN_REASONS.map(reason=><option key={reason} value={reason}/>)}</datalist><datalist id="return-bulk-statuses">{RETURN_BULK_STATUSES.map(status=><option key={status} value={status}/>)}</datalist>{returnBulkGridFeedback&&<p className="return-bulk-feedback" role="alert">{returnBulkGridFeedback}</p>}<div className="return-bulk-grid-wrap" onPaste={handleReturnBulkGridPaste}><table className="return-bulk-grid"><thead><tr><th>Ordem de Serviço</th><th>M · Status</th><th>N · Motivo</th><th>O · Observação</th></tr></thead><tbody>{returnBulkTargets.map((target,i)=>{const row=returnBulkParsed[i]||{status:'',reason:'',observation:''};const fields=['status','reason','observation'] as const;return <tr key={target.id}><td>{target.execution_order}</td>{fields.map((field,col)=><td key={field}><input className="return-bulk-cell" type="text" dir="ltr" lang="pt-BR" spellCheck={false} autoComplete="off" data-grid-row={i} data-grid-col={col} list={col===0?'return-bulk-statuses':col===1?'return-reasons-bulk':undefined} aria-invalid={col===0&&!!row.status.trim()&&!normalizeReturnBulkStatus(row.status)||undefined} aria-describedby={col===0?'return-bulk-status-help':undefined} aria-label={`${field} da ordem ${target.execution_order}`} placeholder={col===0?'Status':col===1?'Motivo':'Observação'} value={row[field]} onChange={e=>updateReturnBulkCell(i,col,e.target.value)} onKeyDown={e=>handleReturnBulkCellKeyDown(e,i,col)}/></td>)}</tr>})}</tbody></table></div><p id="return-bulk-status-help" role="status">Status aceitos: Executado, Não executado ou Reprogramar.{returnBulkInvalidRows.length>0&&` Faltam status válidos em ${returnBulkInvalidRows.length} ordem(ns), começando pela ${returnBulkInvalidRows[0].execution_order}.`}</p><div className="confirmrow"><button type="button" disabled={returnBulkBusy} onClick={closeBulkReturn}>Cancelar</button><button className="primary" disabled={returnBulkBusy||!returnBulkTargets.length||returnBulkParsed.length!==returnBulkTargets.length||returnBulkInvalidRows.length>0} onClick={saveReturnBulk}>{returnBulkBusy?'Salvando...':'Confirmar retornos'}</button></div></div></div>}
 {returning&&<div className="overlay" onChangeCapture={()=>setModalDirty(true)} onClick={()=>requestModalClose(()=>setReturning(null))}><div className="modal return-modal" onClick={e=>e.stopPropagation()}><datalist id="return-reasons">{RETURN_REASONS.map(reason=><option key={reason} value={reason}/>)}</datalist><div className="modalhead"><div><h2>Retorno de campo</h2><small>Ordem de Serviço: {returning.execution_order}</small></div><button onClick={()=>requestModalClose(()=>setReturning(null))}><X/></button></div>
 <EditorStatus id={returning.id} revision={returning.revision}/>
 <FormDraft key={formKey} {...draftProps} fields={{returnStatus,returnReason,returnObs}} restore={v=>{setReturnStatus(v.returnStatus);setReturnReason(v.returnReason);setReturnObs(v.returnObs);setModalDirty(true)}}/>
 {mobile?<QuickReturn status={returnStatus} reason={returnReason} observation={returnObs} onStatus={value=>{setModalDirty(true);setReturnStatus(value)}} onReason={value=>{setModalDirty(true);setReturnReason(value)}} onObservation={setReturnObs}/>:<><label>Status do retorno<select value={returnStatus} onChange={e=>setReturnStatus(e.target.value)}><option value="">Selecione</option><option>Executado</option><option>Não executado</option><option>Reprogramar</option></select></label><label>{returnStatus==='Não executado'?'Motivo (obrigatório)':'Motivo'}<input list="return-reasons" value={returnReason} onChange={e=>setReturnReason(e.target.value)} placeholder={returnStatus==='Não executado'?'Por que não foi executada?':'Informe o motivo, se houver'}/></label><label>Observação<textarea rows={3} value={returnObs} onChange={e=>setReturnObs(e.target.value)} placeholder="Observações do retorno"/></label></>}<div className="warning">Este retorno será vinculado somente ao agendamento selecionado. Ao corrigir, atualizamos esse retorno; os retornos de outros agendamentos permanecem no histórico.</div><div className="confirmrow"><button onClick={()=>setReturning(null)}>Cancelar</button><button className="primary" disabled={busy||!returnStatus||(returnStatus==='Não executado'&&!returnReason.trim())} onClick={saveReturnForProgram}>{busy?'Salvando...':'Salvar retorno'}</button></div></div></div>}
 {currentUser.role==='admin'&&<ChatNotifier key={currentUser.id} chatOpen={section==='Chat dos admins'} quiet={section==='Apresentação'} sound={chatSound==='on'} onOpen={()=>setSection('Chat dos admins')} onCount={setChatUnread} onLatest={setChatLatest}/>}
 {timelineOrder&&<OrderTimeline key={timelineOrder} order={timelineOrder} onClose={()=>setTimelineOrder('')}/>}
 {lookOpen&&<LookPanel state={appearance} onClose={()=>setLookOpen(false)}/>}
 </div></AccountPreferenceContext.Provider>
}
