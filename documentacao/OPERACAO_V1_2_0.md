# Operação da versão 1.2.0

- Backups SQLite são gerados antes da implantação e validados pelo próprio utilitário.
- Para conferir uma restauração, abra uma cópia do backup em ambiente isolado e execute PRAGMA integrity_check; valide também o login, calendário e relatórios.
- A Central operacional apresenta pendências, últimos registros do monitor, backup mais recente e alterações de perfil.
- Perfis com responsabilidade por equipes precisam de vínculo explícito. O administrador define as equipes de cada conta.
- A implantação de HTTPS depende de nome DNS e certificado corporativo aprovado pela TI. Configure um proxy reverso TLS, mantenha o backend acessível apenas ao proxy e configure cookies Secure quando o HTTPS estiver ativo.
- Para reverter a interface, restaure a cópia anterior de index.html e mantenha seus arquivos de assets. Para reverter o backend, utilize o commit anterior e reinicie a tarefa. Os campos e tabelas adicionados são compatíveis com a versão anterior. Reavalie as permissões antes de retornar a uma versão antiga.
- O monitor registra disponibilidade e inconsistências de dados. Ele tenta iniciar o serviço quando indisponível e respeita o arquivo de manutenção. A recuperação de processos bloqueados requer validação adicional.

