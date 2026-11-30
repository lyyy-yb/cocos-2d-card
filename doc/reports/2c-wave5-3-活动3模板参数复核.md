# 2c-wave5-3 · 活动 3 模板参数复核

- 分支：`2c-wave5`
- 日期：2026-11-30
- 对象：`shared-config/activity-template.json` 三模板（SIGNIN / ACCUMULATE / EXCHANGE）
- 边界：只复核参数；`enabled` 全部保持 0，等 Claude 客户端活动页联调完成后再启用。

## 1. 结论

三模板的**词条、奖励 drop、货币 key、档位数值均可解析且自洽**，本波不改参数。发现一项需要在联调前确认的口径：SIGNIN 的活动窗口是 31 天，但只有 7 档；第 8 天起服务端会把全部 7 档判为「已过期」，只能付费补签。需产品确认这是「31 天补签窗口」还是应把窗口缩到 7 天。

## 2. 参数核验

| 模板 | configId | enabled | 窗口 | 参数判据 | 结果 |
| --- | --- | --- | --- | --- | --- |
| SIGNIN | 301 | 0 | 2026-12-01 ~ 2027-01-01 | 7 档、dropId 9901~9907、词条 18471~18477、makeupCost=50、costKey=coin | 通过 |
| ACCUMULATE | 302 | 0 | 同上 | 4 档 600/3000/9800/19800 分（¥6/30/98/198）、单位 FEN、dropId 9931~9934、词条 18725~18728 | 通过 |
| EXCHANGE | 303 | 0 | 同上 | 3 档 100/300/800 coin、dropId 9941~9943、词条 18731~18733、costKey=coin | 通过 |

明细：

- `activity-template.json` 的 18721~18733 共 13 个词条全部存在且非空。
- SIGNIN 9901~9907 的奖励为 silver 2000~14000 + coin 10~70，逐档递增，第 7 天为大奖。
- ACCUMULATE 9931~9934 的奖励为 coin 60~600 + silver 6000~60000，档位与累充金额单调一致。
- EXCHANGE 9941~9943 的兑换物分别为 silver 5000 / diamond 50 / diamond 150 + silver 30000，成本 100/300/800 coin，价值梯度合理。
- 三个 `activityId`（SIGNIN_202612 / ACCUMULATE_202612 / EXCHANGE_202612）互不相同。
- `accountScoped=false` 与「按玩家领取、按服记录」的现有模板实现一致。
- `timeZone=Asia/Shanghai`、`resetHour=0` 与签到面板的自然日口径一致。

## 3. 待确认项

### 3.1 SIGNIN 窗口长度与档位数不匹配

`SigninTemplate.todayIndex()` 返回窗口内自然日序号，`currentDay()` 将其夹到档位数 7；`claim()` 对 `dayDate < today` 的档位一律按补签收费。当前窗口覆盖 31 天，因此：

- 2026-12-01~12-07：每天可免费领对应档位；
- 2026-12-08~2027-01-01：7 档全部进入补签状态，每档 50 coin。

两种可选口径：

| 口径 | 改法 | 影响 |
| --- | --- | --- |
| 保留 31 天补签窗口 | 不改表，在活动说明词条 18722 明确「7 天奖励，窗口内可付费补签」 | 零服务端改动；玩家有较长补签期 |
| 改为 7 天活动 | `window.end` 改 2026-12-08T00:00+08:00 | 活动页只显示 7 天，之后不可领，需运营排期下一期 |

本波不改，留给 Claude 联调时按产品口径决定。

### 3.2 与每日任务 05:00 周期的关系

活动模板按自然日 00:00 切；每日任务按 05:00 切。当前 `SigninService.signedSince()` 已用 `sign_date >= 周期起点` 绕开这个错位，Activity3 签到若独立发奖则不写 `signin_day_record`，每日任务读不到。合并方案见 `doc/contracts/wave5-signin-merge-plan.md`。

## 4. 证据索引

- `shared-config/activity-template.json`
- `shared-config/{term,drop}.json`
- `serve/game-server/src/main/java/com/game/wave2/activity/SigninTemplate.java`
- `serve/game-server/src/main/java/com/game/wave2/activity/AccumulateTemplate.java`
- `serve/game-server/src/main/java/com/game/wave2/activity/ExchangeTemplate.java`
