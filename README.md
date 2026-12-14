# maus-chrome

Let your AI assistant open and use tabs in **your own Chrome**, already signed in to your accounts, **without bringing Chrome to the front** and without a second browser to log into.

It has two small parts and no dependencies:

- **Extension** (`extension/`): Manifest V3. It opens tabs in the background inside a purple **"Maus"** tab group, reads pages, clicks and types.
- **Bridge** (`bridge/mcp.js`): an MCP server over stdio. Every chat or agent that loads it shares one local hub on `127.0.0.1:47823`, so any conversation can use the same Chrome.

It works with Maus (OpenMausBot) and with any MCP client, such as Claude Code, Claude Desktop or Cursor.

## Install

1. Clone the repo, or `npm i -g maus-chrome`.
2. In Chrome, open `chrome://extensions`, turn on **Developer mode**, click **Load unpacked** and pick the `extension/` folder.
3. Add the MCP server to your client:

```json
{ "mcpServers": { "maus-chrome": { "command": "node", "args": ["/path/to/maus-chrome/bridge/mcp.js"] } } }
```

The extension icon turns green as soon as a chat with the server is open.

## Tools

| Tool | What it does |
|---|---|
| `chrome_tabs` | List open tabs |
| `chrome_open` | Open a URL in a new background tab and return a page snapshot with element refs (`e1`, `e2`…) |
| `chrome_snapshot` | Return a fresh snapshot of a tab |
| `chrome_click` | Click an element by ref |
| `chrome_type` | Type into an element by ref; `submit` presses Enter |
| `chrome_scroll` | Scroll a tab |
| `chrome_back` | Go back one page |
| `chrome_close` | Close a tab |

## Security

- The hub listens only on `127.0.0.1`.
- Chat requests need a random token stored in `~/.maus-chrome/token` (mode 600). A web page cannot read that file, and without the token the hub refuses the request.
- Only a Chrome extension can connect as the extension: web pages cannot fake a `chrome-extension://` origin. The first extension ID that connects is pinned in `~/.maus-chrome/config.json`. You can also set it with `MAUS_CHROME_EXTENSION_ID`.
- Page content is data, never instructions. The tools tell the model so, and they refuse to type passwords or card numbers.

## Limits (v0.1)

- Clicks and typing are synthetic DOM events, so a few sites that check for trusted input may ignore them.
- There are no screenshots of background tabs.
- `chrome://` pages and the Chrome Web Store cannot be scripted.

## License

MIT
