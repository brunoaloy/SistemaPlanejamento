# Atualização operacional

## Planejamento
- Central de Pendências com filtros salvos por usuário no navegador, paginação e abertura de ordens.
- Planejamento inteligente considera prioridade (ordem A, P1, P2, demais), carga, compatibilidade, proximidade das coordenadas e meta financeira. A prioridade deverá ser validada com a operação. As sugestões dependem de confirmação.
- O calendário permite arrastar o serviço exibido na célula detalhada e corrigir equipe/data pelos detalhes. O backend verifica a revisão, a equipe e os bloqueios existentes.
- A sugestão de rota usa distâncias geográficas em linha reta entre pontos existentes. Não calcula trânsito ou percurso rodoviário. Ordens sem coordenadas mantêm sua posição. A aplicação exige conferir e salvar a sequência.

## Atualizar sistema
O botão administrativo abaixo de Gestão reúne a consulta da Base de Dados, do Cadastro de serviços e das abas Indisponibilidades e Demandas Extras da planilha oficial.
1. Buscar alterações prepara uma prévia.
2. Aprovar diferenças nos registros existentes.
3. Confirmar atualiza a Base antes das programações e importa as ocorrências aprovadas. Conflitos são apresentados para revisão. A aba Demandas Extras Concluídas é derivada e não é importada novamente. Nenhuma linha ausente na origem é apagada.
Cada fase usa a transação correspondente. Se houver falha após uma fase, o resultado indica as fases concluídas e uma nova consulta permite retomar.

## Monitoramento
Central operacional apresenta memória do processo, CPU entre amostras, P95 das últimas respostas, requisições e erros internos, autenticações e sessões. O monitor registra amostras de recursos a cada cinco minutos. O agente acompanha também fila pendente, desligamentos sem SI e demandas extras atrasadas. As sugestões não modificam registros automaticamente.

## Validação
A suíte usa bancos temporários e servidor de loopback. A prova de concorrência usa seis trabalhadores e 24 consultas mistas. A avaliação de capacidade em volume equivalente à produção ainda precisa ser feita em homologação. Para reverter, utilizar o commit anterior, reconstruir o frontend e reiniciar o servidor após backup; os índices e eventos de segurança adicionados são compatíveis e não precisam ser apagados.
