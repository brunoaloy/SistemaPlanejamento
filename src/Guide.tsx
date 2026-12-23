import {useMemo,useRef,useState} from 'react';
import {ArrowRight,BookOpen,CircleHelp,Search,X} from 'lucide-react';
import {useAccountPreference} from './accountPreferences';

export type GuideRole='admin'|'planner'|'supervisor'|'finance'|'viewer';
type Step={section:string;title:string;text:string};
type Topic={id:string;title:string;section:string;steps:string[];roles?:GuideRole[];needs?:'plan'|'return'};

// Passeio do primeiro acesso: poucas telas, só as que o cargo usa todo dia.
const tours:Record<GuideRole,Step[]>={
 planner:[
  {section:'Meu dia',title:'Comece pelo Meu dia',text:'Aqui você vê quantos serviços cada uma das suas equipes tem hoje e nos próximos dias úteis. O zero mostra equipe sem serviço.'},
  {section:'Cadastro de serviços',title:'Programe no Cadastro de serviços',text:'Novo cadastro lança uma ordem. Lançamento em massa lança várias de uma vez, coladas do Excel. Para mudar data, equipe ou SI, marque o serviço na lista.'},
  {section:'Calendário',title:'Confira no Calendário',text:'Clique no dia de uma equipe para ver os serviços, ajustar a sequência e copiar a programação para o WhatsApp.'},
  {section:'Pendências',title:'Olhe as Pendências',text:'Mostra as ordens das suas equipes que precisam de atenção, como as que ficaram sem data ou sem retorno.'},
 ],
 supervisor:[
  {section:'Meu dia',title:'Comece pelo Meu dia',text:'Mostra os retornos que faltam, os serviços de hoje e do próximo dia útil e a programação de cada equipe.'},
  {section:'Pendências',title:'Lance os retornos que faltam',text:'As ordens de dias anteriores sem retorno ficam aqui. Quando a ordem não foi executada, o motivo é obrigatório.'},
  {section:'Calendário',title:'Acompanhe a semana',text:'Clique no dia de uma equipe para abrir os serviços daquele dia.'},
  {section:'Relatórios',title:'Feche o dia',text:'Escolha a data para ver o resultado por equipe. O relatório semanal fica na mesma tela.'},
 ],
 finance:[
  {section:'Fechamento',title:'Feche as ordens executadas',text:'Prontas para fechar já têm valor. Conferir reúne as que precisam da sua decisão. Fechadas guarda o que já foi concluído.'},
  {section:'Valores',title:'Consulte os preços',text:'O valor de referência de cada serviço do catálogo está aqui.'},
  {section:'Relatórios',title:'Acompanhe os resultados',text:'Veja o que cada equipe executou no dia ou na semana.'},
 ],
 viewer:[
  {section:'Meu dia',title:'Comece pelo Meu dia',text:'Um resumo do que está programado para hoje.'},
  {section:'Calendário',title:'Consulte a programação',text:'Clique no dia de uma equipe para ver os serviços. Sua conta consulta, sem alterar.'},
 ],
 admin:[
  {section:'Meu dia',title:'Comece pelo Meu dia',text:'Retornos que faltam, serviços do dia e o que espera por você.'},
  {section:'Cadastro de serviços',title:'Cadastro de serviços',text:'Lance uma ordem ou várias de uma vez. Marque os serviços na lista para editar data, equipe e SI, registrar retorno ou remover da programação.'},
  {section:'Usuários',title:'Contas e permissões',text:'Aprove as contas novas e defina o cargo, as equipes e o que cada pessoa pode fazer.'},
  {section:'Chat dos admins',title:'Chat dos admins',text:'Os relatos dos colegas chegam aqui. Assuma um chamado para o outro administrador saber que você está cuidando.'},
 ],
};

const topics:Topic[]=[
 {id:'programar',title:'Programar uma ordem',section:'Cadastro de serviços',needs:'plan',steps:['Clique em Novo cadastro.','Digite a ordem e clique em Consultar Base de dados.','Escolha a equipe e a data. Preencha a SI, se houver.','Clique em Salvar cadastro.']},
 {id:'massa',title:'Lançar várias ordens de uma vez',section:'Cadastro de serviços',needs:'plan',steps:['Clique em Lançamento em massa e escolha a equipe e a data.','Cole as ordens, uma por linha ou uma coluna do Excel.','Clique em Consultar Base de dados e confira a coluna Resultado.','Use as setas para mudar a sequência e clique em Confirmar lançamento.','Se precisar parar, feche a janela. O rascunho fica guardado neste computador por 7 dias.']},
 {id:'editar',title:'Mudar data, equipe ou SI',section:'Cadastro de serviços',needs:'plan',steps:['Marque um ou mais serviços na lista.','Clique em Editar, na barra que aparece embaixo.','Com vários serviços, preencha só o que quer mudar. Campo vazio mantém o valor de cada um.','Clique em Salvar. Ordem já executada não muda de data nem de equipe.']},
 {id:'desligamento',title:'Programar um desligamento com várias equipes',section:'Cadastro de serviços',needs:'plan',steps:['Ao lançar ou editar o serviço, escolha Com desligamento em Tipo de intervenção.','Marque as outras equipes que participam.','No calendário, todas ficam com a tarja vermelha. Clique no dia para ver as equipes.','No dia, os programadores e o supervisor dessas equipes recebem o aviso.']},
 {id:'remover',title:'Remover da programação',section:'Cadastro de serviços',needs:'plan',steps:['Marque os serviços e clique em Remover, na barra que aparece embaixo.','Confirme. A ordem sai do calendário e volta para a lista A programar.','Ordem com retorno registrado não pode ser removida.']},
 {id:'avisos',title:'Entender o aviso “Confira antes de programar”',section:'Cadastro de serviços',needs:'plan',steps:['Ele aparece quando a data já passou, é domingo, o dia da equipe está muito cheio, a equipe está indisponível ou a ordem é de outro tipo de equipe.','Clique em OK para programar mesmo assim ou em Cancelar para corrigir.']},
 {id:'retorno',title:'Registrar o retorno de campo',section:'Cadastro de serviços',needs:'return',steps:['Marque os serviços e clique em Registrar retorno.','Informe o status: Executado, Não executado ou Reprogramar.','Em Não executado, o motivo é obrigatório.','Clique em Confirmar retornos. Também dá para colar as colunas do Excel.','Se fechar antes de confirmar, use Continuar retorno para voltar de onde parou.']},
 {id:'indisponibilidade',title:'Avisar que a equipe não vai trabalhar',section:'Indisponibilidades',roles:['admin','planner','supervisor'],steps:['No menu Planejar, abra Indisponibilidades.','Clique em Nova indisponibilidade.','Escolha as equipes, o período e o tipo, e salve.','Para corrigir ou apagar, use Editar ou Excluir na lista. Aparecem só nos lançamentos das suas equipes.']},
 {id:'extra',title:'Programar uma demanda extra',section:'Demandas Extras',roles:['admin','planner','supervisor'],steps:['Clique em Demanda extra, no Meu dia ou no Calendário, e descreva o serviço.','Escolha a equipe e a Data de Programação. Sem elas, a demanda não aparece no calendário.','Para programar uma que já existe, abra Demandas extras no menu Planejar, clique em A programar e depois em Programar.']},
 {id:'areas',title:'Ver no mapa o que falta programar',section:'Mapa',steps:['No Mapa, abra Falta programar por área.','Cada círculo é uma área, com a quantidade de ordens. Azul é não programada, amarelo é reprogramar e vermelho é não executada.','Clique na área para ver as ordens. Quem programa pode escolher até 100 no mapa e clicar em Programar.']},
 {id:'repasse',title:'Resolver e devolver uma ordem recebida',section:'Cadastro de serviços',needs:'plan',steps:['Em Cadastro de serviços, abra Recebidos, Devolvidos ou Repasses.','Chegam ali as ordens de LV, PV e PO que voltaram por sem acesso, poste podre, fio 6 ou cabo 4 sem alma.','Selecione as ordens e clique em Programar para lançar na sua equipe.','No poste podre, depois do serviço, clique em Devolver. Não peça retorno Executado: isso encerra a ordem.']},
 {id:'whatsapp',title:'Enviar a programação pelo WhatsApp',section:'Calendário',steps:['Clique no dia da equipe.','Clique em Copiar todos para WhatsApp.','Cole a mensagem na conversa.']},
 {id:'fechar',title:'Fechar ordens no Financeiro',section:'Fechamento',steps:['Escolha o período e a equipe.','Em Prontas para fechar, marque as ordens e clique em Fechar.','Em Conferir, decida uma a uma. Se faltar um serviço, use Adicionar serviço.','Depois de fechada, só um administrador pode reabrir a ordem.']},
 {id:'buscar',title:'Achar uma ordem rapidamente',section:'Meu dia',steps:['Aperte Ctrl + K em qualquer tela.','Digite o número da ordem, a equipe ou o nome de uma tela.','Clique no resultado para abrir.']},
 {id:'senha',title:'Trocar a senha ou a foto',section:'Configurações',steps:['Clique no seu nome, no fim do menu.','Abra Minha conta e senha.']},
 {id:'problema',title:'Avisar um problema ou pedir uma melhoria',section:'Meus relatos',steps:['Clique em Relatar problema ou melhoria, no alto da tela.','Conte o que aconteceu e envie.','A resposta aparece em Meus relatos.']},
 {id:'chat',title:'Usar o chat e os comandos',section:'Chat dos admins',roles:['admin'],steps:['Chamados guarda tudo o que acontece em cada chamado e não se apaga. Comece a mensagem com o número, como #11, para comentar um deles.','Conversa é para o resto. Digite / para ver os comandos, como /hoje, /equipe P001M e /ordem seguido do número.','A resposta de um comando aparece só para quem pediu.','Os comandos consultam o sistema e cuidam de chamados. Eles não programam ordens nem lançam retornos.']},
 {id:'ensaio',title:'Conduzir o ensaio com os colegas',section:'Atividades',roles:['admin'],steps:['Cada pessoa abre o sistema no próprio computador e entra com a própria conta.','Cada uma confere no menu se aparecem só as telas do seu cargo.','Programador: programa uma ordem combinada, muda a data e usa Remover programação no fim.','Supervisor: confere o Meu dia e abre um retorno sem confirmar. Retorno gravado não sai mais do histórico.','Financeiro: abre Fechamento e confere os valores, sem fechar.','Em Atividades, veja se as mudanças do ensaio aparecem com o nome certo.','Quem tiver dúvida usa Relatar problema ou melhoria.']},
];

const plain=(value:string)=>value.normalize('NFD').replace(/\p{Diacritic}/gu,'').toLowerCase();
const isBoolean=(value:unknown):value is boolean=>typeof value==='boolean';

export default function Guide({role,canPlan,canReturn,quiet,isAllowed,onNavigate}:{
 role:GuideRole;canPlan:boolean;canReturn:boolean;quiet:boolean;isAllowed:(section:string)=>boolean;onNavigate:(section:string)=>void;
}){
 const dialog=useRef<HTMLDialogElement>(null);
 const [seen,setSeen]=useAccountPreference('planejamento.guide-seen',false,isBoolean);
 // null: fechado; -1: convite; 0 em diante: passo atual.
 const [step,setStep]=useState<number|null>(null);
 const [query,setQuery]=useState('');
 const steps=useMemo(()=>tours[role].filter(item=>isAllowed(item.section)),[role,isAllowed]);
 const available=topics.filter(topic=>isAllowed(topic.section)&&(!topic.roles||topic.roles.includes(role))&&(topic.needs!=='plan'||canPlan)&&(topic.needs!=='return'||canReturn));
 const found=available.filter(topic=>plain(topic.title+' '+topic.steps.join(' ')).includes(plain(query.trim())));
 const current=step??(seen?null:-1);
 function show(index:number){setStep(index);onNavigate(steps[index].section)}
 function finish(){setSeen(true);setStep(null)}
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
   {steps.length>0&&<button type="button" className="notification-line" onClick={()=>{dialog.current?.close();show(0)}}><BookOpen size={18}/> Ver o guia do início</button>}
  </dialog>
  {current!==null&&!quiet&&steps.length>0&&<section className="guide-card" role="region" aria-label="Guia do sistema" aria-live="polite">
   {current<0?<>
    <h2>Primeira vez aqui?</h2>
    <p>Conheça em {steps.length} passos as telas que você vai usar no dia a dia.</p>
    <div className="guide-actions"><button type="button" onClick={finish}>Agora não</button><button type="button" className="primary" onClick={()=>show(0)}>Começar</button></div>
   </>:<>
    <small>Passo {current+1} de {steps.length}</small>
    <h2>{steps[current].title}</h2>
    <p>{steps[current].text}</p>
    {current===steps.length-1&&<p>Para rever, clique no botão de ajuda, no alto da tela.</p>}
    <div className="guide-actions">
     {current<steps.length-1&&<button type="button" onClick={finish}>Sair do guia</button>}
     {current>0&&<button type="button" onClick={()=>show(current-1)}>Voltar</button>}
     {current<steps.length-1?<button type="button" className="primary" onClick={()=>show(current+1)}>Próximo</button>:<button type="button" className="primary" onClick={finish}>Concluir</button>}
    </div>
   </>}
  </section>}
 </>;
}
