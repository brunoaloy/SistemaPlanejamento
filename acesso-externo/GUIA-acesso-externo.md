# Acesso de fora da empresa — Cloudflare Tunnel

Este guia libera o Sistema de Planejamento para ser acessado **de qualquer lugar**,
com segurança, pelo endereço `https://planejamento.SEUDOMINIO`.

## Como funciona (resumo)
- O programa **cloudflared** (já instalado no servidor) faz uma conexão de **saída**
  até a Cloudflare. **Não abre nenhuma porta** no roteador nem na rede da empresa.
- O endereço externo vira **HTTPS** automático (tráfego criptografado).
- Antes de chegar ao sistema, a Cloudflare pede um **código por e-mail** (camada a mais),
  então só quem você autorizar consegue abrir a tela de login.

## O que custa
- A Cloudflare é **grátis** para uma equipe pequena.
- O único custo é um **domínio**: cerca de **R$ 40 a R$ 60 por ano**.
- Se em algum momento o painel pedir pagamento, **pare e me avise** — não deveria pedir.

## Antes de começar
- O computador servidor (DESKTOP-BLANF4U) precisa ficar **ligado, com o Windows aberto
  e com internet**. O acesso externo passa por ele.
- Dentro da empresa, continue usando o instalador normal (é mais rápido). O endereço
  externo é só para quem está fora.

---

# Passo a passo

## Parte 1 — Domínio e conta (uma vez só)

1. **Tenha um domínio.** Se não tiver, registre um barato (ex.: no `registro.br` um
   `.com.br`, ou em qualquer registrador). O nome pode ser qualquer um, curto.
2. Crie uma conta grátis em **dash.cloudflare.com**.
3. No painel, clique em **Add a site / Adicionar site** e informe o seu domínio.
   Escolha o plano **Free**.
4. A Cloudflare vai mostrar **2 servidores de nomes (nameservers)**. Entre no site do
   **registrador do domínio** e **troque os nameservers** pelos que a Cloudflare indicou.
   Pode levar de alguns minutos a algumas horas para ativar (a Cloudflare avisa por e-mail).

## Parte 2 — Criar o túnel

5. No painel, abra **Zero Trust** (na primeira vez ele pede para escolher um plano —
   escolha o **Free**).
6. Vá em **Networks → Tunnels → Create a tunnel → Cloudflared**.
   Dê o nome **planejamento** e clique em **Save**.
7. A tela mostra um comando de instalação com um **TOKEN** (um texto longo depois da
   palavra `install`). **Copie esse comando inteiro** (ou só o token).
8. **No computador servidor** (este), rode o atalho **`instalar-tunel.ps1`** que está
   nesta pasta: clique com o botão direito → **Executar com o PowerShell**, aceite o
   aviso de administrador, **cole o token** e tecle Enter.

   > Se preferir pela mão: abra o **PowerShell como administrador** e rode:
   > ```powershell
   > & "C:\Program Files (x86)\cloudflared\cloudflared.exe" service install COLE_O_TOKEN_AQUI
   > ```

9. Volte ao painel. O túnel deve aparecer como **HEALTHY / Conectado**.
10. Ainda no túnel, abra a aba **Public Hostname → Add a public hostname**:
    - **Subdomain:** `planejamento`
    - **Domain:** seu domínio
    - **Type:** `HTTP`
    - **URL:** `localhost:8766`
    - Clique em **Save**.

## Parte 3 — Proteger com login (importante)

11. Vá em **Zero Trust → Access → Applications → Add an application → Self-hosted**.
    - **Application name:** `Planejamento`
    - **Public hostname:** `planejamento.SEUDOMINIO`
    - Avance e **adicione uma policy**: nome `Equipe`, ação **Allow**, em **Include**
      escolha **Emails** e informe os e-mails das pessoas liberadas (só vocês).
    - Salve. O método de login **One-time PIN** (código por e-mail) já vem ligado.

## Pronto

De qualquer lugar, acesse **`https://planejamento.SEUDOMINIO`**:
1. A Cloudflare pede o **código enviado ao e-mail** autorizado.
2. Depois aparece a **tela de login do sistema**, com o usuário e a senha de sempre.

---

## Perguntas e problemas

- **Quem consegue entrar?** Só os e-mails que você colocou na policy da Parte 3.
  Para adicionar ou remover alguém, edite essa lista no painel.
- **Túnel aparece "DOWN":** confira se o servidor está ligado e com internet. O serviço
  **cloudflared** deve estar rodando (abra `services.msc` e procure por cloudflared).
- **Ao salvar algo deu "Origem da requisição não autorizada":** me avise. É um ajuste
  rápido no servidor para confiar nesse endereço (pelo que verifiquei, não deve ocorrer).
- **Desligar o acesso externo:** no painel, pause ou apague o túnel; ou, no servidor,
  rode em um PowerShell de administrador:
  ```powershell
  & "C:\Program Files (x86)\cloudflared\cloudflared.exe" service uninstall
  ```
- **Quero um ícone que já abra o endereço externo:** dá para gerar um instalador
  apontando para `https://planejamento.SEUDOMINIO`. É só me pedir.
