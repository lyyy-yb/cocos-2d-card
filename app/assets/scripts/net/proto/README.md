# 生成产物（勿手改）

- 本目录由仓库根 `protocol/*.proto` 通过 `scripts/gen-proto.sh` 生成：
  - `net.js` = `pbjs -t static-module -w commonjs`
  - `net.d.ts` = `pbts`
- cmd 号与字段契约的唯一来源是 `protocol/*.proto` 注释；这里只做客户端消费。
- 合并仲裁结论（2026-11-27）：允许 0a 按任务书 0a-5.5 跨目录写入本目录；0b 只消费，不手工编辑。proto 变更后重新生成并整目录同步，避免手改导致双端漂移。
- 运行时依赖：`app/package.json` 的 `protobufjs` / `long`（Cocos 打包会把 `protobufjs/minimal` 放进主包公共 chunk；该 chunk 不参与热更，升运行时版本需整包发布）。
