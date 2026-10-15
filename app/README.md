# app —— Cocos 客户端

## 先说清楚当前状态

本机**没有安装 Cocos Creator**，所以这里没有编辑器生成的工程文件（`settings/`、`profiles/`、
`library/`、`assets/*.meta`），也无法在本机验证 Android 构建。

因此本目录提供的是**可直接接入的脚本层**：用 Cocos Creator 3.8 新建一个 2D 工程
（竖屏 750×1334，TypeScript），然后把本目录的 `assets/` 与 `tsconfig.json` 拷进去即可。

## 接入步骤

1. 安装 Cocos Creator 3.8.x
2. 新建 2D 工程（JavaScript 关闭，选 TypeScript）
3. 把 `app/assets` 与 `app/tsconfig.json` 覆盖到工程根目录
4. 把 `shared-config/` 整个目录作为 Asset bundle 的远端资源（或直接放 `assets/resources/`）
5. 补上 `assets/scripts/battle/BattleStage.ts` 等与 Cocos 节点绑定的表现层脚本

## 客户端的三条铁律（写代码前先读）

1. **不做任何战斗数值计算。** 伤害、血量、掉落全部来自服务端战报。客户端只有飘字和血条动画。
2. **不读配置以外的任何数据源决定战斗表现。** `ConfigService` 是唯一的配置入口。
3. **战报必须校验 checksum。** 播放结束后重算，与服务端返回值比对，不一致立即上报。

## 跨语言契约（最容易出事的一处）

`BattleReport.ts` 里的 FNV-1a 校验和必须与 `serve/sim-core` 的 `Checksum.java`
**逐字节一致**：同样的规范化字符串拼接规则、同样的分隔符、同样的乘法溢出行为。
两边任何一处改动都会让所有对局校验失败。修改任一端时必须同时改另一端，并跑通
`DeterminismTest` 与客户端回放校验。