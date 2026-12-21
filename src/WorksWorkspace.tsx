import {useEffect,useMemo,useState,type ReactNode} from 'react';
import {Building2,ClipboardList,CalendarDays,Users,Package,RefreshCw,ArrowLeft,Search,FileText,ChevronLeft,ChevronRight,ChevronDown,PanelLeftClose,PanelLeftOpen,Plus,X,Save,Settings,Layers,CheckCircle2,Clock,AlertTriangle,LayoutDashboard} from 'lucide-react';
import {FeedbackButton} from './Feedback';
import {AccountMenu} from './WorkspaceTools';
import {DAYS,monday,iso,br,isoWeekInfo,todayISO} from './calendarDates';
import './works.css';

const groups=[
 {id:'planning',title:'Programação',icon:CalendarDays,items:[
  {id:'calendar',title:'Calendário',source:'Calendário_V2',icon:CalendarDays},
  {id:'program',title:'Cadastro de programações',source:'Programação_V2',icon:ClipboardList},
  {id:'schedule',title:'Programação Obras',source:'Programação Obras',icon:CalendarDays},
  {id:'executed',title:'Programação executada',source:'Programação Executada Obras',icon:CheckCircle2}]},
 {id:'works',title:'Obras',icon:Building2,items:[
  {id:'works',title:'Base de Obras',source:'Obras',icon:Building2},
  {id:'study',title:'Estudo Obras',source:'Estudo Obras',icon:FileText},
  {id:'warehouse',title:'Envio Almox',source:'Envio Almox',icon:Package}]},
 {id:'management',title:'Gestão',icon:Settings,items:[{id:'teams',title:'Equipes',source:'Equipes',icon:Users}]}
];
const tabs=groups.flatMap(group=>group.items);
const programFields=['Data','Equipe','PEP / Nota','Descrição da obra','Serviço','Intervenção','Nº SI','Postes LM','Postes LV','Trafo / equipamento','Cabo (m)','Bases','Execução','Obra concluída','Motivo da não execução','Observações gerais'];
type Row={line:number|null;cells:string[];id?:string;revision?:number;origin?:string};
type Result={title:string;headers:string[];rows:Row[];total:number;page:number;limit:number;updated_at:string};
type CalendarEntry={team:string;date:string;title:string;description:string;status:string;intervention:string;record:Row|null};
type CalendarData={teams:string[];entries:CalendarEntry[];holidays?:Record<string,string>;updated_at:string};
type Props={name:string;isAdmin:boolean;themeControl:ReactNode;onBack:()=>void;onLogout:()=>void;accountSettings?:ReactNode};
const isCalendar=(tab:string)=>['calendar','schedule','executed','overview'].includes(tab);
const stamp=(value:string)=>new Date(value).toLocaleString('pt-BR');
function dayOffset(day:Date,offset:number){const next=new Date(day);next.setDate(next.getDate()+offset);return next}
function dateInput(value:string){const match=value.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);return match?match[3]+'-'+match[2]+'-'+match[1]:value}
function normalize(value:string){return value.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toUpperCase()}
function statusTone(entry:CalendarEntry){
 const status=normalize(entry.status), description=normalize(entry.description);
 if(/FOLGA|FERIADO|INDISPONIBILIDADE/.test(description)&&!entry.record)return 'unavailable';
 if(/NAO EXECUT|CANCELAD/.test(status))return 'negative';
 if(/PARCIAL/.test(status))return 'warning';
 if(/EXECUTAD|CONCLUID/.test(status)&&!status.includes('NAO'))return 'positive';
 if(entry.date<todayISO()&&(!status||status==='SEM RETORNO'||status==='PROGRAMADO'))return 'warning';
 return 'info';
}
function isShutdown(entry:CalendarEntry){return /DESLIG/.test(normalize(entry.intervention))&&!/SEM DESLIG/.test(normalize(entry.intervention))}
function statusLabel(entry:CalendarEntry){return entry.status||((statusTone(entry)==='unavailable')?'Indisponibilidade':entry.date<todayISO()?'Sem retorno':'Programado')}
function newRecord(team='',date=todayISO()):Row{const cells=Array(16).fill('');cells[0]=date;cells[1]=team;return {line:null,cells}}

export default function WorksWorkspace({name,isAdmin,themeControl,onBack,onLogout,accountSettings}:Props){
 const [tab,setTab]=useState('calendar');
 const [group,setGroup]=useState<string|null>('planning');
 const [collapsed,setCollapsed]=useState(false);
 const [density,setDensity]=useState<'comfortable'|'compact'>('comfortable');
 const [search,setSearch]=useState('');
 const [filter,setFilter]=useState('');
 const [column,setColumn]=useState('');
 const [columnValue,setColumnValue]=useState('');
 const [appliedColumn,setAppliedColumn]=useState({column:'',value:''});
 const [limit,setLimit]=useState(25);
 const [page,setPage]=useState(1);
 const [revision,setRevision]=useState(0);
 const [week,setWeek]=useState(()=>monday(new Date()));
 const [display,setDisplay]=useState<'summary'|'detail'>('detail');
 const [teamFilter,setTeamFilter]=useState('');
 const [data,setData]=useState<Result|null>(null);
 const [calendar,setCalendar]=useState<CalendarData|null>(null);
 const [teams,setTeams]=useState<string[]>([]);
 const [canWrite,setCanWrite]=useState(false);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 const [notice,setNotice]=useState('');
 const [selection,setSelection]=useState<{team:string;date:string;items:CalendarEntry[]}|null>(null);
 const [details,setDetails]=useState<Row|null>(null);
 const [editor,setEditor]=useState<Row|null>(null);
 const [draft,setDraft]=useState<string[]>([]);
 const [saving,setSaving]=useState(false);
 const [editorError,setEditorError]=useState('');
 const dates=useMemo(()=>Array.from({length:7},(_,index)=>iso(dayOffset(week,index))),[week]);
 const title=tab==='overview'?'Visão Geral':tab==='account'?'Minha conta':tabs.find(item=>item.id===tab)?.title||'Obras';
 const source=tabs.find(item=>item.id===tab)?.source;
 const pages=Math.max(1,Math.ceil((data?.total||0)/limit));
 const calendarMode=tab==='schedule'||tab==='executed'?tab:'program';
 const calendarView=isCalendar(tab);

 useEffect(()=>{
  const request=new AbortController();
  fetch('/api/works/teams',{signal:request.signal}).then(async response=>{
   if(response.status===401){onLogout();return}
   if(!response.ok)throw Error('Não foi possível carregar as equipes.');
   const result=await response.json();
   if(!request.signal.aborted){setTeams(result.teams||[]);setCanWrite(!!result.can_write)}
  }).catch(()=>{if(!request.signal.aborted)setNotice('Equipes indisponíveis no momento. Atualize a página.')});
  return ()=>request.abort();
 },[revision]);
 useEffect(()=>{
  if(tab==='account')return;
  const request=new AbortController();
  setLoading(true);setError('');setData(null);setCalendar(null);
  const query=calendarView?new URLSearchParams({mode:calendarMode,start:dates[0],end:dates[6]}):new URLSearchParams({tab,search:filter,page:String(page),limit:String(limit)});
  if(!calendarView&&appliedColumn.column!==''&&appliedColumn.value){query.set('column',appliedColumn.column);query.set('value',appliedColumn.value)}
  fetch((calendarView?'/api/works/calendar?':'/api/works?')+query,{signal:request.signal}).then(async response=>{
   const result=await response.json();
   if(response.status===401){onLogout();return}
   if(!response.ok)throw Error(result.error||'Falha ao consultar Obras.');
   if(!request.signal.aborted){if(calendarView)setCalendar(result);else setData(result)}
  }).catch(reason=>{if(!request.signal.aborted)setError(String(reason.message||reason))}).finally(()=>{
   if(!request.signal.aborted)setLoading(false);
  });
  return ()=>request.abort();
 },[tab,filter,page,limit,revision,dates,appliedColumn]);
 function navigate(next:string){
  setTab(next);setPage(1);setSearch('');setFilter('');setColumn('');setColumnValue('');setAppliedColumn({column:'',value:''});setTeamFilter('');setSelection(null);setDetails(null);
 }
 function openEditor(record:Row){
  setSelection(null);setDetails(null);setEditor(record);setDraft(programFields.map((_,index)=>record.cells[index]||''));setEditorError('');
 }
 function closeEditor(){
  if(saving)return;
  if(editor&&draft.some((value,index)=>value!==(editor.cells[index]||''))&&!window.confirm('Descartar as alterações da programação?'))return;
  setEditor(null);setEditorError('');
 }
 async function saveProgram(event:React.FormEvent){
  event.preventDefault();if(!editor)return;
  setSaving(true);setEditorError('');
  try{
   const response=await fetch('/api/works/program',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({id:editor.id,revision:editor.revision,cells:draft})});
   const result=await response.json();
   if(!response.ok)throw Error(result.error||'Falha ao salvar.');
   setEditor(null);setNotice('Programação de Obras salva no sistema.');setRevision(previous=>previous+1);
  }catch(reason){setEditorError(reason instanceof Error?reason.message:'Falha ao salvar.')}
  finally{setSaving(false)}
 }
 const entries=calendar?.entries||[];
 const visibleEntries=entries.filter(item=>(!teamFilter||item.team===teamFilter)&&(!search.trim()||normalize([item.title,item.description,item.status,item.team,item.record?.cells.join(' ')].join(' ')).includes(normalize(search.trim()))));
 const visibleTeams=(calendar?.teams||[]).filter(team=>!teamFilter||team===teamFilter);
 const counts={programmed:entries.length,executed:entries.filter(item=>statusTone(item)==='positive').length,pending:entries.filter(item=>['warning','negative'].includes(statusTone(item))).length,shutdown:entries.filter(isShutdown).length};
 const stats=[
  {name:'Programações',value:counts.programmed,icon:ClipboardList,style:'info'},
  {name:'Executadas',value:counts.executed,icon:CheckCircle2,style:'positive'},
  {name:'Pendências de execução',value:counts.pending,icon:Clock,style:'warning'},
  {name:'Desligamentos',value:counts.shutdown,icon:AlertTriangle,style:'shutdown'},
 ];

 return <div className="shell works-shell" data-sidebar={collapsed?'collapsed':'expanded'} data-density={density}>
  <aside className="side" aria-label="Sistema de Planejamento — Obras">
   <div className="brand"><img className="brand-icon" src="/planejamento.ico" alt="" width={38} height={38}/><strong>Sistema de<br/>Planejamento</strong></div>
   <button className="sidebar-toggle" type="button" onClick={()=>setCollapsed(!collapsed)} aria-label={collapsed?'Expandir menu':'Recolher menu'} aria-expanded={!collapsed}>
    {collapsed?<PanelLeftOpen size={18}/>:<PanelLeftClose size={18}/>}<span className="nav-label">Recolher menu</span>
   </button>
   <nav className="primary-nav" aria-label="Obras">
    {isAdmin&&<button className="primary" onClick={onBack} title="Acessar Manutenção"><ArrowLeft size={17}/><span className="nav-label">Manutenção</span></button>}
    <button className={tab==='overview'?'selected':''} onClick={()=>navigate('overview')} title="Visão Geral"><LayoutDashboard size={18}/><span className="nav-label">Visão Geral</span></button>
    {groups.map(({id,title,icon:Icon,items})=><div key={id} className="nav-group">
     <button className="nav-group-toggle" type="button" onClick={()=>{setGroup(group===id?null:id);if(collapsed)setCollapsed(false)}} title={title} aria-expanded={group===id}>
      <Icon size={18}/><span className="nav-label">{title}</span><ChevronDown size={14} className="nav-group-chevron"/>
     </button>
     <div className="nav-group-items" hidden={group!==id}>
      {items.map(({id,title,icon:Icon})=><button key={id} type="button" className={tab===id?'selected':''} title={title} onClick={()=>navigate(id)}><Icon size={17}/><span className="nav-label">{title}</span></button>)}
     </div>
    </div>)}
   </nav>
   <div className="bottom"><AccountMenu name={name} role={isAdmin?'Administrador':'Obras'} onSettings={()=>navigate('account')} onLogout={onLogout}/></div>
  </aside>
  <main>
   <header className="page-header with-feedback"><div className="page-heading"><h1>{title}</h1><p className="page-subtitle">Obras · Litoral Norte</p></div>
    <div className="header-controls">{themeControl}{!calendarView&&tab!=='account'&&<label className="appearance-control">Densidade <select value={density} onChange={event=>setDensity(event.target.value as typeof density)}><option value="comfortable">Confortável</option><option value="compact">Compacta</option></select></label>}
     <button type="button" onClick={()=>setRevision(x=>x+1)} disabled={loading} className="connection-refresh" aria-label="Atualizar"><RefreshCw size={16}/></button>
     {canWrite&&['overview','calendar','program'].includes(tab)&&<button className="primary" onClick={()=>openEditor(newRecord(teams[0]))}><Plus size={16}/> Nova programação</button>}
    </div>
    <div className="page-feedback"><FeedbackButton module={'Obras - '+title}/></div>
   </header>
   {notice&&<div className="notice" role="status"><CheckCircle2 size={16}/>{notice}<button onClick={()=>setNotice('')} aria-label="Fechar aviso"><X size={15}/></button></div>}
   {tab==='account'?accountSettings:calendarView?<>
    <div className="intro"><div><h2>{tab==='overview'?'Panorama semanal':tab==='executed'?'Histórico semanal':'Programação semanal'}</h2><p>{calendar?.teams.length||0} equipes · 7 dias {source?'· '+source:''}</p></div>
     <div className="calendar-view-switch"><button type="button" aria-pressed={display==='summary'} onClick={()=>setDisplay('summary')}>Resumido</button><button type="button" aria-pressed={display==='detail'} onClick={()=>setDisplay('detail')}>Detalhado</button></div>
    </div>
    <div className="toolbar works-calendar-tools"><div className="week"><button aria-label="Semana anterior" onClick={()=>setWeek(previous=>dayOffset(previous,-7))}><ChevronLeft/></button><button onClick={()=>setWeek(monday(new Date()))}>Hoje</button><button aria-label="Próxima semana" onClick={()=>setWeek(previous=>dayOffset(previous,7))}><ChevronRight/></button><b>Semana {isoWeekInfo(week).week} / {isoWeekInfo(week).year} · {br(dates[0])} — {br(dates[6])}</b></div>
     <label className="search"><Search size={16}/><input value={search} onChange={event=>setSearch(event.target.value)} placeholder="Buscar PEP, obra ou equipe"/></label>
     <select aria-label="Filtrar equipe" value={teamFilter} onChange={event=>setTeamFilter(event.target.value)}><option value="">Todas as equipes</option>{(calendar?.teams||[]).map(team=><option key={team}>{team}</option>)}</select>
    </div>
    {calendar&&calendarMode==='program'&&<div className="works-kpis">{stats.map(({name,value,icon:Icon,style})=><article className="panel works-kpi" key={name}><span className="works-kpi-icon" data-tone={style}><Icon size={20}/></span><div><small>{name}</small><strong>{value.toLocaleString('pt-BR')}</strong></div></article>)}</div>}
    <div className="calendar-legend"><span><i className="legend-green"/> Executado / programado</span><span><i className="legend-orange"/> Sem retorno / parcial</span><span><i className="legend-red"/> Não executado / indisponibilidade</span><span><i className="legend-shutdown"/> Desligamento</span></div>
    {loading&&<p className="muted" role="status">Carregando calendário…</p>}{error&&<div className="warning" role="alert">{error}</div>}
    {calendar&&<div className="gridwrap calendar-scroll" data-calendar-display={display} tabIndex={0} role="region" aria-label="Grade semanal de Obras">
     <div className="calendar works-calendar"><div className="corner">EQUIPE</div>{dates.map((day,index)=><div className="dayhead" key={day} aria-current={day===todayISO()?'date':undefined}><b>{DAYS[index]}</b><small>{br(day)}{day===todayISO()&&<span className="calendar-today">Hoje</span>}</small>{calendar.holidays?.[day]&&<small className="works-holiday">{calendar.holidays[day]}</small>}</div>)}
      {visibleTeams.map(team=><div className="teamrow" key={team}><div className="teamname">{team}</div>{dates.map(day=>{
       const items=visibleEntries.filter(entry=>entry.team===team&&entry.date===day);
       const tones=items.map(statusTone), shutdown=items.filter(isShutdown).length;
       const cellClass=!items.length&&calendar.holidays?.[day]?' works-holiday-cell':tones.includes('unavailable')?' cell-unavailable':tones.includes('negative')?' cell-unavailable':tones.includes('warning')?' cell-overdue':items.length?' cell-scheduled':'';
       const open=()=>setSelection({date:day,team,items});
       return <div className={'cell'+cellClass+(shutdown?' cell-shutdown':'')} data-today={day===todayISO()||undefined} key={day}>
        {items.length?<><button type="button" className="calendar-cell-summary" onClick={open} aria-label={'Detalhes de '+team+' em '+br(day)}><span data-tone="info">{items.length} {items.length===1?'obra':'obras'}</span>{tones.includes('warning')&&<span data-tone="warning">Pendente</span>}{tones.includes('positive')&&<span data-tone="positive">{tones.filter(tone=>tone==='positive').length} exec.</span>}{shutdown>0&&<span data-tone="shutdown">{shutdown} deslig.</span>}</button>
         {(display==='detail'?items:items.slice(0,1)).map((entry,index)=><button type="button" className="calendar-preview calendar-day-preview" onClick={open} key={entry.record?.id||index}><b>{entry.title||'Programação'}</b><span>{entry.description||statusLabel(entry)}</span><small>{statusLabel(entry)}</small></button>)}
         {display==='summary'&&items.length>1&&<button onClick={open} className="works-more">+{items.length-1} registros · ver todos</button>}</>:canWrite&&calendarMode==='program'&&teams.includes(team)?<button type="button" className="works-empty-cell" onClick={()=>openEditor(newRecord(team,day))} aria-label={'Nova programação '+team+' '+br(day)}><Plus size={15}/></button>:null}
       </div>
      })}</div>)}
     </div>
    </div>}
    {calendar&&<div className="foot"><span>Selecione uma célula para ver as obras do dia.</span><span>Atualização {stamp(calendar.updated_at)}</span></div>}
   </>:<section className="panel works-record-panel">
    <div className="panelhead"><div><h2><Layers size={18}/> {title}</h2><p>{source} · {data?data.total.toLocaleString('pt-BR')+' registros':'Consulta à origem'}</p></div>{data&&<small>Atualizado em {stamp(data.updated_at)}</small>}</div>
    <form className="works-search" onSubmit={event=>{event.preventDefault();setPage(1);setFilter(search.trim());setAppliedColumn({column,value:columnValue.trim()})}}>
     <label className="search"><Search size={16}/><input aria-label="Pesquisar registros" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Pesquisar em todas as colunas"/></label>
     <label>Coluna<select value={column} onChange={event=>setColumn(event.target.value)}><option value="">Todas</option>{data?.headers.map((label,index)=><option key={index} value={index}>{label}</option>)}</select></label>
     <label>Filtro<input value={columnValue} onChange={event=>setColumnValue(event.target.value)} disabled={column===''} placeholder="Valor da coluna"/></label>
     <button type="submit" className="primary">Pesquisar</button><button type="button" onClick={()=>{setSearch('');setFilter('');setColumn('');setColumnValue('');setAppliedColumn({column:'',value:''});setPage(1)}}>Limpar filtros</button>
    </form>
    {loading&&<p className="muted" role="status">Carregando registros…</p>}{error&&<div className="warning" role="alert">{error}</div>}
    {data&&<>
     <div className="tablewrap works-table"><table><thead><tr>{tab==='program'&&<th>Origem</th>}{data.headers.map((label,index)=><th key={index}>{label}</th>)}<th>Ações</th></tr></thead><tbody>
      {data.rows.map((row,index)=><tr key={row.id||row.line||index}>{tab==='program'&&<td><span className="works-origin">{row.origin}</span></td>}{data.headers.map((_,index)=><td key={index}>{row.cells[index]||'—'}</td>)}<td><button onClick={()=>setDetails(row)}>Ver detalhes</button>{tab==='program'&&canWrite&&<button onClick={()=>openEditor(row)}>Editar</button>}</td></tr>)}
      {!data.rows.length&&<tr><td colSpan={data.headers.length+2}>Nenhum registro encontrado.</td></tr>}
     </tbody></table></div>
     <div className="works-pagination"><span>{data.total?((page-1)*limit+1)+'–'+Math.min(page*limit,data.total)+' de ':''}{data.total.toLocaleString('pt-BR')}</span><label>Itens por página <select value={limit} onChange={event=>{setLimit(Number(event.target.value));setPage(1)}}>{[10,25,50,100].map(size=><option key={size}>{size}</option>)}</select></label><button disabled={page<=1} onClick={()=>setPage(1)}>«</button><button disabled={page<=1} onClick={()=>setPage(x=>x-1)}>Anterior</button><b>Página {page} de {pages}</b><button disabled={page>=pages} onClick={()=>setPage(x=>x+1)}>Próxima</button><button disabled={page>=pages} onClick={()=>setPage(pages)}>»</button></div>
    </>}
   </section>}
   <footer>© Sistema de Planejamento · Desenvolvido por Gilmar Armichi e Bruno Aloy</footer>
  </main>
  {selection&&<div className="overlay" onClick={()=>setSelection(null)}><section className="modal works-dialog" role="dialog" aria-modal="true" aria-label="Programação do dia" onClick={event=>event.stopPropagation()}>
   <div className="modalhead"><div><h2>{selection.team}</h2><p>{br(selection.date)} · {selection.items.length} registros</p></div><button onClick={()=>setSelection(null)} aria-label="Fechar"><X size={18}/></button></div>
   <div className="works-dialog-body">{selection.items.map((entry,index)=><article className="works-day-card" key={entry.record?.id||index}><div><b>{entry.title}</b><span className="works-status" data-tone={statusTone(entry)}>{statusLabel(entry)}</span>{isShutdown(entry)&&<span className="works-status" data-tone="shutdown">Desligamento</span>}</div><p>{entry.description}</p>{entry.record&&<dl className="works-detail-list">{programFields.map((field,index)=>entry.record?.cells[index]?<div key={field}><dt>{field}</dt><dd>{entry.record.cells[index]}</dd></div>:null)}</dl>}{entry.record?.origin&&<small className="works-origin">{entry.record.origin}</small>}{entry.record&&canWrite&&<button onClick={()=>openEditor(entry.record!)}>Editar programação</button>}</article>)}</div>
   {canWrite&&calendarMode==='program'&&teams.includes(selection.team)&&<div className="confirmrow"><button className="primary" onClick={()=>openEditor(newRecord(selection.team,selection.date))}><Plus size={16}/> Nova programação</button></div>}
  </section></div>}
  {details&&<div className="overlay" onClick={()=>setDetails(null)}><section className="modal works-dialog" role="dialog" aria-modal="true" aria-label="Detalhes do registro" onClick={event=>event.stopPropagation()}><div className="modalhead"><div><h2>{title}</h2><p>{details.origin||'Linha '+details.line}</p></div><button onClick={()=>setDetails(null)} aria-label="Fechar"><X size={18}/></button></div><div className="works-dialog-body"><dl className="works-detail-list">{data?.headers.map((field,index)=><div key={index}><dt>{field}</dt><dd>{details.cells[index]||'—'}</dd></div>)}</dl></div>{tab==='program'&&canWrite&&<div className="confirmrow"><button className="primary" onClick={()=>openEditor(details)}>Editar programação</button></div>}</section></div>}
  {editor&&<div className="overlay" onClick={closeEditor}><form className="modal works-dialog works-editor" role="dialog" aria-modal="true" aria-label="Editar programação" onSubmit={saveProgram} onClick={event=>event.stopPropagation()} onKeyDown={event=>{if(event.key==='Escape'){event.preventDefault();closeEditor()}}}><div className="modalhead"><div><h2>{editor.id?'Editar programação':'Nova programação'}</h2><p>Os dados serão registrados no sistema de Obras.</p></div><button type="button" onClick={closeEditor} disabled={saving} aria-label="Fechar"><X size={18}/></button></div>
   <div className="works-dialog-body works-form">{programFields.map((field,index)=>{
    const value=draft[index]||'', onChange=(next:string)=>setDraft(previous=>previous.map((item,pos)=>pos===index?next:item));
    return <label key={field} className={index===4||index===15?'works-full-field':''}>{field}
     {index===1?<select required value={value} onChange={event=>onChange(event.target.value)}><option value="">Selecione a equipe</option>{[...new Set([...teams,...(value?[value]:[])])].map(team=><option key={team}>{team}</option>)}</select>:
      index===4||index===15?<textarea rows={3} value={value} onChange={event=>onChange(event.target.value)}/>:
      index===12?<select value={value} onChange={event=>onChange(event.target.value)}><option value="">Sem retorno</option>{[...new Set(['Executado','Parcial','Não executado','Reprogramar',...(value?[value]:[])])].map(status=><option key={status}>{status}</option>)}</select>:
      <input type={index===0?'date':'text'} required={index===0||index===2} inputMode={index>=7&&index<=11?'decimal':undefined} value={index===0?dateInput(value):value} onChange={event=>onChange(event.target.value)}/>}
    </label>
   })}</div>{editorError&&<div className="warning" role="alert">{editorError}</div>}<div className="confirmrow"><button type="button" onClick={closeEditor} disabled={saving}>Cancelar</button><button className="primary" type="submit" disabled={saving}><Save size={16}/>{saving?'Salvando…':'Salvar programação'}</button></div></form></div>}
 </div>;
}
