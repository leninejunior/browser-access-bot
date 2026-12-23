# Como contribuir

Problemas, ideias e pull requests são bem-vindos, em português ou inglês.

## Antes de começar

- **Problema ou ideia:** abra uma [issue](https://github.com/leninejunior/browser-access-bot/issues/new/choose). Nunca cole chaves, o arquivo `token` nem dados de outras pessoas.
- **Mudança grande:** abra uma issue primeiro, para combinar o caminho.

## Preparar

A ponte roda no Node 20 ou mais novo; para rodar os testes, use o Node 22 ou mais novo. O projeto não tem dependências, então não há `npm install`.

```bash
git clone https://github.com/leninejunior/browser-access-bot.git
cd browser-access-bot
npm run lint
npm test
```

Para testar no navegador, abra `chrome://extensions`, ligue o **Modo do desenvolvedor**, clique em **Carregar sem compactação** e escolha a pasta `extension`. Depois de mudar um arquivo dela, clique em ↻ no cartão. Se mudou algo em `bridge`, reinicie a ponte.

## Onde fica cada coisa

| Pasta | O que tem |
|---|---|
| `extension/` | A extensão e o painel lateral |
| `bridge/` | A ponte: central, MCP, linha de comando e chat do painel |
| `test/` | Testes |

Para o painel achar um agente novo, acrescente-o em `bridge/detect.js`.

## Regras do código

- Sem dependências novas, a não ser que não haja outro jeito.
- A ponte só escuta em `127.0.0.1`. Chaves nunca vão para o navegador nem para os registros.
- Um bot não mexe na aba de outro.
- Tem que servir para qualquer pessoa: nada de caminhos ou ajustes de um computador só.
- Correção de erro vem com um teste que falha sem ela, quando der para testar.

## Pull request

Um assunto por pull request. Conte o que muda, por quê e como você testou. Os testes rodam sozinhos no GitHub.

Ao participar, você concorda com o [Código de Conduta](CODE_OF_CONDUCT.md).
