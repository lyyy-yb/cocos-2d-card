# 远程高清立绘链路 · 验收证据（2026-12-15）

## 结论

远程高清立绘链路已跑通并拿到画面证据：清单 → HTTPS 取图 → 建帧 → 上屏，截图里看到的就是服务器上那张 512×768 国画立绘。
过程中挖出一个**会冻死整个游戏**的真缺陷（远程图一到位渲染循环就死），已定位根因、修掉并补了回归用例。

## 一、链路口径

- 清单：`app/assets/bundles/config/remote-portraits.json`，版本 `e6503ff749bbfc90`，16 条登记（附录 A 图 02 八人 + 图 03 八人），`base = https://yebinceshi.top/sgcity/`。
- 服务器按内容版本分目录：`https://yebinceshi.top/sgcity/<版本>/role/<武将 id>/detail.jpg`（512×768，约 52–70KB/张）。
- 运行时：详情页与画卷先取远程高清，取不到（离线、域名未进白名单、404、超时 15 秒）落回包内 192×192 基础画像，不白屏。
- 包体：高清一律不进包。整包 19.45MB / 20MB，16 张高清进包 0 字节。

## 二、服务器位置说明（为什么取证时是本地回源）

服务器还没拿到上传凭据，版本目录 `e6503ff749bbfc90/` 尚未上线。取证脚本用 CDP 的 Fetch 域把
`https://yebinceshi.top/sgcity/...` 回源到本地待上传目录 `app/build/sgcity-hd/e6503ff749bbfc90/`——
URL、清单内容、文件字节与将来上服务器完全一致，客户端代码路径不变；
已发布的老版本 `4f3b06d06dfa609e` 在真实服务器上另测过（200 / 19934B / `access-control-allow-origin: *`），确实能取到。

## 三、挖出的真缺陷（已修）

| 项 | 事实 |
| --- | --- |
| 现象 | 远程图到位后画面停在「展卷中…」，连拍四帧字节完全一致；浏览器 rAF 正常（2.5 秒 151 帧），但 Cocos `director.getTotalFrames()` 卡在 1427 不动 |
| 定位 | 订阅 `Runtime.exceptionThrown` 抓到每帧异常 `TypeError: this._texture.getHash is not a function`，堆栈 `updateRenderData → updateRenderer → tick → _handleRAF` |
| 机理 | 异常打断 Cocos 的 rAF 链 → 渲染循环死掉 → 画面停最后一帧、整个游戏冻住（真机同症，不是截图问题） |
| 根因 | 引擎 3.8 的 `assetManager.loadRemote` 回调给的是 **ImageAsset**，不是 Texture2D。旧写法把 ImageAsset 直接塞进 `SpriteFrame.texture`，`SpriteFrame._texture` 变成没有 `getHash` 的对象 |
| 修法 | 改用引擎官方 `SpriteFrame.createWithImage(image)`（`cc.d.ts` 有声明），补齐合规纹理与 UV |
| 效果 | 帧数 247 → 2304（60fps 正常推进），零未捕获异常，画卷里画出陈到高清立绘 |
| 回归 | `app/tests/sg-remote-portraits.test.ts` 增源码断言用例，钉死「不得再把 loadRemote 标成 Texture2D、必须走 createWithImage」 |

## 四、证据清单

| 文件 | 说明 |
| --- | --- |
| `01-画卷-陈到-远程高清.png` | **主证据**：画卷 1/37 陈到，512×768 高清立绘由 `https://yebinceshi.top/sgcity/e6503ff749bbfc90/role/H003/detail.jpg` 远程取来并上屏 |
| `02-详情-周仓-包内基础画像.png` | 对照：周仓不在清单里，走包内基础画像，链路不崩 |
| `03-修复前-画卷停在展卷中.png` | 修复前同一场景：画面停在「展卷中…」，远程图没画出来 |
| `04-修复前-未捕获异常.txt` | 修复前的未捕获异常堆栈（每帧重复抛） |
| `05-控制台-修复后.log` | 修复后完整控制台：`远程高清开始取图 …` → `远程高清回调 … 成功 512x768` → `attach gallery-art 714x1071` |
| `06-服务器回源记录.txt` | 服务器回源记录：本次取到的是 68934 字节的 `role/H003/detail.jpg` |

## 五、复现方式

```powershell
# 1. 本地静态服务器指向 web 构建（构建前先停旧进程，否则文件句柄占着会 EPERM）
$env:SGCITY_WEB_ROOT = "<工作树>\app\build\web-mobile"
node E:\youxiworkspace\_tmp\guoman-b1-v1\serve.cjs

# 2. 跑取证脚本（真实 Chrome，390×844，?debug=1 打开调试句柄）
node tools/asset-pipeline/sgcity/cdp-remote-portrait-proof.cjs <输出目录>
```

脚本会临时改构建产物两处：把仓库源清单写进构建产物、把陈到的 artId 插到画卷队首。
只是为了在「未招募」状态下取证，不改仓库源码，下次构建即失效。

## 六、还没做的

- **服务器上传**：缺 `root@8.145.55.171` 的可用凭据，版本目录 `e6503ff749bbfc90/` 未上线。上线后要跑 `npm run verify:remote-portraits` 做外网逐文件 SHA-256 核对。
- **画卷暂未扩**：画卷现 36 人，附录 A 已出的三批（24 人）还没进画卷。等首次上传成功再统一扩，避免出现「有立绘位但只有基础画像」。
- **真机回归未覆盖**：远程链路的离线 / 弱网 / 域名未进白名单三条路径还没进 `docs/sgcity-真机回归清单.md`。
- **已审肖像四人**（H070 曹节 / H071 曹宪 / H136 祝融 / H177 羊徽瑜）在附录 A 名单内，最终是让位给新高清脸还是保留，待定。
