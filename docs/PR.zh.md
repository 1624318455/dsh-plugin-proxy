# feat: 支持 DSH 0.3.0-rc.1 的 live 配置，并保留旧版 settings 分节兼容

> 本文件是 `feat/dsh-0.3.0-rc.1` 分支的 PR 描述（简体中文版），可直接粘贴到 GitHub PR 页面。

## 背景

DSH 0.3.0-rc.1 移除了 `settings.installSection` 与 `settingsScope`，插件配置改为
profile 条目的 live（volatile）配置：Loader 把字段变更原位提交到运行中的配置引用，
并发出 `loader/volatile-update`。原实现按 0.1.x 的 settings 分节编写，在 0.2.3+
和 0.3.0 上无法注册配置页，需要适配。

同时要求向下兼容：`engines.dsh` 仍从 0.1.2-rc.1 起，老版本 DSH 继续可用。

## 变更内容

### Host（lib/index.js）

- 配置 schema 在支持 `Schema#volatile()` 的版本上转为 live 配置；字段保存时
  由 Loader 原位提交并触发 `loader/volatile-update`，插件不重挂。
- 保留旧通道：检测到 `settings.installSection` 时继续走 `settings.yaml`
  的 `dsh-proxy:` 分节热加载。
- 新版本调用 `settings.configure({ auto: false })`，避免自动表单与自定义卡片重复。
- 新增导出 `SUPPORTS_VOLATILE_CONFIG`，便于诊断当前运行在哪个通道。

### Client（lib/client.js）

- 新版本：通过 `ctx.configForms.get('dsh-proxy')` 读取 live 表单，注册
  `settings.general.item`（设置 → 通用设置）。
- 旧版本：自动退回 `settingsScope.bind({ namespace })` + `settings.plugin.item`。
- 两种 scope 的快照形状（`{ status, value }` 与裸 section）由同一个组件兼容，
  写操作统一走 `scope.set(field, value)`。
- 新增加载中 / 不可用 / 只读 / 保存失败文案（中英）。
- 服务注入只保留 `slots`、`locale`，配置提供方在 `apply` 中按能力探测并等待。

### 清单与文档

- `package.json`：版本 `0.2.0`；`engines.dsh` 保持 `>=0.1.2-rc.1`；
  peer 放宽为 `cordis ^4.0.2` / `schemastery ^3.18.2`；
  移除 0.3.0 中已不存在的 `dsh.client.inject` 包名。
- `cordis.patch.yml`、`README.md`、`README.zh.md` 改为新配置入口说明。
- `scripts/demo.mjs`、`scripts/boot-probe.mjs` 改为 live 配置流程。

### 测试

- 新增 `test/compat.test.mjs`，覆盖：
  - host 新旧两条配置通道与 volatile 重读；
  - client 新旧两种卡片注册；
  - 配置提供方尚未就绪时的等待逻辑。

## 验证

- 真实环境：DSH `0.3.0-rc.1` + Node `24.22.3`，临时 `DSH_HOME` 启动 `dsh web`：
  - 插件无 `did not activate` 警告，`window.__DSH_BOOT__.entries` 含本插件；
  - 设置 → 通用设置出现“出站代理 (dsh-proxy)”卡片；
  - 切到手动模式并填写代理后，`profiles/web/cordis.patch.yml` 立即写入
    `mode: manual`、`proxy: …`，刷新页面正确回放。
- `node scripts/boot-probe.mjs`：插件行可组合，live 配置可到达组合后的条目。
- `npm test`：32 项全部通过（原 26 + 新增 6）。
- `node scripts/demo.mjs`：direct / HTTP / SOCKS5 / system / noProxy 场景符合预期。

## 兼容性

- DSH ≥ 0.1.2-rc.1：自动选择 settings 分节通道；0.2.3+ / 0.3.0-rc.1：
  使用 live 配置与 General 卡片。
- 未在真实 0.1.x 环境回归（本机无该运行时），旧通道由能力检测与
  vm 模拟单测覆盖。

## 如何测试

```sh
npm install
npm test
node scripts/demo.mjs
# 可选：在 DSH 0.3.0-rc.1 上
DSH_NODE=/path/to/node24 DSH=/path/to/dsh/bin.js node scripts/boot-probe.mjs
```
