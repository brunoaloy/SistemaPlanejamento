# Sistema de Planejamento — V1.1.44

Aplicação interna para planejamento e acompanhamento operacional, com backend Python, interface React/TypeScript, banco SQLite e integração manual com Google Sheets.

> **Repositório de código:** este projeto não inclui banco de dados operacional nem credenciais. Crie um repositório **Private** no GitHub se o código for de uso interno.

## Conteúdo

- `backend/`: servidor Python e APIs.
- `src/`: interface React/TypeScript.
- `dados/`: diretório local do SQLite (o banco não é versionado).
- `documentacao/`: histórico de alterações, instruções e procedimentos.
- `integracoes/google_sheets/`: scripts auxiliares de integração.
- `ferramentas/`: utilitários locais de manutenção e testes.
- `secrets/`: diretório local para credenciais (conteúdo sensível ignorado pelo Git).

## Requisitos

- Windows 10/11 para os arquivos `.bat` fornecidos.
- Python 3.10 ou superior.
- Node.js LTS com npm.

## Preparar e executar no Windows

1. Clone o repositório ou extraia o pacote.
2. Abra a pasta `SistemaPlanejamento_V1_1_44`.
3. Execute `PREPARAR_INTERFACE.bat`. Ele instala as dependências Node com `npm ci` e compila a interface em `backend/dist/`.
4. Execute `INICIAR_SERVIDOR.bat`.
5. No primeiro uso de uma instalação vazia, abra `http://localhost:8766` no próprio computador servidor para configurar o administrador inicial.
6. Os demais computadores autorizados na rede acessam `http://IP-DO-SERVIDOR:8766`.

O servidor usa a porta `8766` nesta versão de teste. Mantenha a janela do servidor aberta enquanto o sistema estiver em uso.

## Controle da instalação no Windows

Na máquina que hospeda o servidor e o monitor pelo Agendador de Tarefas, abra `CONTROLAR_SISTEMA_PLANEJAMENTO.bat`.

- **P** pausa o servidor para manutenção. A pausa fica registrada mesmo após entrar novamente no Windows, e o monitor registra manutenção.
- **I** encerra a manutenção e confirma a retomada pela API.
- **B** cria um backup validado do SQLite em `dados/backups/`, inclusive com o servidor online.
- **V** mostra a situação do servidor, do monitor, do acesso e do último backup, além do endereço de rede e do commit da pasta.

## Banco de dados

O arquivo `dados/planejamento.db` é criado localmente pelo servidor e **não faz parte deste repositório**. Backups também devem permanecer fora do Git.

Para iniciar uma instalação de teste vazia, mantenha o diretório `dados` sem banco; o SQLite criará a estrutura ao iniciar. Para migrar dados existentes, faça backup e siga o procedimento documentado; nunca use a base de produção diretamente durante testes.

`ZERAR_DADOS_TESTE.bat` é uma ferramenta destrutiva para ambientes de teste. Ela faz backup antes de limpar dados operacionais. Confira a documentação e o resumo apresentado pelo utilitário antes de confirmar.

## Integração Google Sheets

A integração é manual e administrada pelo painel **Base de Dados**. O endereço da planilha é configurado no próprio sistema; este repositório não contém o ID da planilha de origem.

Para habilitar a leitura:

1. Habilite a Google Sheets API no projeto Google Cloud.
2. Crie uma Conta de Serviço e gere uma chave JSON.
3. Compartilhe a planilha de origem com o e-mail da Conta de Serviço, com permissão de Leitor.
4. Salve a chave apenas no computador servidor em `secrets/google_sheets_service_account.json`.
5. Execute `INSTALAR_DEPENDENCIAS_GOOGLE.bat` e reinicie o servidor.
6. Configure o link e o GID da aba no painel administrativo.

**Nunca** envie o JSON ao GitHub. Não torne a planilha pública para contornar permissões. Consulte `documentacao/google_sheets/CONFIGURAR_GOOGLE_SHEETS.txt`.

## Segurança

- Não versione `dados/`, `secrets/`, bancos SQLite, tokens ou arquivos de chave.
- Mantenha o repositório privado quando contiver lógica e documentação internas.
- Esta versão foi preparada para rede interna e usa HTTP. Não exponha a porta `8766` à internet. Para uso corporativo amplo, solicite à TI HTTPS/TLS, política de backup e revisão de segurança.
- Senhas são armazenadas com hash no backend; nunca inclua senhas reais em documentação, commits ou exemplos.

## Publicar pelo GitHub Desktop

1. Extraia o ZIP preparado em uma pasta permanente.
2. No GitHub Desktop, escolha **File → Add Local Repository**.
3. Se a pasta ainda não for um repositório Git, use **Create a Repository** e selecione a pasta extraída.
4. Confira a lista de alterações: `dados/planejamento.db`, backups, `node_modules` e `secrets/*.json` não devem aparecer.
5. Publique em **Private**.

Antes de cada commit, confira a aba Changes e nunca adicione arquivos ignorados manualmente.
