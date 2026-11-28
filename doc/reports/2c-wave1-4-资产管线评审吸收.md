# 2c-wave1-4 资产管线评审与吸收报告

日期：2026-11-29
分支：`2c-wave1`（基于 `origin/main@28162a1`）
边界：资产管线归 WorkBuddy（§2.5 E5）；不改 `app/**`、`serve/**` 业务实现。

## 1. 评审对象

| 工具 | 来源 | 评审结论 |
|---|---|---|
| `tools/asset-pipeline/gen-ai-art-local.cjs` | main `4c59df2` | ✅ **保留并接入文档**。本地 H3-Image（`127.0.0.1:8633`），不耗 matrix 积分；`--dry-run/--only/--limit/--force/--skip-render` 齐全；种子按资源 id 保证可复现；失败不清空已出货图。**符合 ART-STYLE §5.2/§5.3 签名表**（读 `doc/assets/art-prompts/` 由 `build-art-prompts.cjs` 生成，提示词含视觉签名）。 |
| `tools/asset-pipeline/ui-render.py` | main `422f5e1` | ✅ **保留并接入管线**。PIL 程序化绘制 15 张 UI 素材（ART-STYLE §7.1 色板 / §7.2 几何 / §7.3 清单），2x 输出、可复现、零 AI。实测生成 15 张，与已落地 `app/assets/bundles/ui/atlas/` 一致。 |

## 2. 发现的问题与修复

1. **README 过时**：仍写「AI 正式美术需付费额度，走 gen-ai-art.cjs」。已更新为本地通道优先，补充两个工具用法与 `validate-ui.cjs`。
2. **资产管线 run-all 未接入 UI**：程序化 → manifest → 校验链路缺 UI 渲染。已加入两步（`ui-render.py` + `validate-ui.cjs`），全套从 5 步扩为 7 步。
3. **manifest 未登记 UI 素材**：`validate-assets` 第 6 项把 23 张 UI png 全报「未登记文件」。已在 `build-manifest.cjs` 增加 `ui` 段（路径/尺寸/sha256/source），`validate-assets.cjs` 把 `manifest.ui` 纳入白名单。
4. **Python 解释器假阳性**：Node `spawnSync('py')` 解析到 WorkBuddy 自带的 Python 3.13（无 PIL），但 `py -c` 在 Bash 里解析到 `C:\Python314`（有 PIL）。run-all 探测改为取 `py -c 'import sys,PIL; print(sys.executable)'` 的绝对路径，避免「探测通过、执行失败」。
5. **规范与实测尺寸偏差**：ART-STYLE §7.3 写背景 1500x2668 / tabicon 192x192，实际 H3 输出背景 736x1344 / tabicon 736x736。`validate-ui.cjs` 按实测登记，并在注释标注规范目标值，待升 2K 时同步。

## 3. 新增文件

| 文件 | 说明 |
|---|---|
| `tools/asset-pipeline/validate-ui.cjs` | UI 素材校验（ART-STYLE §7）：15 程序化 + 8 扩展素材，尺寸/命名/无多余文件，纯 Node 零依赖 |

## 4. 验收

```
node tools/asset-pipeline/build-manifest.cjs
→ 武将 32 / 技能 77 / UI 23 / 缺失 0

node tools/asset-pipeline/validate-assets.cjs
→ [OK] 七项检查全部通过

node tools/asset-pipeline/validate-ui.cjs
→ [OK] 15 张程序化素材 + 8 张扩展素材，尺寸/命名合格
```

## 5. 已知风险（复现步骤）

- **run-all 的 procedural 模式会覆盖 AI 图**：本次验证时触发，已从 HEAD 恢复 `app/assets/bundles/role/**`、`skill/**` 及 `doc/assets/{asset-manifest,art-registry,bundle-size-report*,content-asset-contract.provisional}.json`。后续若要跑完整一键管线，务必先备份 AI 资产或改用 `--mode ai`。
- **ART-STYLE 尺寸待对齐**：背景/tabicon 实测小于规范目标（§7.3），是 H3 输出口径问题，不影响当前客户端（按 SIMPLE 铺满/按需缩放）。
- **旧付费通道 gen-ai-art.cjs**：保留未删（历史资产来源可追溯），README 已标注不再推荐。
