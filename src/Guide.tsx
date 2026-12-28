import {useEffect,useMemo,useRef,useState} from 'react';
import {ArrowRight,Check,CircleHelp,GraduationCap,Search,X} from 'lucide-react';
import Tutorial from './Tutorial';
import {lessons,type GuideRole} from './lessons';

type Topic={id:string;title:string;section:string;steps:string[];roles?:GuideRole[];needs?:'plan'|'return'};

const topics:Topic[]=[
 {id:'programar',title:'Programar uma ordem',section:'Cadastro de serviços',needs:'plan',steps:['Clique em Novo cadastro.','Digite a ordem e clique em Consultar Base de dados.','Escolha a equipe e a data. Preencha a SI, se houver.','Clique em Salvar cadastro.']},
 {id:'massa',title:'Lançar várias ordens de uma vez',section:'Cadastro de serviços',needs:'plan',steps:['Clique em Lançamento em massa e escolha a equipe e a data.','Cole as ordens, uma por linha ou uma coluna do Excel.','Clique em Consultar Base de dados e confira a coluna Resultado.','Use as setas para mudar a sequência e clique em Confirmar lançamento.','Se precisar parar, feche a janela. O rascunho fica guardado neste computador por 7 dias.']},
 {id:'editar',title:'Mudar data, equipe ou SI',section:'Cadastro de serviços',needs:'plan',steps:['Marque um ou mais serviços na lista.','Clique em Editar, na barra que aparece embaixo.','Com vários serviços, preencha só o que quer mudar. Campo vazio mantém o valor de cada um.','Clique em Salvar. Ordem já executada não muda de data nem de equipe.']},
 {id:'desligamento',title:'Programar um desligamento com várias equipes',section:'Cadastro de serviços',needs:'plan',steps:['Ao lançar ou editar o serviço, escolha Com desligamento em Tipo de intervenção.','Marque as outras equipes que participam.','No calendário, todas ficam com o símbolo de raio e o aviso de desligamento. Clique no dia para ver as equipes.','No dia, os programadores e o supervisor dessas equipes recebem o aviso.']},
 {id:'remover',title:'Remover da programação',section:'Cadastro de serviços',needs:'plan',steps:['Marque os serviços e clique em Remover, na barra que aparece embaixo.','Confirme. A ordem sai do calendário e volta para a lista A programar.','Ordem com retorno registrado não pode ser removida.']},
 {id:'avisos',title:'Entender o aviso “Confira antes de programar”',section:'Cadastro de serviços',needs:'plan',steps:['Ele aparece quando a data já passou, é domingo, o dia da equipe está muito cheio, a equipe está indisponível ou a ordem é de outro tipo de equipe.','Clique em OK para programar mesmo assim ou em Cancelar para corrigir.']},
 {id:'retorno',title:'Registrar o retorno de campo',section:'Cadastro de serviços',needs:'return',steps:['Marque os serviços e clique em Registrar retorno.','Informe o status: Executado, Não executado ou Reprogramar.','Em Não executado, o motivo é obrigatório.','Clique em Confirmar retornos. Também dá para colar as colunas do Excel.','Se fechar antes de confirmar, use Continuar retorno para voltar de onde parou.']},
 {id:'indisponibilidade',title:'Avisar que a equipe não vai trabalhar',section:'Indisponibilidades',roles:['admin','planner','supervisor'],steps:['No menu Planejar, abra Indisponibilidades.','Clique em Nova indisponibilidade.','Escolha as equipes, o período e o tipo, e salve.','Para corrigir ou apagar, use Editar ou Excluir na lista. Aparecem só nos lançamentos das suas equipes.']},
 {id:'extra',title:'Programar uma demanda extra',section:'Demandas Extras',roles:['admin','planner','supervisor'],steps:['Clique em Demanda extra, no Meu dia ou no Calendário, e descreva o serviço.','Escolha a equipe e a Data de Programação. Sem elas, a demanda não aparece no calendário.','Para programar uma que já existe, abra Demandas extras no menu Planejar, clique em A programar e depois em Programar.']},
 {id:'areas',title:'Ver no mapa o que falta programar',section:'Mapa',steps:['No Mapa, abra Falta programar por área.','Cada círculo é uma área, com a quantidade de ordens. Azul é não programada, amarelo é reprogramar e vermelho é não executada.','Clique na área para ver as ordens. Quem programa pode escolher até 100 no mapa e clicar em Programar.']},
 {id:'inteligente',title:'Pedir uma sugestão de programação',section:'Planejamento inteligente',needs:'plan',steps:['Escolha a data e as equipes. Se quiser, limite por região, plano ou distância.','Para começar perto de um lugar, clique em Escolher ponto de partida e depois no mapa.','Clique em Sugerir programação. O sistema junta ordens próximas pelo GPS, com as prioridades mais altas primeiro, e mostra o trajeto pelas ruas, da base até a volta.','Abra a equipe, desmarque o que não quiser e clique em Programar. Outra região troca só aquela equipe.']},
 {id:'repasse',title:'Resolver e devolver uma ordem recebida',section:'Cadastro de serviços',needs:'plan',steps:['Em Cadastro de serviços, abra Recebidos, Devolvidos ou Repasses.','Chegam ali as ordens de LV, PV e PO que voltaram por sem acesso, poste podre, fio 6 ou cabo 4 sem alma.','Selecione as ordens e clique em Programar para lançar na sua equipe.','No poste podre, depois do serviço, clique em Devolver. Não peça retorno Executado: isso encerra a ordem.']},
 {id:'whatsapp',title:'Enviar a programação pelo WhatsApp',section:'Calendário',steps:['Clique no dia da equipe.','Clique em Copiar todos para WhatsApp.','Cole a mensagem na conversa.']},
 {id:'fechar',title:'Fechar ordens no Financeiro',section:'Fechamento',steps:['Escolha o período e a equipe.','Em Prontas para fechar, marque as ordens e clique em Fechar.','Em Executadas sem previsto, veja o que falta lançar na planilha de medição e exporte a lista.','Depois de fechada, só um administrador pode reabrir a ordem.']},
 {id:'buscar',title:'Achar uma ordem rapidamente',section:'Meu dia',steps:['Aperte Ctrl + K em qualquer tela.','Digite o número da ordem, a equipe ou o nome de uma tela.','Clique no resultado para abrir.']},
 {id:'senha',title:'Ver meu perfil, trocar a senha ou a foto',section:'Configurações',steps:['Clique em Perfil, no fim do menu.','Use Colocar foto ou Trocar foto para a imagem, e Alterar minha senha para a senha.','Em Módulos do meu perfil, veja o que está ativo na sua conta. Quem muda os acessos é o administrador.']},
 {id:'problema',title:'Avisar um problema ou pedir uma melhoria',section:'Meus relatos',steps:['Clique em Relatar problema ou melhoria, no alto da tela.','Conte o que aconteceu e envie.','A resposta aparece em Meus relatos.']},
 {id:'chat',title:'Usar o chat e os comandos',section:'Chat dos admins',roles:['admin'],steps:['Chamados guarda tudo o que acontece em cada chamado e não se apaga. Comece a mensagem com o número, como #11, para comentar um deles.','Conversa é para o resto. Digite / para ver os comandos, como /hoje, /equipe P001M e /ordem seguido do número.','A resposta de um comando aparece só para quem pediu.','Os comandos consultam o sistema e cuidam de chamados. Eles não programam ordens nem lançam retornos.']},
 {id:'ensaio',title:'Conduzir o ensaio com os colegas',section:'Atividades',roles:['admin'],steps:['Cada pessoa abre o sistema no próprio computador e entra com a própria conta.','Cada uma confere no menu se aparecem só as telas do seu cargo.','Programador: programa uma ordem combinada, muda a data e usa Remover programação no fim.','Supervisor: confere o Meu dia e abre um retorno sem confirmar. Retorno gravado não sai mais do histórico.','Financeiro: abre Fechamento e confere os valores, sem fechar.','Em Atividades, veja se as mudanças do ensaio aparecem com o nome certo.','Quem tiver dúvida usa Relatar problema ou melhoria.']},
];

const plain=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
type Progress={done:number;total:number;show:boolean};

export default function Guide({role,canPlan,canReturn,quiet,isAllowed,onNavigate}:{
 role:GuideRole;canPlan:boolean;canReturn:boolean;quiet:boolean;isAllowed:(section:string)=>boolean;onNavigate:(section:string)=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [query,setQuery]=useState('');
 const [progress,setProgress]=useState<Progress|null>(null);
 // Aula aberta agora; o convite aparece uma vez por entrada no sistema, até completar as cinco.
 const [playing,setPlaying]=useState<number|null>(null),[invited,setInvited]=useState(false);
 const course=useMemo(()=>lessons[role].map(lesson=>({...lesson,steps:lesson.steps.filter(step=>!step.section||isAllowed(step.section))})).filter(lesson=>lesson.steps.length),[role,isAllowed]);
 useEffect(()=>{
  const controller=new AbortController();
  fetch('/api/account/tutorial',{signal:controller.signal}).then(async response=>{if(!response.ok)return;const state=await response.json() as Progress;setProgress(state);setInvited(state.show)}).catch(()=>undefined);
  return ()=>controller.abort();
 },[]);
 async function save(action:'done'|'later'|'dismiss'){
  setInvited(false);
  try{
   const response=await fetch('/api/account/tutorial',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({action})});
   if(response.ok)setProgress(await response.json());
  }catch{/* na próxima entrada a aula aparece de novo */}
 }
 const next=Math.min(progress?.done??0,course.length-1);
 const available=topics.filter(topic=>isAllowed(topic.section)&&(!topic.roles||topic.roles.includes(role))&&(topic.needs!=='plan'||canPlan)&&(topic.needs!=='return'||canReturn));
 const found=available.filter(topic=>plain(topic.title+' '+topic.steps.join(' ')).includes(plain(query.trim())));
 return <>
  <button type="button" className="workspace-icon-button" title="Ajuda" aria-label="Ajuda" onClick={()=>{setQuery('');dialog.current?.showModal()}}><CircleHelp size={17}/></button>
  <dialog ref={dialog} className="workspace-dialog guide-dialog">
   <div className="workspace-dialog-heading"><h2>Ajuda</h2><button type="button" aria-label="Fechar ajuda" onClick={()=>dialog.current?.close()}><X size={18}/></button></div>
   <label className="workspace-search-field"><Search size={18}/><input value={query} placeholder="O que você quer fazer?" aria-label="Pesquisar na ajuda" onChange={event=>setQuery(event.target.value)}/></label>
   <div className="guide-topics">
    {found.map(topic=><details key={topic.id} name="guide-topic"><summary>{topic.title}</summary>
     <ol>{topic.steps.map(text=><li key={text}>{text}</li>)}</ol>
     <button type="button" onClick={()=>{dialog.current?.close();onNavigate(topic.section)}}>Ir para a tela <ArrowRight size={15}/></button>
    </details>)}
    {!found.length&&<p className="muted">Nada encontrado. Tente outra palavra ou use Relatar problema ou melhoria.</p>}
   </div>
   <h3 className="guide-course-title"><GraduationCap size={18}/> Aulas</h3>
   <ol className="guide-course">{course.map((lesson,index)=><li key={lesson.title}><button type="button" onClick={()=>{dialog.current?.close();setInvited(false);setPlaying(index)}}><span data-done={index<(progress?.done??0)||undefined}>{index<(progress?.done??0)?<Check size={14}/>:index+1}</span>{lesson.title}</button></li>)}</ol>
  </dialog>
  {invited&&playing===null&&!quiet&&course.length>0&&<section className="guide-card" role="region" aria-label="Convite para a aula" aria-live="polite">
   <small>Aula {next+1} de {course.length}</small>
   <h2>{course[next].title}</h2>
   <p>{next===0?'Bem-vindo! Nas suas primeiras entradas, o sistema mostra uma aula curta por vez, direto na tela. Leva cerca de um minuto.':'Vamos continuar de onde você parou? Leva cerca de um minuto.'}</p>
   <div className="guide-actions"><button type="button" className="tutorial-later" onClick={()=>{if(window.confirm('Não mostrar mais as aulas ao entrar? Elas continuam no botão de ajuda.'))void save('dismiss')}}>Não mostrar mais</button><button type="button" onClick={()=>void save('later')}>Agora não</button><button type="button" className="primary" onClick={()=>setPlaying(next)}>Começar</button></div>
  </section>}
  {playing!==null&&course[playing]&&<Tutorial key={playing} lesson={course[playing]} number={playing+1} total={course.length} onNavigate={onNavigate}
   onLater={()=>{setPlaying(null);if(playing===next&&progress?.show)void save('later')}} onFinish={()=>{setPlaying(null);if(playing===next&&progress?.show)void save('done')}}/>}
 </>;
}
