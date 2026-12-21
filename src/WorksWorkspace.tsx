import {useEffect,useState,type ReactNode} from 'react';
import {Building2,ClipboardList,CalendarDays,Users,Package,RefreshCw,LogOut,ArrowLeft,Search,FileText} from 'lucide-react';
import {FeedbackButton} from './Feedback';
import './works.css';

const tabs=[
 {id:'works',title:'Obras',icon:Building2},
 {id:'study',title:'Estudo Obras',icon:FileText},
 {id:'schedule',title:'Programação Obras',icon:ClipboardList},
 {id:'executed',title:'Programação Executada Obras',icon:ClipboardList},
 {id:'calendar',title:'Calendário_V2',icon:CalendarDays},
 {id:'program',title:'Programação_V2',icon:CalendarDays},
 {id:'warehouse',title:'Envio Almox',icon:Package},
 {id:'teams',title:'Equipes',icon:Users},
];
type Result={title:string;headers:string[];rows:{line:number;cells:string[]}[];total:number;page:number;limit:number;updated_at:string};
type Props={name:string;isAdmin:boolean;themeControl:ReactNode;onBack:()=>void;onLogout:()=>void};

export default function WorksWorkspace({name,isAdmin,themeControl,onBack,onLogout}:Props){
 const [tab,setTab]=useState('program');
 const [search,setSearch]=useState('');
 const [filter,setFilter]=useState('');
 const [limit,setLimit]=useState(25);
 const [page,setPage]=useState(1);
 const [revision,setRevision]=useState(0);
 const [data,setData]=useState<Result|null>(null);
 const [loading,setLoading]=useState(false);
 const [error,setError]=useState('');
 useEffect(()=>{
  const request=new AbortController();
  setLoading(true);setError('');setData(null);
  const query=new URLSearchParams({tab,search:filter,page:String(page),limit:String(limit)});
  fetch('/api/works?'+query,{signal:request.signal}).then(async response=>{
   const result=await response.json();
   if(response.status===401){onLogout();return}
   if(!response.ok)throw Error(result.error||'Falha ao consultar Obras.');
   if(!request.signal.aborted)setData(result);
  }).catch(reason=>{if(!request.signal.aborted)setError(String(reason.message||reason))}).finally(()=>{
   if(!request.signal.aborted)setLoading(false);
  });
  return ()=>request.abort();
 },[tab,filter,page,limit,revision]);
 const title=tabs.find(item=>item.id===tab)?.title||'Obras';
 const pages=Math.max(1,Math.ceil((data?.total||0)/limit));
 return <div className="shell works-shell">
  <aside className="side">
   <div className="brand"><img className="brand-icon" src="/planejamento.ico" alt="" width={38} height={38}/><strong>Sistema de<br/>Planejamento</strong></div>
   {isAdmin&&<button className="primary" onClick={onBack}><ArrowLeft size={16}/> Manutenção</button>}
   <nav className="primary-nav" aria-label="Obras">
    <div className="works-nav-heading">OBRAS</div>
    {tabs.map(({id,title,icon:Icon})=><button key={id} type="button" className={'works-nav-button '+(tab===id?'works-active':'')} onClick={()=>{setTab(id);setPage(1);setSearch('');setFilter('')}}><Icon size={17}/><span>{title}</span></button>)}
   </nav>
   <div className="works-account"><b>{name}</b><small>{isAdmin?'Administrador':'Obras'}</small><button onClick={onLogout}><LogOut size={15}/> Sair</button></div>
  </aside>
  <main>
   <header className="page-header with-feedback"><div className="page-heading"><h1>{title}</h1><p className="page-subtitle">Obras · Litoral Norte</p></div>
    <div className="header-controls">{themeControl}<button onClick={()=>setRevision(x=>x+1)} disabled={loading}><RefreshCw size={16}/> Atualizar</button><FeedbackButton module={'Obras - '+title}/></div>
   </header>
   <section className="panel">
    <div className="panelhead"><div><h2>{title}</h2><p>Dados da planilha Controle Obras Litoral Norte · consulta</p></div>{data&&<small>Atualizado em {new Date(data.updated_at).toLocaleString('pt-BR')}</small>}</div>
    <form className="works-search" onSubmit={event=>{event.preventDefault();setPage(1);setFilter(search.trim())}}>
     <label><Search size={16}/><input aria-label="Pesquisar registros" value={search} onChange={event=>setSearch(event.target.value)} placeholder="Pesquisar em todas as colunas"/></label>
     <button type="submit" className="primary">Pesquisar</button><button type="button" onClick={()=>{setSearch('');setFilter('');setPage(1)}}>Limpar</button>
    </form>
    {loading&&<p role="status">Carregando dados da planilha…</p>}
    {error&&<p className="warning" role="alert">{error}</p>}
    {data&&<>
     <div className="tablewrap works-table"><table><thead><tr><th>Linha</th>{data.headers.map((label,index)=><th key={index}>{label}</th>)}</tr></thead><tbody>
      {data.rows.map(row=><tr key={row.line}><td>{row.line}</td>{data.headers.map((_,index)=><td key={index}>{row.cells[index]||'—'}</td>)}</tr>)}
      {!data.rows.length&&<tr><td colSpan={data.headers.length+1}>Nenhum registro encontrado.</td></tr>}
     </tbody></table></div>
     <div className="works-pagination"><span>{data.total.toLocaleString('pt-BR')} registros</span><label>Itens por página <select value={limit} onChange={event=>{setLimit(Number(event.target.value));setPage(1)}}>{[10,25,50,100].map(size=><option key={size}>{size}</option>)}</select></label><button disabled={page<=1} onClick={()=>setPage(x=>x-1)}>Anterior</button><b>Página {page} de {pages}</b><button disabled={page>=pages} onClick={()=>setPage(x=>x+1)}>Próxima</button></div>
    </>}
   </section>
  </main>
 </div>;
}
