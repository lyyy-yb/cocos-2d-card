# 武将素材映射清单（F06 自动生成）

> 由 `app/tests/sg-role-assets.test.ts` 生成（`npm run check:role-assets`）。
> 取材规则与运行时共用 `app/assets/scripts/core/RoleAssetPlan.ts`，清点不会和运行时各说各话。
> 包内目录：`app/assets/bundles/role/<武将 id 或 artId>/<槽位>.<png|webp>`。

## 一、汇总

| 入口 | 本人素材 | 通用剪影 | 缺（退占位） |
|---|---|---|---|
| 头像（编队/酒馆卡/战斗头像条） | 180 | 0 | 0 |
| 战斗头像 | 180 | 0 | 0 |
| 卡面 | 180 | 0 | 0 |
| 战斗立绘 | 12 | 168 | 0 |
| 详情肖像 | 11 | 0 | 169 |
| 酒馆肖像 | 11 | 0 | 169（名字首字占位） |
| 立绘（武将页/编队卡/详情大图/酒馆候选） | 180 | 0 | 0（名字首字占位） |

「缺」不等于白屏：缺图时页面保留可辨身份的占位（名字首字 + 阵营色）。

## 二、首发五将（教程必须人脸可辨）

| 武将 | ID | artId | 头像 | 战斗头像 | 酒馆肖像 | 详情肖像 | 立绘 |
|---|---|---|---|---|---|---|---|
| 周仓 | H001 | 10008 | 10008/icon.webp | 10008/icon.webp | 10008/icon.webp | 10008/icon.webp | 10008/figure.webp |
| 关羽 | h10001 | 10001 | 10001/icon.webp | 10001/icon.webp | 10001/icon.webp | 10001/detail.webp | 10001/figure.webp |
| 廖化 | H008 | 10009 | 10009/icon.webp | 10009/icon.webp | 10009/icon.webp | 10009/icon.webp | 10009/figure.webp |
| 王平 | H014 | 10010 | 10010/icon.webp | 10010/icon.webp | 10010/icon.webp | 10010/icon.webp | 10010/figure.webp |
| 吴普 | H140 | 10012 | 10012/icon.webp | 10012/icon.webp | 10012/icon.webp | 10012/icon.webp | 10012/figure.webp |

## 三、逐人清单

| ID | 姓名 | artId | 身份 | 头像 | 卡面 | 战斗立绘 | 酒馆肖像 | 详情肖像 | 立绘 | 备注 |
|---|---|---|---|---|---|---|---|---|---|---|---|
| H001 | 周仓 | 10008 | 首发 | 10008/icon.webp | 10008/icon.webp | 通用剪影 | 10008/icon.webp | 10008/icon.webp | 10008/figure.webp |  |
| h10002 | 张飞 | 10002 | tavern | 10002/icon.webp | 10002/card.png | 10002/battle.png | 占位 | 占位 | 10002/figure.webp |  |
| H003 | 陈到 | 10035 | tavern | 10035/icon.webp | 10035/icon.webp | 通用剪影 | 占位 | 占位 | 10035/figure.webp |  |
| H004 | 霍峻 | 4 | tavern | 4/icon.webp | 4/icon.webp | 通用剪影 | 占位 | 占位 | 4/figure.webp |  |
| H005 | 罗宪 | 5 | tavern | 5/icon.webp | 5/icon.webp | 通用剪影 | 占位 | 占位 | 5/figure.webp |  |
| H006 | 句扶 | 6 | tavern | 6/icon.webp | 6/icon.webp | 通用剪影 | 占位 | 占位 | 6/figure.webp |  |
| h10001 | 关羽 | 10001 | 首发 | 10001/icon.webp | 10001/card.png | 10001/battle.png | 10001/icon.webp | 10001/detail.webp | 10001/figure.webp |  |
| H008 | 廖化 | 10009 | 首发 | 10009/icon.webp | 10009/icon.webp | 通用剪影 | 10009/icon.webp | 10009/icon.webp | 10009/figure.webp |  |
| H009 | 魏延 | 10036 | tavern | 10036/icon.webp | 10036/icon.webp | 通用剪影 | 占位 | 占位 | 10036/figure.webp |  |
| h10091 | 关平 | 10091 | tavern | 10091/icon.webp | 10091/icon.webp | 通用剪影 | 占位 | 占位 | 10091/figure.webp |  |
| H011 | 张苞 | 11 | tavern | 11/icon.webp | 11/icon.webp | 通用剪影 | 占位 | 占位 | 11/figure.webp |  |
| h10092 | 马岱 | 10092 | tavern | 10092/icon.webp | 10092/icon.webp | 通用剪影 | 占位 | 占位 | 10092/figure.webp |  |
| h10022 | 黄忠 | 10022 | tavern | 10022/icon.webp | 10022/card.png | 10022/battle.png | 占位 | 占位 | 10022/figure.webp |  |
| H014 | 王平 | 10010 | 首发 | 10010/icon.webp | 10010/icon.webp | 通用剪影 | 10010/icon.webp | 10010/icon.webp | 10010/figure.webp |  |
| H015 | 马忠 | 15 | tavern | 15/icon.webp | 15/icon.webp | 通用剪影 | 占位 | 占位 | 15/figure.webp |  |
| H016 | 张嶷 | 16 | tavern | 16/icon.webp | 16/icon.webp | 通用剪影 | 占位 | 占位 | 16/figure.webp |  |
| H017 | 高翔 | 17 | tavern | 17/icon.webp | 17/icon.webp | 通用剪影 | 占位 | 占位 | 17/figure.webp |  |
| H018 | 吴班 | 18 | tavern | 18/icon.webp | 18/icon.webp | 通用剪影 | 占位 | 占位 | 18/figure.webp |  |
| h10004 | 诸葛亮 | 10004 | tavern | 10004/icon.webp | 10004/card.png | 10004/battle.png | 占位 | 占位 | 10004/figure.webp |  |
| H020 | 庞统 | 10037 | tavern | 10037/icon.webp | 10037/icon.webp | 通用剪影 | 占位 | 占位 | 10037/figure.webp |  |
| H021 | 徐庶 | 21 | tavern | 21/icon.webp | 21/icon.webp | 通用剪影 | 占位 | 占位 | 21/figure.webp |  |
| H022 | 马良 | 22 | tavern | 22/icon.webp | 22/icon.webp | 通用剪影 | 占位 | 占位 | 22/figure.webp |  |
| H023 | 蒋琬 | 23 | tavern | 23/icon.webp | 23/icon.webp | 通用剪影 | 占位 | 占位 | 23/figure.webp |  |
| H024 | 费祎 | 24 | tavern | 24/icon.webp | 24/icon.webp | 通用剪影 | 占位 | 占位 | 24/figure.webp |  |
| h10003 | 赵云 | 10003 | tavern | 10003/icon.webp | 10003/card.png | 10003/battle.png | 占位 | 占位 | 10003/figure.webp |  |
| H026 | 姜维 | 10038 | tavern | 10038/icon.webp | 10038/icon.webp | 通用剪影 | 占位 | 占位 | 10038/figure.webp |  |
| H027 | 关兴 | 27 | tavern | 27/icon.webp | 27/icon.webp | 通用剪影 | 占位 | 占位 | 27/figure.webp |  |
| H028 | 张翼 | 28 | tavern | 28/icon.webp | 28/icon.webp | 通用剪影 | 占位 | 占位 | 28/figure.webp |  |
| H029 | 吴懿 | 29 | tavern | 29/icon.webp | 29/icon.webp | 通用剪影 | 占位 | 占位 | 29/figure.webp |  |
| H030 | 刘封 | 30 | tavern | 30/icon.webp | 30/icon.webp | 通用剪影 | 占位 | 占位 | 30/figure.webp |  |
| h10011 | 刘备 | 10011 | tavern | 10011/icon.webp | 10011/card.png | 10011/battle.png | 占位 | 占位 | 10011/figure.webp |  |
| H032 | 法正 | 10039 | tavern | 10039/icon.webp | 10039/icon.webp | 通用剪影 | 占位 | 占位 | 10039/figure.webp |  |
| H033 | 黄月英 | 10013 | tavern | 10013/icon.webp | 10013/icon.webp | 通用剪影 | 占位 | 占位 | 10013/figure.webp |  |
| H034 | 糜竺 | 34 | tavern | 34/icon.webp | 34/icon.webp | 通用剪影 | 占位 | 占位 | 34/figure.webp |  |
| H035 | 孙乾 | 35 | tavern | 35/icon.webp | 35/icon.webp | 通用剪影 | 占位 | 占位 | 35/figure.webp |  |
| H036 | 简雍 | 36 | tavern | 36/icon.webp | 36/icon.webp | 通用剪影 | 占位 | 占位 | 36/figure.webp |  |
| H037 | 曹仁 | 10040 | tavern | 10040/icon.webp | 10040/icon.webp | 通用剪影 | 占位 | 占位 | 10040/figure.webp |  |
| h10006 | 夏侯惇 | 10006 | tavern | 10006/icon.webp | 10006/card.png | 10006/battle.png | 占位 | 占位 | 10006/figure.webp |  |
| H039 | 典韦 | 10015 | tavern | 10015/icon.webp | 10015/icon.webp | 通用剪影 | 占位 | 占位 | 10015/figure.webp |  |
| H040 | 许褚 | 80001 | tavern | 80001/icon.webp | 80001/icon.webp | 通用剪影 | 占位 | 占位 | 80001/figure.webp |  |
| H041 | 于禁 | 41 | tavern | 41/icon.webp | 41/icon.webp | 通用剪影 | 占位 | 占位 | 41/figure.webp |  |
| H042 | 李典 | 42 | tavern | 42/icon.webp | 42/icon.webp | 通用剪影 | 占位 | 占位 | 42/figure.webp |  |
| h10014 | 张辽 | 10014 | tavern | 10014/icon.webp | 10014/card.png | 10014/battle.png | 占位 | 占位 | 10014/figure.webp |  |
| H044 | 徐晃 | 44 | tavern | 44/icon.webp | 44/icon.webp | 通用剪影 | 占位 | 占位 | 44/figure.webp |  |
| H045 | 庞德 | 80002 | tavern | 80002/icon.webp | 80002/icon.webp | 通用剪影 | 占位 | 占位 | 80002/figure.webp |  |
| H046 | 张郃 | 80003 | tavern | 80003/icon.webp | 80003/icon.webp | 通用剪影 | 占位 | 占位 | 80003/figure.webp |  |
| H047 | 乐进 | 47 | tavern | 47/icon.webp | 47/icon.webp | 通用剪影 | 占位 | 占位 | 47/figure.webp |  |
| H048 | 臧霸 | 48 | tavern | 48/icon.webp | 48/icon.webp | 通用剪影 | 占位 | 占位 | 48/figure.webp |  |
| H049 | 夏侯渊 | 80004 | tavern | 80004/icon.webp | 80004/icon.webp | 通用剪影 | 占位 | 占位 | 80004/figure.webp |  |
| H050 | 曹休 | 50 | tavern | 50/icon.webp | 50/icon.webp | 通用剪影 | 占位 | 占位 | 50/figure.webp |  |
| H051 | 曹真 | 51 | tavern | 51/icon.webp | 51/icon.webp | 通用剪影 | 占位 | 占位 | 51/figure.webp |  |
| H052 | 文聘 | 52 | tavern | 52/icon.webp | 52/icon.webp | 通用剪影 | 占位 | 占位 | 52/figure.webp |  |
| H053 | 朱灵 | 53 | tavern | 53/icon.webp | 53/icon.webp | 通用剪影 | 占位 | 占位 | 53/figure.webp |  |
| H054 | 牛金 | 54 | tavern | 54/icon.webp | 54/icon.webp | 通用剪影 | 占位 | 占位 | 54/figure.webp |  |
| h10005 | 曹操 | 10005 | tavern | 10005/icon.webp | 10005/card.png | 10005/battle.png | 占位 | 占位 | 10005/figure.webp |  |
| H056 | 荀彧 | 56 | tavern | 56/icon.webp | 56/icon.webp | 通用剪影 | 占位 | 占位 | 56/figure.webp |  |
| H057 | 荀攸 | 57 | tavern | 57/icon.webp | 57/icon.webp | 通用剪影 | 占位 | 占位 | 57/figure.webp |  |
| H058 | 郭嘉 | 10016 | tavern | 10016/icon.webp | 10016/icon.webp | 通用剪影 | 占位 | 占位 | 10016/figure.webp |  |
| H059 | 程昱 | 59 | tavern | 59/icon.webp | 59/icon.webp | 通用剪影 | 占位 | 占位 | 59/figure.webp |  |
| H060 | 贾诩 | 80005 | tavern | 80005/icon.webp | 80005/icon.webp | 通用剪影 | 占位 | 占位 | 80005/figure.webp |  |
| H061 | 曹彰 | 61 | tavern | 61/icon.webp | 61/icon.webp | 通用剪影 | 占位 | 占位 | 61/figure.webp |  |
| H062 | 曹洪 | 62 | tavern | 62/icon.webp | 62/icon.webp | 通用剪影 | 占位 | 占位 | 62/figure.webp |  |
| H063 | 李通 | 63 | tavern | 63/icon.webp | 63/icon.webp | 通用剪影 | 占位 | 占位 | 63/figure.webp |  |
| H064 | 孙礼 | 64 | tavern | 64/icon.webp | 64/icon.webp | 通用剪影 | 占位 | 占位 | 64/figure.webp |  |
| H065 | 郝昭 | 65 | tavern | 65/icon.webp | 65/icon.webp | 通用剪影 | 占位 | 占位 | 65/figure.webp |  |
| H066 | 王双 | 66 | tavern | 66/icon.webp | 66/icon.webp | 通用剪影 | 占位 | 占位 | 66/figure.webp |  |
| H067 | 甄姬 | 10017 | tavern | 10017/icon.webp | 10017/icon.webp | 通用剪影 | 占位 | 占位 | 10017/figure.webp |  |
| H068 | 卞夫人 | 68 | tavern | 68/icon.webp | 68/icon.webp | 通用剪影 | 占位 | 占位 | 68/figure.webp |  |
| H069 | 郭女王 | 69 | tavern | 69/icon.webp | 69/icon.webp | 通用剪影 | 占位 | 占位 | 69/figure.webp |  |
| H070 | 曹节 | 70 | tavern | 70/icon.webp | 70/icon.webp | 通用剪影 | 占位 | 占位 | 70/figure.webp |  |
| H071 | 曹宪 | 71 | tavern | 71/icon.webp | 71/icon.webp | 通用剪影 | 占位 | 占位 | 71/figure.webp |  |
| H072 | 曹华 | 72 | tavern | 72/icon.webp | 72/icon.webp | 通用剪影 | H072/portrait.webp | H072/portrait.webp | 72/figure.webp |  |
| H073 | 黄盖 | 80006 | tavern | 80006/icon.webp | 80006/icon.webp | 通用剪影 | 占位 | 占位 | 80006/figure.webp |  |
| H074 | 周泰 | 80007 | tavern | 80007/icon.webp | 80007/icon.webp | 通用剪影 | 占位 | 占位 | 80007/figure.webp |  |
| H075 | 程普 | 75 | tavern | 75/icon.webp | 75/icon.webp | 通用剪影 | 占位 | 占位 | 75/figure.webp |  |
| H076 | 朱然 | 76 | tavern | 76/icon.webp | 76/icon.webp | 通用剪影 | 占位 | 占位 | 76/figure.webp |  |
| H077 | 朱桓 | 77 | tavern | 77/icon.webp | 77/icon.webp | 通用剪影 | 占位 | 占位 | 77/figure.webp |  |
| H078 | 丁奉 | 78 | tavern | 78/icon.webp | 78/icon.webp | 通用剪影 | 占位 | 占位 | 78/figure.webp |  |
| H079 | 孙坚 | 10018 | tavern | 10018/icon.webp | 10018/icon.webp | 通用剪影 | 占位 | 占位 | 10018/figure.webp |  |
| h10027 | 甘宁 | 10027 | tavern | 10027/icon.webp | 10027/card.png | 10027/battle.png | 占位 | 占位 | 10027/figure.webp |  |
| H081 | 凌操 | 81 | tavern | 81/icon.webp | 81/icon.webp | 通用剪影 | 占位 | 占位 | 81/figure.webp |  |
| H082 | 潘璋 | 82 | tavern | 82/icon.webp | 82/icon.webp | 通用剪影 | 占位 | 占位 | 82/figure.webp |  |
| H083 | 徐盛 | 83 | tavern | 83/icon.webp | 83/icon.webp | 通用剪影 | 占位 | 占位 | 83/figure.webp |  |
| H084 | 陈武 | 84 | tavern | 84/icon.webp | 84/icon.webp | 通用剪影 | 占位 | 占位 | 84/figure.webp |  |
| H085 | 太史慈 | 80008 | tavern | 80008/icon.webp | 80008/icon.webp | 通用剪影 | 占位 | 占位 | 80008/figure.webp |  |
| h10093 | 韩当 | 10093 | tavern | 10093/icon.webp | 10093/icon.webp | 通用剪影 | 占位 | 占位 | 10093/figure.webp |  |
| H087 | 蒋钦 | 87 | tavern | 87/icon.webp | 87/icon.webp | 通用剪影 | 占位 | 占位 | 87/figure.webp |  |
| H088 | 贺齐 | 88 | tavern | 88/icon.webp | 88/icon.webp | 通用剪影 | 占位 | 占位 | 88/figure.webp |  |
| H089 | 全琮 | 89 | tavern | 89/icon.webp | 89/icon.webp | 通用剪影 | 占位 | 占位 | 89/figure.webp |  |
| H090 | 步骘 | 90 | tavern | 90/icon.webp | 90/icon.webp | 通用剪影 | 占位 | 占位 | 90/figure.webp |  |
| H091 | 周瑜 | 10019 | tavern | 10019/icon.webp | 10019/icon.webp | 通用剪影 | 占位 | 占位 | 10019/figure.webp |  |
| H092 | 陆逊 | 10020 | tavern | 10020/icon.webp | 10020/icon.webp | 通用剪影 | 占位 | 占位 | 10020/figure.webp |  |
| H093 | 鲁肃 | 80009 | tavern | 80009/icon.webp | 80009/icon.webp | 通用剪影 | 占位 | 占位 | 80009/figure.webp |  |
| H094 | 吕蒙 | 80010 | tavern | 80010/icon.webp | 80010/icon.webp | 通用剪影 | 占位 | 占位 | 80010/figure.webp |  |
| H095 | 张昭 | 95 | tavern | 95/icon.webp | 95/icon.webp | 通用剪影 | 占位 | 占位 | 95/figure.webp |  |
| H096 | 诸葛瑾 | 96 | tavern | 96/icon.webp | 96/icon.webp | 通用剪影 | 占位 | 占位 | 96/figure.webp |  |
| H097 | 孙策 | 10021 | tavern | 10021/icon.webp | 10021/icon.webp | 通用剪影 | 占位 | 占位 | 10021/figure.webp |  |
| H098 | 凌统 | 80011 | tavern | 80011/icon.webp | 80011/icon.webp | 通用剪影 | 占位 | 占位 | 80011/figure.webp |  |
| H099 | 吕岱 | 99 | tavern | 99/icon.webp | 99/icon.webp | 通用剪影 | 占位 | 占位 | 99/figure.webp |  |
| H100 | 孙翊 | 100 | tavern | 100/icon.webp | 100/icon.webp | 通用剪影 | 占位 | 占位 | 100/figure.webp |  |
| H101 | 孙桓 | 101 | tavern | 101/icon.webp | 101/icon.webp | 通用剪影 | 占位 | 占位 | 101/figure.webp |  |
| H102 | 朱异 | 102 | tavern | 102/icon.webp | 102/icon.webp | 通用剪影 | 占位 | 占位 | 102/figure.webp |  |
| h10031 | 大乔 | 10031 | tavern | 10031/icon.webp | 10031/card.png | 10031/battle.png | 占位 | 占位 | 10031/figure.webp |  |
| H104 | 小乔 | 104 | tavern | 104/icon.webp | 104/icon.webp | 通用剪影 | 占位 | 占位 | 104/figure.webp |  |
| H105 | 吴国太 | 105 | tavern | 105/icon.webp | 105/icon.webp | 通用剪影 | 占位 | 占位 | 105/figure.webp |  |
| H106 | 步练师 | 10023 | tavern | 10023/icon.webp | 10023/icon.webp | 通用剪影 | 占位 | 占位 | 10023/figure.webp |  |
| H107 | 孙尚香 | 107 | tavern | 107/icon.webp | 107/icon.webp | 通用剪影 | 占位 | 占位 | 107/figure.webp |  |
| H108 | 虞翻 | 108 | tavern | 108/icon.webp | 108/icon.webp | 通用剪影 | H108/portrait.webp | H108/portrait.webp | 108/figure.webp |  |
| H109 | 高顺 | 80012 | tavern | 80012/icon.webp | 80012/icon.webp | 通用剪影 | 占位 | 占位 | 80012/figure.webp |  |
| H110 | 董卓 | 80013 | tavern | 80013/icon.webp | 80013/icon.webp | 通用剪影 | 占位 | 占位 | 80013/figure.webp |  |
| H111 | 纪灵 | 111 | tavern | 111/icon.webp | 111/icon.webp | 通用剪影 | 占位 | 占位 | 111/figure.webp |  |
| H112 | 公孙瓒 | 112 | tavern | 112/icon.webp | 112/icon.webp | 通用剪影 | 占位 | 占位 | 112/figure.webp |  |
| H113 | 马腾 | 113 | tavern | 113/icon.webp | 113/icon.webp | 通用剪影 | 占位 | 占位 | 113/figure.webp |  |
| H114 | 韩遂 | 114 | tavern | 114/icon.webp | 114/icon.webp | 通用剪影 | 占位 | 占位 | 114/figure.webp |  |
| H115 | 吕布 | 10024 | tavern | 10024/icon.webp | 10024/icon.webp | 通用剪影 | 占位 | 占位 | 10024/figure.webp |  |
| H116 | 华雄 | 116 | tavern | 116/icon.webp | 116/icon.webp | 通用剪影 | 占位 | 占位 | 116/figure.webp |  |
| H117 | 颜良 | 80014 | tavern | 80014/icon.webp | 80014/icon.webp | 通用剪影 | 占位 | 占位 | 80014/figure.webp |  |
| H118 | 文丑 | 80015 | tavern | 80015/icon.webp | 80015/icon.webp | 通用剪影 | 占位 | 占位 | 80015/figure.webp |  |
| H119 | 马超 | 10025 | tavern | 10025/icon.webp | 10025/icon.webp | 通用剪影 | 占位 | 占位 | 10025/figure.webp |  |
| H120 | 管亥 | 120 | tavern | 120/icon.webp | 120/icon.webp | 通用剪影 | 占位 | 占位 | 120/figure.webp |  |
| H121 | 张任 | 121 | tavern | 121/icon.webp | 121/icon.webp | 通用剪影 | 占位 | 占位 | 121/figure.webp |  |
| H122 | 曹性 | 122 | tavern | 122/icon.webp | 122/icon.webp | 通用剪影 | 占位 | 占位 | 122/figure.webp |  |
| H123 | 麴义 | 123 | tavern | 123/icon.webp | 123/icon.webp | 通用剪影 | 占位 | 占位 | 123/figure.webp |  |
| H124 | 张燕 | 124 | tavern | 124/icon.webp | 124/icon.webp | 通用剪影 | 占位 | 占位 | 124/figure.webp |  |
| H125 | 公孙越 | 125 | tavern | 125/icon.webp | 125/icon.webp | 通用剪影 | H125/portrait.webp | H125/portrait.webp | 125/figure.webp |  |
| H126 | 马休 | 126 | tavern | 126/icon.webp | 126/icon.webp | 通用剪影 | H126/portrait.webp | H126/portrait.webp | 126/figure.webp |  |
| H127 | 张角 | 10026 | tavern | 10026/icon.webp | 10026/icon.webp | 通用剪影 | 占位 | 占位 | 10026/figure.webp |  |
| H128 | 陈宫 | 128 | tavern | 128/icon.webp | 128/icon.webp | 通用剪影 | 占位 | 占位 | 128/figure.webp |  |
| H129 | 李儒 | 129 | tavern | 129/icon.webp | 129/icon.webp | 通用剪影 | 占位 | 占位 | 129/figure.webp |  |
| H130 | 田丰 | 130 | tavern | 130/icon.webp | 130/icon.webp | 通用剪影 | 占位 | 占位 | 130/figure.webp |  |
| H131 | 沮授 | 131 | tavern | 131/icon.webp | 131/icon.webp | 通用剪影 | 占位 | 占位 | 131/figure.webp |  |
| H132 | 审配 | 132 | tavern | 132/icon.webp | 132/icon.webp | 通用剪影 | 占位 | 占位 | 132/figure.webp |  |
| H133 | 貂蝉 | 80016 | tavern | 80016/icon.webp | 80016/icon.webp | 通用剪影 | 占位 | 占位 | 80016/figure.webp |  |
| H134 | 张绣 | 80017 | tavern | 80017/icon.webp | 80017/icon.webp | 通用剪影 | 占位 | 占位 | 80017/figure.webp |  |
| H135 | 孟获 | 135 | tavern | 135/icon.webp | 135/icon.webp | 通用剪影 | 占位 | 占位 | 135/figure.webp |  |
| H136 | 祝融 | 80018 | tavern | 80018/icon.webp | 80018/icon.webp | 通用剪影 | 占位 | 占位 | 80018/figure.webp |  |
| H137 | 兀突骨 | 137 | tavern | 137/icon.webp | 137/icon.webp | 通用剪影 | 占位 | 占位 | 137/figure.webp |  |
| H138 | 沙摩柯 | 138 | tavern | 138/icon.webp | 138/icon.webp | 通用剪影 | 占位 | 占位 | 138/figure.webp |  |
| H139 | 华佗 | 10028 | tavern | 10028/icon.webp | 10028/icon.webp | 通用剪影 | 占位 | 占位 | 10028/figure.webp |  |
| H140 | 吴普 | 10012 | 首发 | 10012/icon.webp | 10012/icon.webp | 通用剪影 | 10012/icon.webp | 10012/icon.webp | 10012/figure.webp |  |
| H141 | 樊阿 | 141 | tavern | 141/icon.webp | 141/icon.webp | 通用剪影 | 占位 | 占位 | 141/figure.webp |  |
| H142 | 张机 | 142 | tavern | 142/icon.webp | 142/icon.webp | 通用剪影 | 占位 | 占位 | 142/figure.webp |  |
| H143 | 吉平 | 143 | tavern | 143/icon.webp | 143/icon.webp | 通用剪影 | 占位 | 占位 | 143/figure.webp |  |
| H144 | 于吉 | 10029 | tavern | 10029/icon.webp | 10029/icon.webp | 通用剪影 | 占位 | 占位 | 10029/figure.webp |  |
| H145 | 司马师 | 90001 | tavern | 90001/icon.webp | 90001/icon.webp | 通用剪影 | 占位 | 占位 | 90001/figure.webp |  |
| H146 | 羊祜 | 90002 | tavern | 90002/icon.webp | 90002/icon.webp | 通用剪影 | 占位 | 占位 | 90002/figure.webp |  |
| H147 | 杜预 | 90003 | tavern | 90003/icon.webp | 90003/icon.webp | 通用剪影 | 占位 | 占位 | 90003/figure.webp |  |
| H148 | 王濬 | 148 | tavern | 148/icon.webp | 148/icon.webp | 通用剪影 | 占位 | 占位 | 148/figure.webp |  |
| H149 | 胡奋 | 149 | tavern | 149/icon.webp | 149/icon.webp | 通用剪影 | 占位 | 占位 | 149/figure.webp |  |
| H150 | 文虎 | 150 | tavern | 150/icon.webp | 150/icon.webp | 通用剪影 | 占位 | 占位 | 150/figure.webp |  |
| H151 | 文鸯 | 10030 | tavern | 10030/icon.webp | 10030/icon.webp | 通用剪影 | 占位 | 占位 | 10030/figure.webp |  |
| H152 | 邓艾 | 10032 | tavern | 10032/icon.webp | 10032/icon.webp | 通用剪影 | 占位 | 占位 | 10032/figure.webp |  |
| H153 | 陈泰 | 90004 | tavern | 90004/icon.webp | 90004/icon.webp | 通用剪影 | 占位 | 占位 | 90004/figure.webp |  |
| H154 | 郭淮 | 154 | tavern | 154/icon.webp | 154/icon.webp | 通用剪影 | 占位 | 占位 | 154/figure.webp |  |
| H155 | 胡烈 | 155 | tavern | 155/icon.webp | 155/icon.webp | 通用剪影 | 占位 | 占位 | 155/figure.webp |  |
| H156 | 牵招 | 156 | tavern | 156/icon.webp | 156/icon.webp | 通用剪影 | 占位 | 占位 | 156/figure.webp |  |
| H157 | 王基 | 157 | tavern | 157/icon.webp | 157/icon.webp | 通用剪影 | 占位 | 占位 | 157/figure.webp |  |
| H158 | 州泰 | 158 | tavern | 158/icon.webp | 158/icon.webp | 通用剪影 | 占位 | 占位 | 158/figure.webp |  |
| H159 | 石苞 | 159 | tavern | 159/icon.webp | 159/icon.webp | 通用剪影 | 占位 | 占位 | 159/figure.webp |  |
| H160 | 胡遵 | 160 | tavern | 160/icon.webp | 160/icon.webp | 通用剪影 | H160/portrait.webp | H160/portrait.webp | 160/figure.webp |  |
| H161 | 邓忠 | 161 | tavern | 161/icon.webp | 161/icon.webp | 通用剪影 | 占位 | 占位 | 161/figure.webp |  |
| H162 | 夏侯霸 | 162 | tavern | 162/icon.webp | 162/icon.webp | 通用剪影 | 占位 | 占位 | 162/figure.webp |  |
| h10007 | 司马懿 | 10007 | tavern | 10007/icon.webp | 10007/card.png | 10007/battle.png | 占位 | 占位 | 10007/figure.webp |  |
| H164 | 司马昭 | 164 | tavern | 164/icon.webp | 164/icon.webp | 通用剪影 | 占位 | 占位 | 164/figure.webp |  |
| H165 | 钟会 | 10033 | tavern | 10033/icon.webp | 10033/icon.webp | 通用剪影 | 占位 | 占位 | 10033/figure.webp |  |
| H166 | 贾充 | 166 | tavern | 166/icon.webp | 166/icon.webp | 通用剪影 | 占位 | 占位 | 166/figure.webp |  |
| H167 | 卫瓘 | 167 | tavern | 167/icon.webp | 167/icon.webp | 通用剪影 | 占位 | 占位 | 167/figure.webp |  |
| H168 | 裴秀 | 168 | tavern | 168/icon.webp | 168/icon.webp | 通用剪影 | 占位 | 占位 | 168/figure.webp |  |
| H169 | 王浑 | 169 | tavern | 169/icon.webp | 169/icon.webp | 通用剪影 | 占位 | 占位 | 169/figure.webp |  |
| H170 | 周处 | 170 | tavern | 170/icon.webp | 170/icon.webp | 通用剪影 | 占位 | 占位 | 170/figure.webp |  |
| H171 | 王戎 | 171 | tavern | 171/icon.webp | 171/icon.webp | 通用剪影 | 占位 | 占位 | 171/figure.webp |  |
| H172 | 唐彬 | 172 | tavern | 172/icon.webp | 172/icon.webp | 通用剪影 | 占位 | 占位 | 172/figure.webp |  |
| H173 | 马隆 | 173 | tavern | 173/icon.webp | 173/icon.webp | 通用剪影 | 占位 | 占位 | 173/figure.webp |  |
| H174 | 孟观 | 174 | tavern | 174/icon.webp | 174/icon.webp | 通用剪影 | 占位 | 占位 | 174/figure.webp |  |
| H175 | 张春华 | 175 | tavern | 175/icon.webp | 175/icon.webp | 通用剪影 | 占位 | 占位 | 175/figure.webp |  |
| H176 | 王元姬 | 10034 | tavern | 10034/icon.webp | 10034/icon.webp | 通用剪影 | 占位 | 占位 | 10034/figure.webp |  |
| H177 | 羊徽瑜 | 177 | tavern | 177/icon.webp | 177/icon.webp | 通用剪影 | 占位 | 占位 | 177/figure.webp |  |
| H178 | 辛宪英 | 178 | tavern | 178/icon.webp | 178/icon.webp | 通用剪影 | 占位 | 占位 | 178/figure.webp |  |
| H179 | 阮籍 | 179 | tavern | 179/icon.webp | 179/icon.webp | 通用剪影 | H179/portrait.webp | H179/portrait.webp | 179/figure.webp |  |
| H180 | 嵇康 | 180 | tavern | 180/icon.webp | 180/icon.webp | 通用剪影 | 占位 | 占位 | 180/figure.webp |  |
