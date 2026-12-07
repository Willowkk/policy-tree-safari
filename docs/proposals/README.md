# 演进提案

这里存放未落地或已归档的演进设计案。提案解释设计意图；已生效的线上业务规则以 [Design.md](../../Design.md) 为准。

## 生命周期

`Draft` → `Approved` → `Implemented` / `Shelved`。

- `Draft`：形成方案，尚未批准实施。
- `Approved`：同意实施，尚未落地；不是线上规则。
- `Implemented`：功能已落地，最终生效规则已合并进 `Design.md`。
- `Shelved`：停止推进，保留原案供查阅；不产生线上规则。

收口时，将最终生效规则合并进 `Design.md`；把提案状态改为 `Implemented`，在「落地基线」填写实际落地的 Git Commit Hash，并同步下表。文末 `## 实施记录` 只记三类内容：与原设计的差异、实施中遇到的问题、尚未处理的事项。不复述已生效规则。

## 提案索引

| 编号 | 提案 | 状态 | 关联模块 | 落地基线 |
| --- | --- | --- | --- | --- |
| 001 | [个人赔率台（Calibration Desk）](001-calibration-desk.md) | Draft | `calibration_desk` | 待定 |
| 002 | [自定义里程碑与现实奖励](002-custom-milestones.md) | Draft | `hub / all-kits` | 待定 |
| 003 | [周度破冰板（Weekly Bingo）](003-weekly-bingo.md) | Implemented | `weekly_bingo` | `e26e25e` |
