# 武将素材映射清单（F06 自动生成）

> 由 `app/tests/sg-role-assets.test.ts` 生成（`npm run check:role-assets`）。
> 取材规则与运行时共用 `app/assets/scripts/core/RoleAssetPlan.ts`，清点不会和运行时各说各话。
> 包内目录：`app/assets/bundles/role/<武将 id 或 artId>/<槽位>.<png|webp>`。

## 一、汇总

| 入口 | 本人素材 | 通用剪影 | 缺（退占位） |
|---|---|---|---|
| 头像（编队/酒馆卡/战斗头像条） | 120 | 60 | 0 |
| 战斗头像 | 131 | 49 | 0 |
| 卡面 | 131 | 49 | 0 |
| 战斗立绘 | 12 | 168 | 0 |
| 详情肖像 | 11 | 0 | 169 |
| 酒馆肖像 | 11 | 0 | 169（名字首字占位） |

「缺」不等于白屏：缺图时页面保留可辨身份的占位（名字首字 + 阵营色）。

## 二、首发五将（教程必须人脸可辨）

| 武将 | ID | artId | 头像 | 战斗头像 | 酒馆肖像 | 详情肖像 |
|---|---|---|---|---|---|---|
| 周仓 | H001 | 10008 | 10008/icon.webp | 10008/icon.webp | 10008/icon.webp | 10008/icon.webp |
| 关羽 | h10001 | 10001 | 10001/icon.webp | 10001/icon.webp | 10001/icon.webp | 10001/detail.webp |
| 廖化 | H008 | 10009 | 10009/icon.webp | 10009/icon.webp | 10009/icon.webp | 10009/icon.webp |
| 王平 | H014 | 10010 | 10010/icon.webp | 10010/icon.webp | 10010/icon.webp | 10010/icon.webp |
| 吴普 | H140 | 10012 | 10012/icon.webp | 10012/icon.webp | 10012/icon.webp | 10012/icon.webp |

## 三、逐人清单

| ID | 姓名 | artId | 身份 | 头像 | 卡面 | 战斗立绘 | 酒馆肖像 | 详情肖像 | 备注 |
|---|---|---|---|---|---|---|---|---|---|
| H001 | 周仓 | 10008 | 首发 | 10008/icon.webp | 10008/icon.webp | 通用剪影 | 10008/icon.webp | 10008/icon.webp |  |
| h10002 | 张飞 | 10002 | tavern | 通用剪影 | 10002/card.png | 10002/battle.png | 占位 | 占位 |  |
| H003 | 陈到 | 10035 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H004 | 霍峻 | 4 | tavern | H004/icon.webp | H004/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H005 | 罗宪 | 5 | tavern | H005/icon.webp | H005/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H006 | 句扶 | 6 | tavern | H006/icon.webp | H006/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10001 | 关羽 | 10001 | 首发 | 10001/icon.webp | 10001/card.png | 10001/battle.png | 10001/icon.webp | 10001/detail.webp |  |
| H008 | 廖化 | 10009 | 首发 | 10009/icon.webp | 10009/icon.webp | 通用剪影 | 10009/icon.webp | 10009/icon.webp |  |
| H009 | 魏延 | 10036 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10091 | 关平 | 10091 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H011 | 张苞 | 11 | tavern | H011/icon.webp | H011/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10092 | 马岱 | 10092 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10022 | 黄忠 | 10022 | tavern | 通用剪影 | 10022/card.png | 10022/battle.png | 占位 | 占位 |  |
| H014 | 王平 | 10010 | 首发 | 10010/icon.webp | 10010/icon.webp | 通用剪影 | 10010/icon.webp | 10010/icon.webp |  |
| H015 | 马忠 | 15 | tavern | H015/icon.webp | H015/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H016 | 张嶷 | 16 | tavern | H016/icon.webp | H016/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H017 | 高翔 | 17 | tavern | H017/icon.webp | H017/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H018 | 吴班 | 18 | tavern | H018/icon.webp | H018/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10004 | 诸葛亮 | 10004 | tavern | 通用剪影 | 10004/card.png | 10004/battle.png | 占位 | 占位 |  |
| H020 | 庞统 | 10037 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H021 | 徐庶 | 21 | tavern | H021/icon.webp | H021/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H022 | 马良 | 22 | tavern | H022/icon.webp | H022/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H023 | 蒋琬 | 23 | tavern | H023/icon.webp | H023/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H024 | 费祎 | 24 | tavern | H024/icon.webp | H024/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10003 | 赵云 | 10003 | tavern | 通用剪影 | 10003/card.png | 10003/battle.png | 占位 | 占位 |  |
| H026 | 姜维 | 10038 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H027 | 关兴 | 27 | tavern | H027/icon.webp | H027/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H028 | 张翼 | 28 | tavern | H028/icon.webp | H028/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H029 | 吴懿 | 29 | tavern | H029/icon.webp | H029/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H030 | 刘封 | 30 | tavern | H030/icon.webp | H030/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10011 | 刘备 | 10011 | tavern | 通用剪影 | 10011/card.png | 10011/battle.png | 占位 | 占位 |  |
| H032 | 法正 | 10039 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H033 | 黄月英 | 10013 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H034 | 糜竺 | 34 | tavern | H034/icon.webp | H034/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H035 | 孙乾 | 35 | tavern | H035/icon.webp | H035/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H036 | 简雍 | 36 | tavern | H036/icon.webp | H036/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H037 | 曹仁 | 10040 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10006 | 夏侯惇 | 10006 | tavern | 通用剪影 | 10006/card.png | 10006/battle.png | 占位 | 占位 |  |
| H039 | 典韦 | 10015 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H040 | 许褚 | 80001 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H041 | 于禁 | 41 | tavern | H041/icon.webp | H041/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H042 | 李典 | 42 | tavern | H042/icon.webp | H042/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10014 | 张辽 | 10014 | tavern | 通用剪影 | 10014/card.png | 10014/battle.png | 占位 | 占位 |  |
| H044 | 徐晃 | 44 | tavern | H044/icon.webp | H044/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H045 | 庞德 | 80002 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H046 | 张郃 | 80003 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H047 | 乐进 | 47 | tavern | H047/icon.webp | H047/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H048 | 臧霸 | 48 | tavern | H048/icon.webp | H048/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H049 | 夏侯渊 | 80004 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H050 | 曹休 | 50 | tavern | H050/icon.webp | H050/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H051 | 曹真 | 51 | tavern | H051/icon.webp | H051/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H052 | 文聘 | 52 | tavern | H052/icon.webp | H052/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H053 | 朱灵 | 53 | tavern | H053/icon.webp | H053/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H054 | 牛金 | 54 | tavern | H054/icon.webp | H054/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10005 | 曹操 | 10005 | tavern | 通用剪影 | 10005/card.png | 10005/battle.png | 占位 | 占位 |  |
| H056 | 荀彧 | 56 | tavern | H056/icon.webp | H056/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H057 | 荀攸 | 57 | tavern | H057/icon.webp | H057/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H058 | 郭嘉 | 10016 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H059 | 程昱 | 59 | tavern | H059/icon.webp | H059/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H060 | 贾诩 | 80005 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H061 | 曹彰 | 61 | tavern | H061/icon.webp | H061/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H062 | 曹洪 | 62 | tavern | H062/icon.webp | H062/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H063 | 李通 | 63 | tavern | H063/icon.webp | H063/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H064 | 孙礼 | 64 | tavern | H064/icon.webp | H064/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H065 | 郝昭 | 65 | tavern | H065/icon.webp | H065/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H066 | 王双 | 66 | tavern | H066/icon.webp | H066/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H067 | 甄姬 | 10017 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H068 | 卞夫人 | 68 | tavern | H068/icon.webp | H068/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H069 | 郭女王 | 69 | tavern | H069/icon.webp | H069/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H070 | 曹节 | 70 | tavern | H070/icon.webp | H070/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H071 | 曹宪 | 71 | tavern | H071/icon.webp | H071/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H072 | 曹华 | 72 | tavern | H072/icon.webp | H072/icon.webp | 通用剪影 | H072/portrait.webp | H072/portrait.webp |  |
| H073 | 黄盖 | 80006 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H074 | 周泰 | 80007 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H075 | 程普 | 75 | tavern | H075/icon.webp | H075/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H076 | 朱然 | 76 | tavern | H076/icon.webp | H076/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H077 | 朱桓 | 77 | tavern | H077/icon.webp | H077/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H078 | 丁奉 | 78 | tavern | H078/icon.webp | H078/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H079 | 孙坚 | 10018 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10027 | 甘宁 | 10027 | tavern | 通用剪影 | 10027/card.png | 10027/battle.png | 占位 | 占位 |  |
| H081 | 凌操 | 81 | tavern | H081/icon.webp | H081/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H082 | 潘璋 | 82 | tavern | H082/icon.webp | H082/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H083 | 徐盛 | 83 | tavern | H083/icon.webp | H083/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H084 | 陈武 | 84 | tavern | H084/icon.webp | H084/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H085 | 太史慈 | 80008 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| h10093 | 韩当 | 10093 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H087 | 蒋钦 | 87 | tavern | H087/icon.webp | H087/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H088 | 贺齐 | 88 | tavern | H088/icon.webp | H088/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H089 | 全琮 | 89 | tavern | H089/icon.webp | H089/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H090 | 步骘 | 90 | tavern | H090/icon.webp | H090/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H091 | 周瑜 | 10019 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H092 | 陆逊 | 10020 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H093 | 鲁肃 | 80009 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H094 | 吕蒙 | 80010 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H095 | 张昭 | 95 | tavern | H095/icon.webp | H095/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H096 | 诸葛瑾 | 96 | tavern | H096/icon.webp | H096/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H097 | 孙策 | 10021 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H098 | 凌统 | 80011 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H099 | 吕岱 | 99 | tavern | H099/icon.webp | H099/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H100 | 孙翊 | 100 | tavern | H100/icon.webp | H100/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H101 | 孙桓 | 101 | tavern | H101/icon.webp | H101/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H102 | 朱异 | 102 | tavern | H102/icon.webp | H102/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10031 | 大乔 | 10031 | tavern | 通用剪影 | 10031/card.png | 10031/battle.png | 占位 | 占位 |  |
| H104 | 小乔 | 104 | tavern | H104/icon.webp | H104/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H105 | 吴国太 | 105 | tavern | H105/icon.webp | H105/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H106 | 步练师 | 10023 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H107 | 孙尚香 | 107 | tavern | H107/icon.webp | H107/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H108 | 虞翻 | 108 | tavern | H108/icon.webp | H108/icon.webp | 通用剪影 | H108/portrait.webp | H108/portrait.webp |  |
| H109 | 高顺 | 80012 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H110 | 董卓 | 80013 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H111 | 纪灵 | 111 | tavern | H111/icon.webp | H111/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H112 | 公孙瓒 | 112 | tavern | H112/icon.webp | H112/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H113 | 马腾 | 113 | tavern | H113/icon.webp | H113/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H114 | 韩遂 | 114 | tavern | H114/icon.webp | H114/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H115 | 吕布 | 10024 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H116 | 华雄 | 116 | tavern | H116/icon.webp | H116/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H117 | 颜良 | 80014 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H118 | 文丑 | 80015 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H119 | 马超 | 10025 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H120 | 管亥 | 120 | tavern | H120/icon.webp | H120/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H121 | 张任 | 121 | tavern | H121/icon.webp | H121/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H122 | 曹性 | 122 | tavern | H122/icon.webp | H122/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H123 | 麴义 | 123 | tavern | H123/icon.webp | H123/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H124 | 张燕 | 124 | tavern | H124/icon.webp | H124/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H125 | 公孙越 | 125 | tavern | H125/icon.webp | H125/icon.webp | 通用剪影 | H125/portrait.webp | H125/portrait.webp |  |
| H126 | 马休 | 126 | tavern | H126/icon.webp | H126/icon.webp | 通用剪影 | H126/portrait.webp | H126/portrait.webp |  |
| H127 | 张角 | 10026 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H128 | 陈宫 | 128 | tavern | H128/icon.webp | H128/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H129 | 李儒 | 129 | tavern | H129/icon.webp | H129/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H130 | 田丰 | 130 | tavern | H130/icon.webp | H130/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H131 | 沮授 | 131 | tavern | H131/icon.webp | H131/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H132 | 审配 | 132 | tavern | H132/icon.webp | H132/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H133 | 貂蝉 | 80016 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H134 | 张绣 | 80017 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H135 | 孟获 | 135 | tavern | H135/icon.webp | H135/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H136 | 祝融 | 80018 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H137 | 兀突骨 | 137 | tavern | H137/icon.webp | H137/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H138 | 沙摩柯 | 138 | tavern | H138/icon.webp | H138/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H139 | 华佗 | 10028 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H140 | 吴普 | 10012 | 首发 | 10012/icon.webp | 10012/icon.webp | 通用剪影 | 10012/icon.webp | 10012/icon.webp |  |
| H141 | 樊阿 | 141 | tavern | H141/icon.webp | H141/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H142 | 张机 | 142 | tavern | H142/icon.webp | H142/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H143 | 吉平 | 143 | tavern | H143/icon.webp | H143/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H144 | 于吉 | 10029 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H145 | 司马师 | 90001 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H146 | 羊祜 | 90002 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H147 | 杜预 | 90003 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H148 | 王濬 | 148 | tavern | H148/icon.webp | H148/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H149 | 胡奋 | 149 | tavern | H149/icon.webp | H149/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H150 | 文虎 | 150 | tavern | H150/icon.webp | H150/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H151 | 文鸯 | 10030 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H152 | 邓艾 | 10032 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H153 | 陈泰 | 90004 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H154 | 郭淮 | 154 | tavern | H154/icon.webp | H154/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H155 | 胡烈 | 155 | tavern | H155/icon.webp | H155/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H156 | 牵招 | 156 | tavern | H156/icon.webp | H156/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H157 | 王基 | 157 | tavern | H157/icon.webp | H157/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H158 | 州泰 | 158 | tavern | H158/icon.webp | H158/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H159 | 石苞 | 159 | tavern | H159/icon.webp | H159/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H160 | 胡遵 | 160 | tavern | H160/icon.webp | H160/icon.webp | 通用剪影 | H160/portrait.webp | H160/portrait.webp |  |
| H161 | 邓忠 | 161 | tavern | H161/icon.webp | H161/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H162 | 夏侯霸 | 162 | tavern | H162/icon.webp | H162/icon.webp | 通用剪影 | 占位 | 占位 |  |
| h10007 | 司马懿 | 10007 | tavern | 通用剪影 | 10007/card.png | 10007/battle.png | 占位 | 占位 |  |
| H164 | 司马昭 | 164 | tavern | H164/icon.webp | H164/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H165 | 钟会 | 10033 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H166 | 贾充 | 166 | tavern | H166/icon.webp | H166/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H167 | 卫瓘 | 167 | tavern | H167/icon.webp | H167/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H168 | 裴秀 | 168 | tavern | H168/icon.webp | H168/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H169 | 王浑 | 169 | tavern | H169/icon.webp | H169/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H170 | 周处 | 170 | tavern | H170/icon.webp | H170/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H171 | 王戎 | 171 | tavern | H171/icon.webp | H171/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H172 | 唐彬 | 172 | tavern | H172/icon.webp | H172/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H173 | 马隆 | 173 | tavern | H173/icon.webp | H173/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H174 | 孟观 | 174 | tavern | H174/icon.webp | H174/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H175 | 张春华 | 175 | tavern | H175/icon.webp | H175/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H176 | 王元姬 | 10034 | tavern | 通用剪影 | 通用剪影 | 通用剪影 | 占位 | 占位 |  |
| H177 | 羊徽瑜 | 177 | tavern | H177/icon.webp | H177/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H178 | 辛宪英 | 178 | tavern | H178/icon.webp | H178/icon.webp | 通用剪影 | 占位 | 占位 |  |
| H179 | 阮籍 | 179 | tavern | H179/icon.webp | H179/icon.webp | 通用剪影 | H179/portrait.webp | H179/portrait.webp |  |
| H180 | 嵇康 | 180 | tavern | H180/icon.webp | H180/icon.webp | 通用剪影 | 占位 | 占位 |  |
