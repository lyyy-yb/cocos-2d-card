# 微信小游戏构建与预览

## 试炼塔配置分包（2026-12-18）

`shared-config/sgcity/towerFloor.json` 是唯一编辑源。首次检出后打开 Creator 前，在 app 运行 `npm run sync-config`。命令行构建会自动执行。保留分包的 .meta 和 UUID，派生 JSON 随构建生成。不要手改或提交派生 JSON。

构建时按字段顺序存一份键名表，每个对象仅保存键名表索引和对应值，数组单独标记。客户端在原有校验器接收数据前展开。未压缩的旧数组仍能读取。构建、测试保持 1500 层顺序、敌军、奖励、地形、随机种子和原始值完全一致，沿用原存档。

在单机仓库根目录进入 `app/`。使用 Cocos Creator 3.8.8。首次安装依赖运行 `npm ci`。若 Creator 不在默认位置，用 `COCOS_CREATOR` 指向安装目录。微信 AppID 默认值见[构建脚本](../app/tools/creator-build.cjs)，换号用 `SG_WX_APPID`。

## 1. 从源码到微信包

### 12 月 16 日复核 · 先核实构建来源

本轮源码为 `ce308b0d`。原工作区 09:57 的微信包缺少下午的过渡领取和貂蝉情报逻辑，副本已重新构建。即使图片版本相同，也应按源码提交号重新出包。见[本次构建和测试记录](evidence/2026-12-16-开发质量复核/README.md)。

[错版测试](../app/tests/sg-remote-verify.test.ts)当前写死分包图版本 `89b136bfca09fee4` 和旧版本 `4f3b06d06dfa609e`。无构建时 4 例失败，只生成新包仍缺 2 例所需的旧版资源。已有两版且与当前源码相符时先跑 `npm run check`。新副本可先生成测试依赖，随后重跑全量检查。缺少旧目录时从留存的同版资源恢复到 `app/build/sgcity/4f3b06d06dfa609e/`，核对清单及文件。不要把新图改名冒充旧版。消除该依赖列入 Q5。

从仓库根目录执行以下命令。若已进入 `app/`，跳过第一行。

```powershell
cd app
npm run build:wechat:remote
npm run check
npm run check:remote
```

每项独立确认成功。构建先同步配置，普通表进入 resources，塔层、装备、技能三张表进入本地 config 分包，再由 Creator 生成完整包、拆出远程版。只需完整包时可用 `npm run build:wechat`，配合 `npm run check:size` 和 `npm run check:release`。Creator 退出码 36 代表构建成功，仍须检查产物。本次构建结束后恢复窗口时报告本机 `window.json` 无法解析，未影响产物校验。

统一检查对完整包执行体积与发布扫描，再核对派生包、分包图、独立高清图及本地历史资源。图片有变更时，先核对服务器对应独立版本已就绪。检查输出 `app/build/remote-version-record.json`，需另记 Git 提交、实际包路径，以及旧版是否真实存在并可回退。

| 12 月 16 日晚副本 | 实测 | 说明 |
|---|---:|---|
| 主包 | 2.16 MB | 项目检查上限 4 MB |
| 启动包 | 2.92 MB | 距 3 MB 预算约余 0.08 MB |
| 完整包 | 19.78 MB | 距 20 MB 预算约余 0.22 MB |
| 远程派生目录 | 约 6.13 MB | 目录大小，实际下载量待微信端测量 |
| HTTPS 图片 | 464 + 65 张 | 分包图 `89b136bfca09fee4` 与高清图 `6aeff5536801afa8` 逐张校验通过 |

新增高清与动效优先评估可选远程加载，重新测两种包。域名请求成功不能替代冷启动、断网、缓存和恢复测试。

## 2. 检查范围

| 检查 | 依据 | 关注点 |
|---|---|---|
| 源码 | [接缝契约 §3](../doc/contracts/sgcity-seams.md) | 六项静态检查、单元测试和预期失败项 |
| 产物完整性 | [check-sgcity-build](../tools/asset-pipeline/check-sgcity-build.cjs) | 配置、启动场景、微信分包登记及 AppID |
| 体积 | [check-sgcity-size](../tools/asset-pipeline/check-sgcity-size.cjs) | 脚本按主包 4 MB、启动包 3 MB、整包 20 MB 检查 |
| 发布扫描 | [check-sgcity-release](../tools/asset-pipeline/check-sgcity-release.cjs) | 旧联网模块和写死的服务端地址等禁项 |

主包是分包目录之外的文件，启动包还包括启动必需的分包，整包包括所有分包。查体积用对应包的日志，见[12 月 5 日样本](evidence/testable-v1/release-gates/2026-12-05_size.txt)。脚本预算与平台后台的实时审核要求分别核对。

微信构建参数通过 `configPath` 读取，分包配置见 [builder.json](../app/settings/v2/packages/builder.json)。不要用不完整的 `bundleConfigs` 列表覆盖项目设置，未列出的资源包可能被静默丢弃。完整包保留基础画像，独立高清图可联网升级。远程派生包还会改写分包原生图片路径，缺图规则见[素材清单](../doc/assets/role-asset-inventory.md)。

## 3. 微信开发者工具

完整包打开 `app/build/wechatgame/`，远程版打开 `app/build/wechatgame-remote/`。核对 AppID、产物和版本，生成新的预览码。预览会上传构建产物。旧二维码不能用于确认新包。

本机曾使用开发者工具的服务端口调用 `/v2/open`、`/v2/autopreview`，参数 `project` 是经过 URL 编码的产物绝对路径。端口、登录状态和访问权限以当前开发者工具为准。CLI 报端口关闭时，先检查实际实例的安全设置及用户目录中的 `Default/.cli`。

上传成功后仍需完成[真机回归](sgcity-真机回归清单.md)。将提交号、未提交差异、包标识、检查日志与实机结果登记到[证据索引](evidence/testable-v1/index.md)。
