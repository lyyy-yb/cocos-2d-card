# 武将素材映射清单（F06 自动生成）

> 由 `app/tests/sg-role-assets.test.ts` 生成（`npm run check:role-assets`）。
> 取材规则与运行时共用 `app/assets/scripts/core/RoleAssetPlan.ts`，清点不会和运行时各说各话。
> 包内目录：`app/assets/bundles/role/<武将 id 或 artId>/<槽位>.<png|webp>`。

## 一、汇总

| 入口 | 本人素材 | 通用剪影 | 缺（退占位） |
|---|---|---|---|
| 头像（编队/酒馆卡/战斗头像条） | 140 | 40 | 0 |
| 战斗头像 | 141 | 39 | 0 |
| 卡面 | 141 | 39 | 0 |
| 战斗立绘 | 12 | 168 | 0 |
| 详情肖像 | 31 | 0 | 149 |
| 酒馆肖像 | 31 | 0 | 149（名字首字占位） |

「缺」不等于白屏：缺图时页面保留可辨身份的占位（名字首字 + 阵营色）。

## 二、首发五将（教程必须人脸可辨）

| 武将 | ID | artId | 头像 | 战斗头像 | 酒馆肖像 | 详情肖像 |
|---|---|---|---|---|---|---|
| 周仓 | H001 | 10008 | 10008/icon.jpg | 10008/icon.jpg | 10008/icon.jpg | 10008/detail.jpg |
| 关羽 | h10001 | 10001 | 10001/icon.jpg | 10001/icon.jpg | 10001/icon.jpg | 10001/detail.jpg |
| 廖化 | H008 | 10009 | 10009/icon.jpg | 10009/icon.jpg | 10009/icon.jpg | 10009/detail.jpg |
| 王平 | H014 | 10010 | 10010/icon.jpg | 10010/icon.jpg | 10010/icon.jpg | 10010/detail.jpg |
| 吴普 | H140 | 10012 | 10012/icon.jpg | 10012/icon.jpg | 10012/icon.jpg | 10012/detail.jpg |

## 三、逐人清单

| ID | 姓名 | artId | 身份 | 头像 | 卡面 | 战斗立绘 | 酒馆肖像 | 详情肖像 | 备注 |
|---|---|---|---|---|---|---|---|---|---|
| H001 | 周仓 | 10008 | 首发 | 10008/icon.jpg | 10008/icon.jpg | 通用剪影 | 10008/icon.jpg | 10008/detail.jpg |  |
| h10002 | 张飞 | 10002 | tavern | 10002/icon.jpg | 10002/card.png | 10002/battle.png | 10002/icon.jpg | 10002/detail.jpg |  |
| H003 | 陈到 | 10035 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H004 | 霍峻 | 4 | tavern | H004/icon.jpg | H004/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H005 | 罗宪 | 5 | tavern | H005/icon.jpg | H005/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H006 | 句扶 | 6 | tavern | H006/icon.jpg | H006/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10001 | 关羽 | 10001 | 首发 | 10001/icon.jpg | 10001/card.png | 10001/battle.png | 10001/icon.jpg | 10001/detail.jpg |  |
| H008 | 廖化 | 10009 | 首发 | 10009/icon.jpg | 10009/icon.jpg | 通用剪影 | 10009/icon.jpg | 10009/detail.jpg |  |
| H009 | 魏延 | 10036 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10091 | 关平 | 10091 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H011 | 张苞 | 11 | tavern | H011/icon.jpg | H011/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10092 | 马岱 | 10092 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10022 | 黄忠 | 10022 | tavern | 10022/icon.jpg | 10022/card.png | 10022/battle.png | 10022/icon.jpg | 10022/detail.jpg |  |
| H014 | 王平 | 10010 | 首发 | 10010/icon.jpg | 10010/icon.jpg | 通用剪影 | 10010/icon.jpg | 10010/detail.jpg |  |
| H015 | 马忠 | 15 | tavern | H015/icon.jpg | H015/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H016 | 张嶷 | 16 | tavern | H016/icon.jpg | H016/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H017 | 高翔 | 17 | tavern | H017/icon.jpg | H017/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H018 | 吴班 | 18 | tavern | H018/icon.jpg | H018/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10004 | 诸葛亮 | 10004 | tavern | 10004/icon.jpg | 10004/card.png | 10004/battle.png | 10004/icon.jpg | 10004/detail.jpg |  |
| H020 | 庞统 | 10037 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H021 | 徐庶 | 21 | tavern | H021/icon.jpg | H021/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H022 | 马良 | 22 | tavern | H022/icon.jpg | H022/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H023 | 蒋琬 | 23 | tavern | H023/icon.jpg | H023/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H024 | 费祎 | 24 | tavern | H024/icon.jpg | H024/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10003 | 赵云 | 10003 | tavern | 10003/icon.jpg | 10003/card.png | 10003/battle.png | 10003/icon.jpg | 10003/detail.jpg |  |
| H026 | 姜维 | 10038 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H027 | 关兴 | 27 | tavern | H027/icon.jpg | H027/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H028 | 张翼 | 28 | tavern | H028/icon.jpg | H028/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H029 | 吴懿 | 29 | tavern | H029/icon.jpg | H029/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H030 | 刘封 | 30 | tavern | H030/icon.jpg | H030/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10011 | 刘备 | 10011 | tavern | 10011/icon.jpg | 10011/card.png | 10011/battle.png | 10011/icon.jpg | 10011/detail.jpg |  |
| H032 | 法正 | 10039 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H033 | 黄月英 | 10013 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H034 | 糜竺 | 34 | tavern | H034/icon.jpg | H034/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H035 | 孙乾 | 35 | tavern | H035/icon.jpg | H035/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H036 | 简雍 | 36 | tavern | H036/icon.jpg | H036/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H037 | 曹仁 | 10040 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10006 | 夏侯惇 | 10006 | tavern | 10006/icon.jpg | 10006/card.png | 10006/battle.png | 10006/icon.jpg | 10006/detail.jpg |  |
| H039 | 典韦 | 10015 | tavern | 10015/icon.jpg | 10015/icon.jpg | 通用剪影 | 10015/icon.jpg | 10015/detail.jpg |  |
| H040 | 许褚 | 80001 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H041 | 于禁 | 41 | tavern | H041/icon.jpg | H041/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H042 | 李典 | 42 | tavern | H042/icon.jpg | H042/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10014 | 张辽 | 10014 | tavern | 10014/icon.jpg | 10014/card.png | 10014/battle.png | 10014/icon.jpg | 10014/detail.jpg |  |
| H044 | 徐晃 | 44 | tavern | H044/icon.jpg | H044/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H045 | 庞德 | 80002 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H046 | 张郃 | 80003 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H047 | 乐进 | 47 | tavern | H047/icon.jpg | H047/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H048 | 臧霸 | 48 | tavern | H048/icon.jpg | H048/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H049 | 夏侯渊 | 80004 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H050 | 曹休 | 50 | tavern | H050/icon.jpg | H050/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H051 | 曹真 | 51 | tavern | H051/icon.jpg | H051/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H052 | 文聘 | 52 | tavern | H052/icon.jpg | H052/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H053 | 朱灵 | 53 | tavern | H053/icon.jpg | H053/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H054 | 牛金 | 54 | tavern | H054/icon.jpg | H054/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10005 | 曹操 | 10005 | tavern | 10005/icon.jpg | 10005/card.png | 10005/battle.png | 10005/icon.jpg | 10005/detail.jpg |  |
| H056 | 荀彧 | 56 | tavern | H056/icon.jpg | H056/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H057 | 荀攸 | 57 | tavern | H057/icon.jpg | H057/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H058 | 郭嘉 | 10016 | tavern | 10016/icon.jpg | 10016/icon.jpg | 通用剪影 | 10016/icon.jpg | 10016/detail.jpg |  |
| H059 | 程昱 | 59 | tavern | H059/icon.jpg | H059/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H060 | 贾诩 | 80005 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H061 | 曹彰 | 61 | tavern | H061/icon.jpg | H061/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H062 | 曹洪 | 62 | tavern | H062/icon.jpg | H062/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H063 | 李通 | 63 | tavern | H063/icon.jpg | H063/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H064 | 孙礼 | 64 | tavern | H064/icon.jpg | H064/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H065 | 郝昭 | 65 | tavern | H065/icon.jpg | H065/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H066 | 王双 | 66 | tavern | H066/icon.jpg | H066/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H067 | 甄姬 | 10017 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H068 | 卞夫人 | 68 | tavern | H068/icon.jpg | H068/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H069 | 郭女王 | 69 | tavern | H069/icon.jpg | H069/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H070 | 曹节 | 70 | tavern | H070/icon.jpg | H070/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H071 | 曹宪 | 71 | tavern | H071/icon.jpg | H071/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H072 | 曹华 | 72 | tavern | H072/icon.jpg | H072/icon.jpg | 通用剪影 | H072/portrait.jpg | H072/portrait.jpg |  |
| H073 | 黄盖 | 80006 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H074 | 周泰 | 80007 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H075 | 程普 | 75 | tavern | H075/icon.jpg | H075/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H076 | 朱然 | 76 | tavern | H076/icon.jpg | H076/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H077 | 朱桓 | 77 | tavern | H077/icon.jpg | H077/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H078 | 丁奉 | 78 | tavern | H078/icon.jpg | H078/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H079 | 孙坚 | 10018 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10027 | 甘宁 | 10027 | tavern | 10027/icon.jpg | 10027/card.png | 10027/battle.png | 10027/icon.jpg | 10027/detail.jpg |  |
| H081 | 凌操 | 81 | tavern | H081/icon.jpg | H081/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H082 | 潘璋 | 82 | tavern | H082/icon.jpg | H082/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H083 | 徐盛 | 83 | tavern | H083/icon.jpg | H083/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H084 | 陈武 | 84 | tavern | H084/icon.jpg | H084/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H085 | 太史慈 | 80008 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10093 | 韩当 | 10093 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H087 | 蒋钦 | 87 | tavern | H087/icon.jpg | H087/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H088 | 贺齐 | 88 | tavern | H088/icon.jpg | H088/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H089 | 全琮 | 89 | tavern | H089/icon.jpg | H089/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H090 | 步骘 | 90 | tavern | H090/icon.jpg | H090/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H091 | 周瑜 | 10019 | tavern | 10019/icon.jpg | 10019/icon.jpg | 通用剪影 | 10019/icon.jpg | 10019/detail.jpg |  |
| H092 | 陆逊 | 10020 | tavern | 10020/icon.jpg | 10020/icon.jpg | 通用剪影 | 10020/icon.jpg | 10020/detail.jpg |  |
| H093 | 鲁肃 | 80009 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H094 | 吕蒙 | 80010 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H095 | 张昭 | 95 | tavern | H095/icon.jpg | H095/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H096 | 诸葛瑾 | 96 | tavern | H096/icon.jpg | H096/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H097 | 孙策 | 10021 | tavern | 10021/icon.jpg | 10021/icon.jpg | 通用剪影 | 10021/icon.jpg | 10021/detail.jpg |  |
| H098 | 凌统 | 80011 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H099 | 吕岱 | 99 | tavern | H099/icon.jpg | H099/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H100 | 孙翊 | 100 | tavern | H100/icon.jpg | H100/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H101 | 孙桓 | 101 | tavern | H101/icon.jpg | H101/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H102 | 朱异 | 102 | tavern | H102/icon.jpg | H102/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10031 | 大乔 | 10031 | tavern | 通用剪影 | 10031/card.png | 10031/battle.png | 占位 | 占位 |  |
| H104 | 小乔 | 104 | tavern | H104/icon.jpg | H104/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H105 | 吴国太 | 105 | tavern | H105/icon.jpg | H105/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H106 | 步练师 | 10023 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H107 | 孙尚香 | 107 | tavern | H107/icon.jpg | H107/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H108 | 虞翻 | 108 | tavern | H108/icon.jpg | H108/icon.jpg | 通用剪影 | H108/portrait.jpg | H108/portrait.jpg |  |
| H109 | 高顺 | 80012 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H110 | 董卓 | 80013 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H111 | 纪灵 | 111 | tavern | H111/icon.jpg | H111/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H112 | 公孙瓒 | 112 | tavern | H112/icon.jpg | H112/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H113 | 马腾 | 113 | tavern | H113/icon.jpg | H113/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H114 | 韩遂 | 114 | tavern | H114/icon.jpg | H114/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H115 | 吕布 | 10024 | tavern | 10024/icon.jpg | 10024/icon.jpg | 通用剪影 | 10024/icon.jpg | 10024/detail.jpg |  |
| H116 | 华雄 | 116 | tavern | H116/icon.jpg | H116/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H117 | 颜良 | 80014 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H118 | 文丑 | 80015 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H119 | 马超 | 10025 | tavern | 10025/icon.jpg | 10025/icon.jpg | 通用剪影 | 10025/icon.jpg | 10025/detail.jpg |  |
| H120 | 管亥 | 120 | tavern | H120/icon.jpg | H120/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H121 | 张任 | 121 | tavern | H121/icon.jpg | H121/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H122 | 曹性 | 122 | tavern | H122/icon.jpg | H122/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H123 | 麴义 | 123 | tavern | H123/icon.jpg | H123/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H124 | 张燕 | 124 | tavern | H124/icon.jpg | H124/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H125 | 公孙越 | 125 | tavern | H125/icon.jpg | H125/icon.jpg | 通用剪影 | H125/portrait.jpg | H125/portrait.jpg |  |
| H126 | 马休 | 126 | tavern | H126/icon.jpg | H126/icon.jpg | 通用剪影 | H126/portrait.jpg | H126/portrait.jpg |  |
| H127 | 张角 | 10026 | tavern | 10026/icon.jpg | 10026/icon.jpg | 通用剪影 | 10026/icon.jpg | 10026/detail.jpg |  |
| H128 | 陈宫 | 128 | tavern | H128/icon.jpg | H128/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H129 | 李儒 | 129 | tavern | H129/icon.jpg | H129/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H130 | 田丰 | 130 | tavern | H130/icon.jpg | H130/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H131 | 沮授 | 131 | tavern | H131/icon.jpg | H131/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H132 | 审配 | 132 | tavern | H132/icon.jpg | H132/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H133 | 貂蝉 | 80016 | tavern | 80016/icon.jpg | 80016/icon.jpg | 通用剪影 | 80016/icon.jpg | 80016/detail.jpg |  |
| H134 | 张绣 | 80017 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H135 | 孟获 | 135 | tavern | H135/icon.jpg | H135/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H136 | 祝融 | 80018 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H137 | 兀突骨 | 137 | tavern | H137/icon.jpg | H137/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H138 | 沙摩柯 | 138 | tavern | H138/icon.jpg | H138/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H139 | 华佗 | 10028 | tavern | 10028/icon.jpg | 10028/icon.jpg | 通用剪影 | 10028/icon.jpg | 10028/detail.jpg |  |
| H140 | 吴普 | 10012 | 首发 | 10012/icon.jpg | 10012/icon.jpg | 通用剪影 | 10012/icon.jpg | 10012/detail.jpg |  |
| H141 | 樊阿 | 141 | tavern | H141/icon.jpg | H141/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H142 | 张机 | 142 | tavern | H142/icon.jpg | H142/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H143 | 吉平 | 143 | tavern | H143/icon.jpg | H143/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H144 | 于吉 | 10029 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H145 | 司马师 | 90001 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H146 | 羊祜 | 90002 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H147 | 杜预 | 90003 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H148 | 王濬 | 148 | tavern | H148/icon.jpg | H148/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H149 | 胡奋 | 149 | tavern | H149/icon.jpg | H149/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H150 | 文虎 | 150 | tavern | H150/icon.jpg | H150/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H151 | 文鸯 | 10030 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H152 | 邓艾 | 10032 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H153 | 陈泰 | 90004 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H154 | 郭淮 | 154 | tavern | H154/icon.jpg | H154/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H155 | 胡烈 | 155 | tavern | H155/icon.jpg | H155/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H156 | 牵招 | 156 | tavern | H156/icon.jpg | H156/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H157 | 王基 | 157 | tavern | H157/icon.jpg | H157/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H158 | 州泰 | 158 | tavern | H158/icon.jpg | H158/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H159 | 石苞 | 159 | tavern | H159/icon.jpg | H159/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H160 | 胡遵 | 160 | tavern | H160/icon.jpg | H160/icon.jpg | 通用剪影 | H160/portrait.jpg | H160/portrait.jpg |  |
| H161 | 邓忠 | 161 | tavern | H161/icon.jpg | H161/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H162 | 夏侯霸 | 162 | tavern | H162/icon.jpg | H162/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| h10007 | 司马懿 | 10007 | tavern | 10007/icon.jpg | 10007/card.png | 10007/battle.png | 10007/icon.jpg | 10007/detail.jpg |  |
| H164 | 司马昭 | 164 | tavern | H164/icon.jpg | H164/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H165 | 钟会 | 10033 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H166 | 贾充 | 166 | tavern | H166/icon.jpg | H166/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H167 | 卫瓘 | 167 | tavern | H167/icon.jpg | H167/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H168 | 裴秀 | 168 | tavern | H168/icon.jpg | H168/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H169 | 王浑 | 169 | tavern | H169/icon.jpg | H169/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H170 | 周处 | 170 | tavern | H170/icon.jpg | H170/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H171 | 王戎 | 171 | tavern | H171/icon.jpg | H171/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H172 | 唐彬 | 172 | tavern | H172/icon.jpg | H172/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H173 | 马隆 | 173 | tavern | H173/icon.jpg | H173/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H174 | 孟观 | 174 | tavern | H174/icon.jpg | H174/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H175 | 张春华 | 175 | tavern | H175/icon.jpg | H175/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H176 | 王元姬 | 10034 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H177 | 羊徽瑜 | 177 | tavern | H177/icon.jpg | H177/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H178 | 辛宪英 | 178 | tavern | H178/icon.jpg | H178/icon.jpg | 通用剪影 | 占位 | 占位 |  |
| H179 | 阮籍 | 179 | tavern | H179/icon.jpg | H179/icon.jpg | 通用剪影 | H179/portrait.jpg | H179/portrait.jpg |  |
| H180 | 嵇康 | 180 | tavern | H180/icon.jpg | H180/icon.jpg | 通用剪影 | 占位 | 占位 |  |
