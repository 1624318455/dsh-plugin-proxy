// @memef1f1y/dsh-plugin-proxy — Client half (browser bundle).
// Hand-written in the harness module-loader format; `require` answers the
// platform externals (react), everything else is inlined. No build step.
window.__ModuleLoader__.load({
  id: "@memef1f1y/dsh-plugin-proxy",
  factory: require => {
    var module = { exports: {} };
    var exports = module.exports;
    Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
    let react = require("react");

    // Service dependencies (fiber inject waiting): the client runner creates
    // the entry as ctx.plugin({ inject, apply }), so apply only runs after
    // `slots`/`locale` are available. The config provider differs by release
    // (`configForms` on DSH ≥ 0.2.3, `settingsScope` on DSH ≤ 0.1.x), so apply
    // probes for it instead of declaring it here.
    const inject = ["slots", "locale"];

    // Bundle build tag: bump on every client fix so a console line proves
    // WHICH code is actually running (rules out stale-bundle confusion).
    const CLIENT_BUILD = "0.2.0-proxy-card.1";

    /** Dictionary namespace owned by this plugin. */
    const NS = "settings.dsh-proxy";
    /** Profile entry id (and settings namespace) this card edits. */
    const ENTRY_ID = "dsh-proxy";

    const zh = {
      "card.title": "出站代理 (dsh-proxy)",
      "card.desc": "DSH 进程内所有出站请求（模型、搜索、MCP）经 HTTP/SOCKS5 代理，保存即时生效，无需重启。",
      "card.loading": "正在读取配置…",
      "card.unavailable": "当前客户端未获得该插件配置。",
      "card.readOnly": "配置为只读：当前值由配置文件或命令行提供。",
      "card.saveFailed": "保存失败：配置可能已在别处修改，请重试。",
      "field.mode": "模式",
      "mode.direct": "直连（不用代理）",
      "mode.system": "跟随系统代理",
      "mode.manual": "手动指定",
      "field.proxy": "代理地址",
      "field.proxy.tip": "manual 模式生效，如 http://127.0.0.1:10808 或 socks5://127.0.0.1:1080",
      "field.noProxy": "直连白名单",
      "field.noProxy.tip": "一行一条，如 localhost、127.0.0.1、speech.platform.bing.com",
      "field.exportEnv": "同时导出环境变量给子进程",
      "field.exportEnv.tip": "manual 模式生效：bash/curl/git、stdio MCP 跟随同一代理",
    };
    const en = {
      "card.title": "Outbound proxy (dsh-proxy)",
      "card.desc": "Routes every in-process outbound request (LLM, search, MCP) via HTTP/SOCKS5. Applies on save, no restart.",
      "card.loading": "Reading configuration…",
      "card.unavailable": "This client did not receive the plugin configuration.",
      "card.readOnly": "Configuration is read-only: the file or command line supplies it.",
      "card.saveFailed": "Save failed: the configuration may have changed elsewhere. Retry.",
      "field.mode": "Mode",
      "mode.direct": "Direct (no proxy)",
      "mode.system": "Follow system proxy",
      "mode.manual": "Manual",
      "field.proxy": "Proxy URL",
      "field.proxy.tip": "Manual mode, e.g. http://127.0.0.1:10808 or socks5://127.0.0.1:1080",
      "field.noProxy": "Bypass list",
      "field.noProxy.tip": "One entry per line, e.g. localhost, 127.0.0.1, speech.platform.bing.com",
      "field.exportEnv": "Also export env vars to child processes",
      "field.exportEnv.tip": "Manual mode: bash/curl/git and stdio MCP follow the same proxy",
    };

    const cardStyle = { padding: "16px 0", display: "flex", flexDirection: "column", gap: 8 };
    const rowStyle = { display: "flex", flexDirection: "column", gap: 4 };
    const labelStyle = { fontWeight: 600, fontSize: 13 };
    const tipStyle = { fontSize: 12, opacity: 0.65 };
    const inputStyle = { padding: "6px 8px", fontSize: 13, width: "100%", boxSizing: "border-box" };
    const errorStyle = { color: "var(--dsw-alias-label-error, #d33)", fontSize: 12, marginTop: 4 };

    function ProxyCard(props) {
      const form = props.scope;
      const t = props.t;
      const subscribe = react.useCallback(listener => form.subscribe(listener), [form]);
      const getSnapshot = react.useCallback(() => form.getSnapshot(), [form]);
      const snap = react.useSyncExternalStore(subscribe, getSnapshot) || {};

      const status = snap.status || "ready";
      // Modern `configForms` snapshots carry `{ status, value, ... }`; legacy
      // `settingsScope` snapshots carry the section itself.
      const value = (snap.value !== undefined ? snap.value : snap) || {};
      const writable = snap.writable !== false;
      const mode = value.mode || (value.enabled === true ? "manual" : "direct");
      const proxy = value.proxy || "";
      const noProxyList = Array.isArray(value.noProxy) ? value.noProxy : [];
      const exportEnv = value.exportEnv !== undefined ? value.exportEnv : true;

      const [noProxyText, setNoProxyText] = react.useState(null);
      const [error, setError] = react.useState(null);

      const set = (field, v) => {
        setError(null);
        let result;
        try {
          result = form.set(field, v);
        } catch (e) {
          setError(t("card.saveFailed"));
          return;
        }
        if (result && typeof result.then === "function") {
          result.then(ok => { if (!ok) setError(t("card.saveFailed")); })
            .catch(() => setError(t("card.saveFailed")));
        }
      };

      const onMode = e => set("mode", e.target.value);
      const onProxy = e => set("proxy", e.target.value);
      const onExportEnv = e => set("exportEnv", e.target.checked);
      const onNoProxyFocus = () => { if (noProxyText === null) setNoProxyText(noProxyList.join("\n")); };
      const onNoProxyChange = e => setNoProxyText(e.target.value);
      const onNoProxyBlur = () => {
        if (noProxyText === null) return;
        const list = noProxyText.split("\n").map(s => s.trim()).filter(Boolean);
        setNoProxyText(null);
        set("noProxy", list);
      };

      if (status === "loading") {
        return react.createElement("div", { style: { fontSize: 12, opacity: 0.7 } }, t("card.loading"));
      }
      if (status === "unavailable") {
        return react.createElement("div", { style: { fontSize: 12, opacity: 0.7 } }, t("card.unavailable"));
      }

      return react.createElement("div", { style: cardStyle },
        react.createElement("div", { style: labelStyle }, t("card.title")),
        react.createElement("div", { style: tipStyle }, t("card.desc")),
        writable ? null : react.createElement("div", { style: tipStyle }, t("card.readOnly")),
        react.createElement("div", { style: rowStyle },
          react.createElement("label", { style: labelStyle }, t("field.mode")),
          react.createElement("select", { value: mode, onChange: onMode, disabled: !writable, style: inputStyle },
            react.createElement("option", { value: "direct" }, t("mode.direct")),
            react.createElement("option", { value: "system" }, t("mode.system")),
            react.createElement("option", { value: "manual" }, t("mode.manual")),
          ),
        ),
        mode === "manual" ? react.createElement("div", { style: rowStyle },
          react.createElement("label", { style: labelStyle }, t("field.proxy")),
          react.createElement("input", {
            value: proxy, onChange: onProxy, disabled: !writable,
            placeholder: "http://127.0.0.1:10808", style: inputStyle,
          }),
          react.createElement("div", { style: tipStyle }, t("field.proxy.tip")),
        ) : null,
        mode === "manual" ? react.createElement("div", { style: rowStyle },
          react.createElement("label", { style: labelStyle }, t("field.noProxy")),
          react.createElement("textarea", {
            value: noProxyText === null ? noProxyList.join("\n") : noProxyText,
            onFocus: onNoProxyFocus, onChange: onNoProxyChange, onBlur: onNoProxyBlur,
            disabled: !writable, rows: 3, style: inputStyle,
          }),
          react.createElement("div", { style: tipStyle }, t("field.noProxy.tip")),
        ) : null,
        mode === "manual" ? react.createElement("div", { style: { marginBottom: 4 } },
          react.createElement("label", { style: { fontSize: 13 } },
            react.createElement("input", {
              type: "checkbox", checked: !!exportEnv, onChange: onExportEnv,
              disabled: !writable, style: { marginRight: 6 },
            }),
            t("field.exportEnv"),
          ),
          react.createElement("div", { style: tipStyle }, t("field.exportEnv.tip")),
        ) : null,
        error ? react.createElement("div", { role: "alert", style: errorStyle }, error) : null,
      );
    }

    const apply = ctx => {
      const slots = ctx.slots ?? (typeof ctx.get === "function" ? ctx.get("slots") : undefined);
      if (!slots) throw new Error("[dsh-proxy] slots service unavailable");
      if (!ctx.locale) throw new Error("[dsh-proxy] locale service unavailable");
      try { console.info("[dsh-proxy] client build " + CLIENT_BUILD + " loaded"); } catch (e) {}
      ctx.effect(() => ctx.locale.register(NS, { zh, en }), "dsh-proxy: copy dictionaries");
      const t = ctx.locale.bind(NS);

      const safeGet = name => {
        try { return typeof ctx.get === "function" ? ctx.get(name) : undefined; } catch (e) { return undefined; }
      };

      let registered = false;

      // DSH ≥ 0.2.3: live profile-entry form shared with the Host engine.
      // General Settings keeps `settings.general.item` for additive rows, and
      // the Host entry turns the generated form page off.
      const registerModern = forms => {
        if (registered || !forms) return;
        registered = true;
        const scope = forms.get(ENTRY_ID);
        ctx.slots.inject("settings.general.item", () => ctx.slots.register({
          name: "settings.general.item",
          id: ENTRY_ID,
          order: 20,
          locale: NS,
          inject: () => ({ scope, t }),
        }, ProxyCard));
      };

      // DSH ≤ 0.1.x: the `settings.plugin.item` card bound to the
      // `dsh-proxy` settings.yaml namespace.
      const registerLegacy = scopeService => {
        if (registered || !scopeService) return;
        registered = true;
        const scope = scopeService.bind({ namespace: ENTRY_ID });
        ctx.slots.inject("settings.plugin.item", function* () {
          let kind;
          try { kind = ctx.slots.spec("settings.plugin.item")?.kind; } catch (e) {}
          const options = kind === "list"
            ? { name: "settings.plugin.item", id: ENTRY_ID, locale: NS, inject: () => ({ scope, t }) }
            : { name: "settings.plugin.item", key: ENTRY_ID, locale: NS, inject: () => ({ scope, t }) };
          try {
            yield ctx.slots.register(options, ProxyCard);
          } catch (err) {
            console.warn("[dsh-proxy] settings card rejected by this DSH build (" + (err instanceof Error ? err.message : String(err)) + ")");
          }
        });
      };

      const forms = safeGet("configForms");
      if (forms) return registerModern(forms);
      const legacyScope = safeGet("settingsScope");
      if (legacyScope) return registerLegacy(legacyScope);

      // Neither provider is live yet: wait for whichever this build ships.
      // The other channel keeps waiting forever, which is harmless.
      try {
        ctx.inject(["configForms"], scoped => registerModern(scoped.configForms));
      } catch (e) {
        console.warn("[dsh-proxy] cannot wait for configForms: " + (e instanceof Error ? e.message : String(e)));
      }
      try {
        ctx.inject(["settingsScope"], scoped => registerLegacy(scoped.settingsScope));
      } catch (e) {
        console.warn("[dsh-proxy] cannot wait for settingsScope: " + (e instanceof Error ? e.message : String(e)));
      }
    };

    exports.inject = inject;
    exports.apply = apply;
    return module.exports;
  },
});
