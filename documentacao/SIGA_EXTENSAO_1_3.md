# Extensão SIGA 1.3.0

A captura de atividades e fotos usa uma fila persistente no IndexedDB do navegador. Um envio é considerado entregue somente após a API confirmar sucesso. O limite local é de 100 envios ou 80 MiB; o painel informa rejeições e envios pendentes. Se um envio for rejeitado por dados inválidos, permanece na fila e pode ser tentado novamente em Verificar agora. A extensão não repete pedidos de sincronização de atividades do SIGA. A lista visível mantém a consulta de atualização existente, com apenas um pedido em andamento.

A API usa o horário da captura para impedir que uma lista antiga sobrescreva um status mais recente. O painel da extensão mostra contagens dos últimos 30 dias. O Mapa permite filtrar concluídas sem foto ou sem retorno Executado no Planejamento. A conclusão do SIGA não gera retorno operacional automaticamente.

A atualização da extensão desempacotada exige recarregá-la no Chrome e recarregar a aba do SIGA. A chave e a configuração já salvas são mantidas. O envio utiliza apenas a API local autorizada. A fila fica na mesma origem da extensão e não deve ser apagada enquanto houver envios pendentes.
