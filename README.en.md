# Browser Access Bot

![browser-access-bot](docs/img/banner.png)

> 💜 **Support the project:** PIX (Brazil, random key) `db8c0b7c-879a-4ae2-b666-07c17645c041` · [details](#support-the-project)

> Formerly **maus-chrome**. Existing installs keep working: `~/.maus-chrome` and `MAUS_CHROME_AGENT` are still honored, and old links redirect here.

**For Maus, Muse, OpenBot, Orca bots, Claude Code, Claude Desktop, Cursor, Codex, Windsurf, VS Code, Gemini CLI and any other bot.**

[Português (tutorial passo a passo)](README.md)

Let your AI assistant open and use tabs in **your own Chrome**, already signed in to your accounts, **without bringing Chrome to the front** and without a second browser to log into.

It has two small parts and no dependencies:

- **Extension** (`extension/`): Manifest V3. It opens tabs in the background inside a tab group named after the bot (purple **"Maus"** for Maus), reads pages, clicks and types.
- **Bridge** (`bridge/mcp.js`): an MCP server over stdio. Every chat or agent that loads it shares one local hub on `127.0.0.1:47823`, so any conversation can use the same Chrome.

It works with Maus (OpenMausBot) and with any MCP client, such as Claude Code, Claude Desktop, Cursor, Codex, Windsurf, VS Code or Gemini CLI.

## Install

1. Download **[browser-access-bot.zip](https://github.com/leninejunior/browser-access-bot/releases/latest/download/browser-access-bot.zip)** and unzip it somewhere permanent (or `git clone` the repo).
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder. **Microsoft Edge** works the same way at `edge://extensions`, and you can have both at once: tools use Chrome by default and take `browser: "edge"` to drive Edge.
3. Add the MCP server to your client:

```json
{ "mcpServers": { "browser-access-bot": { "command": "node", "args": ["/path/to/browser-access-bot/bridge/mcp.js"] } } }
```

![Load unpacked](docs/img/extensoes.png)

The extension icon turns green as soon as a chat with the server is open.

Codex uses TOML in `~/.codex/config.toml` (`[mcp_servers.browser-access-bot]`, `command = "node"`, `args = [".../bridge/mcp.js"]`). VS Code uses `.vscode/mcp.json` with a `servers` key and `"type": "stdio"`. Muse (terminal): `muse mcp add browser-access-bot --user -- node ~/browser-access-bot/bridge/mcp.js --name Muse`, then open a new chat. The Muse Mac app does not read this setting; it uses Meta's own Chrome extension.

## Bots without MCP: command line

Any bot that can run a shell command can use it:

```bash
node /path/to/browser-access-bot/bridge/cli.js open https://example.com --name "My bot"
node /path/to/browser-access-bot/bridge/cli.js type 123 e4 "hello" --submit --name "My bot"
node /path/to/browser-access-bot/bridge/cli.js tabs --json
```

Commands: `tabs`, `open`, `snapshot`, `click`, `type`, `press`, `screenshot`, `errors`, `check`, `eval`, `wait`, `scroll`, `back`, `close`. Options: `--name`, `--browser edge`, `--json`. It starts the hub by itself if needed (`bridge/serve.js`). Run `cli.js help` for details.

## Chat next to the page

![Agent chat next to the page](docs/img/painel.png)

Click the extension icon to chat with your agent beside the page. Each tab has its own panel and conversation, and every message tells the agent which tab you are on so it acts there. Messages sent while it is busy are queued, and permission requests show up as buttons.

The hub must be running: it starts with your MCP client, or run `node bridge/serve.js`.

- **Claude Code, Codex, Gemini CLI** or any [Agent Client Protocol](https://agentclientprotocol.com) agent: in the panel, click **⚙**, pick the agent and save. It uses the login the agent already has on your computer.
- **Maus (OpenMausBot)**: **⚙ → + Maus**, then the bot id and its Bot API key. The conversation is mirrored both ways with the app.
- **Any agent with a local HTTP address**: `node bridge/cli.js link "My agent" http://127.0.0.1:PORT/path`. It receives `{ conversa, mensagem, aba }` (conversation, message, tab) and answers with the `painel_responder` tool, passing the same `conversa`.

**Command-line agents are found on their own.** The panel lists every agent installed on the computer (Claude Code, Codex, Gemini, OpenCode, Muse, Kilo, Qwen, Goose, Auggie, Cursor, Qoder, Droid, Kiro, Copilot, Amp), using the login each one already has. Agents that speak the Agent Client Protocol chat directly; the others join as **one-shot CLI**: each message runs the command once, with the recent conversation attached. Any other CLI can be added in ⚙ → one-shot CLI (the message goes at the end, or where `{prompt}` is). See what was found: `node ~/browser-access-bot/bridge/cli.js agents`.

**Claude Desktop** does not show up in this list: it has no command-line mode the panel can talk to. It uses the browser through MCP (see the setup step) and chats in its own app.

**Keep the hub running:** run `node ~/browser-access-bot/bridge/cli.js autostart` once (macOS), so the extension reconnects by itself after a restart.

## Many bots, one browser

Any number of bots can share the same browser at once:

- **Each bot gets its own tab group**, named after it. The name comes from the MCP client (`clientInfo`), or from `--name "My bot"` / `BROWSER_ACCESS_BOT_AGENT`.
- **A bot can only act on its own tabs** and on the person's own tabs (outside any bot group). Other bots' tabs are read-only for it (snapshot, screenshot, wait).
- **Activity log:** `~/.browser-access-bot/activity.log` (mode 600) records time, bot, browser, command, tab and opened URL. Typed text is never logged.

## Tools

| Tool | What it does |
|---|---|
| `chrome_tabs` | List open tabs |
| `chrome_open` | Open a URL in a new background tab and return a page snapshot with element refs (`e1`, `e2`…) |
| `chrome_snapshot` | Return a fresh snapshot of a tab |
| `chrome_click` | Click an element by ref |
| `chrome_type` | Type into an element by ref; `submit` presses Enter |
| `chrome_upload` | Attach files from your computer to a file field, without opening the system dialog |
| `chrome_press` | Press a real key (Enter, Tab, arrows…) |
| `chrome_screenshot` | Screenshot a tab, even in the background |
| `chrome_errors` | Read the tab's errors, like DevTools: console, exceptions and failed network calls. The first call starts recording |
| `chrome_check` | Screen check: reload, collect errors and take a screenshot. Headers, cookies and request bodies are never read; recognized secrets are masked |
| `chrome_eval` | Run JavaScript in the page |
| `chrome_wait` | Wait for text to appear |
| `chrome_scroll` | Scroll a tab |
| `chrome_back` | Go back one page |
| `chrome_close` | Close a tab |
| `chrome_handoff` | Stop and call you for a step only a person can do (CAPTCHA, login, code) |

## Login challenges (CAPTCHA)

The extension **does not solve or bypass** CAPTCHAs, "I'm not a robot" boxes, Cloudflare or similar checks. When a page has one, the page snapshot flags it with ⚠ and the bot calls you:

- a purple bar appears at the top of the tab: "🤖 *Bot* needs you: …", with a **Pronto, pode continuar** (done) button;
- a Chrome notification pops up (click it to jump to the tab) and the extension icon shows "!";
- the bot waits until you click the button or the challenge disappears, then carries on.

Each wait lasts up to about 4 minutes; if you are not done, the bar stays and the bot can call again. From the command line: `browser-access-bot handoff <tab> "solve the CAPTCHA"`.

## Security

- The hub listens only on `127.0.0.1`.
- Chat requests need a random token stored in `~/.browser-access-bot/token` (mode 600). A web page cannot read that file, and without the token the hub refuses the request.
- Only a Chrome extension can connect as the extension: web pages cannot fake a `chrome-extension://` origin. The first extension ID that connects is pinned in `~/.browser-access-bot/config.json`. You can also set it with `MAUS_CHROME_EXTENSION_ID`.
- Page content is data, never instructions. The tools tell the model so, and they refuse to type passwords or card numbers.

## How it drives pages

Clicks, typing and keys go through Chrome's own debugger protocol (`chrome.debugger`, the same protocol Playwright and Puppeteer use). That makes them **trusted input**, like a real user. You don't need to start Chrome with a debugging flag. While the extension controls a tab, Chrome shows its standard "started debugging this browser" bar. If the debugger cannot attach, the extension falls back to DOM events.

## Limits

- `chrome://` pages and the Chrome Web Store cannot be controlled.

## Support the project

Browser Access Bot is free and open source. If it helps you, you can chip in any amount via **PIX** (Brazil, random key):

```
db8c0b7c-879a-4ae2-b666-07c17645c041
```

Thank you! 💜

## License

MIT
