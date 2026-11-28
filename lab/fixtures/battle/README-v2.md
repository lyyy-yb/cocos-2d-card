# v2 扩展事件 fixtures 归档规范

> Owner：WorkBuddy（2c-lab-v2）｜ 契约来源：`doc/contracts/battle-report-v2.md` §2.5

## 1. 两类样例，别混用

| 类别 | 文件 | source | synthetic | 用途 |
|---|---|---|---|---|
| 引擎真实战报 | MiniMax 产出，`*-v2.json` | `com.game.tools.*` / `1f-battle-close` | `false` 或缺省 | 跨语言 checksum 真值、客户端回放验收 |
| 契约合成样例 | `shield-v2.json` / `energy-v2.json` / `push-bar-v2.json` / `swap-pos-v2.json` / `stacks-v2.json` | `lab/contract-synthetic` | `true` | 验证 runner 能识别 v2 事件类型与附加字段 |

合成样例不是引擎算出来的战报，**不能**用来证明战斗逻辑正确；它只证明实验室管线能读 v2 事件、checksum 算法对 v2 字段同样生效。MiniMax 的真实样例到位后按 §3 替换。

## 2. v2 事件词表（来自冻结契约§2.5）

- 新增事件类型：`ENERGY_CHANGE`（字段 `unitId` / `energy` / `energyDelta` / `hurtType=5`）。
- 追加在既有事件上的字段：
  - `hurtType`：DAMAGE / HEAL / BUFF_ADD / BUFF_REMOVE / POSITION_SHIFT / ENERGY_CHANGE
  - `params`（逗号分隔）、`update`（DAMAGE / HEAL）
  - `stacks` / `shield`（BUFF_ADD）
  - `guardFor` / `lifesteal`（DAMAGE）
  - `swappedWith` / `barBefore` / `barAfter` / `barDeltaPct`（POSITION_SHIFT）
  - `wakeUp`（BUFF_ADD）、`warn`（任意）

**字段顺序即 canonical 顺序**，禁止重排；checksum 只吃扁平 `events`。

## 3. MiniMax 真实战报归档步骤

1. 战报由 `com.game.tools.BattleFixtureMain` 或新 v2 生成器产出，取自真实 `shared-config`。
2. 放入 `lab/fixtures/battle/`，文件名 `*-v2.json`，字段至少含：`name` / `version:"v2"` / `source` / `configVersion` / `result` / `checksum` / `events` / `units`。
3. 把 `synthetic` 设为 `false` 或删除该字段；`source` 写真实生成器类名。
4. 复跑：`node lab/fixtures/generate-v2-fixtures.cjs && node lab/runners/run-all.cjs`。
5. replay runner 会自动扫描所有 `*-v2.json`，`checksum-runner` 自动纳入 checksum 校验，`performance-runner` 自动纳入采样。

## 4. 已知限制

- 合成样例的 `units` 为空数组（checksum 不参与单位快照，契约 §2.3）；真实样例必须带完整单位快照供客户端回放。
- v2 真实战报的 `configVersion` 应为产出时的 `shared-config/version.json`；合成样例跟随当前版本（0.20.0）。
- 客户端播放器对 `ENERGY_CHANGE` 的表现层支持见 `app/tests/battle-event-presentation.test.ts`。
