# 远程高清超时补挂（2026-12-15）

> 日期：2026-12-15　分支：`feature/huajuan-batch1`　工作树：`E:\youxiworkspace\game-sg\.worktrees\huajuan-batch1`
> 触发来源：附录 A 图 08 八人高清立绘批次实测时暴露的缺陷

## 一、问题

图 08 取证时用 CDP 连点「上一幅/下一幅」，一次并发八张远程高清取图，
发现只要有一张在 15 秒兜底窗口内没回来，**这个武将在整个会话里都只能看包内 192×192 方图**。

根因在 `core/AssetRepo.ts`：原来把「取图 + 15 秒超时」的 race 结果直接写进 `remoteFrames` 缓存。
超时那一刻缓存里存的就是 `null`，之后无论网络好不好、翻多少遍，都不会再发起请求——
一次网络抖动变成永久降级。

## 二、改法（口径先入契约，再改代码）

契约 `doc/contracts/sgcity-seams.md`「2026-12-15 远程高清立绘」补了「取图口径」一条：
超时只对本次调用生效，超时或失败都不写进长期缓存；同一地址并发共用一次取图；
取图失败清掉缓存，下次调用重新发起；迟到的远程图如果画面上仍是这一幅，把图补挂上去。

| 文件 | 改动 |
| --- | --- |
| `core/RemotePortraits.ts` | 新增纯逻辑 `remoteFrameRequest`（缓存取图本身，失败清缓存）与 `remoteFrameWithFallback`（超时只对本次调用生效）。计时器靠注入，纯逻辑层不碰平台 API，可在 Node 里直接测 |
| `core/AssetRepo.ts` | 取图改用上面的口径；`roleDetailPortraitFrame` 多一个可选 `onRemote` 回调，迟到的远程高清到了再给一次帧 |
| `standalone/ui/portraitGallery.ts` | 画卷改认「画面上是不是这一幅」而不是「第几次翻页」；迟到的远程高清到了就把包内方图换成高清 |

## 三、验证（真实 Chrome，390×844，CDP 把远程请求压住 17 秒）

用 CDP 的 Fetch 域把远程高清请求拦下、延迟 17 秒再放行，稳定复现「首帧超过 15 秒兜底窗口」。

| 证据 | 说明 |
| --- | --- |
| `01-超时当时-落回包内方图.png` | 15 秒兜底窗口过后，画面落回包内 192×192 基础画像（`tex=2048x2048`，图集贴图），不白屏 |
| `02-迟到回包后-自动补挂高清.png` | 迟到的高清到位后自动换上：`tex=512x768`，完整全身立绘，无拉伸 |
| `03-翻走再翻回-仍为高清.png` | 翻走再翻回仍命中缓存的高清（修复前这里会一直是方图） |
| `04-门禁与体积.txt` | 六道门禁 + 单测 + 清点 + 体积 + 禁止项日志 |
| `console-延迟取图.log` | 浏览器控制台全量日志 |

控制台关键行：

```
log [AssetRepo] 远程高清开始取图 https://yebinceshi.top/sgcity/5e0522134d0fdc18/role/H116/detail.jpg .jpg
log [AssetRepo] 远程高清回调 https://yebinceshi.top/sgcity/5e0522134d0fdc18/role/H116/detail.jpg 成功 512x768
```

未捕获异常 0 条。

回归用例在 `app/tests/sg-remote-portraits.test.ts`（新增 4 条）：
超时只让本次调用落回包内、失败后清缓存能重试、同一地址并发只发一次请求、成功的结果留在缓存里。

## 四、门禁与体积

| 项 | 结果 |
| --- | --- |
| `npm run check` | 六道门禁全绿；74 个测试文件 / 528 个用例全过 |
| `npm run check:role-assets` | 11 项通过 |
| 主包 | 2.16MB / 4MB |
| 启动包 | 2.82MB / 3MB |
| 整包 | 19.05MB / 20MB |
| `npm run check:release` | 1055 个文件零命中 |

## 五、遗留

- 微信端真机未复跑（本会话开发者工具 GUI 自动化不可用）。
- 15 秒兜底窗口本身没改：服务器不回时仍要落回包内，不让界面一直等。
