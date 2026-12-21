# Obras e integração SIGA

## Acesso e operação

No cadastro de usuários, selecione Manutenção ou Obras. Contas anteriores recebem Manutenção por padrão. Administradores acessam ambos os módulos. A alteração de área encerra as sessões existentes. A autorização é aplicada pelo backend em todas as rotas, inclusive em chamadas diretas.

Obras consulta somente as oito abas selecionadas, usando a conta de serviço Google já instalada com permissão de leitura. Cada consulta é paginada e utiliza cache por 90 segundos. As oito abas continuam conectadas à planilha. A Programação_V2 permite cadastrar e editar programações no SQLite, com histórico e revisão de concorrência. O calendário semanal reúne os registros da planilha e as alterações locais. Se a linha original mudar na planilha, o registro local é sinalizado para revisão e preservado. As demais tabelas permanecem em consulta; as duas programações históricas possuem visualização semanal. Não há escrita para a planilha.

## Backups

O backup SQLite agora acompanha um arquivo com o mesmo nome e extensão .fotos.zip quando existem fotos SIGA. O arquivo contém originais e miniaturas presentes na referência do banco. O utilitário verifica a integridade de ambos antes de anunciar o backup como concluído. Para restauração, restaure o banco e extraia o arquivo de fotografias em dados/fotos_siga no ambiente isolado antes de validar as consultas. Não misture fotos e bancos de backups diferentes.

## HTTPS corporativo

O ambiente atual continua atendendo pela rede local. Para ativar TLS, a TI deve disponibilizar um nome DNS e certificado da empresa em um proxy reverso que preserve o cabeçalho Host externo e encaminhe solicitações para 127.0.0.1:8766. Configure o processo do servidor com PLANEJAMENTO_BIND_HOST=127.0.0.1 e PLANEJAMENTO_SECURE_COOKIES=1 somente depois de validar o proxy HTTPS. Atualize os endereços da extensão SIGA e as permissões de host para a URL corporativa aprovada. Configure o redirecionamento HTTP para HTTPS no proxy e restrinja o acesso direto ao backend. Faça login, logout, consulta e upload de fotos em homologação antes da alteração de infraestrutura.

## Rollback

Antes de reiniciar o servidor, faça um backup validado. Reverta os commits da atualização em ambiente de homologação, reconstrua a interface e reinicie os processos. A coluna area é aditiva. A versão anterior não aplica a separação de Obras: se precisar revertê-la, suspenda as contas de Obras antes de permitir acesso ao código antigo. Preserve o banco atual, os backups e fotos.
