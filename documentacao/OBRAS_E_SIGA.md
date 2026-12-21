# Obras e integração SIGA

## Obras (integração suspensa)

O módulo Obras foi retirado da interface e as rotas foram desativadas. As tabelas preexistentes, dados e histórico do Git permanecem disponíveis para uma futura integração. O servidor atende exclusivamente ao fluxo de Manutenção.

## Backups

O backup SQLite agora acompanha um arquivo com o mesmo nome e extensão .fotos.zip quando existem fotos SIGA. O arquivo contém originais e miniaturas presentes na referência do banco. O utilitário verifica a integridade de ambos antes de anunciar o backup como concluído. Para restauração, restaure o banco e extraia o arquivo de fotografias em dados/fotos_siga no ambiente isolado antes de validar as consultas. Não misture fotos e bancos de backups diferentes.

## HTTPS corporativo

O ambiente atual continua atendendo pela rede local. Para ativar TLS, a TI deve disponibilizar um nome DNS e certificado da empresa em um proxy reverso que preserve o cabeçalho Host externo e encaminhe solicitações para 127.0.0.1:8766. Configure o processo do servidor com PLANEJAMENTO_BIND_HOST=127.0.0.1 e PLANEJAMENTO_SECURE_COOKIES=1 somente depois de validar o proxy HTTPS. Atualize os endereços da extensão SIGA e as permissões de host para a URL corporativa aprovada. Configure o redirecionamento HTTP para HTTPS no proxy e restrinja o acesso direto ao backend. Faça login, logout, consulta e upload de fotos em homologação antes da alteração de infraestrutura.

## Rollback

Antes de reiniciar o servidor, faça um backup validado. Reverta os commits da atualização em ambiente de homologação, reconstrua a interface e reinicie os processos. O módulo Obras deve ser reavaliado em homologação antes de ser reativado. Preserve o banco atual, os backups e fotos.
