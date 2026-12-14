# 武将栏目与微信远程图片验收 · 2026-12-14

## 游戏内路径

[主城](844-city.png) → [武将](844-roster.png) → [立绘与列传](844-bio.png)、[装备](844-equipped.png)、[属性](844-stats.png)。武将页按出战位优先展示，每页最多 8 人。可直达编辑队伍、酒馆和武将画卷。主城原有酒馆和战前编队捷径保留。

180 篇游戏演义小传按武将 ID 关联，含虚构情景。现有 28 位大幅立绘可进画卷，其他武将沿用自己的方形画像。光尘随画像挂载，减少动态效果时不创建。没有人物骨骼动画。

## 验证结果

- 独立测试目录复用工程源码，npm run check 六项门禁通过，73 个测试文件、517 条用例通过。Web 和微信两次目标构建均通过产物校验。离线包 19.11 MB，远程图片包 6.02 MB，两个版本的体积与发布检查均通过。
- Chrome 390 × 844 本地构建触控测试走通子菜单、详情三页、画卷、工坊返场。在独立浏览器测试档开通首关蓝图，实际打造、试穿、确认关羽穿戴、卸下。仅浏览器默认请求的 favicon.ico 返回 404。
- Chrome 390 × 667 使用 Web 调试脚本将 assets 图片前缀对应到微信 subpackages，再接入同一 URL 转换函数。收到 26 个域名响应，已核对[远程武将页](667-roster.png)和[滚动后切回列传](667-return.png)。两种尺寸武将列表、列传、装备和属性首次绘制的页面体检均为零问题。首次访问需等待网络，未就绪时显示姓名首字。
- 服务器 Nginx 已提供 HTTPS，证书由 Let's Encrypt 签发，acme.sh 续期后验证配置并重载。静态路径使用内容版本和长期缓存。版本 `4f3b06d06dfa609e` 共 452 张，13,731,426 字节，服务器校验和外网逐文件 HTTPS SHA-256 比对均通过。

## 更新与回退

在 app 目录运行 `npm run build:wechat:remote` 先生成完整微信工程，再派生 `build/wechatgame-remote`。只拆分包 native 内的图片。启动使用的 logo.png 和 slogan.png 仍在主包。派生目录会重新生成，请勿在其中手改源文件。

1. 按构建输出的新版本号上传 `build/sgcity/<版本号>/` 到服务器暂存目录，保留层级。进入该版本目录运行 `sha256sum -c SHA256SUMS`。仅当全部通过后移入 `/opt/sgcity-assets/sgcity/<版本号>/`。同版本沿用，旧版目录保留给存量客户端。
2. 在 app 运行 `npm run verify:remote`，再执行下列两项检查。确认所有图片可用后才选择远程包预览。

```sh
node ../tools/asset-pipeline/check-sgcity-size.cjs build/wechatgame-remote
node ../tools/asset-pipeline/check-sgcity-release.cjs build/wechatgame-remote
```

3. 微信后台确认 downloadFile 合法域名包含 `https://yebinceshi.top`，保持域名校验开启。用微信开发者工具导入 `build/wechatgame-remote`。真机清缓存冷启动、二次启动、弱网、断网、战斗及画卷仍待验证。远程包首次取图依赖网络，需要完整离线体验时改用 `build/wechatgame`。本次未上传微信体验版或发布游戏。
