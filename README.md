# Browser Access Bot

![browser-access-bot](docs/img/banner.png)

> 💜 **Apoie o projeto:** PIX (chave aleatória) `db8c0b7c-879a-4ae2-b666-07c17645c041` · [mais detalhes](#apoie-o-projeto)

> Antes se chamava **maus-chrome** / **Maus no Chrome**. Quem já usava não precisa reinstalar: a pasta `~/.maus-chrome` e a variável `MAUS_CHROME_AGENT` continuam valendo, e os links antigos levam para cá.

**Para Maus, Muse, OpenBot, bots do Orca, Claude Code, Claude Desktop, Cursor, Codex, Windsurf, VS Code, Gemini CLI e qualquer outro bot.**

Deixe o seu assistente de IA abrir e usar abas no **seu próprio Chrome**, já logado nas suas contas, **sem trazer o Chrome para a frente**. Não é preciso logar num navegador separado.

Funciona com o Maus (OpenMausBot) e com qualquer bot ou app que aceite servidor MCP: Claude Code, Claude Desktop, Cursor, Codex, Windsurf, VS Code, Gemini CLI e outros. Vários bots podem usar o mesmo navegador ao mesmo tempo, cada um no seu grupo de abas.

[English](README.en.md)

![Como funciona](docs/img/como-funciona.png)

---

## Tutorial de instalação (manual, uns 5 minutos)

### Antes de começar

Você precisa de:
- **Google Chrome** (ou outro navegador baseado no Chrome: Edge, Brave, Arc).
- **Node.js 20 ou mais novo.** Para conferir, abra o Terminal e rode `node -v`. Se não tiver, baixe a versão LTS em https://nodejs.org.

### Passo 1: baixar o projeto

**Opção A, sem terminal (mais fácil):**
1. Baixe o arquivo pronto: **[browser-access-bot.zip](https://github.com/leninejunior/browser-access-bot/releases/latest/download/browser-access-bot.zip)**
2. Dê dois cliques no zip para descompactar.
3. Mova a pasta `browser-access-bot` para um lugar fixo, por exemplo `Documentos/browser-access-bot`.

**Opção B, com terminal:**
```bash
git clone https://github.com/leninejunior/browser-access-bot.git ~/browser-access-bot
```

> ⚠️ **Não apague nem mova essa pasta depois.** O Chrome carrega a extensão direto dela.

### Passo 2: instalar a extensão no Chrome

1. Na barra de endereço do Chrome, digite `chrome://extensions` e aperte Enter.
2. No canto superior direito, ligue o **Modo do desenvolvedor**.
3. Clique em **Carregar sem compactação** (ou *Load unpacked*).
4. Escolha a pasta **`extension`**, que fica dentro da pasta `browser-access-bot`. Escolha a pasta `extension`, e não a `browser-access-bot` inteira.
5. O cartão **Browser Access Bot** vai aparecer.

![Instalando a extensão em chrome://extensions](docs/img/extensoes.png)

Para deixar o ícone à mão, clique no quebra-cabeça 🧩 da barra do Chrome e fixe o 📌 do **Browser Access Bot**.

Enquanto nenhum app estiver conectado, o ícone mostra **off**. Isso é normal.

#### Usa o Microsoft Edge?

É igual, e dá para ter nos dois ao mesmo tempo:

1. No Edge, digite `edge://extensions` e aperte Enter.
2. Na coluna da esquerda, ligue o **Modo de desenvolvedor**.
3. Clique em **Carregar sem pacote** e escolha a mesma pasta **`extension`**.

Com a extensão no Chrome e no Edge, o assistente usa o Chrome por padrão. Para usar o Edge, é só pedir: **"abre google.com no meu Edge"**.

### Passo 3: ligar a ponte no seu app

A ponte é o arquivo `bridge/mcp.js`. Você vai precisar do **caminho completo** dele e do caminho do Node.

Para descobrir os dois, rode no Terminal:
```bash
which node                                 # ex.: /usr/local/bin/node
echo ~/browser-access-bot/bridge/mcp.js           # troque pelo lugar onde você salvou a pasta
```

Depois siga só a parte do seu app:

**Maus (OpenMausBot)**
1. Abra **Apps → Servidores MCP → Adicionar**.
2. Preencha assim:
   - Nome: `browser-access-bot`
   - Comando: o caminho do `node` (ex.: `/usr/local/bin/node`)
   - Argumento: o caminho do `mcp.js` (ex.: `/Users/voce/browser-access-bot/bridge/mcp.js`)
3. Salve. A ponte fica disponível para todos os seus bots. Para desligar em algum bot, vá nas configurações dele, em **Apps que pode usar**.

Atalho: você também pode pedir ao seu Maus em texto, por exemplo: *"adiciona o servidor MCP browser-access-bot com o comando /usr/local/bin/node e o argumento /Users/voce/browser-access-bot/bridge/mcp.js"*.

**Claude Code**
```bash
claude mcp add browser-access-bot --scope user -- node ~/browser-access-bot/bridge/mcp.js
```

**Claude Desktop**

Abra **Configurações → Desenvolvedor → Editar configuração** e coloque:
```json
{
  "mcpServers": {
    "browser-access-bot": { "command": "node", "args": ["/Users/voce/browser-access-bot/bridge/mcp.js"] }
  }
}
```
Depois feche e abra o Claude Desktop de novo.

**Cursor, Windsurf e Gemini CLI**

Use o mesmo bloco JSON do Claude Desktop, no arquivo de cada um:

| App | Arquivo |
|---|---|
| Cursor | `~/.cursor/mcp.json` |
| Windsurf | `~/.codeium/windsurf/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` |

**Muse (terminal)**
```bash
muse mcp add browser-access-bot --user -- node ~/browser-access-bot/bridge/mcp.js --name Muse
```
Abra uma conversa nova depois. Vale só para o `muse` no terminal: o **app Muse** para Mac não lê essa configuração e usa a extensão própria da Meta para o Chrome.

**Codex**

No arquivo `~/.codex/config.toml`:
```toml
[mcp_servers.browser-access-bot]
command = "node"
args = ["/Users/voce/browser-access-bot/bridge/mcp.js"]
```

**VS Code (Copilot)**

No arquivo `.vscode/mcp.json` do projeto:
```json
{
  "servers": {
    "browser-access-bot": { "type": "stdio", "command": "node", "args": ["/Users/voce/browser-access-bot/bridge/mcp.js"] }
  }
}
```

**Qualquer outro bot**

Se o bot aceita servidor MCP por linha de comando, o comando é `node` e o argumento é o caminho do `mcp.js`. Para escolher o nome que aparece no grupo de abas, acrescente `--name "Nome do bot"` depois do caminho.

**Bots sem MCP: linha de comando**

Muse, OpenBot, bots do Orca, scripts… qualquer bot que consiga rodar um comando no terminal usa o navegador assim:

```bash
node ~/browser-access-bot/bridge/cli.js open https://google.com --name "Meu bot"
node ~/browser-access-bot/bridge/cli.js type 123 e4 "clima hoje" --submit --name "Meu bot"
node ~/browser-access-bot/bridge/cli.js tabs
```

| Comando | O que faz |
|---|---|
| `tabs` | Lista as abas |
| `open <endereço>` | Abre numa aba nova em segundo plano e mostra a página |
| `snapshot <aba>` | Lê a página de novo |
| `click <aba> <ref>` | Clica (ref = e1, e2… da leitura) |
| `type <aba> <ref> "texto"` | Escreve; `--submit` aperta Enter |
| `press <aba> <tecla>` | Aperta Enter, Tab, setas… |
| `screenshot <aba> arquivo.jpg` | Salva um print |
| `errors <aba>` | Erros do console e chamadas de rede que falharam; `--clear` limpa depois de ler |
| `check <aba> [endereço]` | Prova de tela: recarrega, junta os erros e salva um print (`--out tela.jpg`) |
| `eval <aba> "código"` | Roda JavaScript |
| `wait <aba> "texto"` | Espera o texto aparecer |
| `scroll <aba> [pixels]`, `back <aba>`, `close <aba>` | Rola, volta, fecha |

Opções: `--name "Nome do bot"` (ou a variável `BROWSER_ACCESS_BOT_AGENT`), `--browser edge`, `--json` (resposta em JSON, bom para scripts). Se a ponte ainda não estiver rodando, o comando liga sozinho. Para ver tudo: `node ~/browser-access-bot/bridge/cli.js help`.

### Vários bots ao mesmo tempo

Pode ligar a ponte em quantos bots quiser. Todos usam o mesmo navegador, com os seus logins:

- **Cada bot tem o seu grupo de abas**, com o nome dele: "Maus" (roxo), "Claude Code", "Cursor"… Você vê de longe quem abriu o quê.
- **Cada bot só mexe nas abas dele** e nas suas (as que estão fora de grupo). As abas de outro bot ele só consegue olhar.
- **O nome vem sozinho** do app que conectou. Para trocar, use `--name "Outro nome"`.
- **Fica registrado quem fez o quê** no arquivo `~/.browser-access-bot/activity.log`: hora, bot, navegador, ação, aba e o endereço aberto. O texto digitado nunca é gravado.

### Passo 4: testar

1. Abra uma conversa nova no seu app.
2. Peça: **"abre google.com no meu Chrome e pesquisa clima"**.
3. Confira o resultado:
   - O ícone da extensão sai do **off**.
   - Uma aba nova aparece num grupo com o nome do seu bot (no Maus, o grupo roxo **Maus**).
   - O Chrome continua atrás, e você continua na aba em que estava.

![Aba do assistente no grupo Maus](docs/img/grupo.png)

Na primeira vez que o assistente clicar ou digitar, o Chrome mostra uma faixa: **"Browser Access Bot começou a depurar este navegador"**. É o aviso padrão do Chrome quando uma extensão controla páginas de verdade, igual ao de outras extensões de IA. Pode deixar aberta. Se você clicar em **Cancelar**, a extensão para de controlar até a próxima ação.

---

## Chat ao lado da página

![Chat do agente ao lado da página](docs/img/painel.png)

Clique no ícone da extensão e converse com o seu agente sem sair da página.

- **Uma conversa por aba.** O painel abre só na aba em que você clicou. Cada aba guarda a sua conversa.
- **O agente sabe onde você está.** Cada mensagem leva o endereço e o título da aba, e ele age nela.
- **Pode escrever enquanto ele responde.** A mensagem entra na fila e vai em seguida.
- **Você autoriza no próprio chat.** Quando o agente pede permissão, os botões aparecem na conversa.

### Ligar o seu agente

O painel precisa da ponte rodando. Ela liga junto com o seu app (passo 3) ou com `node ~/browser-access-bot/bridge/serve.js`.

**Agentes de linha de comando:** o painel acha sozinho os que estão instalados no computador (Claude Code, Codex, Gemini, OpenCode, Muse, Kilo, Qwen, Goose, Auggie, Cursor, Qoder, Droid, Kiro, Copilot, Amp) e já os mostra na lista, com o login que cada um já tem. Os que falam o [Agent Client Protocol](https://agentclientprotocol.com) conversam direto; os outros entram como **CLI de uma resposta**: cada mensagem roda o comando uma vez, com a conversa recente junto. Tirou um da lista? Ele não volta sozinho. Qualquer outro CLI também entra: em **⚙**, escolha **CLI de uma resposta** e informe o comando (a mensagem vai no fim, ou onde estiver `{prompt}`). Para ver o que foi achado: `node ~/browser-access-bot/bridge/cli.js agents`.

**Claude Desktop** não aparece na lista: ele não tem modo de linha de comando para conversar com o painel. Ele usa o navegador pelo MCP (veja o passo 3) e conversa no próprio app.

**Central ligada sempre:** rode uma vez `node ~/browser-access-bot/bridge/cli.js autostart` (macOS). Assim a extensão reconecta sozinha depois que o computador reinicia, sem esperar um bot abrir.

**Maus (OpenMausBot):** em **⚙ → + Maus**, informe o id do bot e a chave da Bot API dele. A conversa fica sincronizada: o que você escreve no painel aparece no app, e o que continua no app aparece no painel.

**Agente que recebe mensagens num endereço local:**
```bash
node ~/browser-access-bot/bridge/cli.js link "Meu agente" http://127.0.0.1:PORTA/caminho
```
Cada mensagem chega nesse endereço como `{ conversa, mensagem, aba }`. O agente responde com a ferramenta `painel_responder`, usando o mesmo valor de `conversa`.

---

## O que o assistente consegue fazer

| Ferramenta | O que faz |
|---|---|
| `chrome_tabs` | Lista as abas abertas |
| `chrome_open` | Abre um endereço numa aba nova em segundo plano e devolve o retrato da página |
| `chrome_snapshot` | Lê de novo a página |
| `chrome_click` | Clica num botão ou link |
| `chrome_type` | Escreve num campo; com `submit`, aperta Enter |
| `chrome_upload` | Anexa arquivos do computador num campo de arquivo, sem abrir a janela do sistema |
| `chrome_press` | Aperta uma tecla de verdade: Enter, Tab, setas… |
| `chrome_screenshot` | Tira print da aba, mesmo em segundo plano |
| `chrome_errors` | Lê os erros da aba, como no DevTools: console, exceções e chamadas de rede que falharam |
| `chrome_check` | Prova de tela: recarrega, junta os erros e tira o print |
| `chrome_eval` | Roda JavaScript na página |
| `chrome_wait` | Espera um texto aparecer |
| `chrome_scroll` | Rola a página |
| `chrome_back` | Volta uma página |
| `chrome_close` | Fecha uma aba |
| `chrome_handoff` | Para e chama você para um passo que só uma pessoa faz (CAPTCHA, login, código) |
| `painel_responder` | Responde no chat do painel (para agentes ligados com `link`) |

Todas aceitam `browser: "edge"` para trabalhar no Edge. Sem isso, usam o Chrome.

Em `chrome_tabs`, o nome entre colchetes é o bot dono da aba; "sua" quer dizer que a aba é do bot que perguntou.

## Desafios de login (CAPTCHA)

A extensão **não resolve nem contorna** CAPTCHA, "não sou um robô", Cloudflare ou verificações parecidas. Quando uma página tem um desafio desses, o retrato da página avisa com ⚠ e o bot chama você:

- aparece uma faixa roxa no topo da aba: "🤖 *Bot* precisa de você: …", com o botão **Pronto, pode continuar**;
- chega uma notificação do Chrome (clique nela para ir direto à aba) e o ícone da extensão mostra "!";
- o bot espera até você clicar em Pronto ou até o desafio sumir da página, e depois continua sozinho.

Cada espera dura até uns 4 minutos; se você ainda não terminou, a faixa fica lá e o bot pode chamar de novo. Pela linha de comando: `browser-access-bot handoff <aba> "resolva o CAPTCHA"`.

## Provar telas com erro

Peça: **"prova essa tela"** ou **"vê por que esse botão não funciona"**.

- `chrome_check` recarrega a página e devolve os erros de JavaScript (com arquivo e linha), as chamadas que falharam (404, 500, CORS…) e um print.
- `chrome_errors` serve para erros que só aparecem depois de uma ação: a primeira chamada liga a gravação, o bot repete a ação e lê de novo.

Cabeçalhos, cookies e o que foi enviado nas chamadas nunca são lidos. Das respostas, só vem um trecho curto, e só das que deram erro. Senhas, tokens, e-mails e CPFs reconhecidos são ocultados, mas um dado em formato incomum ainda pode aparecer. Erros dentro de iframes de outros sites podem não ser capturados.

## Atualizar

1. Baixe o [zip mais novo](https://github.com/leninejunior/browser-access-bot/releases/latest/download/browser-access-bot.zip) e troque os arquivos dentro da **mesma pasta**, ou rode `git pull` nela.
2. Em `chrome://extensions`, clique em ↻ no cartão **Browser Access Bot**.
3. Reinicie o app, ou só abra uma conversa nova.

## Se algo não funcionar

| Sintoma | O que fazer |
|---|---|
| Ícone continua **off** | A ponte não está rodando. Confira os caminhos do passo 3 e abra uma conversa nova no app. |
| Depois de reiniciar o computador, a extensão fica desconectada | Rode `node ~/browser-access-bot/bridge/cli.js autostart` uma vez. |
| "A extensão não está conectada" | Em `chrome://extensions`, confira se o **Browser Access Bot** está ligado e clique em ↻. |
| Erro de `node` no app | Use o caminho completo do Node (`which node`), não só `node`. |
| Trocou a extensão de pasta ou reinstalou e não conecta mais | Apague o arquivo `~/.browser-access-bot/config.json` e abra uma conversa nova. Por segurança, a ponte só aceita a primeira extensão que se conectou. |
| O painel não abre ou não responde | Atualize a extensão em ↻ e clique de novo no ícone. Se a bolinha no topo do painel estiver cinza, a ponte não está rodando. |
| Um site não aceita o clique | Peça para o assistente usar `chrome_press` com Enter, ou tentar de novo depois de ler a página. |
| Páginas `chrome://` e a Chrome Web Store | O Chrome não deixa nenhuma extensão controlar essas páginas. |

## Segurança

- A ponte só escuta no próprio computador (`127.0.0.1`). Nada fica exposto na rede.
- Cada pedido precisa de uma chave aleatória guardada em `~/.browser-access-bot/token`, que só o seu usuário pode ler. Sites não conseguem ler essa chave.
- Só a extensão consegue se conectar como extensão. Uma página da web não consegue se passar por ela.
- Um bot não mexe nas abas de outro bot.
- As conversas do painel e as chaves dos agentes ficam só no seu computador, em `~/.browser-access-bot`, em arquivos que só o seu usuário lê. A chave nunca vai para o navegador.
- O registro `~/.browser-access-bot/activity.log` só pode ser lido pelo seu usuário e nunca guarda o que foi digitado.
- O assistente é orientado a tratar o conteúdo das páginas como dado, nunca como ordem, e a não digitar senhas nem dados de cartão.

## Contribuir

Veja o [guia de contribuição](CONTRIBUTING.md) e o [Código de Conduta](CODE_OF_CONDUCT.md).

## Apoie o projeto

O Browser Access Bot é gratuito e de código aberto. Se ele te ajuda, você pode apoiar com qualquer valor pelo **PIX** (chave aleatória):

```
db8c0b7c-879a-4ae2-b666-07c17645c041
```

Obrigado! 💜

## Licença

MIT. Pode usar, mudar e redistribuir à vontade.
