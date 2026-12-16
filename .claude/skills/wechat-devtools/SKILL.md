---
name: wechat-devtools
description: |
  用微信开发者工具的 CLI 与 CDP 自动化驱动本项目微信包：抓模拟器里小游戏的完整启动
  console/异常、截模拟器画面、在游戏上下文里求值表达式、出真机预览二维码、上传提审包。
  Use when the user asks to 验证微信包能不能起、抓开发者工具的 console、"模拟器里跑一下
  看日志"、出真机预览二维码、上传微信包, or after `npm run build:wechat` to smoke-test
  the package actually boots. Do not use for 浏览器包验证（web-mobile 走 preview 面板
  或 headless Chrome 截图，见 AGENTS.md）、Cocos 构建本身（`npm run build:wechat`）、
  或真机回归清单（真人执行，docs/sgcity-真机回归清单.md）。
---

# WeChat DevTools 自动化（小游戏）

## 硬背景——为什么不是 miniprogram-automator

- 微信官方自动化 SDK `miniprogram-automator` 的 App/Page API **只支持小程序**；小游戏项目
  连上自动化端口后所有指令都 "timeout waiting for automator response"（2026-12-16 实测
  两次 + 官方社区一致结论）。本项目是 `compileType: game`，此路不通，不要在这条路上花时间。
- 可行方案：开发者工具是 Electron 应用。用 `--remote-debugging-port` 启动后走 CDP，
  模拟器里的游戏本体是一个独立 webview target（title「小游戏运行时」，url `.../gamePage.html`），
  attach 它的会话即可拿到游戏 console、异常、截图（只截模拟器画面）与任意表达式求值。

## Setup（一次性，机器现状 2026-12-16 已满足）

- `npm install --no-save ws`（仓库根 node_modules；脚本解析依赖靠它）
- 开发者工具：服务端口已开 + 已登录。验证：`"$CLI" islogin` → 输出 `{"login":true}`
  - 未开端口：IDE 设置 → 安全设置 → 服务端口 打开；未登录：`"$CLI" login` 扫码
- 不需要装 miniprogram-automator

## 关键路径（本机）

- CLI：`/c/Program Files (x86)/Tencent/微信web开发者工具/cli.bat`（下称 `$CLI`，Git Bash 直接加引号可执行）
- IDE 主程序：`/c/Program Files (x86)/Tencent/微信web开发者工具/微信开发者工具.exe`
- 微信包：`E:\youxiworkspace\game-sg\app\build\wechatgame`（CDN 分包版 `wechatgame-remote`）
- 注意：IDE 窗口标题是**项目名 `sanguo`**，不含"微信开发者工具"字样——按标题找窗口别搜错词

## Procedure

1. **出包**：`cd app && npm run build:wechat`（构建器自动 sync-config + 产物完整性核对；
   退出码 0 只说明流程走完，能不能起要靠第 3 步实测）

2. **带 CDP 端口启动 IDE**（IDE 已在跑就先 `"$CLI" quit`）：
   ```bash
   "/c/Program Files (x86)/Tencent/微信web开发者工具/微信开发者工具.exe" \
     --remote-debugging-port=9222 --project "E:\youxiworkspace\game-sg\app\build\wechatgame" &
   ```
   项目窗口自动打开并编译，等模拟器里能看到游戏画面再进行下一步。
   **要抓完整启动 console 就是这一步顺便完成**：quit 重启后游戏自然全新启动，
   第 3 步的脚本会自动等到运行时出现、从启动第一时间开始抓（最多等 120s）。

3. **采集 console / 异常 / 截图**（从仓库根运行）：
   ```bash
   node .claude/skills/wechat-devtools/scripts/wx-console.js \
     --out "E:\youxiworkspace\_tmp\wx-<主题>" [--duration 15000] [--evaluate "<js 表达式>"]
   ```
   - 脚本轮询等待"小游戏运行时" webview 出现（IDE 还在编译也没关系），attach 后采集
     duration 秒 console/异常，然后截图并在游戏上下文求值
   - **不要对运行时做 Page.reload**——实测会直接把运行时拆掉且不一定自己恢复
     （`"$CLI" open --project <包路径>` 可救回）；抓启动 console 一律走"重启 IDE"路线
   - 在游戏上下文求值示例：`--evaluate "typeof wx !== 'undefined' ? wx.getSystemInfoSync().platform : 'no-wx'"`

4. **判读**：console.log 看 Cocos 场景加载、`[AssetRepo]` 图集加载、业务日志与报错；
   exceptions.log 应为空；screenshot.png 看画面是否正常；summary.json 汇总一切。

5. **真机预览二维码**：`"$CLI" preview --project "E:\...\wechatgame" --qr-output "E:\youxiworkspace\_tmp\wx-preview-qr.png" --qr-format image`
   —— 扫码后真机跑的就是这个包目录的当前内容。

6. **上传提审包**：`"$CLI" upload --project "E:\...\wechatgame" -v <x.y.z> -d "<版本说明>"`
   （提审在 mp.weixin.qq.com 后台操作；上传前过 `npm run check:size` / `check:release`）

## Output contract

- 原始证据落 `E:\youxiworkspace\_tmp\wx-<主题>\`（AGENTS.md 约定：草稿与中间产物不进 git）
- 结论性证据按项目惯例转存 `docs/evidence/<日期>-<主题>/`（截图 + console 摘要 + README）
- 回报里给出：console 条数 / 异常有无 / 截图路径 / evaluate 结果

## Failure handling（按序排查）

| 症状 | 处置 |
|---|---|
| CDP 端口连不上 | IDE 没带调试端口启动 → `"$CLI" quit` 后按第 2 步重起 |
| 找不到"小游戏运行时" webview | `"$CLI" open --project <包路径>`，等模拟器编译完成（窗口见游戏画面）再连 |
| 谁对运行时做了 Page.reload | 运行时会被拆掉 → `"$CLI" open --project <包路径>` 救回；抓启动 console 一律走重启 IDE 路线 |
| `islogin` 报错 | 服务端口未开或未登录 → 设置→安全设置→服务端口 / `"$CLI" login` 扫码 |
| 模拟器白屏/启动异常 | 看 exceptions.log + console 报错；先 `npm run check:release` 核对包完整性（2026-12-01 有过分包配置丢配置表的先例） |
| 截图超时 | 模拟器重建中 → 重跑一次；仍不行用 `scripts/wx-ide-shot.ps1` 截 IDE 整窗兜底（纯 ASCII 文件，别往里写中文——PS5.1 按 GBK 读脚本会截断中文字符串） |
| automator 复活诱惑 | 不存在。会 timeout，别浪费时间（见"硬背景"） |

## Examples

**Input**: "微信包构建完了，起一下看有没有报错"
→ 第 2-4 步：带端口起 IDE → wx-console.js 采集 → 回报 console 条数/异常/截图，
异常非空就贴出前几条异常栈。

**Input**: "出个真机预览码，我手机上试试"
→ 第 5 步，回报二维码文件路径让用户扫码；提醒扫码前别再动包目录。
