export type GuideRole='admin'|'planner'|'supervisor'|'finance'|'viewer';
// target: seletor da parte realçada; "botao:Texto" acha o botão pelo começo do texto. act: a pessoa clica ali para seguir.
export type LessonStep={section?:string;target?:string;title:string;text:string;act?:boolean};
export type Lesson={title:string;steps:LessonStep[]};

const search:LessonStep={target:'.workspace-search-trigger',title:'Ache qualquer coisa',text:'Digite o número de uma ordem, uma equipe ou o nome de uma tela. O atalho é Ctrl + K, em qualquer lugar do sistema.'};
const report:LessonStep={target:'.feedback-trigger',title:'Deu problema? Avise por aqui',text:'Conte o que você fez e o que esperava. O sistema já manda junto a tela e o erro. A resposta aparece em Meus relatos.'};
const help:LessonStep={target:'.workspace-icon-button[aria-label="Ajuda"]',title:'A ajuda fica aqui',text:'Pergunte sobre uma ordem, uma equipe ou como fazer algo. O passo a passo de cada tarefa e estas aulas ficam na outra aba.'};
const weather:LessonStep={section:'Meu dia',target:'.day-weather',title:'Previsão do tempo',text:'É a previsão de Osório para hoje e amanhã. Passe o mouse para ver manhã, tarde e noite. Chuva e trovoada são o maior motivo de serviço perdido.'};
const teams=(text:string):LessonStep=>({section:'Meu dia',target:'.day-teams',title:'Cada equipe em uma linha',text});
const todo:LessonStep={section:'Meu dia',target:'.day-todo',title:'O que pede ação hoje',text:'Comece o dia por esta lista. Cada item tem um atalho que leva direto para a tela certa. Vazia quer dizer que está tudo em dia.'};
const calendarOpen:LessonStep={section:'Calendário',target:'.cal-card',title:'Abra o dia de uma equipe',text:'Clique neste cartão para ver os serviços do dia.',act:true};
const calendarBar:LessonStep={section:'Calendário',target:'.cal-head',title:'Escolha o período',text:'Use as setas para mudar de semana e os botões para ver o dia, a semana ou o mês.'};
const calendarGrid:LessonStep={section:'Calendário',target:'.cal-grid',title:'Uma linha por equipe, uma coluna por dia',text:'Escolha Serviços para ver o total e o executado. O raio indica desligamento. Folga e férias também aparecem aqui.'};
const calendarPanel=(text:string):LessonStep=>({section:'Calendário',target:'.cal-panel',title:'Os serviços do dia',text});
const newService:LessonStep={section:'Cadastro de serviços',target:'botao:Novo cadastro',title:'Programar uma ordem',text:'Digite o número, clique em Consultar Base de dados, escolha a equipe e a data e salve. O sistema preenche o resto.'};
const bulk:LessonStep={section:'Cadastro de serviços',target:'botao:Lançamento em massa',title:'Programar várias de uma vez',text:'Cole a coluna de ordens do Excel, consulte e confira a coluna Resultado antes de confirmar. Se fechar no meio, o rascunho fica guardado.'};
const serviceTable=(text:string):LessonStep=>({section:'Cadastro de serviços',target:'.svc-table, .focus-list',title:'Marque para agir',text});
const filters:LessonStep={section:'Cadastro de serviços',target:'.svc-filters',title:'Filtre a lista',text:'Busque por ordem ou serviço e filtre por equipe, data ou situação.'};
const warnings:LessonStep={title:'Quando aparecer “Confira antes de programar”',text:'O sistema avisa se a data já passou, se é domingo, se a equipe está de folga ou se a ordem é de outro tipo de equipe. Ele não proíbe: leia o aviso e só confirme se for isso mesmo.'};
const extras:LessonStep={section:'Demandas Extras',target:'botao:Nova demanda extra',title:'Demandas extras',text:'São os serviços fora do plano. Ela só aparece no calendário quando tem equipe e data de programação.'};
const absence:LessonStep={section:'Indisponibilidades',target:'botao:Nova indisponibilidade',title:'Folgas e afastamentos',text:'Lance folga, férias ou afastamento das suas equipes. Quem for programar nesse dia recebe um aviso.'};
const absenceList:LessonStep={section:'Indisponibilidades',target:'.unavailability-panel',title:'Errou? Dá para corrigir',text:'Editar e Excluir aparecem nos lançamentos das suas equipes. A mudança vale para todas as equipes daquele lançamento.'};
const smart:LessonStep={section:'Planejamento inteligente',target:'.plan-form',title:'Peça uma sugestão',text:'Escolha a data e as equipes. O sistema junta ordens próximas pelo GPS e mostra no mapa. Nada é gravado até você clicar em Programar.'};
const areaMap:LessonStep={section:'Mapa',target:'.map-tabs',title:'Veja no mapa',text:'O mapa do dia mostra os serviços programados. Falta programar por área mostra onde estão as ordens que ainda esperam data.'};
const dailyReport:LessonStep={section:'Relatórios',target:'.daily-report',title:'Fechamento do dia por equipe',text:'Escolha a data para ver programadas, executadas, valor e quanto falta para a meta. Clique em um número para ver as ordens.'};
const reasons:LessonStep={section:'Relatórios',target:'.reason-report',title:'Por que não foi feito',text:'Os motivos do mês, por equipe, comparados com o mês anterior. Ele só é tão bom quanto os motivos que são lançados.'};
const doneTitle='Pronto por hoje';

export const lessons:Record<GuideRole,Lesson[]>={
 planner:[
  {title:'O seu dia',steps:[
   {section:'Meu dia',target:'.day-band',title:'O tamanho do dia',text:'Quantos serviços suas equipes têm hoje e no próximo dia útil, quanto isso vale e quanto representa da meta.'},
   teams('Mostra os serviços, o valor programado e a porcentagem da meta. As barras mostram quantos já têm retorno. Muito acima de 100% costuma ser dia cheio demais.'),todo,weather,
   {title:doneTitle,text:'Você vê e programa só as suas equipes. Na próxima vez, vamos programar uma ordem.'}]},
  {title:'Programar ordens',steps:[newService,bulk,
   {section:'Cadastro de serviços',target:'.svc-head .svc-tabs',title:'As listas de ordens',text:'A programar são as que ainda não têm equipe ou data. A última aba guarda as ordens repassadas entre você e o outro programador, como poste podre e sem acesso.'},
   filters,serviceTable('Marque um ou mais serviços e use a barra que aparece embaixo para editar data, equipe ou SI, ou remover da programação.'),warnings]},
  {title:'O calendário',steps:[calendarBar,calendarGrid,calendarOpen,calendarPanel('Aqui você edita, muda a sequência e copia tudo para o WhatsApp da equipe. Nas equipes do outro programador, você só consulta.'),
   {title:'Mudar de dia',text:'Você pode arrastar uma ordem para outro dia ou outra equipe sua. Ordem já executada não muda.'}]},
  {title:'Extras, folgas e desligamentos',steps:[extras,absence,absenceList,
   {title:'Desligamento',text:'Ao programar, escolha Com desligamento, informe a SI e marque as outras equipes que participam. No dia, vocês recebem um aviso ao entrar.'}]},
  {title:'Retorno, mapa e ajuda',steps:[
   {title:'Quem lança o retorno',text:'É o supervisor. Se uma ordem ficou aberta em um dia que já passou, o sistema não deixa programar de novo até o retorno ser lançado. Peça a ele.'},
   areaMap,smart,search,report,help]},
 ],
 supervisor:[
  {title:'O seu dia',steps:[
   {section:'Meu dia',target:'.day-band',title:'O tamanho do dia',text:'Retornos que faltam, serviços de hoje, valor programado e a meta. O primeiro número é o que mais depende de você.'},
   todo,teams('Serviços, valor, porcentagem da meta e quantos já têm retorno, equipe por equipe.'),weather,
   {title:doneTitle,text:'Na próxima vez, vamos ver como lançar os retornos, que é a base de tudo.'}]},
  {title:'Lançar retornos',steps:[
   {section:'Pendências',target:'.pending-tabs',title:'O que está pendente',text:'Sem retorno são os serviços de dias que já passaram. Tente zerar esta lista todo dia.'},
   {section:'Pendências',target:'.pending-table',title:'Lance o resultado',text:'Informe Executado, Não executado ou Reprogramar. Quando não foi feito, o motivo é obrigatório.'},
   {title:'O motivo muda quem recebe a ordem',text:'Nas ordens de LV, PV e PO que voltam das equipes V e P, sem acesso, poste podre, fio 6 e cabo 4 sem alma vão para o Gustavo. Por clima, continua com o Vinicius. Por isso, escolha o motivo certo.'},
   {section:'Cadastro de serviços',target:'.svc-table, .focus-list',title:'Vários de uma vez',text:'Marque os serviços e clique em Registrar retorno, na barra que aparece embaixo. Dá para colar do Excel, e o rascunho fica guardado.'},
   {title:'Depois de fechado',text:'Quando o Financeiro fecha uma ordem, só um administrador pode mudar o retorno dela. Confira antes de confirmar.'}]},
  {title:'O calendário',steps:[calendarBar,calendarGrid,calendarOpen,calendarPanel('Veja a sequência, edite e copie a programação para o WhatsApp da equipe.')]},
  {title:'Programar, extras e folgas',steps:[newService,
   {section:'Cadastro de serviços',target:'botao:Lançamento em massa',title:'Várias ordens, e as que ficaram abertas',text:'Se uma ordem ficou sem retorno em um dia que passou, ela aparece aqui com um campo para dizer o que houve. O sistema grava o retorno e a nova data juntos.'},
   warnings,extras,absence]},
  {title:'Relatórios e ajuda',steps:[dailyReport,reasons,search,report,help]},
 ],
 finance:[
  {title:'O fechamento',steps:[
   {section:'Fechamento',target:'.finance-filters',title:'Escolha o período',text:'Comece pelas datas e, se quiser, por uma equipe. O valor é o previsto da planilha de medição.'},
   {section:'Fechamento',target:'.finance .my-day-numbers',title:'Quatro situações',text:'Prontas para fechar já têm previsto. Executadas sem previsto faltam na planilha. Só na planilha são lançamentos sem execução no sistema. Fechadas já foram concluídas.'},
   {section:'Fechamento',target:'.finance-list',title:'A lista de ordens',text:'Confira serviço e valor. Marque as ordens certas e clique em Fechar.'},
   {title:'Fechar é para valer',text:'Depois de fechada, só um administrador reabre a ordem. Na dúvida, deixe para depois ou pergunte antes.'}]},
  {title:'As que precisam de você',steps:[
   {section:'Fechamento',target:'.finance .my-day-numbers',title:'O que falta lançar',text:'Clique em Executadas sem previsto para ver o que ainda não está na planilha e exportar a lista. O sistema diz o motivo de cada uma.'},
   {title:'Faltou um serviço?',text:'Use Adicionar serviço quando a equipe fez algo a mais na mesma ordem. Se o previsto está errado, corrija na planilha de medição antes de fechar.'},
   {section:'Valores',target:'.service-values',title:'Consulte o preço',text:'Procure o serviço pelo nome para ver o valor do catálogo e calcular pela quantidade.'}]},
  {title:'Relatórios',steps:[dailyReport,reasons,{section:'Visão Geral',title:'Visão Geral',text:'Resume a semana: produzido, meta e as equipes abaixo dela. Bom para acompanhar sem abrir ordem por ordem.'}]},
  {title:'Orçamento e produção',steps:[
   {section:'Orçamento',title:'Orçamento',text:'Monte o valor de um conjunto de serviços a partir da planilha de medição e exporte, se precisar.'},
   {section:'Produção',title:'Produção',text:'Mostra o produzido por equipe no período, lido da planilha de medição. Se ela estiver fora do ar, esta tela avisa.'}]},
  {title:'Consultar e pedir ajuda',steps:[
   {section:'Meu dia',target:'.day-band',title:'O dia da operação',text:'Um resumo do que está programado e da meta. Você consulta a programação, mas não altera.'},
   calendarGrid,search,report,help]},
 ],
 admin:[
  {title:'O seu dia',steps:[
   {section:'Meu dia',target:'.day-band',title:'O tamanho do dia',text:'Retornos que faltam, serviços, valor programado e porcentagem da meta de todas as equipes.'},
   todo,teams('Serviços, valor, porcentagem da meta e quantos já têm retorno.'),weather,
   {section:'Meu dia',target:'.sheet-check',title:'Conferência com a planilha',text:'Até 04/01, o sistema compara tudo com a planilha uma vez por dia e mostra o que está diferente. Ele só avisa, não corrige.'}]},
  {title:'Programar e lançar retornos',steps:[newService,
   {section:'Cadastro de serviços',target:'botao:Lançamento em massa',title:'Várias ordens, e as que ficaram abertas',text:'Cole as ordens do Excel. Se uma ficou sem retorno em um dia que passou, informe ali mesmo o que houve. O sistema grava o retorno e a nova data juntos.'},
   filters,serviceTable('Marque os serviços e use a barra que aparece embaixo para editar, registrar retorno ou remover da programação.'),
   {section:'Pendências',target:'.pending-tabs',title:'O que ficou para trás',text:'Sem retorno são os serviços de dias que já passaram. Precisa chegar a zero para os relatórios fazerem sentido.'}]},
  {title:'Calendário, extras e folgas',steps:[calendarBar,calendarGrid,calendarOpen,calendarPanel('Edite, mude a sequência e copie a programação para o WhatsApp.'),extras,absence]},
  {title:'Chat e chamados',steps:[
   {section:'Chat dos admins',target:'.chat-side',title:'Tudo em uma lista',text:'A conversa do dia a dia, cada chamado e os retornos faltando ficam aqui. Clique em um para abrir ao lado.'},
   {section:'Chat dos admins',target:'.admin-chat-form textarea',title:'Comandos do chat',text:'Quando terminar a aula, digite / aqui para ver a lista. /hoje, /equipe P001M e /ordem respondem só para você.'},
   {section:'Relatos',target:'.feedback-list',title:'Relatos dos colegas',text:'Assuma, responda e marque como resolvido. O diagnóstico automático mostra o que houve na hora em que a pessoa abriu o chamado.'}]},
  {title:'Cuidar do sistema',steps:[
   {section:'Usuários',target:'main .panel',title:'Contas e permissões',text:'Aprove contas novas, defina o cargo e as equipes e redefina senhas. A coluna Aulas mostra quem já fez este tutorial.'},
   {section:'Atualizar sistema',target:'main .panel',title:'Cadastrar o plano do mês',text:'Use esta tela, que compara antes de gravar e mostra o que é novo, o que mudou e o que é repetido.'},
   {section:'Central operacional',target:'main .panel',title:'A saúde do sistema',text:'Mostra o servidor, o monitor e os backups. Se todos ficarem sem acesso, siga o guia de emergência impresso.'},help]},
 ],
 viewer:[
  {title:'O seu dia',steps:[{section:'Meu dia',target:'.day-band',title:'O resumo do dia',text:'Quantos serviços há hoje e no próximo dia útil.'},weather]},
  {title:'O calendário',steps:[calendarBar,calendarGrid,calendarOpen,calendarPanel('Sua conta consulta os serviços, sem alterar.')]},
  {title:'O mapa',steps:[areaMap]},
  {title:'Achar uma ordem',steps:[search]},
  {title:'Pedir ajuda',steps:[report,help]},
 ],
};
