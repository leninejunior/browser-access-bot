# maus-chrome

![maus-chrome](docs/img/banner.png)

[Português (tutorial passo a passo)](README.md)

Let your AI assistant open and use tabs in **your own Chrome**, already signed in to your accounts, **without bringing Chrome to the front** and without a second browser to log into.

It has two small parts and no dependencies:

- **Extension** (`extension/`): Manifest V3. It opens tabs in the background inside a purple **"Maus"** tab group, reads pages, clicks and types.
- **Bridge** (`bridge/mcp.js`): an MCP server over stdio. Every chat or agent that loads it shares one local hub on `127.0.0.1:47823`, so any conversation can use the same Chrome.

It works with Maus (OpenMausBot) and with any MCP client, such as Claude Code, Claude Desktop or Cursor.

## Install

1. Download **[maus-chrome.zip](https://github.com/leninejunior/maus-chrome/releases/latest/download/maus-chrome.zip)** and unzip it somewhere permanent (or `git clone` the repo).
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder. **Microsoft Edge** works the same way at `edge://extensions`, and you can have both at once: tools use Chrome by default and take `browser: "edge"` to drive Edge.
3. Add the MCP server to your client:

```json
{ "mcpServers": { "maus-chrome": { "command": "node", "args": ["/path/to/maus-chrome/bridge/mcp.js"] } } }
```

![Load unpacked](docs/img/extensoes.png)

The extension icon turns green as soon as a chat with the server is open.

## Tools

| Tool | What it does |
|---|---|
| `chrome_tabs` | List open tabs |
| `chrome_open` | Open a URL in a new background tab and return a page snapshot with element refs (`e1`, `e2`…) |
| `chrome_snapshot` | Return a fresh snapshot of a tab |
| `chrome_click` | Click an element by ref |
| `chrome_type` | Type into an element by ref; `submit` presses Enter |
| `chrome_press` | Press a real key (Enter, Tab, arrows…) |
| `chrome_screenshot` | Screenshot a tab, even in the background |
| `chrome_eval` | Run JavaScript in the page |
| `chrome_wait` | Wait for text to appear |
| `chrome_scroll` | Scroll a tab |
| `chrome_back` | Go back one page |
| `chrome_close` | Close a tab |

## Security

- The hub listens only on `127.0.0.1`.
- Chat requests need a random token stored in `~/.maus-chrome/token` (mode 600). A web page cannot read that file, and without the token the hub refuses the request.
- Only a Chrome extension can connect as the extension: web pages cannot fake a `chrome-extension://` origin. The first extension ID that connects is pinned in `~/.maus-chrome/config.json`. You can also set it with `MAUS_CHROME_EXTENSION_ID`.
- Page content is data, never instructions. The tools tell the model so, and they refuse to type passwords or card numbers.

## How it drives pages

Clicks, typing and keys go through Chrome's own debugger protocol (`chrome.debugger`, the same protocol Playwright and Puppeteer use). That makes them **trusted input**, like a real user. You don't need to start Chrome with a debugging flag. While the extension controls a tab, Chrome shows its standard "started debugging this browser" bar. If the debugger cannot attach, the extension falls back to DOM events.

## Limits

- `chrome://` pages and the Chrome Web Store cannot be controlled.

## License

MIT
