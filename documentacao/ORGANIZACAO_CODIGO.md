# Organização do Sistema de Planejamento

## Onde alterar

| Área | Ponto de entrada | Responsabilidade |
| --- | --- | --- |
| Aplicativo | `src/App.tsx` | Navegação, estado da sessão, telas e diálogos que ainda dependem do estado global. |
| Contas | `src/accounts/` | Login, cadastro, gestão de usuários, preferências da conta e visibilidade do menu. |
| Base | `src/database/` | Colunas, filtros da base, edição e integração com o Google Sheets. |
| Programação | `src/planning/` | Tipos de serviço, desligamentos, totais do calendário, pendências, lançamentos, sincronização e exportação SIPROG. |
| Componentes comuns | `src/shared/` | Filtros reutilizáveis, paginação, área de transferência, aparência e exibição de preços. |
| API | `backend/server.py` | Roteamento, validação de acesso, regras do servidor e transações com o banco. |

Para mudar o total do calendário, comece por `src/planning/calendarSummary.ts`.
As metas são avaliadas em `src/teamGoals.ts`. Os valores de entrada são em centavos.
A detecção de desligamento e de demandas sem programação fica em `src/planning/intervention.ts`.

Para incluir um campo de programação, confira primeiro `src/planning/models.ts`.
Importe os tipos diretamente desse arquivo para evitar dependências de volta para `App.tsx`.
O arquivo `src/accounts/permissions.ts` controla a apresentação do menu.
A autorização das operações continua no servidor.

## Como seguir uma requisição

1. Localize a URL em `Handler._get` ou `Handler.do_POST`. Verifique os controles aplicados antes de chegar à rota.
2. Siga a chamada ao método privado correspondente. Por exemplo, a consulta a `/api/services/data` chama `_get_services_data` e o lançamento em massa chama `_post_program_services_bulk`.
3. Se o método recebe a conexão `c`, o chamador já abriu o contexto do banco. Preserve o limite da transação.
4. Para PUT e DELETE, consulte `do_PUT` e `do_DELETE` diretamente.

O servidor permanece em um único arquivo porque os testes e o ensaio copiam esse arquivo para uma pasta temporária. Antes de distribuir o backend em pacotes, adapte também esses carregadores.

## Validação local no PowerShell

Execute a partir da raiz, com as dependências do projeto instaladas. Cada bloco é independente.

### Interface

```powershell
node --test tests/frontend.test.mjs
```

Os testes de componentes e regras usam o Vite sem abrir porta. Para verificar TypeScript e gerar uma compilação descartável, defina uma pasta nova. O Vite esvazia a pasta indicada e o destino padrão deste projeto é a interface em uso.

```powershell
$saida = Join-Path ([IO.Path]::GetTempPath()) ([guid]::NewGuid().ToString())
npm.cmd run build -- --outDir "$saida"
```

### Backend e recuperação

```powershell
Push-Location backend/tests
try {
    python -B -X utf8 -m unittest test_google_import
} finally {
    Pop-Location
}
```

A suíte simula também falhas de rede e erros internos. Confirme o resumo final e o código de saída.

### Ensaio com ordens fictícias

```powershell
python -B -X utf8 -c "from ferramentas import robo_ensaio as r; from pathlib import Path; import tempfile; r.OUTPUT=Path(tempfile.mkdtemp(prefix='ensaio-local-')); print(r.OUTPUT); raise SystemExit(r.main())" --semente 40127
```

O comando grava o relatório na pasta temporária impressa no terminal. Mantenha o comando sem o argumento `--banco` para gerar a massa fictícia. O ensaio usa loopback e a quantidade de ações pode variar entre rodadas.

## Revisão e reversão

Confira `git status -sb` e `git diff --check`. A compilação temporária não deve mudar `backend/dist`.
Para desfazer uma alteração já registrada, use `git revert <hash>` com a árvore limpa e comece pelo commit mais recente que dependa dela. Repita os testes após a reversão. Publicação e reinício são etapas separadas.
