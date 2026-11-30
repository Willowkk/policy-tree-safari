# CVP Kits · 国策树

免登录、本机保存的个人 PWA，帮助你围绕**能力、体力、魅力**实践规则、维护一棵国策树并观察现实变化。支持 iPhone Safari、Mac 和 Windows 现代浏览器；通过 JSON 手动备份和迁移，不绑定账号、不自动同步。

[打开应用](https://willowkk.github.io/policy-tree-safari/) · [中文说明](README_CN.md) · [English guide](README_EN.md) · [中文设计](Design.md) · [English design](Design_EN.md)

启动台 `#/` 每行最多显示两个套件图标。点击 **PolicyTree** 进入 `#/kit/policy-tree`，从底部导航最左侧的 **[← HUB]** 返回。工作区的其他入口是 **今日 · 树图标 · 设置 · 座椅图标**。

- **今日**：提前准备名称和自由规则，每天最多点亮一个，明确选择父节点；点击“昨晚全部维护成功”确认昨晚所有生效国策。
- **My Tree**：真实父子树，按能力、体力、魅力筛选；点亮日从1开始，随后只按真实连续确认证据计数。漏过一个完整确认日后，下次打开先结束全部当前轮次，完整归档后移出当前树，不能补签或用旧备份复活。
- **成长观察**：默认折叠，主动记录变化、困难或没有变化；可选关联国策和补充后续，保留当时内容，不增加维护天数。
- **神圣座位**：多个座位各自保存主链、预约链、判例和历史，只手动记录。某条链违规只清零该链，国策树漏维护不清零座位。
- **备份**可从启动台底部或工作区设置导出和导入。全局 JSON 包含过去轮次、内容版本、维护、观察、候选及座位双链。先校验再确认，冲突整次拒绝。

国策和座位原文不上传服务器。更新沿用旧本机数据，保留迁移原始快照；旧版缺少维护依据的历史标为未知，不虚构过去的成功。新数据空间完全空白，不创建示例。

## 开发

```sh
npm ci
npm run dev
npm test
npm run build
```

GitHub Pages 构建：

```sh
POLICY_TREE_BASE=/policy-tree-safari/ npm run build
```

静态产物在 `dist/`。入口为 [index.html](index.html)，生产业务模块在 [public/app](public/app/)，启动台及套件契约在 [public/app/shell](public/app/shell/)。Vite 构建会校验脚本加载顺序、内容指纹和 Service Worker 预缓存清单。

新模块在 [`CvpKitRegistry`](public/app/shell/kit-registry.js) 注册，可用 `icon` 指定启动台图标。稳定 ID `policy_tree` 对应 `#/kit/policy-tree` 和 `payload.policy_tree`。Shell 通过 `mount` / `unmount` 切换工作区。当前本机持久化支持 Policy Tree，接入其他具备持久数据的模块时需要同时扩展存储编解码和全局原子恢复。

## 保存与更新

全局导出使用 Master Envelope v4，`payload.policy_tree` 包含完整 v3 备份。导入会识别 v0.5 的 v3 文件并显示迁移提示。确认后按原规则合并，本机已终结轮次继续封存。

本机旧封装 1–3 在取得安全锁后自动升级到 v4，沿用 `policy-tree:local:v1`。只在完整快照成功写入后显示成功。相同数据空间由一个窗口持有写锁，其余窗口可读和导出。旧标签遇到 v4 后须更新才能继续写入。

PWA 打开或回到前台时会检查更新。也可在 **PolicyTree → 设置 → 检查更新** 手动触发。出现「新版本已准备好」后，先保存表单，再点「更新」。更新前、换设备前和清除浏览器数据前建议导出完整 JSON。普通浏览器标签、主屏幕入口和其他设备不能假定共享数据。

“不可撤销”约束当前本机已保存的历史；完全空白的设备无法知道旧备份之后发生的清空，浏览器数据被清除后也没有服务器副本。安装和离线缓存不能代替 JSON 备份。

## 验证范围

`npm test` 包括原 v0.5 的 162 项用例，以及 v4 迁移、旧标签拒写和终结证据跨版本保留的用例。根路径产物使用 `npm run preview`，GitHub Pages 产物使用 `POLICY_TREE_BASE=/policy-tree-safari/ npm run preview`。待 Service Worker 激活后将浏览器切换到离线，重开启动台并进入 Policy Tree。v0.5 发布记录见 [设计文档第12.10节](Design.md#1210-验证与发布记录)。推送 `main` 会触发 [GitHub Pages 发布工作流](https://github.com/Willowkk/policy-tree-safari/actions/workflows/deploy.yml)。

真实 iPhone 的主屏幕安装、系统分享和文件恢复尚未实机验证。免费静态托管也不保证每个地区或网络均可访问。
