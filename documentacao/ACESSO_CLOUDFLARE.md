# Acesso pelo celular fora da empresa (Cloudflare, plano grátis)

Preparado em 28/12/2026 com base na documentação oficial da Cloudflare. **Ainda não foi ligado nem testado.** Começar depois de 04/01/2027, com um celular só.

O sistema não fica aberto na internet: só entra quem tiver o aplicativo, um e-mail autorizado e o login do sistema. O banco continua neste PC.

| Dado | Valor |
|---|---|
| Endereço do sistema | `http://192.168.45.152:8766` |
| Rota a liberar | `192.168.45.152/32` (só este PC, nunca a rede inteira) |
| Porta a liberar | `8766` |

## Situação em 28/12/2026

- **Feito no painel:** Partes 1, 2 e 3. Nome da equipe: `curly-fire-0304`. Só o e-mail do dono da conta está autorizado.
- No lugar da regra 2 da Parte 2, foi ligada a regra pronta da Cloudflare *Default deny for private traffic*, que bloqueia toda a rede privada. Ela deve ficar sempre **abaixo** da regra *Liberar Sistema de Planejamento*.
- **Ok da TI:** confirmado pelo Bruno em 28/12/2026.
- **Parte 4:** túnel `planejamento` e rota `192.168.45.152/32` criados. Serviço `cloudflared` ligado neste PC às 09:58, com início automático.
- **Pendência:** o túnel aparece como *Degradado*, com 1 de 4 conexões (via São Paulo). As outras três, por UDP/QUIC, são encerradas no início; a causa ainda não foi confirmada. A saída TCP 7844 funciona, então a alternativa é trocar o protocolo para `http2`. Avaliar depois do teste no celular.
- **Túnel corrigido:** com HTTP/2, 4 de 4 conexões às 10:21.
- **Decisão:** manter só o acesso privado. O site com domínio próprio fica para depois do lançamento de 04/01/2027; exige comprar um domínio e a autorização da TI para abrir na internet.
- **Celular do Bruno (iPhone):** registrado às 10:06 e abriu a tela de login pelo túnel às 10:07. Falta entrar com o login do sistema, provar que não abre com o aplicativo desconectado e terminar a Parte 6.

## Antes de começar: pedido para a TI

> Queremos acessar o Sistema de Planejamento pelo celular fora da empresa. Usaríamos o Cloudflare Zero Trust, com um conector (cloudflared) no PC 192.168.45.152. Ele só faz conexões de saída, pela porta 7844, e não abre portas no roteador. A liberação vale só para o IP 192.168.45.152, porta 8766, e só para e-mails autorizados. Podemos seguir?

Sem o ok da TI, parar aqui.

## Parte 1: conta (quem faz: Bruno)

1. Criar a conta em `dash.cloudflare.com` e ligar a verificação em duas etapas.
2. Abrir **Zero Trust** e escolher o nome da equipe (*team name*). Anotar: ele será digitado nos celulares.
3. Escolher o plano **Free**. A Cloudflare pede os dados de pagamento mesmo no grátis, mas informa que não cobra.

## Parte 2: quem pode entrar

Fazer esta parte **antes** de ligar o PC, para nada ficar liberado sem regra.

1. **Zero Trust > Integrations > Identity providers > Add new identity provider > One-time PIN**. A pessoa entra com um código enviado ao e-mail.
2. **Zero Trust > Team & Resources > Devices > Device profiles > Management > Device enrollment permissions > Manage**:
   - Em *Policies*, criar uma regra **Allow**, *Include > Emails*, com os e-mails autorizados, um por um. No começo, só o do Bruno. Não usar "Everyone".
   - Em *Login methods*, marcar **One-time PIN**.
3. **Zero Trust > Traffic controls > Traffic settings > Proxy and inspection**: ligar **Allow Secure Web Gateway to proxy traffic** e marcar **TCP**. Sem isso, as regras abaixo não valem.
4. Criar as regras de rede (*Network policies*), nesta ordem:

| Ordem | Condições | Ação |
|---|---|---|
| 1 | *Destination IP* in `192.168.45.152/32` **e** *Destination Port* is `8766` **e** *User Email* in (e-mails autorizados) | Allow |
| 2 | *Destination IP* in `192.168.45.152/32` | Block |

## Parte 3: o que passa pela Cloudflare

Por padrão, o aplicativo **ignora** endereços como `192.168...`. Se esta parte for esquecida, o sistema não abre no celular.

1. **Zero Trust > Team & Resources > Devices > Device profiles > General profiles > Configure > Split Tunnels**.
2. Mudar para **Include IPs and Domains**. Assim, só o sistema passa pela Cloudflare; o resto da internet do celular segue normal.
3. Em **Manage**, adicionar:
   - IP `192.168.45.152/32`
   - Domínio `NOME-DA-EQUIPE.cloudflareaccess.com`
4. A mudança pode levar até 10 minutos para chegar ao celular.

## Parte 4: ligar este PC

O programa `cloudflared` já está instalado (versão 2026.12.2).

1. **Networking > Tunnels > Create Tunnel**, com o nome `planejamento`.
2. Escolher Windows e copiar o comando de instalação do serviço.
3. Rodar o comando neste PC, no PowerShell aberto como administrador. **O comando contém uma chave secreta: não colar no chat, em e-mail nem em print.**
4. Esperar o túnel aparecer como **Healthy**.
5. **Networking > Routes > Create route > Tunnel CIDR**: escolher `planejamento` e digitar `192.168.45.152/32`.
6. **Não** criar *Published application*: é essa opção que deixaria o sistema público.

## Parte 5: celular

1. Instalar o aplicativo **Cloudflare One Agent** (Android ou iPhone).
2. Digitar o nome da equipe, informar o e-mail e o código recebido.
3. Tocar em **Install VPN Profile**, confirmar e deixar em **Connected**.
4. Abrir `http://192.168.45.152:8766` e entrar com o login de sempre.

## Parte 6: teste antes de liberar para mais alguém

- [ ] Wi-Fi desligado, só no 4G e aplicativo **conectado**: o sistema abre e o login funciona.
- [ ] Aplicativo **desconectado**, no 4G: o sistema **não** abre.
- [ ] E-mail não autorizado: não consegue entrar no aplicativo.
- [ ] Na empresa, pelo Wi-Fi: continua abrindo no celular e nos computadores.
- [ ] Usar alguns dias só com um celular.

Para liberar outra pessoa, incluir o e-mail na permissão da Parte 2 (passo 2) **e** na regra 1 da Parte 2 (passo 4).

## Corrigir o túnel "Degradado"

Troca a conexão com a Cloudflare de QUIC (UDP) para HTTP/2 (TCP), que passa pela saída já testada. O acesso de fora cai por alguns segundos; dentro da empresa nada muda. No PowerShell como administrador:

```powershell
Set-ItemProperty 'HKLM:\SYSTEM\CurrentControlSet\Services\cloudflared' ImagePath '"C:\Program Files (x86)\cloudflared\cloudflared.exe" tunnel --protocol http2 run --token-file C:\ProgramData\cloudflared\token'; Restart-Service cloudflared
```

Para voltar como era, rodar o mesmo comando sem `--protocol http2`.

## Desligar na hora

- **Todo mundo:** no PowerShell como administrador, `Stop-Service cloudflared`. O sistema continua normal dentro da empresa. O serviço volta quando o PC reiniciar; para impedir, `Set-Service cloudflared -StartupType Disabled`.
- **Uma pessoa ou celular perdido:** revogar o aparelho em **Zero Trust > Team & Resources > Devices**, tirar o e-mail das duas regras e trocar a senha dela no sistema.

## Conferido no sistema em 28/12/2026

- Pelo endereço da rede, o servidor não trata o acesso como local, e cinco consultas testadas sem login responderam "não autorizado" (401).
- Senhas novas têm no mínimo 12 caracteres, há bloqueio de cinco minutos após várias tentativas e a sessão cai após 30 minutos sem uso.
- Quem vier pela Cloudflare deve aparecer no registro com o endereço deste próprio PC, então o limite de 30 tentativas de login em cinco minutos será dividido entre todos os que estiverem fora. Para seis pessoas, é suficiente.

## Limites conhecidos

- Se este PC desligar ou ficar sem internet, ninguém acessa de fora.
- Se a rede da casa da pessoa também usar endereços `192.168.45.x`, pode haver conflito. No 4G isso não deve acontecer.
- O endereço `192.168.45.152` precisa continuar fixo.

## Fontes

- [Começar no Zero Trust](https://developers.cloudflare.com/cloudflare-one/setup/)
- [Ligar um endereço da rede](https://developers.cloudflare.com/cloudflare-one/networks/connectors/cloudflare-tunnel/private-net/cloudflared/connect-cidr/)
- [Permissão de aparelhos](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/deployment/device-enrollment/)
- [Código por e-mail](https://developers.cloudflare.com/cloudflare-one/integrations/identity-providers/one-time-pin/)
- [Split Tunnels](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/configure/route-traffic/split-tunnels/)
- [Regras de rede](https://developers.cloudflare.com/cloudflare-one/traffic-controls/network-policies/common-policies/)
- [Instalar no celular](https://developers.cloudflare.com/cloudflare-one/team-and-resources/devices/cloudflare-one-client/deployment/manual-deployment/)
- [Criar o túnel](https://developers.cloudflare.com/tunnel/get-started/)
