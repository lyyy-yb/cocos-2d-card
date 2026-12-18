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
| 战斗立绘 | 39 | 141 | 0 |
| 详情肖像 | 180 | 0 | 0 |
| 酒馆肖像 | 180 | 0 | 0（名字首字占位） |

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
| H001 | 周仓 | 10008 | 首发 | 10008/icon.jpg | 10008/detail.jpg | 10008/battle.png | 10008/icon.jpg | 10008/detail.jpg |  |
| h10002 | 张飞 | 10002 | tavern | 10002/icon.jpg | 10002/detail.jpg | 10002/battle.png | 10002/icon.jpg | 10002/detail.jpg |  |
| H003 | 陈到 | 10035 | tavern | H003/portrait.jpg | H003/portrait.jpg | 通用剪影 | H003/portrait.jpg | H003/portrait.jpg |  |
| H004 | 霍峻 | 4 | tavern | H004/portrait.jpg | H004/portrait.jpg | H004/battle.png | H004/portrait.jpg | H004/portrait.jpg |  |
| H005 | 罗宪 | 5 | tavern | H005/portrait.jpg | H005/portrait.jpg | 通用剪影 | H005/portrait.jpg | H005/portrait.jpg |  |
| H006 | 句扶 | 6 | tavern | H006/portrait.jpg | H006/portrait.jpg | 通用剪影 | H006/portrait.jpg | H006/portrait.jpg |  |
| h10001 | 关羽 | 10001 | 首发 | 10001/icon.jpg | 10001/detail.jpg | 10001/battle.png | 10001/icon.jpg | 10001/detail.jpg |  |
| H008 | 廖化 | 10009 | 首发 | 10009/icon.jpg | 10009/detail.jpg | 10009/battle.png | 10009/icon.jpg | 10009/detail.jpg |  |
| H009 | 魏延 | 10036 | tavern | H009/portrait.jpg | H009/portrait.jpg | 10036/battle.png | H009/portrait.jpg | H009/portrait.jpg |  |
| h10091 | 关平 | 10091 | tavern | h10091/portrait.jpg | h10091/portrait.jpg | 通用剪影 | h10091/portrait.jpg | h10091/portrait.jpg |  |
| H011 | 张苞 | 11 | tavern | H011/portrait.jpg | H011/portrait.jpg | 通用剪影 | H011/portrait.jpg | H011/portrait.jpg |  |
| h10092 | 马岱 | 10092 | tavern | h10092/portrait.jpg | h10092/portrait.jpg | 通用剪影 | h10092/portrait.jpg | h10092/portrait.jpg |  |
| h10022 | 黄忠 | 10022 | tavern | 10022/icon.jpg | 10022/detail.jpg | 10022/battle.png | 10022/icon.jpg | 10022/detail.jpg |  |
| H014 | 王平 | 10010 | 首发 | 10010/icon.jpg | 10010/detail.jpg | 10010/battle.png | 10010/icon.jpg | 10010/detail.jpg |  |
| H015 | 马忠 | 15 | tavern | H015/portrait.jpg | H015/portrait.jpg | 通用剪影 | H015/portrait.jpg | H015/portrait.jpg |  |
| H016 | 张嶷 | 16 | tavern | H016/portrait.jpg | H016/portrait.jpg | 通用剪影 | H016/portrait.jpg | H016/portrait.jpg |  |
| H017 | 高翔 | 17 | tavern | H017/portrait.jpg | H017/portrait.jpg | 通用剪影 | H017/portrait.jpg | H017/portrait.jpg |  |
| H018 | 吴班 | 18 | tavern | H018/portrait.jpg | H018/portrait.jpg | 通用剪影 | H018/portrait.jpg | H018/portrait.jpg |  |
| h10004 | 诸葛亮 | 10004 | tavern | 10004/icon.jpg | 10004/detail.jpg | 10004/battle.png | 10004/icon.jpg | 10004/detail.jpg |  |
| H020 | 庞统 | 10037 | tavern | H020/portrait.jpg | H020/portrait.jpg | 10037/battle.png | H020/portrait.jpg | H020/portrait.jpg |  |
| H021 | 徐庶 | 21 | tavern | H021/portrait.jpg | H021/portrait.jpg | 通用剪影 | H021/portrait.jpg | H021/portrait.jpg |  |
| H022 | 马良 | 22 | tavern | H022/portrait.jpg | H022/portrait.jpg | 通用剪影 | H022/portrait.jpg | H022/portrait.jpg |  |
| H023 | 蒋琬 | 23 | tavern | H023/portrait.jpg | H023/portrait.jpg | 通用剪影 | H023/portrait.jpg | H023/portrait.jpg |  |
| H024 | 费祎 | 24 | tavern | H024/portrait.jpg | H024/portrait.jpg | 通用剪影 | H024/portrait.jpg | H024/portrait.jpg |  |
| h10003 | 赵云 | 10003 | tavern | 10003/icon.jpg | 10003/detail.jpg | 10003/battle.png | 10003/icon.jpg | 10003/detail.jpg |  |
| H026 | 姜维 | 10038 | tavern | H026/portrait.jpg | H026/portrait.jpg | 10038/battle.png | H026/portrait.jpg | H026/portrait.jpg |  |
| H027 | 关兴 | 27 | tavern | H027/portrait.jpg | H027/portrait.jpg | 通用剪影 | H027/portrait.jpg | H027/portrait.jpg |  |
| H028 | 张翼 | 28 | tavern | H028/portrait.jpg | H028/portrait.jpg | 通用剪影 | H028/portrait.jpg | H028/portrait.jpg |  |
| H029 | 吴懿 | 29 | tavern | H029/portrait.jpg | H029/portrait.jpg | 通用剪影 | H029/portrait.jpg | H029/portrait.jpg |  |
| H030 | 刘封 | 30 | tavern | H030/portrait.jpg | H030/portrait.jpg | 通用剪影 | H030/portrait.jpg | H030/portrait.jpg |  |
| h10011 | 刘备 | 10011 | tavern | 10011/icon.jpg | 10011/detail.jpg | 10011/battle.png | 10011/icon.jpg | 10011/detail.jpg |  |
| H032 | 法正 | 10039 | tavern | H032/portrait.jpg | H032/portrait.jpg | 通用剪影 | H032/portrait.jpg | H032/portrait.jpg |  |
| H033 | 黄月英 | 10013 | tavern | H033/portrait.jpg | H033/detail.jpg | 10013/battle.png | H033/portrait.jpg | H033/detail.jpg |  |
| H034 | 糜竺 | 34 | tavern | H034/portrait.jpg | H034/portrait.jpg | 通用剪影 | H034/portrait.jpg | H034/portrait.jpg |  |
| H035 | 孙乾 | 35 | tavern | H035/portrait.jpg | H035/portrait.jpg | H035/battle.png | H035/portrait.jpg | H035/portrait.jpg |  |
| H036 | 简雍 | 36 | tavern | H036/portrait.jpg | H036/portrait.jpg | 通用剪影 | H036/portrait.jpg | H036/portrait.jpg |  |
| H037 | 曹仁 | 10040 | tavern | H037/portrait.jpg | H037/portrait.jpg | 10040/battle.png | H037/portrait.jpg | H037/portrait.jpg |  |
| h10006 | 夏侯惇 | 10006 | tavern | 10006/icon.jpg | 10006/detail.jpg | 10006/battle.png | 10006/icon.jpg | 10006/detail.jpg |  |
| H039 | 典韦 | 10015 | tavern | 10015/icon.jpg | 10015/detail.jpg | 10015/battle.png | 10015/icon.jpg | 10015/detail.jpg |  |
| H040 | 许褚 | 80001 | tavern | H040/portrait.jpg | H040/portrait.jpg | 80001/battle.png | H040/portrait.jpg | H040/portrait.jpg |  |
| H041 | 于禁 | 41 | tavern | H041/portrait.jpg | H041/portrait.jpg | 通用剪影 | H041/portrait.jpg | H041/portrait.jpg |  |
| H042 | 李典 | 42 | tavern | H042/portrait.jpg | H042/portrait.jpg | 通用剪影 | H042/portrait.jpg | H042/portrait.jpg |  |
| h10014 | 张辽 | 10014 | tavern | 10014/icon.jpg | 10014/detail.jpg | 10014/battle.png | 10014/icon.jpg | 10014/detail.jpg |  |
| H044 | 徐晃 | 44 | tavern | H044/portrait.jpg | H044/portrait.jpg | 通用剪影 | H044/portrait.jpg | H044/portrait.jpg |  |
| H045 | 庞德 | 80002 | tavern | H045/portrait.jpg | H045/portrait.jpg | 通用剪影 | H045/portrait.jpg | H045/portrait.jpg |  |
| H046 | 张郃 | 80003 | tavern | H046/portrait.jpg | H046/portrait.jpg | 80003/battle.png | H046/portrait.jpg | H046/portrait.jpg |  |
| H047 | 乐进 | 47 | tavern | H047/portrait.jpg | H047/portrait.jpg | 通用剪影 | H047/portrait.jpg | H047/portrait.jpg |  |
| H048 | 臧霸 | 48 | tavern | H048/portrait.jpg | H048/portrait.jpg | 通用剪影 | H048/portrait.jpg | H048/portrait.jpg |  |
| H049 | 夏侯渊 | 80004 | tavern | H049/portrait.jpg | H049/portrait.jpg | 80004/battle.png | H049/portrait.jpg | H049/portrait.jpg |  |
| H050 | 曹休 | 50 | tavern | H050/portrait.jpg | H050/portrait.jpg | 通用剪影 | H050/portrait.jpg | H050/portrait.jpg |  |
| H051 | 曹真 | 51 | tavern | H051/portrait.jpg | H051/portrait.jpg | 通用剪影 | H051/portrait.jpg | H051/portrait.jpg |  |
| H052 | 文聘 | 52 | tavern | H052/portrait.jpg | H052/portrait.jpg | 通用剪影 | H052/portrait.jpg | H052/portrait.jpg |  |
| H053 | 朱灵 | 53 | tavern | H053/portrait.jpg | H053/portrait.jpg | 通用剪影 | H053/portrait.jpg | H053/portrait.jpg |  |
| H054 | 牛金 | 54 | tavern | H054/portrait.jpg | H054/portrait.jpg | 通用剪影 | H054/portrait.jpg | H054/portrait.jpg |  |
| h10005 | 曹操 | 10005 | tavern | 10005/icon.jpg | 10005/detail.jpg | 10005/battle.png | 10005/icon.jpg | 10005/detail.jpg |  |
| H056 | 荀彧 | 56 | tavern | H056/portrait.jpg | H056/portrait.jpg | H056/battle.png | H056/portrait.jpg | H056/portrait.jpg |  |
| H057 | 荀攸 | 57 | tavern | H057/portrait.jpg | H057/portrait.jpg | 通用剪影 | H057/portrait.jpg | H057/portrait.jpg |  |
| H058 | 郭嘉 | 10016 | tavern | 10016/icon.jpg | 10016/detail.jpg | 10016/battle.png | 10016/icon.jpg | 10016/detail.jpg |  |
| H059 | 程昱 | 59 | tavern | H059/portrait.jpg | H059/portrait.jpg | 通用剪影 | H059/portrait.jpg | H059/portrait.jpg |  |
| H060 | 贾诩 | 80005 | tavern | H060/portrait.jpg | H060/portrait.jpg | 80005/battle.png | H060/portrait.jpg | H060/portrait.jpg |  |
| H061 | 曹彰 | 61 | tavern | H061/portrait.jpg | H061/portrait.jpg | 通用剪影 | H061/portrait.jpg | H061/portrait.jpg |  |
| H062 | 曹洪 | 62 | tavern | H062/portrait.jpg | H062/portrait.jpg | 通用剪影 | H062/portrait.jpg | H062/portrait.jpg |  |
| H063 | 李通 | 63 | tavern | H063/portrait.jpg | H063/portrait.jpg | 通用剪影 | H063/portrait.jpg | H063/portrait.jpg |  |
| H064 | 孙礼 | 64 | tavern | H064/portrait.jpg | H064/portrait.jpg | 通用剪影 | H064/portrait.jpg | H064/portrait.jpg |  |
| H065 | 郝昭 | 65 | tavern | H065/portrait.jpg | H065/portrait.jpg | 通用剪影 | H065/portrait.jpg | H065/portrait.jpg |  |
| H066 | 王双 | 66 | tavern | H066/portrait.jpg | H066/portrait.jpg | 通用剪影 | H066/portrait.jpg | H066/portrait.jpg |  |
| H067 | 甄姬 | 10017 | tavern | H067/portrait.jpg | H067/detail.jpg | 通用剪影 | H067/portrait.jpg | H067/detail.jpg |  |
| H068 | 卞夫人 | 68 | tavern | H068/portrait.jpg | H068/portrait.jpg | 通用剪影 | H068/portrait.jpg | H068/portrait.jpg |  |
| H069 | 郭女王 | 69 | tavern | H069/portrait.jpg | H069/portrait.jpg | 通用剪影 | H069/portrait.jpg | H069/portrait.jpg |  |
| H070 | 曹节 | 70 | tavern | H070/portrait.jpg | H070/portrait.jpg | 通用剪影 | H070/portrait.jpg | H070/portrait.jpg |  |
| H071 | 曹宪 | 71 | tavern | H071/portrait.jpg | H071/portrait.jpg | 通用剪影 | H071/portrait.jpg | H071/portrait.jpg |  |
| H072 | 曹华 | 72 | tavern | H072/portrait.jpg | H072/portrait.jpg | 通用剪影 | H072/portrait.jpg | H072/portrait.jpg |  |
| H073 | 黄盖 | 80006 | tavern | H073/portrait.jpg | H073/portrait.jpg | 80006/battle.png | H073/portrait.jpg | H073/portrait.jpg |  |
| H074 | 周泰 | 80007 | tavern | H074/portrait.jpg | H074/portrait.jpg | 通用剪影 | H074/portrait.jpg | H074/portrait.jpg |  |
| H075 | 程普 | 75 | tavern | H075/portrait.jpg | H075/portrait.jpg | 通用剪影 | H075/portrait.jpg | H075/portrait.jpg |  |
| H076 | 朱然 | 76 | tavern | H076/portrait.jpg | H076/portrait.jpg | 通用剪影 | H076/portrait.jpg | H076/portrait.jpg |  |
| H077 | 朱桓 | 77 | tavern | H077/portrait.jpg | H077/portrait.jpg | 通用剪影 | H077/portrait.jpg | H077/portrait.jpg |  |
| H078 | 丁奉 | 78 | tavern | H078/portrait.jpg | H078/portrait.jpg | 通用剪影 | H078/portrait.jpg | H078/portrait.jpg |  |
| H079 | 孙坚 | 10018 | tavern | H079/portrait.jpg | H079/detail.jpg | 10018/battle.png | H079/portrait.jpg | H079/detail.jpg |  |
| h10027 | 甘宁 | 10027 | tavern | 10027/icon.jpg | 10027/detail.jpg | 10027/battle.png | 10027/icon.jpg | 10027/detail.jpg |  |
| H081 | 凌操 | 81 | tavern | H081/portrait.jpg | H081/portrait.jpg | 通用剪影 | H081/portrait.jpg | H081/portrait.jpg |  |
| H082 | 潘璋 | 82 | tavern | H082/portrait.jpg | H082/portrait.jpg | 通用剪影 | H082/portrait.jpg | H082/portrait.jpg |  |
| H083 | 徐盛 | 83 | tavern | H083/portrait.jpg | H083/portrait.jpg | 通用剪影 | H083/portrait.jpg | H083/portrait.jpg |  |
| H084 | 陈武 | 84 | tavern | H084/portrait.jpg | H084/portrait.jpg | 通用剪影 | H084/portrait.jpg | H084/portrait.jpg |  |
| H085 | 太史慈 | 80008 | tavern | H085/portrait.jpg | H085/portrait.jpg | 80008/battle.png | H085/portrait.jpg | H085/portrait.jpg |  |
| h10093 | 韩当 | 10093 | tavern | h10093/portrait.jpg | h10093/portrait.jpg | h10093/battle.png | h10093/portrait.jpg | h10093/portrait.jpg |  |
| H087 | 蒋钦 | 87 | tavern | H087/portrait.jpg | H087/portrait.jpg | 通用剪影 | H087/portrait.jpg | H087/portrait.jpg |  |
| H088 | 贺齐 | 88 | tavern | H088/portrait.jpg | H088/portrait.jpg | 通用剪影 | H088/portrait.jpg | H088/portrait.jpg |  |
| H089 | 全琮 | 89 | tavern | H089/portrait.jpg | H089/portrait.jpg | 通用剪影 | H089/portrait.jpg | H089/portrait.jpg |  |
| H090 | 步骘 | 90 | tavern | H090/portrait.jpg | H090/portrait.jpg | 通用剪影 | H090/portrait.jpg | H090/portrait.jpg |  |
| H091 | 周瑜 | 10019 | tavern | 10019/icon.jpg | 10019/detail.jpg | 10019/battle.png | 10019/icon.jpg | 10019/detail.jpg |  |
| H092 | 陆逊 | 10020 | tavern | 10020/icon.jpg | 10020/detail.jpg | 通用剪影 | 10020/icon.jpg | 10020/detail.jpg |  |
| H093 | 鲁肃 | 80009 | tavern | H093/portrait.jpg | H093/portrait.jpg | 通用剪影 | H093/portrait.jpg | H093/portrait.jpg |  |
| H094 | 吕蒙 | 80010 | tavern | H094/portrait.jpg | H094/portrait.jpg | 通用剪影 | H094/portrait.jpg | H094/portrait.jpg |  |
| H095 | 张昭 | 95 | tavern | H095/portrait.jpg | H095/portrait.jpg | 通用剪影 | H095/portrait.jpg | H095/portrait.jpg |  |
| H096 | 诸葛瑾 | 96 | tavern | H096/portrait.jpg | H096/portrait.jpg | 通用剪影 | H096/portrait.jpg | H096/portrait.jpg |  |
| H097 | 孙策 | 10021 | tavern | 10021/icon.jpg | 10021/detail.jpg | 通用剪影 | 10021/icon.jpg | 10021/detail.jpg |  |
| H098 | 凌统 | 80011 | tavern | H098/portrait.jpg | H098/portrait.jpg | 通用剪影 | H098/portrait.jpg | H098/portrait.jpg |  |
| H099 | 吕岱 | 99 | tavern | H099/portrait.jpg | H099/portrait.jpg | 通用剪影 | H099/portrait.jpg | H099/portrait.jpg |  |
| H100 | 孙翊 | 100 | tavern | H100/portrait.jpg | H100/portrait.jpg | 通用剪影 | H100/portrait.jpg | H100/portrait.jpg |  |
| H101 | 孙桓 | 101 | tavern | H101/portrait.jpg | H101/portrait.jpg | 通用剪影 | H101/portrait.jpg | H101/portrait.jpg |  |
| H102 | 朱异 | 102 | tavern | H102/portrait.jpg | H102/portrait.jpg | 通用剪影 | H102/portrait.jpg | H102/portrait.jpg |  |
| h10031 | 大乔 | 10031 | tavern | h10031/portrait.jpg | h10031/portrait.jpg | 10031/battle.png | h10031/portrait.jpg | h10031/portrait.jpg |  |
| H104 | 小乔 | 104 | tavern | H104/portrait.jpg | H104/detail.jpg | 通用剪影 | H104/portrait.jpg | H104/detail.jpg |  |
| H105 | 吴国太 | 105 | tavern | H105/portrait.jpg | H105/portrait.jpg | 通用剪影 | H105/portrait.jpg | H105/portrait.jpg |  |
| H106 | 步练师 | 10023 | tavern | H106/portrait.jpg | H106/detail.jpg | 通用剪影 | H106/portrait.jpg | H106/detail.jpg |  |
| H107 | 孙尚香 | 107 | tavern | H107/portrait.jpg | H107/detail.jpg | 通用剪影 | H107/portrait.jpg | H107/detail.jpg |  |
| H108 | 虞翻 | 108 | tavern | H108/portrait.jpg | H108/portrait.jpg | 通用剪影 | H108/portrait.jpg | H108/portrait.jpg |  |
| H109 | 高顺 | 80012 | tavern | H109/portrait.jpg | H109/portrait.jpg | 通用剪影 | H109/portrait.jpg | H109/portrait.jpg |  |
| H110 | 董卓 | 80013 | tavern | H110/portrait.jpg | H110/portrait.jpg | 通用剪影 | H110/portrait.jpg | H110/portrait.jpg |  |
| H111 | 纪灵 | 111 | tavern | H111/portrait.jpg | H111/portrait.jpg | 通用剪影 | H111/portrait.jpg | H111/portrait.jpg |  |
| H112 | 公孙瓒 | 112 | tavern | H112/portrait.jpg | H112/portrait.jpg | 通用剪影 | H112/portrait.jpg | H112/portrait.jpg |  |
| H113 | 马腾 | 113 | tavern | H113/portrait.jpg | H113/portrait.jpg | 通用剪影 | H113/portrait.jpg | H113/portrait.jpg |  |
| H114 | 韩遂 | 114 | tavern | H114/portrait.jpg | H114/portrait.jpg | 通用剪影 | H114/portrait.jpg | H114/portrait.jpg |  |
| H115 | 吕布 | 10024 | tavern | 10024/icon.jpg | 10024/detail.jpg | 10024/battle.png | 10024/icon.jpg | 10024/detail.jpg |  |
| H116 | 华雄 | 116 | tavern | H116/portrait.jpg | H116/portrait.jpg | 通用剪影 | H116/portrait.jpg | H116/portrait.jpg |  |
| H117 | 颜良 | 80014 | tavern | H117/portrait.jpg | H117/portrait.jpg | 通用剪影 | H117/portrait.jpg | H117/portrait.jpg |  |
| H118 | 文丑 | 80015 | tavern | H118/portrait.jpg | H118/portrait.jpg | 通用剪影 | H118/portrait.jpg | H118/portrait.jpg |  |
| H119 | 马超 | 10025 | tavern | 10025/icon.jpg | 10025/detail.jpg | 10025/battle.png | 10025/icon.jpg | 10025/detail.jpg |  |
| H120 | 管亥 | 120 | tavern | H120/portrait.jpg | H120/portrait.jpg | 通用剪影 | H120/portrait.jpg | H120/portrait.jpg |  |
| H121 | 张任 | 121 | tavern | H121/portrait.jpg | H121/portrait.jpg | 通用剪影 | H121/portrait.jpg | H121/portrait.jpg |  |
| H122 | 曹性 | 122 | tavern | H122/portrait.jpg | H122/portrait.jpg | 通用剪影 | H122/portrait.jpg | H122/portrait.jpg |  |
| H123 | 麴义 | 123 | tavern | H123/portrait.jpg | H123/portrait.jpg | 通用剪影 | H123/portrait.jpg | H123/portrait.jpg |  |
| H124 | 张燕 | 124 | tavern | H124/portrait.jpg | H124/portrait.jpg | 通用剪影 | H124/portrait.jpg | H124/portrait.jpg |  |
| H125 | 公孙越 | 125 | tavern | H125/portrait.jpg | H125/portrait.jpg | 通用剪影 | H125/portrait.jpg | H125/portrait.jpg |  |
| H126 | 马休 | 126 | tavern | H126/portrait.jpg | H126/portrait.jpg | 通用剪影 | H126/portrait.jpg | H126/portrait.jpg |  |
| H127 | 张角 | 10026 | tavern | 10026/icon.jpg | 10026/detail.jpg | 通用剪影 | 10026/icon.jpg | 10026/detail.jpg |  |
| H128 | 陈宫 | 128 | tavern | H128/portrait.jpg | H128/portrait.jpg | 通用剪影 | H128/portrait.jpg | H128/portrait.jpg |  |
| H129 | 李儒 | 129 | tavern | H129/portrait.jpg | H129/portrait.jpg | 通用剪影 | H129/portrait.jpg | H129/portrait.jpg |  |
| H130 | 田丰 | 130 | tavern | H130/portrait.jpg | H130/portrait.jpg | 通用剪影 | H130/portrait.jpg | H130/portrait.jpg |  |
| H131 | 沮授 | 131 | tavern | H131/portrait.jpg | H131/portrait.jpg | 通用剪影 | H131/portrait.jpg | H131/portrait.jpg |  |
| H132 | 审配 | 132 | tavern | H132/portrait.jpg | H132/portrait.jpg | 通用剪影 | H132/portrait.jpg | H132/portrait.jpg |  |
| H133 | 貂蝉 | 80016 | tavern | 80016/icon.jpg | 80016/detail.jpg | 80016/battle.png | 80016/icon.jpg | 80016/detail.jpg |  |
| H134 | 张绣 | 80017 | tavern | H134/portrait.jpg | H134/portrait.jpg | 通用剪影 | H134/portrait.jpg | H134/portrait.jpg |  |
| H135 | 孟获 | 135 | tavern | H135/portrait.jpg | H135/portrait.jpg | 通用剪影 | H135/portrait.jpg | H135/portrait.jpg |  |
| H136 | 祝融 | 80018 | tavern | H136/portrait.jpg | H136/portrait.jpg | 通用剪影 | H136/portrait.jpg | H136/portrait.jpg |  |
| H137 | 兀突骨 | 137 | tavern | H137/portrait.jpg | H137/portrait.jpg | 通用剪影 | H137/portrait.jpg | H137/portrait.jpg |  |
| H138 | 沙摩柯 | 138 | tavern | H138/portrait.jpg | H138/portrait.jpg | 通用剪影 | H138/portrait.jpg | H138/portrait.jpg |  |
| H139 | 华佗 | 10028 | tavern | 10028/icon.jpg | 10028/detail.jpg | 10028/battle.png | 10028/icon.jpg | 10028/detail.jpg |  |
| H140 | 吴普 | 10012 | 首发 | 10012/icon.jpg | 10012/detail.jpg | 10012/battle.png | 10012/icon.jpg | 10012/detail.jpg |  |
| H141 | 樊阿 | 141 | tavern | H141/portrait.jpg | H141/portrait.jpg | 通用剪影 | H141/portrait.jpg | H141/portrait.jpg |  |
| H142 | 张机 | 142 | tavern | H142/portrait.jpg | H142/portrait.jpg | 通用剪影 | H142/portrait.jpg | H142/portrait.jpg |  |
| H143 | 吉平 | 143 | tavern | H143/portrait.jpg | H143/portrait.jpg | 通用剪影 | H143/portrait.jpg | H143/portrait.jpg |  |
| H144 | 于吉 | 10029 | tavern | H144/portrait.jpg | H144/detail.jpg | 通用剪影 | H144/portrait.jpg | H144/detail.jpg |  |
| H145 | 司马师 | 90001 | tavern | H145/portrait.jpg | H145/portrait.jpg | 通用剪影 | H145/portrait.jpg | H145/portrait.jpg |  |
| H146 | 羊祜 | 90002 | tavern | H146/portrait.jpg | H146/portrait.jpg | 通用剪影 | H146/portrait.jpg | H146/portrait.jpg |  |
| H147 | 杜预 | 90003 | tavern | H147/portrait.jpg | H147/portrait.jpg | 通用剪影 | H147/portrait.jpg | H147/portrait.jpg |  |
| H148 | 王濬 | 148 | tavern | H148/portrait.jpg | H148/portrait.jpg | 通用剪影 | H148/portrait.jpg | H148/portrait.jpg |  |
| H149 | 胡奋 | 149 | tavern | H149/portrait.jpg | H149/portrait.jpg | 通用剪影 | H149/portrait.jpg | H149/portrait.jpg |  |
| H150 | 文虎 | 150 | tavern | H150/portrait.jpg | H150/portrait.jpg | 通用剪影 | H150/portrait.jpg | H150/portrait.jpg |  |
| H151 | 文鸯 | 10030 | tavern | H151/portrait.jpg | H151/detail.jpg | 通用剪影 | H151/portrait.jpg | H151/detail.jpg |  |
| H152 | 邓艾 | 10032 | tavern | H152/portrait.jpg | H152/detail.jpg | 通用剪影 | H152/portrait.jpg | H152/detail.jpg |  |
| H153 | 陈泰 | 90004 | tavern | H153/portrait.jpg | H153/portrait.jpg | 通用剪影 | H153/portrait.jpg | H153/portrait.jpg |  |
| H154 | 郭淮 | 154 | tavern | H154/portrait.jpg | H154/portrait.jpg | 通用剪影 | H154/portrait.jpg | H154/portrait.jpg |  |
| H155 | 胡烈 | 155 | tavern | H155/portrait.jpg | H155/portrait.jpg | 通用剪影 | H155/portrait.jpg | H155/portrait.jpg |  |
| H156 | 牵招 | 156 | tavern | H156/portrait.jpg | H156/portrait.jpg | 通用剪影 | H156/portrait.jpg | H156/portrait.jpg |  |
| H157 | 王基 | 157 | tavern | H157/portrait.jpg | H157/portrait.jpg | 通用剪影 | H157/portrait.jpg | H157/portrait.jpg |  |
| H158 | 州泰 | 158 | tavern | H158/portrait.jpg | H158/portrait.jpg | 通用剪影 | H158/portrait.jpg | H158/portrait.jpg |  |
| H159 | 石苞 | 159 | tavern | H159/portrait.jpg | H159/portrait.jpg | 通用剪影 | H159/portrait.jpg | H159/portrait.jpg |  |
| H160 | 胡遵 | 160 | tavern | H160/portrait.jpg | H160/portrait.jpg | 通用剪影 | H160/portrait.jpg | H160/portrait.jpg |  |
| H161 | 邓忠 | 161 | tavern | H161/portrait.jpg | H161/portrait.jpg | 通用剪影 | H161/portrait.jpg | H161/portrait.jpg |  |
| H162 | 夏侯霸 | 162 | tavern | H162/portrait.jpg | H162/portrait.jpg | 通用剪影 | H162/portrait.jpg | H162/portrait.jpg |  |
| h10007 | 司马懿 | 10007 | tavern | 10007/icon.jpg | 10007/detail.jpg | 10007/battle.png | 10007/icon.jpg | 10007/detail.jpg |  |
| H164 | 司马昭 | 164 | tavern | H164/portrait.jpg | H164/portrait.jpg | 通用剪影 | H164/portrait.jpg | H164/portrait.jpg |  |
| H165 | 钟会 | 10033 | tavern | H165/portrait.jpg | H165/detail.jpg | 通用剪影 | H165/portrait.jpg | H165/detail.jpg |  |
| H166 | 贾充 | 166 | tavern | H166/portrait.jpg | H166/portrait.jpg | 通用剪影 | H166/portrait.jpg | H166/portrait.jpg |  |
| H167 | 卫瓘 | 167 | tavern | H167/portrait.jpg | H167/portrait.jpg | 通用剪影 | H167/portrait.jpg | H167/portrait.jpg |  |
| H168 | 裴秀 | 168 | tavern | H168/portrait.jpg | H168/portrait.jpg | 通用剪影 | H168/portrait.jpg | H168/portrait.jpg |  |
| H169 | 王浑 | 169 | tavern | H169/portrait.jpg | H169/portrait.jpg | 通用剪影 | H169/portrait.jpg | H169/portrait.jpg |  |
| H170 | 周处 | 170 | tavern | H170/portrait.jpg | H170/portrait.jpg | 通用剪影 | H170/portrait.jpg | H170/portrait.jpg |  |
| H171 | 王戎 | 171 | tavern | H171/portrait.jpg | H171/portrait.jpg | 通用剪影 | H171/portrait.jpg | H171/portrait.jpg |  |
| H172 | 唐彬 | 172 | tavern | H172/portrait.jpg | H172/portrait.jpg | 通用剪影 | H172/portrait.jpg | H172/portrait.jpg |  |
| H173 | 马隆 | 173 | tavern | H173/portrait.jpg | H173/portrait.jpg | 通用剪影 | H173/portrait.jpg | H173/portrait.jpg |  |
| H174 | 孟观 | 174 | tavern | H174/portrait.jpg | H174/portrait.jpg | 通用剪影 | H174/portrait.jpg | H174/portrait.jpg |  |
| H175 | 张春华 | 175 | tavern | H175/portrait.jpg | H175/portrait.jpg | 通用剪影 | H175/portrait.jpg | H175/portrait.jpg |  |
| H176 | 王元姬 | 10034 | tavern | H176/portrait.jpg | H176/detail.jpg | 通用剪影 | H176/portrait.jpg | H176/detail.jpg |  |
| H177 | 羊徽瑜 | 177 | tavern | H177/portrait.jpg | H177/portrait.jpg | 通用剪影 | H177/portrait.jpg | H177/portrait.jpg |  |
| H178 | 辛宪英 | 178 | tavern | H178/portrait.jpg | H178/portrait.jpg | 通用剪影 | H178/portrait.jpg | H178/portrait.jpg |  |
| H179 | 阮籍 | 179 | tavern | H179/portrait.jpg | H179/portrait.jpg | 通用剪影 | H179/portrait.jpg | H179/portrait.jpg |  |
| H180 | 嵇康 | 180 | tavern | H180/portrait.jpg | H180/portrait.jpg | 通用剪影 | H180/portrait.jpg | H180/portrait.jpg |  |
