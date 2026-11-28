# 2a AI 图像资源生成（本地 H3-Image 通道）

- 日期：2026-11-28
- 范围：阶段 1 全部正式美术 —— **32 武将立绘 + 77 技能图标 = 109 张**
- 执行者：MiniMax（2a 线）
- 分支：`2a-ai-art`（worktree `E:\youxiworkspace\game-2a-art`）
- 状态：**已全部落 bundle，七项校验通过，占位图清零（0 / 250）**

---

## 一、结论

| 项 | 结果 |
| --- | --- |
| 出图通道 | ✅ 本地 H3-Image（`http://127.0.0.1:8633`），**不再消耗 matrix 付费额度** |
| 出图成功率 | ✅ 109 张全部成功，**0 失败** |
| 耗时 | 25.5 分钟（106 张新出 + 3 张冒烟时已出），**平均 14 秒/张** |
| 显存峰值 | 3.19 ~ 3.22 GB（8gb profile，稳） |
| 渲染落 bundle | ✅ 255 个文件（32 武将 × 3 槽位 + 77 技能 × 2 槽位） |
| manifest | ✅ 武将 32 / 技能 77 / **缺失 0**，逐文件来源 255 项全部 `ai` |
| 体积 | role **6.26MB**（预算占用 78.31%）/ skill **5.23MB**（65.33%），合计 **11.49MB**，均在 8MB/项预算内 |
| 门禁 | ✅ `validate-assets.cjs` **七项检查全部通过**，退出码 0 |
| 顺带修的缺陷 | ✅ 技能图标提示词模板缺陷（见第四节）——不改的话 77 张技能图全是人物肖像 |

---

## 二、通道与参数

服务是本机部署的 MiniMax-H3-Image（`C:\moxing\minimax-h3-image-server`，FastAPI + uvicorn，
模型 `MiniMaxAI/MiniMax-H3-Image`，W4A8 量化 + 8gb profile）。

| 项 | 值 |
| --- | --- |
| 端点 | `POST /api/jobs`（异步 job）→ `GET /api/jobs/{id}` 轮询 → `GET /outputs/{name}` 取图 |
| 模式 | `t2i`（`mode=edit` 本轮未用） |
| 尺寸 | 武将 768×1024（3:4 / 1K）、技能 1024×1024（1:1 / 1K） |
| 步数 | `steps=3`（pDMD 3-step，服务默认，已缓存） |
| 生成区域 | `generation_area=requested`（按请求尺寸出图） |
| 种子 | **= 资源 id**（如 role-10001 → 10001），同一张图重跑必出同一张，可复现 |
| 提示词增强 | **未启用**（增强是独立接口 `/api/prompts/enhance`，出图不自动扩写） |

> 不自动增强是刻意的：ART-STYLE 要求提示词**逐字复用**，自动扩写会把风格段改写掉，
> 109 张之间就可能漂成几套画风。

**新增脚本**：`tools/asset-pipeline/gen-ai-art-local.cjs`（本地通道）。
与既有 `gen-ai-art.cjs`（matrix 付费通道）**共享同一份提示词批次与同一套后处理**，
差别只在「谁来出图」。两个入口的失败语义也一致：已出货的图原样保留，不清空、不回退。

---

## 三、出图执行

```
[AI 本地美术] 服务：http://127.0.0.1:8633 模型=MiniMaxAI/MiniMax-H3-Image steps=3 增强器=true
[AI 本地美术] 提示词批次 12 个，共 109 张
  [1/109] role-10001.png 768x1024 1375KB 12.8s steps=3 peak=3.19GB
  ...
[AI 本地美术] 完成 106 张，跳过已有 3 张，失败 0 张，耗时 25.5 分钟
[art][OK] ai 模式：渲染 255 个文件，清单 doc\assets\art-registry.json
```

- 批次：武将 4 个（10/10/10/2），技能 8 个（10×7 + 7），共 12 个批次文件
- 单张 12 ~ 15 秒；108 张源图平均 1.2MB
- 源图落在 `serve/build/ai-art/`（该目录已被 gitignore，**源图不入库**，入库的只有渲染后的 bundle 与清单）

---

## 四、顺带修的缺陷：技能图标提示词复用了「角色立绘」模板

**现象**：第一张技能图（青龙偃月）出来是**人物肖像**，不是技能图标。

**根因**：`build-art-prompts.cjs` 里武将与技能**共用同一段 `STYLE`**，那段写的是
「写实国风手游**角色立绘**……上半身取景，视线朝向观者」。
模型读到「角色立绘 + 上半身 + 视线朝向观者」就画人，
把后面那句「技能图标，主体是一柄兵器或冲击的锋芒」压过去了。

**为什么不能将就**：ART-STYLE §4 规定技能图标是**可辨认的形状**（刀锋 / 治疗环 / 符印 / 护盾 / 能量球），
不是人像；而且客户端会把技能图标裁成 96×96 —— 人物脸裁进去就废了。
按原模板跑完，77 张技能图标会全是人物肖像。

**改法**（两处，都记在风格规范里）：

1. `tools/asset-pipeline/build-art-prompts.cjs` 新增 `STYLE_ICON` 常量，技能改用它：

   ```text
   中国三国题材，写实国风手游技能图标。
   厚涂质感，电影级侧逆光，低饱和冷色调，细节克制不堆砌。
   画面里只有主体物，居中构图，主体占画面约七成。
   不要人物，不要人脸，不要场景陈设，不要文字、不要水印、不要 logo、不要边框、不要 UI 元素。
   背景为深色纯净渐变。
   ```

2. `doc/assets/ART-STYLE.md` 新增 §5.1，把这段记为**风格的唯一出处**的一部分
   （风格规范是唯一出处，换风格改那里，不改代码）。

**影响面已核对**：重跑 `build-art-prompts.cjs` 后，
`doc/assets/art-prompts/roles/**` **零内容变化**（只有换行符差异），只有 skills 批次与 art-plan 变了。

---

## 五、质量抽检

| 资产 | 观察 |
| --- | --- |
| role-10001 关羽 | 国风写实重甲盾卫，盔缨、举盾姿态；深色纯净渐变背景；无文字、无水印、无 UI 元素；青绿调（蜀） |
| role-90001 敌将 | 长柄兵器、气势凌厉；剪影按职业走（WARRIOR 窄肩昂首） |
| role-80001 BOSS | 紫黑冷调（魔）、重甲持长柄武器，体型更厚重 |
| skill-20001 青龙偃月 | **刀锋 / 冲击锋芒**，暖金橙，主体居中约占七成，**无人、无文字** |
| skill-20101 水淹七军 | 刃形意象，金银双色，仍是 DAMAGE 的「刀锋」形状语言 |

**画框与文字仍由代码统一画**（`art-render.py`）：武将名 / ID / 稀有度宝石 / 阵营色框全部是后期叠加，
AI 图本身不带任何文字——这正是 ART-STYLE §1「不要文字」硬要求要的效果（模型写汉字必然写错）。

---

## 六、产物与门禁

| 步骤 | 命令 | 结果 |
| --- | --- | --- |
| 渲染 | `python tools/asset-pipeline/art-render.py --mode ai --ai-dir serve/build/ai-art` | 渲染 255 个文件，写出 `doc/assets/art-registry.json`（逐文件来源） |
| manifest | `node tools/asset-pipeline/build-manifest.cjs` | 武将 32 / 技能 77 / 缺失 0；来源 ai（逐文件 255 项） |
| 体积 | `node tools/asset-pipeline/size-report.cjs` | role 6.26MB（78.31%）/ skill 5.23MB（65.33%）/ 合计 11.49MB |
| 校验 | `node tools/asset-pipeline/validate-assets.cjs` | **七项检查全部通过，退出码 0** |

> 体积从「灰模 5.17MB（占位 220 / 正式 30）」变成「正式美术 11.49MB（占位 0 / 正式 250）」。
> 预算 8MB/项**没有超**（role 78.31%、skill 65.33%），首包 150MB 预算也远够。

---

## 七、改动清单

| 文件 | 改动 |
| --- | --- |
| `tools/asset-pipeline/gen-ai-art-local.cjs` | **新增**：本地 H3-Image 出图入口（异步 job + 轮询 + 下载 + 失败重试 + 断点续跑） |
| `tools/asset-pipeline/build-art-prompts.cjs` | 新增 `STYLE_ICON` 常量，技能提示词改用它（+20 行） |
| `doc/assets/ART-STYLE.md` | 新增 §5.1 技能图标风格段（+17 行） |
| `doc/assets/art-prompts/skills/*.json` | 8 个批次文件的提示词随之更新（每文件 10 行） |
| `doc/assets/art-prompts/art-plan.json` | 技能提示词同步更新 |
| `app/assets/bundles/**` | 255 个正式美术文件替换为 AI 图（icon/card/battle/effect） |
| `doc/assets/art-registry.json` | 逐文件来源登记全部为 `ai` |
| `doc/assets/asset-manifest.json` | 逐文件 sha256/字节数/来源重算 |
| `doc/assets/bundle-size-report.{json,md}` | 体积报告重算 |

---

## 八、归属与待办（跨线提示）

1. **资产管线归属仍是 WorkBuddy**（§2.5 E5）。本轮我只做了**新增**（`gen-ai-art-local.cjs`）
   与**一处模板修复**（`STYLE_ICON`），没有改动管线既有结构；
   `gen-ai-art-local.cjs` 建议由 WorkBuddy 评审后并入主线，或明确保留为 MiniMax 线的本地通道。
2. **§2.5 E5 与 §4 美术并行线口径打架**：E5 写「AI 出图执行归 WorkBuddy」，
   §4 写「AI 图额度到位后 MiniMax 分批切换（32 武将 → 79 技能）」。
   本轮按用户直接指示由 MiniMax 执行，已在 §4 那句方向上完成 32 武将 + 77 技能；
   后续谁接手这 109 张的迭代，需要把这两句统一。
3. **下一批 AI 图**（阶段 2 的 30 卡 + 60 技能）沿用同一条命令即可：
   `node tools/asset-pipeline/build-art-prompts.cjs` → `node tools/asset-pipeline/gen-ai-art-local.cjs`。
4. **Spine 路线仍未决**（外包 vs AI 立绘 + 简易骨骼），不晚于阶段 2 波 2，阶段 3 关键路径。
5. 正式美术一旦上线，**客户端 1b-4 的占位兜底仍要留着**（`asset-manifest` 的 fallback 字段），
   缺图不白屏这条不能因为图齐了就撤掉。

---

## 九、复现

```powershell
# 0. 服务先起：H3-Image 在 http://127.0.0.1:8633（/api/health 应为 ok 且 loaded=true）
# 1. 提示词（改了内容表或风格规范后才需要重跑）
node tools/asset-pipeline/build-art-prompts.cjs
# 2. 出图（可 --dry-run / --only roles|skills / --limit N / --force 调试）
node tools/asset-pipeline/gen-ai-art-local.cjs
# 3. 渲染 + 清单 + 体积 + 校验
python tools/asset-pipeline/art-render.py --mode ai --ai-dir serve/build/ai-art
node tools/asset-pipeline/build-manifest.cjs
node tools/asset-pipeline/size-report.cjs
node tools/asset-pipeline/validate-assets.cjs
```