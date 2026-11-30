#!/usr/bin/env python
"""波 6 内容表生成：主线 11~15 章 + 第二批 30 卡 + 新怪。

只写 config-excel/*.xlsx 与 proposal/台账 JSON；
shared-config/*.json 必须由 ExportMain 从 Excel 导回（version.json 登记除外）。

号段（与 doc/contracts/wave5b-stage3-content-plan.md 的差异已在此更正）：
  chapter      11~15            nameTerm 12011~12015
  stage        1101~1503        nameTerm 13046~13060
  plot         15031~15042      （规划写 15023~15037，但 15023~15030 已被 ch7~ch10 占用）
  role HERO    10041~10070
  person       541~570           nameTerm/bioTerm 10041~10070 / 40045~40074
  skill ACTIVE 20401~20460      nameTerm 20107~20166 / descTerm 30107~30166
  skill 怪物    21034~21041
  monster      80019~80026      （规划写 80018~80025，但 80018 已存在）
  怪物名        11011~11018
  碎片名        18975~19004
  碎片 key      shard.card10041~10070
  章内掉落      5301~5704（5 章 × 4 行）
  扫荡掉落      9046~9060
"""
import json
from pathlib import Path

from openpyxl import load_workbook

ROOT = Path(__file__).resolve().parents[2]
CFG = ROOT / "shared-config"
XLSX = ROOT / "config-excel"

# ---------------------------------------------------------------- 章节与关卡

CHAPTERS = [
    (11, 11, 12011, "北伐中原"),
    (12, 12, 12012, "五丈原"),
    (13, 13, 12013, "淮南三叛"),
    (14, 14, 12014, "西平羌乱"),
    (15, 15, 12015, "天下归一"),
]

STAGE_NAMES = {
    11: ["北伐中原·出师", "北伐中原·街亭", "北伐中原·退军"],
    12: ["五丈原·对峙", "五丈原·屯田", "五丈原·秋风"],
    13: ["淮南三叛·举兵", "淮南三叛·寿春", "淮南三叛·城破"],
    14: ["西平羌乱·凉州", "西平羌乱·羌骑", "西平羌乱·平乱"],
    15: ["天下归一·剑阁", "天下归一·阴平", "天下归一·归晋"],
}

# 每章：等级三关 / 体力 / 墙位
CHAPTER_TUNING = {
    # 等级口径：维持 106 上限（用户拍板），全序列单调不降，
    # ch11 起点 98 高于 ch10 普通关 97；两处墙位（1203 / 1503）取 106 尖峰。
    11: {"levels": [98, 100, 102], "stamina": 23, "wall": False},
    12: {"levels": [102, 103, 106], "stamina": 23, "wall": True},
    13: {"levels": [103, 104, 105], "stamina": 24, "wall": False},
    14: {"levels": [104, 105, 106], "stamina": 24, "wall": False},
    15: {"levels": [105, 106, 106], "stamina": 24, "wall": True},
}

# 每关阵容（slot, roleId）——等级由 CHAPTER_TUNING 统一给
MONSTER_LINES = {
    1101: [(0, 80019), (2, 80019), (6, 80022)],
    1102: [(0, 80019), (2, 80020), (4, 80019), (6, 80022)],
    1103: [(0, 80019), (1, 80019), (2, 80020), (6, 80021), (8, 80022)],
    1201: [(0, 80020), (2, 80020), (6, 80021)],
    1202: [(0, 80020), (2, 80021), (4, 80020), (6, 80022)],
    1203: [(0, 80023), (1, 80020), (2, 80020), (6, 80023), (8, 80022)],
    1301: [(0, 80024), (2, 80024), (6, 80024)],
    1302: [(0, 80024), (2, 80026), (4, 80024), (6, 80021)],
    1303: [(0, 80024), (1, 80024), (2, 80026), (6, 80026), (8, 80021)],
    1401: [(0, 80025), (2, 80025), (6, 80025)],
    1402: [(0, 80025), (2, 80026), (4, 80025), (6, 80022)],
    1403: [(0, 80025), (1, 80025), (2, 80026), (6, 80026), (8, 80021)],
    1501: [(0, 80026), (2, 80026), (6, 80023)],
    1502: [(0, 80026), (2, 80023), (4, 80026), (6, 80022)],
    1503: [(0, 80026), (1, 80026), (2, 80023), (6, 80023), (8, 80022)],
}

# 剧情：stage -> (before, after)
PLOTS = {
    1101: (15031, 0),
    1103: (0, 15032),
    1201: (15033, 0),
    1203: (15034, 15035),
    1301: (15036, 0),
    1303: (0, 15037),
    1401: (15038, 0),
    1403: (0, 15039),
    1501: (15040, 0),
    1503: (15041, 15042),
}

PLOT_TEXT = {
    15031: "诸葛亮：先帝托孤之重，亮不敢懈怠。今粮草已备，当出祁山。\n"
           "赵云：末将愿为先锋，直取长安！\n"
           "马谡：丞相，街亭乃咽喉，某愿守之。\n"
           "诸葛亮：街亭干系全军，不可轻忽。\n"
           "主公：谨遵丞相调度，此战必胜。",
    15032: "诸葛亮：街亭虽失，全军已退，罪在亮一人。\n"
           "赵云：丞相不必自责，胜负乃兵家常事。\n"
           "主公：整顿兵马，来日再战。",
    15033: "司马懿：诸葛亮远来，粮运艰难，只须坚守。\n"
           "郭淮：都督高见，某愿守北原。\n"
           "诸葛亮：司马懿不出战，是等我粮尽。\n"
           "主公：传令各营，就地屯田。",
    15034: "诸葛亮：此战关系北伐成败，诸将务必用心。\n"
           "魏延：丞相，某愿领精兵直取长安！\n"
           "诸葛亮：不可。司马懿善守，冒进必失。\n"
           "主公：全军听令，稳扎稳打。",
    15035: "诸葛亮：天数如此，非人力可回。\n"
           "姜维：丞相保重，某当继承遗志。\n"
           "主公：丞相薨逝，三军缟素。\n"
           "司马懿：孔明已亡，蜀中无人矣。",
    15036: "诸葛诞：司马氏专权，某举兵讨之！\n"
           "诸葛恪：东吴愿出兵相助，共击魏军。\n"
           "主公：淮南有事，正是进取之机。",
    15037: "诸葛诞：城破在即，某宁死不降。\n"
           "丁奉：吴军已退，寿春难守。\n"
           "主公：淮南平定，魏势愈强。",
    15038: "轲比能：魏人内乱，正是我等南下之时！\n"
           "彻里吉：西羌各部已集结，听候调遣。\n"
           "主公：凉州告急，当先平羌乱。",
    15039: "马岱：羌骑已破，凉州安定。\n"
           "蒋琬：凉州既平，可通西域。\n"
           "主公：西境无事，可专意东向。",
    15040: "邓艾：阴平小道可直取成都，某愿领兵。\n"
           "钟会：某率大军牵制姜维。\n"
           "姜维：魏军三路并进，剑阁难守。\n"
           "主公：国势已危，唯有一战。",
    15041: "邓艾：兵临城下，早降可保百姓。\n"
           "姜维：某受丞相之托，岂能降敌！\n"
           "主公：既至此地，当决一死战。",
    15042: "主公：天下大势，合久必分，分久必合。\n"
           "姜维：丞相遗志，某已尽力。\n"
           "司马昭：三国归晋，天下一统。",
}

# ---------------------------------------------------------------- 第二批 30 卡

# (roleId, 名, 定位标签, 稀有度, camp, 职业, 史实标签)
# 稀有度只允许 4~6（role.rarity 校验）——规划里的「3 星 14 张」在配置层不成立，
# 已全部落到 4 星；最终分布 5 星 6 张 / 4 星 24 张。
# 定位标签（alignment）是受控枚举，只能是下面 ALIGN 里的值。
HEROES = [
    (10041, "王平", "安心为将", 5, "SHU", "GUARD", "正史"),
    (10042, "张翼", "蜀汉宿将", 4, "SHU", "GUARD", "正史"),
    (10043, "廖化", "蜀中老将", 4, "SHU", "WARRIOR", "正史"),
    (10044, "马岱", "西凉铁骑", 4, "SHU", "WARRIOR", "正史"),
    (10045, "关兴", "将门虎子", 4, "SHU", "WARRIOR", "演义"),
    (10046, "蒋琬", "社稷之器", 5, "SHU", "STRATEGIST", "正史"),
    (10047, "费祎", "宽济有度", 4, "SHU", "SUPPORT", "正史"),
    (10048, "谯周", "蜀中儒士", 4, "SHU", "STRATEGIST", "正史"),

    (10049, "郭淮", "雍凉屏障", 4, "WEI", "STRATEGIST", "正史"),
    (10050, "郝昭", "守城名将", 4, "WEI", "GUARD", "正史"),
    (10051, "王双", "万人之敌", 4, "WEI", "WARRIOR", "演义"),
    (10052, "邓艾", "偷渡阴平", 5, "WEI", "WARRIOR", "正史"),
    (10053, "钟会", "算无遗策", 4, "WEI", "STRATEGIST", "正史"),
    (10054, "陈群", "九品之制", 4, "WEI", "SUPPORT", "正史"),
    (10055, "曹叡", "明察之主", 5, "WEI", "STRATEGIST", "正史"),

    (10056, "诸葛恪", "蓝田生玉", 4, "WU", "STRATEGIST", "正史"),
    (10057, "丁奉", "雪中奋短兵", 4, "WU", "WARRIOR", "正史"),
    (10058, "朱然", "江陵死守", 4, "WU", "GUARD", "正史"),
    (10059, "步骘", "江东柱石", 4, "WU", "SUPPORT", "正史"),
    (10060, "诸葛瑾", "瑾瑜之德", 4, "WU", "SUPPORT", "正史"),
    (10061, "吴国太", "吴郡太夫人", 4, "WU", "SUPPORT", "演义"),
    (10062, "吕岱", "平定交州", 4, "WU", "SUPPORT", "正史"),

    (10063, "迷当大王", "西羌之首", 4, "DEMON", "GUARD", "演义"),
    (10064, "马腾", "西凉太守", 5, "DEMON", "GUARD", "正史"),
    (10065, "轲比能", "鲜卑雄主", 4, "DEMON", "WARRIOR", "正史"),
    (10066, "彻里吉", "羌骑统领", 4, "DEMON", "WARRIOR", "演义"),
    (10067, "越吉", "羌中谋主", 4, "DEMON", "STRATEGIST", "演义"),
    (10068, "张鲁", "汉中天师", 5, "DEMON", "STRATEGIST", "正史"),
    (10069, "韩遂", "西凉诸侯", 4, "DEMON", "WARRIOR", "正史"),
    (10070, "宋建", "河首平汉", 4, "DEMON", "SUPPORT", "正史"),
]

ALIGN = {
    "王平": "硬骨", "张翼": "硬骨", "廖化": "硬骨", "马岱": "万人敌", "关兴": "万人敌",
    "蒋琬": "卧龙", "费祎": "卧龙", "谯周": "卧龙", "郭淮": "隐忍", "郝昭": "硬骨",
    "王双": "万人敌", "邓艾": "常胜将军", "钟会": "隐忍", "陈群": "卧龙", "曹叡": "雄",
    "诸葛恪": "卧龙", "丁奉": "硬骨", "朱然": "硬骨", "步骘": "卧龙", "诸葛瑾": "卧龙",
    "吴国太": "闭月", "吕岱": "硬骨", "迷当大王": "雄", "马腾": "飞将", "轲比能": "飞将",
    "彻里吉": "万人敌", "越吉": "卧龙", "张鲁": "雄", "韩遂": "飞将", "宋建": "雄",
}

BIO_TEXT = {
    10041: "《三国志·王平传》：平生长戎旅，手不能书，所识不过十字，而口授作书，皆有意理。",
    10042: "《三国志·张翼传》：翼与姜维争，以为国小民劳，不宜黩武。",
    10043: "《三国志·廖化传》：以果烈称。时人语曰：前有王、句，后有张、廖。",
    10044: "《三国志·马超传》：岱位至平北将军，进爵陈仓侯。",
    10045: "《三国演义》：兴字安国，关羽次子，少有令问，丞相诸葛亮深器异之。",
    10046: "《三国志·蒋琬传》：蒋琬方整有威重，社稷之器，非百里之才也。",
    10047: "《三国志·费祎传》：祎识悟过人，每省读书记，举目暂视，已究其意旨。",
    10048: "《三国志·谯周传》：周虽不与政事，以儒行见礼，时访大议。",
    10049: "《三国志·郭淮传》：淮策亮必争北原，宜先据之。",
    10050: "《三国志·郝昭传》：昭守陈仓，诸葛亮围之，二十余日不能拔。",
    10051: "《三国演义》：双字子全，身长九尺，使六十八斤大刀，开两石铁胎弓。",
    10052: "《三国志·邓艾传》：艾自阴平道行无人之地七百余里，凿山通道。",
    10053: "《三国志·钟会传》：会精练策数，寿春之破，会谋居多。",
    10054: "《三国志·陈群传》：群为魏制定九品官人之法。",
    10055: "《三国志·明帝纪》：帝容止可观，望之俨然，沉毅断识，任心而行。",
    10056: "《三国志·诸葛恪传》：恪少有才名，孙权奇之，谓瑾曰：蓝田生玉，真不虚也。",
    10057: "《三国志·丁奉传》：奉跨马持矛，突入其陈，斩首数百。",
    10058: "《三国志·朱然传》：然长不盈七尺，而内行修洁，其所文采，惟施军器。",
    10059: "《三国志·步骘传》：骘以德度规检见器于孙权，官至丞相。",
    10060: "《三国志·诸葛瑾传》：瑾为人有容貌思度，于时服其弘雅。",
    10061: "《三国演义》：国太吴氏，孙坚次妻，生一女，即孙夫人。",
    10062: "《三国志·吕岱传》：岱既定交州，复进讨九真，斩获以万数。",
    10063: "《三国演义》：迷当大王，西羌国王，统羌兵十五万助蜀。",
    10064: "《三国志·马腾传》：腾字寿成，马超之父，汉末凉州诸侯。",
    10065: "《三国志·轲比能传》：比能复制御群狄，尽收匈奴故地。",
    10066: "《三国演义》：彻里吉，西羌丞相，引羌兵犯境。",
    10067: "《三国演义》：越吉为西羌元帅，使铁车兵，勇不可当。",
    10068: "《三国志·张鲁传》：鲁据汉中三十年，以五斗米道教民。",
    10069: "《三国志·韩遂传》：遂与马腾结为异姓兄弟，共据凉州。",
    10070: "《三国志·武帝纪》：宋建自称河首平汉王，聚众枹罕，三十余年。",
}

# 职业 → 基础属性模板（按稀有度）
BASE_BY_PROF = {
    "GUARD": {5: (21000, 2300, 1750, 1300, 88), 4: (18500, 2100, 1550, 1150, 88), 3: (16000, 1850, 1350, 1000, 86)},
    "WARRIOR": {5: (16500, 3050, 1080, 800, 98), 4: (14500, 2850, 980, 730, 106), 3: (12500, 2500, 850, 650, 104)},
    "STRATEGIST": {5: (13500, 3150, 800, 1100, 112), 4: (12000, 2750, 710, 960, 108), 3: (10500, 2400, 620, 850, 106)},
    "SUPPORT": {5: (13500, 2400, 820, 1080, 114), 4: (12000, 2250, 750, 1000, 112), 3: (10500, 2000, 660, 880, 110)},
}

CAMP_COLOR = {"SHU": "#C62828", "WEI": "#1565C0", "WU": "#2E7D32", "DEMON": "#EF6C00"}

# 被动池（按职业）
PASSIVE_BY_PROF = {
    "GUARD": [20102, 20103],
    "WARRIOR": [20112, 20113],
    "STRATEGIST": [20132, 20133],
    "SUPPORT": [20182, 20183],
}

# 技能名池（每职业按顺序取）
SKILL_NAMES = {
    "GUARD": ["铁壁", "拒马", "坚阵", "护主", "死守", "磐石", "镇军", "御侮", "壁垒", "守御", "不动", "山河"],
    "WARRIOR": ["破阵", "横扫", "突袭", "斩将", "烈刃", "奔雷", "裂甲", "狂澜", "断岳",
                "疾风", "贯日", "碎星", "血战", "踏营", "裂空", "追命", "焚阵", "龙骧"],
    "STRATEGIST": ["火计", "风变", "雷法", "水淹", "奇谋", "八阵", "连环", "天雷",
                   "业火", "乱心", "禁术", "夺魂", "焚天", "落雷", "毒雾", "迷阵"],
    "SUPPORT": ["回春", "济世", "鼓舞", "安民", "清心", "续命", "祈福", "援护",
                "妙手", "固本", "养元", "护心", "仁心", "苏生"],
}

SKILL_DESC = {
    "GUARD": [
        "对敌方全体造成伤害，并为自身附加护盾。",
        "为友方全体提升防御，持续 3 回合。",
    ],
    "WARRIOR": [
        "对敌方前排造成高额物理伤害，并提升自身攻击。",
        "对敌方全体造成物理伤害，并降低其攻击。",
    ],
    "STRATEGIST": [
        "对敌方全体造成法术伤害，并提升自身攻击。",
        "对敌方全体造成法术伤害，并削弱其防御。",
    ],
    "SUPPORT": [
        "治疗我方生命最低者并驱散其减益。",
        "为友方全体提升攻击，持续 3 回合。",
    ],
}


def skill_effects(prof, slot):
    """按职业与槽位返回 effects（复用现有 buff 语义）。"""
    if prof == "GUARD" and slot == 0:
        return [{"type": "DAMAGE", "attr": "ATTACK", "coef": 12000, "crit": True, "variance": 500},
                {"type": "ADD_BUFF", "buffId": 501, "target": "SELF", "rounds": 2}]
    if prof == "GUARD":
        return [{"type": "ADD_BUFF", "buffId": 510, "target": "ALLY_ALL", "rounds": 3}]
    if prof == "WARRIOR" and slot == 0:
        return [{"type": "DAMAGE", "attr": "ATTACK", "coef": 18000, "crit": True, "variance": 500},
                {"type": "ADD_BUFF", "buffId": 540, "target": "SELF", "rounds": 2}]
    if prof == "WARRIOR":
        return [{"type": "DAMAGE", "attr": "ATTACK", "coef": 12000, "crit": True, "variance": 500},
                {"type": "ADD_BUFF", "buffId": 545, "target": "ENEMY_ALL", "rounds": 2}]
    if prof == "STRATEGIST" and slot == 0:
        return [{"type": "DAMAGE", "attr": "ATTACK", "coef": 15000, "crit": True, "variance": 500},
                {"type": "ADD_BUFF", "buffId": 503, "target": "SELF", "rounds": 2}]
    if prof == "STRATEGIST":
        return [{"type": "DAMAGE", "attr": "ATTACK", "coef": 11000, "crit": True, "variance": 500},
                {"type": "ADD_BUFF", "buffId": 508, "target": "ENEMY_ALL", "rounds": 2}]
    if prof == "SUPPORT" and slot == 0:
        return [{"type": "HEAL", "attr": "MAX_HP", "coef": 909, "target": "ALLY_LOWEST_HP"},
                {"type": "DISPEL", "target": "ALLY_LOWEST_HP"}]
    return [{"type": "ADD_BUFF", "buffId": 503, "target": "ALLY_ALL", "rounds": 3}]


def skill_target(prof, slot):
    if prof == "GUARD":
        return "ENEMY_ALL" if slot == 0 else "ALLY_ALL"
    if prof == "WARRIOR":
        return "ENEMY_FRONT_RANK" if slot == 0 else "ENEMY_ALL"
    if prof == "STRATEGIST":
        return "ENEMY_ALL"
    return "ALLY_LOWEST_HP" if slot == 0 else "ALLY_ALL"


# ---------------------------------------------------------------- 新怪

MONSTERS = [
    # id, 名, 职业, hp, atk, pdef, mdef, spd, 技能
    (80019, "北伐先锋", "WARRIOR", 26000, 4200, 1500, 1000, 105, [21034]),
    (80020, "北伐盾卫", "GUARD", 48000, 3000, 38000, 1300, 82, [21035]),
    (80021, "北伐谋士", "STRATEGIST", 21000, 5200, 950, 1600, 112, [21036]),
    (80022, "北伐医官", "SUPPORT", 24000, 2600, 1100, 1200, 100, [21037]),
    (80023, "五丈原术士", "STRATEGIST", 20000, 5800, 900, 1500, 115, [21038]),
    (80024, "淮南叛军", "WARRIOR", 28000, 4400, 1600, 1000, 108, [21039]),
    (80025, "西羌骑兵", "WARRIOR", 22000, 4600, 1200, 900, 125, [21040]),
    (80026, "归一禁卫", "GUARD", 50000, 3400, 42000, 1400, 80, [21041]),
]

MONSTER_SKILLS = [
    # id, 名, 描述, damageType, targetType, effects
    (21034, "先锋突击", "对敌方前排造成物理伤害。", "PHYSICAL", "ENEMY_FRONT_RANK",
     [{"type": "DAMAGE", "attr": "ATTACK", "coef": 16000, "crit": True, "variance": 500}]),
    (21035, "盾墙", "为自身提升防御，持续 3 回合。", "PHYSICAL", "SELF",
     [{"type": "ADD_BUFF", "buffId": 510, "target": "SELF", "rounds": 3}]),
    (21036, "乱心之计", "对敌方全体造成法术伤害并降低其攻击。", "MAGIC", "ENEMY_ALL",
     [{"type": "DAMAGE", "attr": "ATTACK", "coef": 13000, "crit": True, "variance": 500},
      {"type": "ADD_BUFF", "buffId": 502, "target": "ENEMY_ALL", "rounds": 2}]),
    (21037, "战地救护", "治疗我方生命最低者。", "MAGIC", "ALLY_LOWEST_HP",
     [{"type": "HEAL", "attr": "MAX_HP", "coef": 800, "target": "ALLY_LOWEST_HP"}]),
    (21038, "落雷", "对敌方全体造成大量法术伤害。", "MAGIC", "ENEMY_ALL",
     [{"type": "DAMAGE", "attr": "ATTACK", "coef": 15000, "crit": True, "variance": 500}]),
    (21039, "叛军冲阵", "对敌方前排造成高额物理伤害。", "PHYSICAL", "ENEMY_FRONT_RANK",
     [{"type": "DAMAGE", "attr": "ATTACK", "coef": 17000, "crit": True, "variance": 500}]),
    (21040, "羌骑突袭", "奇袭敌方后排并提升自身速度。", "PHYSICAL", "ENEMY_BACK_RANK",
     [{"type": "DAMAGE", "attr": "ATTACK", "coef": 15000, "crit": True, "variance": 500},
      {"type": "ADD_BUFF", "buffId": 509, "target": "SELF", "rounds": 2}]),
    (21041, "禁卫铁壁", "为自身附加坚固护盾，持续 3 回合。", "PHYSICAL", "SELF",
     [{"type": "ADD_BUFF", "buffId": 501, "target": "SELF", "rounds": 3}]),
]


# ---------------------------------------------------------------- 字典表

DROPS = {}
for ch in range(11, 16):
    base = ch * 100  # 11 -> 1100? 不，用 5x01 规则：ch11 -> 5301
    pass

# 章内掉落：ch11 -> 5301~5304，ch12 -> 5401~5404，…，ch15 -> 5701~5704
DROP_BY_CHAPTER = {11: 5300, 12: 5400, 13: 5500, 14: 5600, 15: 5700}

# 掉落数值：以 ch10（5201~5204）为基线，每章 +5%
DROP_BASE = {  # (firstNormal, normal, lastFirst, lastNormal) 的 coin/silver
    1: (150, 16000, 76, 7600, 155, 16500, 79, 7900),
}


def build_drops():
    rows = []
    for ch, base in DROP_BY_CHAPTER.items():
        idx = ch - 10  # 11 -> 1
        factor = 1.0 + 0.05 * idx
        f1 = (round(150 * factor), round(16000 * factor))
        n1 = (round(76 * factor), round(7600 * factor))
        f2 = (round(155 * factor), round(16500 * factor))
        n2 = (round(79 * factor), round(7900 * factor))
        for i, (coin, silver) in enumerate([f1, n1, f2, n2]):
            rows.append({"id": base + 1 + i,
                         "items": [{"key": "coin", "count": coin},
                                   {"key": "silver", "count": silver}]})
    return rows


def build_idle_drops():
    rows = []
    for ch in range(11, 16):
        for order in (1, 2, 3):
            idx = (ch - 11) * 3 + order  # 1..15
            drop_id = 9045 + idx
            factor = 1.0 + 0.04 * idx
            rows.append({"id": drop_id,
                         "items": [{"key": "coin", "count": round(25 * factor)},
                                   {"key": "silver", "count": round(2500 * factor)}]})
    return rows


def build_stages():
    rows = []
    all_drops = {d["id"]: d for d in build_drops()}
    for ch, _, _, _ in CHAPTERS:
        tune = CHAPTER_TUNING[ch]
        base = DROP_BY_CHAPTER[ch]
        for order in (1, 2, 3):
            stage_id = ch * 100 + order
            level = tune["levels"][order - 1]
            monsters = [{"slot": s, "roleId": rid, "level": level}
                        for s, rid in MONSTER_LINES[stage_id]]
            before, after = PLOTS.get(stage_id, (0, 0))
            first_drop = base + (1 if order < 3 else 3)
            normal_drop = base + (2 if order < 3 else 4)
            rows.append({
                "id": stage_id,
                "chapterId": ch,
                "order": order,
                "nameTerm": 13046 + (ch - 11) * 3 + (order - 1),
                "plotBefore": before,
                "plotAfter": after,
                "stamina": tune["stamina"],
                "maxRounds": 30,
                "firstDropId": first_drop,
                "dropId": normal_drop,
                "idleDropId": 9045 + (ch - 11) * 3 + order,
                "monsters": json.dumps(monsters, ensure_ascii=False, separators=(",", ":")),
                "wall": bool(tune["wall"] and order == 3),
            })
    return rows


# ---------------------------------------------------------------- Excel 写入

def header_map(ws):
    return {cell.value: cell.column for cell in ws[1] if cell.value}


def append_dicts(path, rows, converters=None):
    """按表头把 dict 追加到 xlsx；缺列报错，避免静默丢字段。"""
    wb = load_workbook(path)
    ws = wb.active
    cols = header_map(ws)
    for r in rows:
        missing = [k for k in r if k not in cols]
        if missing:
            raise SystemExit(f"{path.name} 缺列: {missing}")
        row_idx = ws.max_row + 1
        for key, val in r.items():
            if converters and key in converters:
                val = converters[key](val)
            ws.cell(row_idx, cols[key]).value = val
    wb.save(path)
    print(f"[wave6] {path.name} +{len(rows)} 行")


# ---------------------------------------------------------------- 主流程

def term_rows():
    rows = []
    # 章名
    for _, _, name_term, zh in CHAPTERS:
        rows.append({"id": name_term, "zh": zh, "exZh": "", "type": "CHAPTER_NAME"})
    # 关名
    for ch in range(11, 16):
        for order in (1, 2, 3):
            term_id = 13046 + (ch - 11) * 3 + (order - 1)
            rows.append({"id": term_id, "zh": STAGE_NAMES[ch][order - 1],
                         "exZh": "", "type": "STAGE_NAME"})
    # 剧情
    for term_id, text in PLOT_TEXT.items():
        rows.append({"id": term_id, "zh": text, "exZh": "", "type": "PLOT"})
    # 卡名 / 传记
    for i, (role_id, name, title, *_rest) in enumerate(HEROES):
        rows.append({"id": role_id, "zh": name, "exZh": "", "type": "NAME"})
        rows.append({"id": 40045 + i, "zh": BIO_TEXT[role_id], "exZh": "", "type": "BIO"})
    # 碎片名
    for i, (role_id, name, *_rest) in enumerate(HEROES):
        rows.append({"id": 18975 + i, "zh": f"{name}碎片", "exZh": "", "type": "NAME"})
    # 技能名 / 描述
    name_cursor = 20107
    desc_cursor = 30107
    per_prof = {p: 0 for p in SKILL_NAMES}
    for role_id, name, title, rarity, camp, prof, tag in HEROES:
        for slot in (0, 1):
            idx = per_prof[prof]
            sname = SKILL_NAMES[prof][idx]
            rows.append({"id": name_cursor, "zh": sname, "exZh": "", "type": "SKILL_NAME"})
            rows.append({"id": desc_cursor, "zh": SKILL_DESC[prof][slot],
                         "exZh": "", "type": "SKILL_DESC"})
            name_cursor += 1
            desc_cursor += 1
        per_prof[prof] += 1
    # 怪名
    for i, (mid, mname, *_rest) in enumerate(MONSTERS):
        rows.append({"id": 11011 + i, "zh": mname, "exZh": "", "type": "NAME"})
    # 怪技能名 / 描述（skill 校验要求 nameTerm / descTerm 为正数）
    for j, (mid, sname, sdesc, *_rest) in enumerate(MONSTER_SKILLS):
        rows.append({"id": 20167 + j, "zh": sname, "exZh": "", "type": "SKILL_NAME"})
        rows.append({"id": 30167 + j, "zh": sdesc, "exZh": "", "type": "SKILL_DESC"})
    return rows


def hero_rows():
    rows = []
    for i, (role_id, name, title, rarity, camp, prof, tag) in enumerate(HEROES):
        hp, atk, pdef, mdef, spd = BASE_BY_PROF[prof][rarity]
        active1 = 20401 + i * 2
        rows.append({
            "id": role_id,
            "roleType": "HERO",
            "rarity": rarity,
            "camp": camp,
            "profession": prof,
            "historyTag": tag,
            "base": json.dumps({"hp": hp, "atk": atk, "pdef": pdef, "mdef": mdef, "spd": spd},
                               ensure_ascii=False, separators=(",", ":")),
            "skills": json.dumps([active1, active1 + 1] + PASSIVE_BY_PROF[prof],
                                 separators=(",", ":")),
            "rarityColor": CAMP_COLOR[camp],
            "art": json.dumps({"icon": f"role_{role_id}", "battle": f"role_{role_id}_b",
                               "placeholder": True}, separators=(",", ":")),
            "personId": 541 + i,
            "version": "BASE",
        })
    return rows


def monster_rows():
    rows = []
    for i, (mid, mname, prof, hp, atk, pdef, mdef, spd, skills) in enumerate(MONSTERS):
        rows.append({
            "id": mid,
            "roleType": "MONSTER",
            "rarity": 0,
            "camp": "DEMON",
            "profession": prof,
            "historyTag": "虚构",
            "base": json.dumps({"hp": hp, "atk": atk, "pdef": pdef, "mdef": mdef, "spd": spd},
                               ensure_ascii=False, separators=(",", ":")),
            "skills": json.dumps(skills + [0, 0, 0], separators=(",", ":")),
            "rarityColor": "#9E9E9E",
            "art": json.dumps({"icon": f"mob_{mid}", "battle": f"mob_{mid}_b",
                               "placeholder": True}, separators=(",", ":")),
            "personId": 0,
            "version": "BASE",
            "nameTerm": 11011 + i,
            "bioTerm": 0,
        })
    return rows


def skill_rows():
    rows = []
    name_cursor = 20107
    desc_cursor = 30107
    per_prof = {p: 0 for p in SKILL_NAMES}
    for i, (role_id, name, title, rarity, camp, prof, tag) in enumerate(HEROES):
        for slot in (0, 1):
            rows.append({
                "id": 20401 + i * 2 + slot,
                "nameTerm": name_cursor,
                "slotType": "ACTIVE",
                "trigger": json.dumps({"on": "TURN_READY"}, separators=(",", ":")),
                "cooldown": 3 if slot == 0 else 4,
                "priority": 100 if slot == 0 else 95,
                "damageType": "MAGIC" if prof in ("STRATEGIST", "SUPPORT") else "PHYSICAL",
                "targetType": skill_target(prof, slot),
                "descTerm": desc_cursor,
                "effects": json.dumps(skill_effects(prof, slot), separators=(",", ":")),
                "energyCost": 0,
            })
            name_cursor += 1
            desc_cursor += 1
        per_prof[prof] += 1
    for j, (mid, sname, sdesc, dtype, ttype, effects) in enumerate(MONSTER_SKILLS):
        rows.append({
            "id": mid,
            "nameTerm": 20167 + j,
            "slotType": "ACTIVE",
            "trigger": json.dumps({"on": "TURN_READY"}, separators=(",", ":")),
            "cooldown": 4,
            "priority": 95,
            "damageType": dtype,
            "targetType": ttype,
            "descTerm": 30167 + j,
            "effects": json.dumps(effects, separators=(",", ":")),
            "energyCost": 0,
        })
    return rows


def person_rows():
    rows = []
    for i, (role_id, name, title, rarity, camp, prof, tag) in enumerate(HEROES):
        rows.append({
            "id": 541 + i,
            "nameTerm": role_id,
            "alignment": ALIGN[name],
            "bioTerm": 40045 + i,
            "art": json.dumps({"portrait": f"person_{541 + i}", "placeholder": True},
                              separators=(",", ":")),
        })
    return rows


def card_growth_rows():
    rows = []
    star = [{"shards": 10, "silver": 1000}, {"shards": 20, "silver": 3000},
            {"shards": 40, "silver": 8000}, {"shards": 80, "silver": 20000},
            {"shards": 150, "silver": 50000}, {"shards": 250, "silver": 100000}]
    brk = [{"itemKey": "item.breakthrough.stone", "count": 10, "silver": 5000},
           {"itemKey": "item.breakthrough.stone", "count": 20, "silver": 12000},
           {"itemKey": "item.breakthrough.stone", "count": 35, "silver": 25000},
           {"itemKey": "item.breakthrough.stone", "count": 55, "silver": 45000},
           {"itemKey": "item.breakthrough.stone", "count": 80, "silver": 70000}]
    for i, (role_id, name, *_rest) in enumerate(HEROES):
        rows.append({
            "roleId": role_id,
            "shardKey": f"shard.card{role_id}",
            "shardNameTerm": 18975 + i,
            "composeCost": json.dumps({"shards": 50, "silver": 0}, separators=(",", ":")),
            "starCost": json.dumps(star, separators=(",", ":")),
            "breakthroughCost": json.dumps(brk, separators=(",", ":")),
            "decompose": json.dumps({"shards": 5, "shardsPerStar": 2, "silver": 200},
                                    separators=(",", ":")),
        })
    return rows


def main():
    append_dicts(XLSX / "chapter.xlsx",
                 [{"id": cid, "order": order, "nameTerm": term}
                  for cid, order, term, _ in CHAPTERS])
    append_dicts(XLSX / "stage.xlsx", build_stages())
    append_dicts(XLSX / "term.xlsx", term_rows(),
                 converters={"id": int, "zh": str, "exZh": str, "type": str})
    append_dicts(XLSX / "person.xlsx", person_rows())
    append_dicts(XLSX / "role.xlsx", hero_rows() + monster_rows())
    append_dicts(XLSX / "skill.xlsx", skill_rows())
    append_dicts(XLSX / "drop.xlsx",
                 [{"id": d["id"], "items": json.dumps(d["items"], separators=(",", ":"))}
                  for d in build_drops() + build_idle_drops()],
                 converters={"id": int, "items": str})
    append_dicts(XLSX / "card-growth.xlsx", card_growth_rows())


if __name__ == "__main__":
    main()
