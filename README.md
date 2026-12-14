# dsh-plugin-proxy — runtime-switchable outbound proxy for DSH

**中文说明见 [README.zh.md](README.zh.md)。**

[![DSH Market](https://raw.githubusercontent.com/2BingLing/dsh-market/master/assets/readme/badge-listed-en.svg)](https://dsh.market/)

<div>
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-green" alt="license"></a>
  <a href="https://github.com/awesome-dsh-plugin/awesome-dsh-plugin"><img src="https://awesome-dsh-plugin.com/badge.svg" alt="Awesome"></a>
  <a href="https://nodejs.org"><img src="https://img.shields.io/badge/node-20%2B-blue" alt="node"></a>
  <a href="test/"><img src="https://img.shields.io/badge/tests-32%20passed-success" alt="tests"></a>
  <a href="https://github.com/1624318455/dsh-plugin-proxy"><img src="https://img.shields.io/github/stars/1624318455/dsh-plugin-proxy" alt="stars"></a>
  <a href="https://github.com/1624318455/dsh-plugin-proxy/commits/master"><img src="https://img.shields.io/github/last-commit/1624318455/dsh-plugin-proxy" alt="last commit"></a>
</div>

![demo: editing the configuration reroutes every outbound request instantly](docs/assets/proxy-switch-demo.gif)

*(The recording predates the Settings card and edits the old settings section;
the same live fields now live under Settings → General, with the same effect.)*

`@memef1f1y/dsh-plugin-proxy` is a DeepSeek Harness plugin that routes **every
in-process outbound request** — LLM providers, `web_search` / `web_fetch`,
streamable-http MCP — through an HTTP(S) CONNECT or SOCKS5 proxy, and lets
you **flip the proxy on, off, or to another server at runtime**, with zero
restarts, by editing the plugin's live profile config (hot-committed by the
Loader without remounting the plugin) or the web settings card. On DSH ≤ 0.1.x
the plugin falls back to the `$DSH_HOME/settings.yaml` section and hot-reloads
it the same way — both channels drive one engine. The demo above is a real
recording: `node scripts/demo.mjs` after install.

## Features

- **Runtime switching** — `direct` / `system` / `manual` routing flips on
  every save; retired dispatchers close gracefully (force-destroyed after
  30 s), so old keep-alive connections actually go away.
- **Web settings card** — the same fields are editable under **Settings →
  General**, bilingual (zh/en), no restart either way.
- **Both config channels** — volatile profile config on new releases (the
  Loader commits edits into the running reference), the settings section on
  old ones; `engines.dsh` still starts at 0.1.2-rc.1, so no forced upgrade.
- **Single matcher for both protocols** — HTTP and SOCKS5 share one
  `RoutingDispatcher`, so `noProxy` semantics are identical on both legs.
- **Child-process follow-along** — `exportEnv` (default on) publishes
  `HTTP(S)_PROXY` / `NO_PROXY` to processes spawned after the switch
  (bash-tool `curl`/`git`, stdio MCP servers) without clobbering values you
  set yourself; everything is restored on disable/unload.

## Requirements

- DSH (DeepSeek Harness) ≥ 0.1.2-rc.1; verified on **0.3.0-rc.1**.
- Node.js ≥ 20 (DSH 0.3.x itself requires Node 24.22.3+).
- A reachable HTTP(S) or SOCKS5 proxy when `mode: manual`.

## Install

**From the plugin market** (recommended, once listed): in DSH open
**Settings → Plugin Market**, search `dsh-plugin-proxy`, one-click install.

**From GitHub**:

```sh
dsh plugin --profile <name> add github:1624318455/dsh-plugin-proxy
```

**From npm**:

```sh
dsh plugin --profile <name> add @memef1f1y/dsh-plugin-proxy
```

**Verify**: restart `dsh web` once, open **Settings → General**, switch to
Manual and enter a proxy URL. The value lands in the profile patch
immediately, and the `dsh-proxy:` log line reports the route.

## Use

Two editors, one live config: the **Settings → General** card, or the profile's
`cordis.patch.yml` (saves apply immediately, no remount):

```yaml
- id: dsh-proxy
  config:
    mode: manual                         # direct | system | manual
    proxy: socks5://127.0.0.1:1080       # manual only — http://…, https://…,
                                         # socks5://user:pass@host:1080, socks5h://…
    noProxy:                             # manual only — optional bypass list
      - localhost
      - .internal.example
      - registry.corp:443
    exportEnv: true                      # manual only — also set HTTP(S)_PROXY for children
```

On DSH ≤ 0.1.x, which has no volatile profile config, the plugin keeps the
`settings.yaml` section and hot-reloads it:

```yaml
dsh-proxy:
  mode: manual
  proxy: socks5://127.0.0.1:1080
```

| `mode` | behavior |
| --- | --- |
| `direct` | No proxy — everything goes out directly. |
| `system` | Follow the host's proxy, detected each time the config is applied: `HTTP_PROXY`/`HTTPS_PROXY`/`ALL_PROXY`/`NO_PROXY` env vars everywhere, falling back to the macOS System Settings network proxy (`scutil --proxy`) when env is unset. It re-detects on save, not continuously; Windows registry, Linux-desktop and PAC are not yet covered. `proxy`/`noProxy`/`exportEnv` are ignored. |
| `manual` | Route through the `proxy` URL with the optional `noProxy` bypass list. |

Every save re-routes immediately. The plugin logs each switch:

```
dsh-proxy: routing global fetch via socks5://***@127.0.0.1:1080, noProxy 3 rule(s)
dsh-proxy: following system proxy (http://127.0.0.1:7890, noProxy 3 rule(s))
dsh-proxy: direct (mode: direct)
```

(Userinfo in the proxy URL is redacted in logs. `system` mode follows the
ambient env/OS proxy, so it never writes those env vars itself.)

## Architecture

DSH and pi-ai issue requests through `globalThis.fetch`, which reads undici's
well-known global dispatcher slot (`Symbol.for('undici.globalDispatcher.1')`).
The plugin owns that slot:

- `http(s)://` proxy → `EnvHttpProxyAgent` (CONNECT tunneling for https)
- `socks5://` proxy → undici's built-in `Socks5ProxyAgent` (URL credentials
  supported; `socks5h://`/`socks://` normalize to it; DNS resolves remotely)
- `noProxy` rules → both paths route through one `RoutingDispatcher`
  (undici-style: bare entries match the host and dot-boundary subdomains;
  `host:port` pins a port; `*` bypasses everything; a leading dot or `*.`
  prefix is accepted as a synonym of the bare entry). In `manual` mode,
  ambient `NO_PROXY`/`HTTP_PROXY` env vars are deliberately ignored by the
  dispatchers — exported env only steers child processes, so in-process
  routing is fully determined by the settings section.

## Edge cases handled

| Traffic | Routed? |
| --- | --- |
| LLM providers via pi-ai (`zai-coding-cn`, custom openai-compatible routes, …) | ✅ |
| `dsh-llm-deepseek` (deepseek-official) | ✅ |
| `web_search` / `web_fetch` | ✅ |
| streamable-http MCP servers | ✅ |
| stdio MCP servers, bash-tool subprocesses (`curl`, `git`, …) | ✅ via exported env, for processes spawned after the switch |
| pi-ai Bedrock route | ⚠️ AWS SDK manages its own proxying (`HTTPS_PROXY` env is honored there) |
| Built-in browser host / browser downloads | ❌ separate process, configure the browser itself |

Child processes already running when you flip the switch keep the env they
were spawned with; undici's SOCKS5 agent is currently marked experimental
upstream.

## Settings persistence

Newer DSH releases store the plugin's fields as profile-entry config: the card
and a direct `cordis.patch.yml` edit write the same document, and DSH validates,
persists, and hot-commits it (`loader/volatile-update`) without remounting the
plugin. Older releases keep the `$DSH_HOME/settings.yaml` `dsh-proxy:` section,
hot-reloaded through `settings.installSection`. Neither channel restarts the
process.

## Troubleshooting

| Symptom | Likely cause & fix |
| --- | --- |
| No card under Settings | Look under **Settings → General** on new releases; if the DSH build predates the slot contract, edit the config file — routing still works. |
| A websocket tool (e.g. Edge TTS) fails through the proxy | Some endpoints dislike CONNECT tunneling — add the host to `noProxy` (e.g. `speech.platform.bing.com`); hot-reloaded, no restart. |
| Children ignore the proxy | They were spawned before the switch — restart that tool/process; check `exportEnv: true`. |

## FAQ

- **Direct vs manual?** `direct` is a full bypass for debugging; `manual`
  with an empty `proxy` refuses to route and stays direct with an error log.
- **Does it read my shell proxy env?** Only in `system` mode. `manual`
  mode is fully determined by the plugin config.
- **Overhead?** One dispatcher swap per save; per-request cost is a
  hostname match against a short rule list.
- **Where did my config go after upgrading DSH?** New releases keep it in the
  profile entry's `dsh-proxy` config; a `settings.yaml` value from an older
  release is imported once by DSH during that upgrade.

## UI language (i18n)

The web card ships zh + en copy via the `locale` service and follows the
DSH UI language.

## Development

```sh
npm install
npm test                      # unit + local e2e: HTTP proxy, SOCKS5, noProxy, hot-switch, env, both channels
node scripts/demo.mjs         # real dispatcher switching (local proxies, config edits apply live)
node scripts/boot-probe.mjs   # boots a real DSH tree and hot-commits the volatile config
```

The client half (`lib/client.js`) is hand-built in the harness
ModuleLoader format — no bundler step; `node --check` covers it in `npm test`.

## Known limits

- Windows registry, Linux-desktop proxies and PAC are not followed in
  `system` mode (env vars work everywhere).
- `*` in `noProxy` bypasses everything by design — use with care.

## Acknowledgments

- [@tr1v3r/dsh-proxy](https://github.com/tr1v3r/dsh-proxy) by
  [tr1v3r](https://github.com/tr1v3r) — the dispatcher engine, matcher
  semantics and settings-section design originate there; this project
  maintains that core and adds the web card.

## License

MIT © tr1v3r, © 1624318455 — see [LICENSE](./LICENSE).
