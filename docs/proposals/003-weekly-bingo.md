# 003 · 周度破冰板（Weekly Bingo）

状态: Implemented  
关联套件: weekly_bingo  
落地基线: `e26e25e`

已落地契约见 [Design.md §16](../../Design.md#16-周度破冰板)。Implemented 表示实现已收口，不代表已发布。

## 定位

周度破冰板是第四套件方案，回答：**这周，哪些念叨很久的事终于动手了，哪些已经做到可以收工？** 参考穿搭攻略买一套冬衣、彻底收拾房子、买件好物装饰出租屋，与学 CS336、读懂一段 vLLM 源码，都有资格占一格、点一盏灯。不按难度计分。周是维护单位；以后看月度成果，只汇总周盘，不迁移数据。沿用国策树的记账原则：同一组动作得到同一状态，每次变化追加不可变 JSON `trace`，不覆盖过去。

| 套件 | 负责什么 | 与周盘的边界 |
| --- | --- | --- |
| `policy_tree` | 日度习惯养成与长期复利 | 周盘不逐日确认，不因漏一天清盘。 |
| `sacred_seat` | 单次进入深度专注的场域仪式 | 破冰不是专注计时或座位链。 |
| `calibration_desk`（[001 Draft](001-calibration-desk.md)） | 单项目工期赔率与概率校准 | 周盘不下注，不评预测准确度。 |
| `weekly_bingo` | 生活琐事、消费决策与硬核目标混排，按周执行 | 只记录本周做到哪一步，不替其他套件写数据。 |

## 为什么把破冰步和满意线放在同一格

| 设计依据 | 卡点 | 棋盘怎样回应 |
| --- | --- | --- |
| 情绪调节拖延模型（Sirois & Pychyl） | 家务无聊、选择模糊、源码门槛高且回报慢；逃开都能暂时轻松。 | 三类事平等占格，不把小事降为杂事，也不根据没完成推断用户不努力。 |
| Fogg 行为模型、蔡格尼克效应反转（治开头） | 「彻底收拾房子」不像现在就能做的动作。 | 写一句 5 分钟破冰步，「拿一个袋子，先清桌面」。做过就点半灯，给收尾留个入口，不启动计时。 |
| 西蒙有限理性与满意原则（Satisficing Principle，治收尾） | 看了 50 篇攻略还不下单；读源码一路追到无关细节。 | 预先写合法停手线：「预算内、保暖、尺码合适就下单」或「能画出调用路径即停」。80 分够用，不追完美 100 分。 |
| 目标梯度效应（Goal-Gradient Effect，Hull） | 单看每件事，今天都可以不做。 | 把生活与成长交错排，让「这一列只差一格」给下一步一个具体理由。交错是建议，不是配额。 |

## 已拍板的产品与接入约定

| 原开关 | 已批准口径 |
| --- | --- |
| 尺寸 | 固定 3x3，按行编号 0..8，允许不满格；可先排 5–7 格，周中补空位。不另设轻松模式。 |
| 首尾护栏 | `firstStep`、`satisficingLine` 均选填；按 `chore` / `decision` / `deep` 强引导。占位文字不计为填写。 |
| 中心 | slot 4 与其余八格一视同仁，自由摆放，不设保底格。 |
| 身份 | 中文「周度破冰板」，不可变 `kitId = "weekly_bingo"`；存储键 `policy-tree:weekly-bingo:v1`，路由 `#/kit/weekly-bingo`，Hub 徽章淡鼠尾草绿（Soft Sage），与现有双套件、001 淡灰蓝和 002 淡琥珀区分。 |

底栏：`[← HUB]` · `本周棋盘` · `念叨池` · `统计墙`。备份、导入和检查更新只在 Hub。

## 周棋盘与建格

调用方先用 `CvpClock.businessDay` 取得北京时间中午 12:00 换日后的逻辑日，再传给纯核心；不得以系统本地午夜判日或判周。`parseBusinessDay` 严格校验 YYYY-MM-DD 有效公历日期，返回相对 1970-01-01 的 UTC 整日序号。`diffBusinessDays(later, earlier)` 等于两个序号之差。`getIsoWeekInfo` 返回 ISO 周年与周号 `YYYY-Www`、周一 `startDay`、周日 `endDay`。例如 2027-01-01 属 2026-W53，而不是 2027 年第 1 周。

`computeHitLines` 按下表固定顺序返回线 ID；只认同一时刻三个槽位都是 `done`，空格和半灯都不补位。

| 类型 | ID 与槽位（固定顺序） |
| --- | --- |
| 横 | R0: 0,1,2；R1: 3,4,5；R2: 6,7,8 |
| 竖 | C0: 0,3,6；C1: 1,4,7；C2: 2,5,8 |
| 斜 | D0: 0,4,8；D1: 2,4,6 |

| 业务字段 | 约定 |
| --- | --- |
| `title`、`flavor` | 标题必填；风味三选一：`chore` 动手琐事、`decision` 消费决策、`deep` 硬核成长。 |
| `firstStep` | 五分钟内第一下做什么？按风味提示：清空一个台面／量肩宽／打开一次调度的入口函数。 |
| `satisficingLine` | 80 分够用线。家务：「收好哪块就停？」消费：「满足哪几条就下单？」成长：「能解释或验证什么就停？」重点引导后两类。 |
| `seriesTag` | 可选短文本，如 CS336、vLLM；只用来跨周/月聚合，不引入项目管理层级。 |

第一次落位时开盘并记 `lockedDay`。未推进的 `planned` 格可编辑全部五个业务字段、移动到空位、退回念叨池或移除（事项归档）。不能覆盖或交换已占用槽位。**第一次进入 `ignited` 或 `done` 后永久锁位**：即使当日撤回到 `planned`，仍不能挪位、删除或退池凑线；普通业务字段可按当前状态编辑。`ignited` 只可补写/更新满意线，`done` 不可编辑。跨周处理只变更事项去向，不移动或删除旧格。

## 半灯、全灯与当日撤回

| 原状态 → 新状态 | 操作与事件 |
| --- | --- |
| `planned → ignited` | 做过第一步，点「已破冰」。记 `CELL_IGNITED` 与 `ignitedDay`。 |
| `ignited → done` | 完成按钮上方高亮满意线。点「达线搞定」即可收工；记 `CELL_DONE`、`directDone: false`、`completedDay`。未填满意线不阻塞。 |
| `planned → done` | 点「已搞定」。一条 `CELL_DONE` 记 `directDone: true`，`ignitedDay = completedDay = currentBusinessDay`；不虚构做过五分钟步骤。 |
| 当日撤回 | 仅撤本格**当日发生、最近仍有效**的一笔跃迁。普通完成退回 `ignited`，保留原破冰日；直接完成或破冰退回 `planned`，清除对应日期。追加 `CELL_UNDONE`，`undoSeq` 指向原事件。重算周盘 `hitLines`，不改原 trace，不允许跨日补撤或操作冻结周。 |

**临门一脚**：`status === "ignited" && diffBusinessDays(currentBusinessDay, cell.ignitedDay) >= 3`。第 2 天差不提示，第 3 天差开始在右上角显示温和呼吸徽标，不用报错红，不推送。展开先看满意线；原来没填，给一行「做到哪一步，今天就算够用？」。半灯中补写或更新用 `LINE_SET` 留痕，不自动点亮，也不倒填成破冰时已有满意线。

## 念叨池与零负罪周结算

首次入池记 `capturedDay`；池内事项可编辑、归档。从池落位时 `naggingDays = Math.max(0, diffBusinessDays(businessDay, poolItem.capturedDay))`，显示「念叨了 N 天」，池项变为 `placed`。直接建格等价于同日捕获再落位，念叨天数为 0。每格有稳定 `cellId`，移动不改 ID；带入新周是新格，同一 `itemId` 同周只落位一次。

**冻结不等于结算。** `currentWeekKey > weekKey` 时旧周立即只读，不等写入 `settledDay`；不得破冰、完结、撤回、编辑、删除或新增。未完结格只通过专门的去向命令处理，每个来源格最多处理一次；不强塞本周、不扣分、不改旧格状态或线集。

| 显式动作 | 结果 |
| --- | --- |
| `return_to_pool` 放回念叨池 | 事项恢复可排，保留最初捕获日、护栏及主线。 |
| `carry_to_current` 带入本周空格 | 指定空槽，沿用 `itemId`、字段及捕获日，新格从 `planned` 开始。槽位被占或满盘则整次拒绝，来源仍待处理。 |
| `drop` 体面放弃 | 事项归档；旧格仍进入原周的未完成样本。 |

`getUnsettledPastWeeks` 返回待结算周及尚待选择的格 ID。最后一个遗留格处理成功，在同一次状态更新中记 `settledDay = currentBusinessDay` 并追加 `WEEK_SETTLED`。本身无未完成格的旧周可显式调用 `settleWeekIfReady`；有待处理格时不提前结算，重复调用不重复写事件。隔周才打开也不伪造中间空周。未来壳层仅在持有工作台写锁时提交；只读浏览不初始化、不结算。

## 统计墙与月度视图

`computeStats(state, currentBusinessDay)` 只使用截至该逻辑日**已结算周**的非空格，一格是一次周尝试；当前周和冻结但未处理完的旧周均不进分母。状态以撤回后的有效结果为准。

| 指标 | 纯文本公式及展示 |
| --- | --- |
| 冷启动 | `settledCellCount < 5`：返回 `coldStart: true`、「样本积累中」，只显示计数，全部比例/增益为 `null`。累计第 5 格起解除，各分组仍检查分母。 |
| 破冰双漏斗 | `N_planned` = 已结算全部非空格数（不是只数当前 planned）；`N_ignited` = 半灯 + 全灯；`N_done` = 全灯。`P_ignite = N_ignited / N_planned`；`P_close = N_done / N_ignited`。分母为 0 返回 `null`。`directDone` 同时进入三项计数。 |
| 真做过第一步的历史收尾率 | 另取有效的显式破冰样本，`explicitCloseRate = 其中已完成格数 / 显式破冰格数`；排除直接完成，分母为零返回 `null`。反馈「实际做了五分钟破冰步的 N 格，最终搞定 D 格」；有样本才展示概率，不把历史比例当保证。 |
| 满意线实证增益 | 在已结算的全部已破冰格中（含 `directDone`），以有效破冰跃迁**当时**的满意线分组。`P_close_with_line = P(done given ignited and hasSatisficingLine)`；`P_close_without_line = P(done given ignited and not hasSatisficingLine)`。各自为组内完成数 / 组内破冰数。`satisficingLift = P_close_with_line - P_close_without_line`，任一侧分母为 0 返回 `null`。例如 0.25 表示相差 25 个百分点，不是 25% 相对提升。事后补线不换组，不推断因果。 |
| 风味与卡点 | 每种风味分别算同一套计数、双漏斗和满意线增益。未完结格中：Phase 0 是 `status === "planned"`；Phase 1 是 `status === "ignited"`，分别除以两者之和，零分母返回 `null`。可提示是否第一步太大、是否缺停手线，不把提示当诊断。 |
| 月度战利品棋盘墙 | `months[YYYY-MM]` 以周一 `startDay` 唯一归月，跨月周不拆分。含 `weeks` 周键列表、`totalBingoLines` 结算线数之和、`totalNaggingDays` 完成格的念叨天数之和、`bySeriesTag` 各主线完成格数。带入未完结的那一周不重复计；不另写月记录。 |

## 实时里程碑与持久化边界

[002 Draft](002-custom-milestones.md) 的 `peekMetrics(rawState)` 包含**所有周，含本周，实时返回**。`null` / `undefined` 返回六项全 0；其他输入先严格校验，损坏抛错，不初始化存储。**棋盘显示现在还亮的灯；里程碑显示有证据曾达到的成绩。** 撤回能熄灭当前灯、消除当前线，但不能撤销历史首次达成；重做同一格或线不再累计。统计墙则只看结算结果，两个视图不混用。

| 白名单指标 | 不回落的证据口径 |
| --- | --- |
| `totalCellsIgnited` | 历史曾破冰的不同 `cellId` 总数，直接完成也算。 |
| `totalCellsDone` | 历史曾完成的不同 `cellId` 总数。 |
| `totalBingoLines` | 曾出现过的不同 `(weekKey, lineId)` 总数。 |
| `bestWeekBingoLines` | 某一周同一时刻**同时**成立线数的历史最高值，0..8；不是分别达成过的线的并集。 |
| `fullBoardWeeks` | 历史曾在同一时刻九格全亮的周数。 |
| `activeWeeks` | 历史至少完成过一格的周数。 |

v4 备份适配、只读预检、写锁与原子提交见 [Design.md §16.5](../../Design.md#165-持久化备份与离线入口)。纯核心不直接读写存储。

## JSON 状态、事件与调用接口

核心入口 `window.CvpWeeklyBingo`。以下 JSON Schema（2020-12）描述**纯核心状态**，不是 v4 外层信封。数组索引与 `cell.slot` 必须一致，空格为 `null`；`cellId` 由落位事件号生成（如 `c3`）。可选文本持久化为 `null` 或非空字符串。Schema 检查形状；连续序号、真实日期、同周唯一位置、合法事件路径、撤回目标、当前线集等还须通过 `validateState` 回放，与快照逐字段一致，不能用 Schema 检查代替回放。

```json
{
  "$schema":"https://json-schema.org/draft/2020-12/schema",
  "type":"object","additionalProperties":false,"required":["schemaVersion","kitId","pool","weeks","trace"],
  "properties":{"schemaVersion":{"const":1},"kitId":{"const":"weekly_bingo"},"pool":{"type":"array","items":{"$ref":"#/$defs/item"}},"weeks":{"type":"object","propertyNames":{"$ref":"#/$defs/key"},"additionalProperties":{"$ref":"#/$defs/week"}},"trace":{"type":"array","items":{"$ref":"#/$defs/event"}}},
  "$defs":{
    "text":{"type":"string","pattern":"\\S"},"opt":{"anyOf":[{"$ref":"#/$defs/text"},{"type":"null"}]},
    "day":{"type":"string","format":"date","pattern":"^[0-9]{4}-[0-9]{2}-[0-9]{2}$"},"optDay":{"anyOf":[{"$ref":"#/$defs/day"},{"type":"null"}]},
    "key":{"type":"string","pattern":"^[0-9]{4}-W(0[1-9]|[1-4][0-9]|5[0-3])$"},"slot":{"type":"integer","minimum":0,"maximum":8},"seq":{"type":"integer","minimum":1},
    "business":{"type":"object","properties":{"title":{"$ref":"#/$defs/text"},"flavor":{"enum":["chore","decision","deep"]},"firstStep":{"$ref":"#/$defs/opt"},"satisficingLine":{"$ref":"#/$defs/opt"},"seriesTag":{"$ref":"#/$defs/opt"}}},
    "fields":{"type":"object","allOf":[{"$ref":"#/$defs/business"}],"required":["itemId","title","flavor","firstStep","satisficingLine","seriesTag","capturedDay"],"properties":{"itemId":{"$ref":"#/$defs/text"},"capturedDay":{"$ref":"#/$defs/day"}}},
    "item":{"type":"object","allOf":[{"$ref":"#/$defs/fields"}],"unevaluatedProperties":false,"required":["status"],"properties":{"status":{"enum":["pooled","placed","done","archived"]}}},
    "cell":{"type":"object","allOf":[{"$ref":"#/$defs/fields"}],"unevaluatedProperties":false,"required":["cellId","slot","status","placedDay","naggingDays","ignitedDay","completedDay"],"properties":{"cellId":{"$ref":"#/$defs/text"},"slot":{"$ref":"#/$defs/slot"},"placedDay":{"$ref":"#/$defs/day"},"naggingDays":{"type":"integer","minimum":0},"status":{"enum":["planned","ignited","done"]},"ignitedDay":{"$ref":"#/$defs/optDay"},"completedDay":{"$ref":"#/$defs/optDay"}},"oneOf":[{"properties":{"status":{"const":"planned"},"ignitedDay":{"type":"null"},"completedDay":{"type":"null"}}},{"properties":{"status":{"const":"ignited"},"ignitedDay":{"$ref":"#/$defs/day"},"completedDay":{"type":"null"}}},{"properties":{"status":{"const":"done"},"ignitedDay":{"$ref":"#/$defs/day"},"completedDay":{"$ref":"#/$defs/day"}}}]},
    "week":{"type":"object","additionalProperties":false,"required":["startDay","endDay","lockedDay","settledDay","cells","hitLines"],"properties":{"startDay":{"$ref":"#/$defs/day"},"endDay":{"$ref":"#/$defs/day"},"lockedDay":{"$ref":"#/$defs/day"},"settledDay":{"$ref":"#/$defs/optDay"},"cells":{"type":"array","minItems":9,"maxItems":9,"items":{"anyOf":[{"type":"null"},{"$ref":"#/$defs/cell"}]}},"hitLines":{"type":"array","uniqueItems":true,"maxItems":8,"items":{"enum":["R0","R1","R2","C0","C1","C2","D0","D1"]}}}},
    "empty":{"type":"object","additionalProperties":false},
    "body":{"type":"object","properties":{"itemId":{"$ref":"#/$defs/text"},"cellId":{"$ref":"#/$defs/text"},"slot":{"$ref":"#/$defs/slot"},"directDone":{"type":"boolean"},"undoSeq":{"$ref":"#/$defs/seq"},"action":{"enum":["return_to_pool","carry_to_current","drop"]},"patch":{"type":"object","minProperties":1,"allOf":[{"$ref":"#/$defs/business"}],"properties":{"slot":{"$ref":"#/$defs/slot"}},"unevaluatedProperties":false}}},
    "event":{"type":"object","additionalProperties":false,"required":["seq","day","weekKey","type","payload"],"properties":{"seq":{"$ref":"#/$defs/seq"},"day":{"$ref":"#/$defs/day"},"weekKey":{"anyOf":[{"type":"null"},{"$ref":"#/$defs/key"}]},"type":{"type":"string"},"payload":{"type":"object"}},"if":{"properties":{"type":{"enum":["POOL_ADDED","POOL_ARCHIVED","POOL_EDITED"]}}},"then":{"properties":{"weekKey":{"type":"null"}}},"else":{"properties":{"weekKey":{"$ref":"#/$defs/key"}}},"oneOf":[
      {"properties":{"type":{"const":"POOL_ADDED"},"payload":{"allOf":[{"$ref":"#/$defs/fields"}],"unevaluatedProperties":false}}},
      {"properties":{"type":{"enum":["WEEK_OPENED","WEEK_SETTLED"]},"payload":{"$ref":"#/$defs/empty"}}},
      {"properties":{"type":{"const":"POOL_ARCHIVED"},"payload":{"$ref":"#/$defs/body","required":["itemId"],"maxProperties":1}}},
      {"properties":{"type":{"const":"POOL_EDITED"},"payload":{"$ref":"#/$defs/body","required":["itemId","patch"],"maxProperties":2,"properties":{"patch":{"not":{"required":["slot"]}}}}}},
      {"properties":{"type":{"const":"CELL_PLACED"},"payload":{"$ref":"#/$defs/body","required":["itemId","slot"],"maxProperties":2}}},
      {"properties":{"type":{"const":"CELL_EDITED"},"payload":{"$ref":"#/$defs/body","required":["cellId","patch"],"maxProperties":2}}},
      {"properties":{"type":{"const":"LINE_SET"},"payload":{"$ref":"#/$defs/body","required":["cellId","patch"],"maxProperties":2,"properties":{"patch":{"required":["satisficingLine"],"maxProperties":1}}}}},
      {"properties":{"type":{"const":"CELL_IGNITED"},"payload":{"$ref":"#/$defs/body","required":["cellId"],"maxProperties":1}}},
      {"properties":{"type":{"const":"CELL_DONE"},"payload":{"$ref":"#/$defs/body","required":["cellId","directDone"],"maxProperties":2}}},
      {"properties":{"type":{"const":"CELL_UNDONE"},"payload":{"$ref":"#/$defs/body","required":["cellId","undoSeq"],"maxProperties":2}}},
      {"properties":{"type":{"const":"CELL_REMOVED"},"payload":{"$ref":"#/$defs/body","required":["cellId","action"],"maxProperties":2,"properties":{"action":{"enum":["return_to_pool","drop"]}}}}},
      {"properties":{"type":{"const":"ROLLOVER_CHOSEN"},"payload":{"$ref":"#/$defs/body","required":["cellId","action"],"if":{"properties":{"action":{"const":"carry_to_current"}}},"then":{"required":["slot"],"maxProperties":3},"else":{"maxProperties":2}}}}
    ]}
  }
}
```

**可回放的实例**：周一在 0 号位排「买冬衣」，误点直接完成，当日撤回。当前为待破冰且线集为空；永久锁位与历史首次完成仍有原始事件作证。

```json
{
  "schemaVersion":1,"kitId":"weekly_bingo",
  "pool":[{"itemId":"coat","title":"买冬衣","firstStep":"量肩宽","satisficingLine":"合身且在预算内就买","flavor":"decision","seriesTag":null,"capturedDay":"2026-12-07","status":"placed"}],
  "weeks":{"2026-W50":{"startDay":"2026-12-07","endDay":"2026-12-13","lockedDay":"2026-12-07","settledDay":null,
    "cells":[{"itemId":"coat","cellId":"c3","slot":0,"title":"买冬衣","firstStep":"量肩宽","satisficingLine":"合身且在预算内就买","flavor":"decision","seriesTag":null,"capturedDay":"2026-12-07","placedDay":"2026-12-07","naggingDays":0,"status":"planned","ignitedDay":null,"completedDay":null},null,null,null,null,null,null,null,null],"hitLines":[]}},
  "trace":[
    {"seq":1,"day":"2026-12-07","weekKey":null,"type":"POOL_ADDED","payload":{"itemId":"coat","title":"买冬衣","firstStep":"量肩宽","satisficingLine":"合身且在预算内就买","flavor":"decision","seriesTag":null,"capturedDay":"2026-12-07"}},
    {"seq":2,"day":"2026-12-07","weekKey":"2026-W50","type":"WEEK_OPENED","payload":{}},
    {"seq":3,"day":"2026-12-07","weekKey":"2026-W50","type":"CELL_PLACED","payload":{"slot":0,"itemId":"coat"}},
    {"seq":4,"day":"2026-12-07","weekKey":"2026-W50","type":"CELL_DONE","payload":{"cellId":"c3","directDone":true}},
    {"seq":5,"day":"2026-12-07","weekKey":"2026-W50","type":"CELL_UNDONE","payload":{"cellId":"c3","undoSeq":4}}
  ]
}
```

`seq` 从 1 起连续递增，事件逻辑日不倒退。`weekKey` 是作用周，不总是事件日所在周：`ROLLOVER_CHOSEN` 指来源周；`carry_to_current` 的目标周由事件日唯一推导，`payload.slot` 为目标位置。去向由事件回放派生，不篡改冻结周格；已处理事项与尚未处理事项不混算。恢复时只接受合法回放与所附快照一致的载荷；适配器只合并相容前缀，不截断本机历史、不接受分叉。

| 调用 | 约定 |
| --- | --- |
| `createInitialState()`、`validateState(raw)` | 前者返回空状态；后者返回回放出的独立状态，非法输入抛错。 |
| `addPoolItem(s, fields, day)`、`editPoolItem(s, itemId, patch, day)`、`archivePoolItem(s, itemId, day)` | 新事项可指定稳定 `itemId`，否则从 trace 序号确定性生成；已落位事项不再通过池编辑。 |
| `placeCell(s, weekKey, slot, source, day)` | `source` 是池事项 ID 或新事项字段对象。所有变更返回新 state，不修改输入。 |
| `editCell(s, weekKey, cellId, patch, day)`、`removePlannedCell(s, weekKey, cellId, action, day)` | 未锁位置可通过 `patch.slot` 移到空位；移除选择 `return_to_pool` 或 `drop`。 |
| `igniteCell`、`completeCell`、`undoCellToday` | 参数都是 `(s, weekKey, cellId, day)`。 |
| `getNudgeCells(week, day)`、`getUnsettledPastWeeks(s, day)` | 返回独立只读查询结果；不代写结算。 |
| `resolveCarryoverItem(s, weekKey, cellId, action, options, day)`、`settleWeekIfReady(s, weekKey, day)` | 带入指定 `{slot}`，其余两类传 `{}`；旧周全完结时由调用方显式结算。 |
| `computeStats(s, day)`、`peekMetrics(rawState)` | 均不读系统时间或存储；前者看结算结果，后者从完整历史实时推导六项指标。 |

## 实施记录

- 从 `852d0eb` 落地于本地实现提交 `e26e25e`，不代表 GitHub Pages 已发布。首笔提交的测试使用同一 JSON 回放样例的内置夹具，不依赖下一笔提交才纳入 Git 的提案文件。
- 纯核心为 `public/app/shared/weekly-bingo.js`，壳层适配为 `public/app/shell/weekly-bingo-kit.js`，视图与样式为 `public/app/preview-weekly-bingo.js`、`public/app/weekly-bingo.css`；单测、集成测试分别为 `tests/cvp-weekly-bingo.test.mjs`、`tests/cvp-weekly-bingo-integration.test.mjs`。入口与构建校验同步于 `index.html`、`scripts/verify-production-build.mjs`、`tests/cvp-index-markup.test.mjs`。
- `codecFor` 处理 v4 外层信封；适配器封装/解包 `format`、`version`，纯核心只接受 `kitId`、`schemaVersion` 等核心字段。旧 v4 缺周盘时不清空、不初始化。`CvpCommit.run` 在写失败后还原三个存储键的原始字节及 `revision`，壳层只读重载三套件恢复内存；还原失败时冻结写入，不宣称回滚成功。
- 本地验收：`npm test` 共 277/277；在 `Asia/Shanghai` 与 `America/Los_Angeles` 分别跑完整套件，均 0 失败、0 跳过。GitHub Pages 子路径生产构建与 `verify-production-build.mjs` 通过：27 个脚本依赖、34 项离线资源。
- Phase 2 的 Chrome 390×844 视口通过 Hub、满宽弹层、建格、破冰与补满意线、连线撤回、念叨池入盘、统计冷启动、离线重载检查，控制台零错误。iPhone 真机尚未验证；发布后复核主屏幕安全区、软键盘、系统分享与文件 App 的 JSON 往返。
