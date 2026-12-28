# Manutenção | Preparação para 04/01/2027

## Começo do expediente

1. Em Meu dia, confira a prioridade e abra a Central operacional se houver alerta de cópia ou de login. A Central requer uma conta administrativa. Imprimir resumo gera a visão diária com os indicadores e recomendações locais.
2. Confira a hora do último envio do SIGA e a data da última importação da base. Essas datas mostram a última operação registrada. Não garantem que exista uma conexão ativa. Confirme o acesso também em uma segunda estação da rede corporativa.
3. Revise no sistema as ordens sem retorno, a fila sem equipe ou data, serviços de tipo desconhecido e as fotos pendentes. O responsável deve confirmar a execução antes de registrar qualquer retorno.
4. A programação via planilha encerra no início de 04/01/2027. A conferência continua até o fim desse dia. A importação da base, das indisponibilidades e das demandas extras continua disponível. Antes da virada, revise a última prévia com os responsáveis e confirme apenas as linhas aprovadas.
5. O monitor solicita análise local na primeira verificação a partir das 7h e depois segue a rotina horária. O modelo recebe indicadores agregados. Dois relatos do mesmo tipo e módulo em sete dias formam um grupo para revisão e podem ter causas distintas.

## Uso diário

- No Calendário, o alfinete ordena as equipes favoritas primeiro dentro do filtro atual. Compacto reduz a altura mínima. Valores mostra a relação produzido/programado com asterisco para somas parciais e respeita o perfil.
- Em Cadastro de serviços, Alt + B foca a busca e Alt + V alterna entre lista e tabela. Salvar filtros guarda até 12 combinações por conta neste navegador. Datas salvas são fixas.
- Uma edição rápida individual com valores anteriores restauráveis permite desfazer por um minuto na mesma sessão. A reversão é outra edição com verificação de revisão e permissões. Uma mudança de equipe ou data envia a ordem ao fim da rota. Exclusões, ações em massa, desprogramação e retornos não têm esse botão.
- O histórico reúne eventos disponíveis para o perfil. Atividades SIGA refletem o último estado capturado de cada atividade e o histórico administrativo inclui registros de lote.

## Backups

O Agendador executa ferramentas/backup_sqlite.py diariamente às 7h30, 9h30, 11h30, 13h30, 15h30 e 17h30. A tarefa tenta novamente duas vezes em intervalos de cinco minutos após falha. O painel alerta ao detectar falha, interrupção superior a dez minutos ou atraso de quinze minutos. Se a máquina estiver desligada o painel também estará indisponível.

O banco é copiado com a API do SQLite. O ZIP reúne o banco, o pacote de fotos do SIGA quando existente e os avatares. A rotina extrai e reabre a cópia em diretório temporário, confere a integridade do banco e o tamanho das fotos registradas. O recibo fica em dados/backup_status.json. A retenção automática é de 30 dias, preservando pelo menos sete bancos automáticos e os 30 ZIPs registrados mais recentes. Backups manuais e arquivos anteriores à rotina ficam de fora. Acompanhe o espaço livre.

Para proteção contra falha do disco, use uma pasta corporativa em outro equipamento. A conta da tarefa precisa conseguir ler, gravar e renomear nesse destino. Configure o caminho absoluto em dados/backup_externo.txt, sem senha. Depois de trocar o destino, execute a tarefa e confira o recibo e o ZIP. A comparação de letras de unidade no painel não prova separação física.

## Verificação e reversão

- Use python -B ferramentas/restaurar_backup.py CAMINHO_DO_ZIP sem --aplicar para simular a restauração. Não sobrescreva os dados na operação normal.
- Para voltar à agenda anterior, execute ferramentas/agendar_backup.ps1 -Reverter no PowerShell. O XML original está em dados/agenda_backup_anterior.xml. Antes de reverter o código, confira as datas e mantenha as cópias recentes.
- A referência anterior é 34317f4. A interface anterior está na pasta irmã interface-anterior-28dez-1798454671717. Durante manutenção, preserve mudanças posteriores, reverta os commits desta entrega em ordem inversa e restaure o index.html e o version.json anteriores em backend/dist. Os pacotes antigos foram mantidos. Reinicie pelo controle do sistema e reinicie o monitor pelo Agendador. Confira a API, a versão e o login. Esta entrega não requer reverter dados.
- A rede continua interna em HTTP. Certificado, proxy corporativo e migração para outra máquina dependem da infraestrutura de TI. Consulte documentacao/OPERACAO_V1_2_0.md.

## Evidências de 28/12/2026

51 testes automatizados passaram. A prova de concorrência inclui 24 consultas de seis trabalhadores em pendências, rota, relatório semanal e cadastro. Os testes usam bases temporárias e loopback. O ensaio padrão cria 16.500 registros de base, 10.800 programações anteriores e cinco contas fictícias. As integrações externas são simuladas.

| Semente | Ações | Ordens | Duração | Problemas registrados |
| --- | ---: | ---: | ---: | ---: |
| 280126 | 1.990 | 478 | 53 s | 0 |
| 40127 | 1.991 | 478 | 53 s | 0 |

O primeiro ensaio teve de ser reiniciado após uma correção na criação do administrador fictício. O segundo incluiu as alterações finais da edição individual. Consulte dados/ensaio/relatorio.html para o histórico. Os testes não medem o limite máximo de usuários nem certificam as integrações reais.
