# 微信小游戏构建与预览

在单机仓库根目录进入 `app/`。使用 Cocos Creator 3.8.8。首次安装依赖运行 `npm ci`。若 Creator 不在默认位置，用 `COCOS_CREATOR` 指向安装目录。微信 AppID 默认值见[构建脚本](../app/tools/creator-build.cjs)，换号用 `SG_WX_APPID`。

## 1. 从源码到微信包

```powershell
cd app
npm run check
npm run build:wechat
npm run check:size
npm run check:release
```

每步成功后再执行下一步。微信产物在 `app/build/wechatgame/`。浏览器自检用 `npm run build:web`，产物在 `app/build/web-mobile/`。

两个构建命令都先同步 `shared-config/sgcity/`，再调用 Creator，最后核对产物完整性。普通配置进入 resources，塔层大表进入 config 分包。不要改同步副本。Creator 返回 36 表示构建流程成功，仍须通过脚本的完整性检查。若设置文件变动，先查看差异，保留原有手改。

## 2. 检查范围

| 检查 | 依据 | 关注点 |
|---|---|---|
| 源码 | [接缝契约 §3](../doc/contracts/sgcity-seams.md) | 六项静态检查、单元测试和预期失败项 |
| 产物完整性 | [check-sgcity-build](../tools/asset-pipeline/check-sgcity-build.cjs) | 配置、启动场景、微信分包登记及 AppID |
| 体积 | [check-sgcity-size](../tools/asset-pipeline/check-sgcity-size.cjs) | 脚本按主包 4 MB、启动包 3 MB、整包 20 MB 检查 |
| 发布扫描 | [check-sgcity-release](../tools/asset-pipeline/check-sgcity-release.cjs) | 旧联网模块和写死的服务端地址等禁项 |

主包是分包目录之外的文件，启动包还包括启动必需的分包，整包包括所有分包。查体积用对应包的日志，见[12 月 5 日样本](evidence/testable-v1/release-gates/2026-12-05_size.txt)。脚本预算与平台后台的实时审核要求分别核对。

微信构建参数通过 `configPath` 读取，分包配置见 [builder.json](../app/settings/v2/packages/builder.json)。不要用不完整的 `bundleConfigs` 列表覆盖项目设置，未列出的资源包可能被静默丢弃。角色素材从本地 bundle 读取，缺图规则见[素材清单](../doc/assets/role-asset-inventory.md)。

## 3. 微信开发者工具

打开本次构建的 `app/build/wechatgame/`，核对 AppID、产物和版本，生成新的预览码。预览会上传构建产物。旧二维码不能用于确认新包。

本机曾使用开发者工具的服务端口调用 `/v2/open`、`/v2/autopreview`，参数 `project` 是经过 URL 编码的产物绝对路径。端口、登录状态和访问权限以当前开发者工具为准。CLI 报端口关闭时，先检查实际实例的安全设置及用户目录中的 `Default/.cli`。

上传成功后仍需完成[真机回归](sgcity-真机回归清单.md)。将提交号、未提交差异、包标识、检查日志与实机结果登记到[证据索引](evidence/testable-v1/index.md)。
