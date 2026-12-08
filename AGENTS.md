# AGENTS.md — CVP Kits 接手手册

> 给任何接手 `safari/` 的 Agent。这里只写「必须怎么做」与「绝不能怎么做」。
> 业务规则不复述，细节查 `Design.md §12–§15`。

## 0. 30 秒上手

| 动作 | 命令 |
| --- | --- |
| 装依赖 | `npm ci` |
| 全量测试 | `npm test` |
| 子路径构建 | `POLICY_TREE_BASE=/policy-tree-safari/ npm run build` |
| 本地预览 | `npm run preview`（默认 4173，端口占用看终端） |
| 推送 | `git push github main` |

当前基线（2026-12-08）：**277/277 测试通过**，构建产出 **27 个脚本依赖 / 34 项离线资源**。
这些数字写进 README 与 Design，改动它们要同步改文档。

## 1. 仓库定位与 Git / 发布纪律

- **`safari/` 是唯一活跃的 Git 仓库。** 外层 `PolicyTree/` 不是仓库，其 `README.md` 只是导航。
  **严禁在根目录执行 `git init`**，也不要把它变成第二个事实来源。
- 远端名叫 **`github`**，不是 `origin`；分支 `main`。裸 `git push` 会失败，这不是权限问题。
- 每次 push 直接触发 GitHub Actions → GitHub Pages，站点在 **`/policy-tree-safari/`** 子路径。
  推送即发布，CI 不是测试环境。

### 发布闸门（缺一不可）

1. `npm test` 全绿；
2. `POLICY_TREE_BASE=/policy-tree-safari/ npm run build` 通过（内含 `tsc --noEmit` 与产物校验）；
3. 改过 `dashboard.js` / `shell.js` / `production-ui.js` / `preview-core.js` 这类无完整 DOM 单测的交互文件时，
   还要按 §5 跑一次 390×844 真实浏览器验证，控制台零报错。

### 提交规范

- title 用英文祈使句；一次提交只做一件事；body 写「为什么」，不写「改了什么」。
- 跨架构拆解、需要多个 commit 才能完成的迁移：**本地逐个 commit，全部验证通过后合并成一次 push**，
  避免线上出现「双重归属」或「旧备份暂时不可导入」的中间版本。
- 破坏性操作（删目录、改存储格式、动迁移逻辑）前先记下当前 SHA，出问题能回滚。

## 2. 技术栈与架构边界

纯静态、无框架、无后端：

| 层 | 事实 |
| --- | --- |
| 运行时 | `public/app/` 下的经典脚本（IIFE），无打包器、无模块系统 |
| 构建 | Vite + 子路径 base；`config/pwa-paths.ts` 改写 manifest 与预缓存 |
| Service Worker | `config/service-worker.template.js` 由构建注入 `__RELEASE__` / `__PRECACHE__` |
| 测试 | `node:test` + `node:vm`；`tsx` 仅用于跑 `tests/pwa-paths.test.ts` |

**禁止回退**：不要重新引入 React / jsdom / `src/` 运行时源码，也不要加账号体系、云同步、
推送提醒、专注计时器或第三方后端。产品定位是「免登录、本机保存」，破了这条就换了产品。

### 目录与职责

| 路径 | 职责 |
| --- | --- |
| `public/app/shared/` | `text`（转义）、`values`（深拷贝）、`ids`、`clock`（北京时间换日）、`seats`（座位校验与合并） |
| `public/app/shell/` | `kit-registry`、`master-envelope`（v4 信封与 `codecFor`）、`writer`（工作台锁）、`commit`（多键原子提交）、`migrate`（A1 迁移）、`dashboard`、`shell`、三个套件适配器 |
| `public/app/preview-*.js` | Policy Tree 的业务内核（ledger / backup / store / seats / core）与通用 UI |
| `config/` | 构建期配置与 Service Worker 模板 |
| `scripts/verify-production-build.mjs` | 产物校验：脚本顺序、指纹、预缓存、manifest 图标 |
| `tests/helpers/scripts.mjs` | 测试加载器，按 `index.html` 的顺序装配脚本 |
| `tests/fixtures/legacy/` | 旧 React 实现生成的冻结夹具，**禁止改写其字节** |

### 套件契约

- `kitId` 必须匹配 `^[a-z][a-z0-9_]*$`（下划线，不是连字符）；路由由 `_`→`-` 自动映射，
  例如 `sacred_seat` → `#/kit/sacred-seat`。
- **`kitId` 就是备份载荷键，发布后不可改名**，否则用户历史备份解析失败。
- 当前三个套件：`policy_tree`（底栏 3 项：`[← HUB]` / 今日 / My Tree）、`sacred_seat`（底栏 1 项：`[← HUB]`）、
  `weekly_bingo`（底栏 4 项：`[← HUB]` / 本周棋盘 / 念叨池 / 统计墙）。
- **界面纪律**：Hub 是全宽紧凑导航列表，不是大图标网格；导出 JSON / 导入备份 / 检查更新
  只在 Hub 的「数据与更新」区，**单套件不得再私设设置页**。
- `statusLines()` / `statusLabel()` 只读、不得触发写入，且必须经 `shell.js` 的 `kitSummary()` 隔离：
  任一套件读状态抛错，只丢自己那行的文本，不能拖垮列表。

## 3. 存储、锁与原子性红线

| 项 | 事实 |
| --- | --- |
| 存储键 | `policy-tree:local:v1`（policy_tree）、`policy-tree:sacred-seat:v1`（sacred_seat） |
| 信封 | `master-envelope.js` v4，`codecFor({id, format, version, localFormat})`，两键同构并各自维护 `revision` |
| 写入锁 | 固定名 **`cvp-kits:writer`**（`CvpWriter` + `navigator.locks` 的 `ifAvailable`） |
| 最低系统 | **iOS 15.4**（`navigator.locks` 缺失时整站只读，属预期降级） |
| 换日 | 国策树逻辑日以 **中午 12:00** 为界（`CvpClock.businessDay`）；文件名/展示用自然日（`CvpClock.dayOf`） |

- 锁属于**整个工作台**，不属某个套件。禁止套件各自抢锁，否则会出现「座位可写、国策只读」的半写态。
- **跨键写入必须走 `CvpCommit`**：先在内存里构造好全部目标字符串，再一次提交。
  实现是「写前对每个键拍原始串快照 → 顺序写 → 任一失败按逆序还原（连同 `revision` 一起退回）」。
- `CvpCommit` 是**同页同步存储下的全或无**，不是数据库跨页事务。回滚本身失败时，
  必须 `CvpWriter.freeze()` 冻结工作台并提示立即导出，**绝不伪装回滚成功**。
- **历史日期不回溯**：已落盘的点亮日、确认日、结束日按原值信任；`nodeDay()` 先读点亮确认里的 `day`，
  只有旧记录缺这个字段时才退回自然日。改换日线不等于改写历史。
- **Fail-closed**：未知 `kitId`、信封版本不符、按 ID 合并出现同 ID 不同内容，一律整次拒绝，
  不跳过、不部分写入、不「尽力而为」。
- **迁移纪律**：A1（本机座位拆分）只在 `canWrite() === true` 时、渲染前执行一次，只读窗口静默跳过；
  B2（旧单套件备份分流）只在 `seats.length > 0` 时展示显式分流提示，空数组按纯单套件恢复。

## 4. 产品与 iOS PWA 红线

- **业务规则属用户所有**：未经明确授权，不得改 `Design.md §12`（国策树 RSIP）与神圣座位（CTDP）的核心规则，
  不得触碰用户真实数据，不得「顺手优化」判定逻辑。
- **提案不是生效规则**：`docs/proposals/` 存放未落地或已归档的演进提案，仅作设计背景；只有正式合并进 `Design.md` 的条款才受业务规则锁定约束。
- **iOS 不许说假话**：Standalone 下 `canShare` 不可用时，导出必须明确报错并引导改用 Safari，
  **严禁走必然静默失效的 `<a download>` 还回报「已下载」**。
- 文件选择器保持 `accept="application/json,.json"`（MIME 在前，iOS 才不灰）。
- 底部弹层保留 `focusin` → `scrollIntoView({block:'center'})` 的键盘补偿，以及
  `env(safe-area-inset-bottom)` 安全区适配；两处都不要「清理掉看着多余的一行」。
- **权威文档**：`Design.md §12–§15`（业务与架构）、`Design_EN.md`（英文对照）、
  `docs/audit-2026-10-26.md`（历史审计原文）、`README_CN.md` / `README_EN.md`（用户手册）。

## 5. 测试与真实验证

- 测试装配统一走 `tests/helpers/scripts.mjs` 的 `load(context, files)`，它保证与 `index.html`
  同序加载共享层；不要手写 `vm.runInContext` 的文件清单。
- 新增/删除静态资源，必须同步三处：`verify-production-build.mjs` 的脚本顺序与资源断言、
  `tests/cvp-index-markup.test.mjs` 的存在性断言、`public/` 下的真实文件。
- 单测跑不到 DOM 的交互文件，推送前必须本地实测：

```bash
POLICY_TREE_BASE=/policy-tree-safari/ npx vite preview --host 127.0.0.1 --port 4400
# Chrome 用 CDP 设 390×844（见 §6.6），验证核心路径 + 控制台零报错
```

- 验证完清理现场：`.chrome-*` profile、截图、后台进程。工作区应保持 `git status` 干净。

## 6. 已踩过的硬坑

| # | 坑 | 应对 |
| --- | --- | --- |
| 1 | 远端叫 `github` 不叫 `origin` | 显式 `git push github main` |
| 2 | `index.html` 脚本顺序敏感，且容易重复插入同一行 | 改完用 `grep -c` 数一遍；`cvp-index-markup.test.mjs` 有去重断言 |
| 3 | `preview-backup.js` 的 `shiftDay` 容忍越界日期，与 `CvpClock.shiftDay`（严格抛错）语义不同 | 不要合并，这是旧版迁移需要 |
| 4 | `store.load()` 在无记录时会**首次落盘**，dry-run 用它等于偷偷保存 | 未挂载/校验路径走 `peek()`，需要空态用 `prime()` |
| 5 | 跨 `vm` realm 的 `deepEqual` 会报「same structure but not reference-equal」 | 转布尔、`{ ...obj }` 展开或用 `plain()` |
| 6 | macOS 无头 Chrome 最小窗口宽 500px，`--window-size=390,844` 是假的 | 用 CDP `Emulation.setDeviceMetricsOverride` 设 390×844 |
| 7 | `public/` 里旧 React 图标已清，`cvp-index-markup.test.mjs` 断言其不存在 | 不要「补回来」，缺图标先查 manifest 与 `cvp-kits-*` |
| 8 | 线上资源带内容指纹，直接请求无指纹旧路径会 404 | 先从 `index.html` 取出指纹文件名再核对 |

## 7. 常见任务该改哪里

| 任务 | 主落点 | 同时要动 |
| --- | --- | --- |
| 改 Hub 的某行文案/指标 | 该套件的 `statusLines()` | `tests/cvp-*-kit.test.mjs` |
| 再加一个套件（现有 `policy_tree` / `sacred_seat` / `weekly_bingo`） | `shell/kit-registry.js` 契约 + 新 adapter 文件，参照 `weekly_bingo` 的落地方式（`shared/` 纯核心 + `preview-*.js` 视图 + `shell/*-kit.js` 适配） | `index.html` 脚本顺序、`verify-production-build.mjs` 期望列表、`master-envelope.codecFor` 规格、`docs/proposals/` 立项 |
| 改座位校验/合并规则 | `shared/seats.js` | 它的三处消费者（adapter、migrate、导入）与单测 |
| 改国策备份解析/合并 | `preview-backup.js` | `tests/growth-backup.test.mjs`、旧夹具兼容 |
| 改存储格式或新增键 | `master-envelope.js` 的 `codecFor` | 迁移路径、`CvpCommit` 双键回滚测试 |
| 加/删静态资源 | `public/` | `cvp-index-markup.test.mjs`、`verify-production-build.mjs`、manifest |
| 动业务规则 | 先要授权 | `Design.md §12`，再改 `preview-ledger.js` / `preview-seats.js` |

## 8. 提交前自查清单

- [ ] `npm test` 全绿，数字与 README 一致
- [ ] `POLICY_TREE_BASE=/policy-tree-safari/ npm run build` 通过，脚本数/资源数没意外变化
- [ ] 改过交互文件 → 390×844 真浏览器验证过，控制台干净
- [ ] 没有新增第二份业务规则实现（校验、合并、换日都该复用 shared）
- [ ] 没有把「失败」包装成「大概成功」的文案
- [ ] commit title 英文祈使句，body 解释了为什么
- [ ] 需要多步的改动已拆 commit、只 push 一次
