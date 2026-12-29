# Extensão SIGA 1.3.0

> **Desativada em 29/12/2026.** O sistema não recebe mais dados do SIGA. As atividades e fotos já recebidas continuam no banco, em `dados/fotos_siga` e nos backups. Remova a extensão "Ponte SIGA" em `chrome://extensions`. O texto abaixo fica só como registro.

A captura de atividades e fotos usa uma fila persistente no IndexedDB do navegador. Um envio é considerado entregue somente após a API confirmar sucesso. O limite local é de 100 envios ou 80 MiB; o painel informa rejeições e envios pendentes. Se um envio for rejeitado por dados inválidos, permanece na fila e pode ser tentado novamente em Verificar agora. A extensão não repete pedidos de sincronização de atividades do SIGA. A lista visível mantém a consulta de atualização existente, com apenas um pedido em andamento.

A API usa o horário da captura para impedir que uma lista antiga sobrescreva um status mais recente. O painel da extensão mostra contagens dos últimos 30 dias. O Mapa permite filtrar concluídas sem foto ou sem retorno Executado no Planejamento. A conclusão do SIGA não gera retorno operacional automaticamente.

A atualização da extensão desempacotada exige recarregá-la no Chrome e recarregar a aba do SIGA. A chave e a configuração já salvas são mantidas. O envio utiliza apenas a API local autorizada. A fila fica na mesma origem da extensão e não deve ser apagada enquanto houver envios pendentes.

## 1.6.0: SIGA em segundo plano

De segunda a sexta, das 7h às 18h, a extensão mantém uma aba fixada do SIGA e a atualiza (F5 comum) quando a lista passa de 10 minutos. Ela não recarrega a aba que está à vista nem a que foi usada nos últimos 10 minutos. Depois de 3 atualizações sem lista, para e avisa.

O login é sempre da pessoa: a extensão não lê, guarda nem preenche a senha. Na tela de login ela mostra SAIU e um aviso; clicar no aviso abre a aba do SIGA. A opção "Manter o SIGA aberto em segundo plano", no painel da extensão, desliga tudo isso.

Funciona com o Chrome aberto neste computador. Para atualizar: `chrome://extensions`, botão de recarregar na Ponte SIGA.
