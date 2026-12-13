#!/usr/bin/env node
// 武将立绘生成：本地 MiniMax-H3-Image 服务 + 参考图 edit。
//
// 两种参考图模式：
//   --ref-mode style  （默认）参考图是主城原画，只钉画风，人物从零画；
//   --ref-mode figure 参考图是该武将现有立绘，钉住长相与姿态，只改穿戴。
//
// 2026-12-13 改写提示词组织方式（用户反馈「两只手的武器不对、关羽形象不对、
// 赵云不够英俊帅气」）：原来是把「职业 + 名将专属」两串属性短语并列堆叠，
// 模型分不清哪句管哪个部位——关羽因此左手举枪右手又握刀（两件武器），
// 典韦左手刀右手剑，夏侯惇也两件。现在改成：
//   1) 一套穿戴拆成 头 / 上装 / 下装 / 手持 / 气质 五个字段，逐项成句；
//   2) 手持由模板统一加排他句（「只有这一件武器，另一只手空着」）；
//   3) 名将专属是整段替换职业基线，不叠加；
//   4) 名将额外给相貌与气质（关羽丹凤眼重枣脸长髯、赵云俊朗少年）；
//   5) 性别写成硬约束——女性角色必须「无胡须、柔和下颌」，
//      之前女性头像被画成男的、甄姬长出胡子，就是因为提示词里根本没提性别。
//
// 产物落暂存区（仓库外），装包走 install-hero-figure.py，不直接改 bundle。
//
// 用法：
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --limit 6
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --all --force --ref-mode figure
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --only h10001,H033
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');
const { execFileSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG = path.join(ROOT, 'shared-config', 'sgcity');
const STAGE = path.resolve(process.env.SGCITY_FIGURE_STAGE || 'E:/youxiworkspace/_tmp/sg-hero-figure/stage');
/** 画风参考：仓库里的主城原画（与游戏内首页同一张）。 */
const STYLE_REF = path.join(ROOT, 'app', 'assets', 'bundles', 'ui', 'atlas', 'bg-city-round4.jpg');
const API = process.env.SGCITY_IMAGE_API || 'http://127.0.0.1:8633';

const args = process.argv.slice(2);
const ALL = args.includes('--all');
const DRY = args.includes('--dry');
const LIMIT = ALL ? Infinity : Number(argValue('--limit') || 6);
const ONLY = (argValue('--only') || '').split(',').filter(Boolean);
const STEPS = Number(argValue('--steps') || 6);
const W = Number(argValue('--width') || 384);
const H = Number(argValue('--height') || 576);
// style  = 参考图是主城原画，只钉画风，人物从零画；
// figure = 参考图是该武将现有立绘，钉住长相与姿态，只改穿戴；
// hybrid = 有专属设定（STARR_LOOK）的名将重新生成（他们的旧脸本身就是糊的，
//           锁脸只会把糊脸继承下来），其余武将仍然锁脸换装。
const REF_MODE = argValue('--ref-mode') || 'style';
// --force：忽略暂存区里已有的图，重出（口径改了要重出同一个人时用）。
const FORCE = args.includes('--force');
/** figure 模式下逐人取自己的旧立绘当参考图。 */
const FIG_REF_DIR = path.resolve(process.env.SGCITY_FIGURE_REF || 'E:/youxiworkspace/_tmp/sg-hero-figure/stage/figure');
/**
 * 半身像参考图目录（gen-hero-portrait.cjs 的产物）。
 *
 * <p>为什么这是本轮的主路径：全身立绘里脸太小，模型画不出眉眼；
 * 先用 1024² 画布把脸画清楚，再拿它当参考图出全身立绘，脸才保得住。
 */
const PORTRAIT_REF_DIR = path.resolve(process.env.SGCITY_FIGURE_PORTRAIT || 'E:/youxiworkspace/_tmp/sg-hero-figure/stage/portrait');

/** 参考图：同目录下找 heroId 的 jpg / png / webp，找到哪个用哪个。 */
function findRef(dir, heroId) {
    for (const ext of ['.jpg', '.png', '.webp']) {
        const p = path.join(dir, heroId + ext);
        if (fs.existsSync(p) && fs.statSync(p).size > 5000) return p;
    }
    return null;
}

function argValue(name) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
}

/** 13 名女性武将（名字逐个核过：全琮是孙权之子，男性，不在此列）。 */
const FEMALE = new Set(['H033', 'H067', 'H068', 'H069', 'h10031', 'H104', 'H105', 'H106', 'H107', 'H133', 'H175', 'H176', 'H178']);

/**
 * 一套穿戴/形象的分解描述。
 *
 * head/body/lower：上中下三段分开写，模型不容易串味；
 * hands：'right' 单手一件、'both' 双手合持同一件（关羽的青龙偃月刀、典韦的双戟）；
 * weapon：兵器本身，不写「谁拿着」，由模板统一生成持有句与排他句；
 * bearing：气质；
 * face：相貌（只在要改长相时给，普通武将留空＝锁住参考图的脸）。
 */

const CLASS_LOOK = {
    guard: {
        head: 'a heavy iron helmet with a wide neck guard falling over the shoulders, riveted rims and a chin strap',
        body: 'heavy dark lamellar armour over a padded silk tunic, broad shoulder plates and a thick belt',
        lower: 'a dark cloth skirt over armoured greaves and heavy boots',
        hands: 'right',
        weapon: 'a heavy straight sabre with a wide ring pommel',
        bearing: 'a grim and reliable guardian, square and solid, a veteran protector',
    },
    warrior: {
        head: 'a riveted bronze helmet with a beast-shaped brow guard and a short red horsehair plume',
        body: 'bronze scale armour over a short tunic with a red sash at the waist',
        lower: 'a short skirt of armour plates over cloth trousers and bound boots',
        hands: 'right',
        weapon: 'a long qiang spear with a leaf-shaped blade',
        bearing: 'a muscular frontline fighter, fierce and resolute',
    },
    archer: {
        head: 'a soft leather helmet with a studded brow band and a short horsehair tail',
        body: 'light leather armour with a single lamellar shoulder guard and a bandolier of small arrows',
        lower: 'leather skirt panels over wrapped trousers and soft boots',
        hands: 'right',
        weapon: 'a recurve bow, with a quiver of arrows on the back',
        bearing: 'a lean and alert sharpshooter, calm and watchful',
    },
    strategist: {
        head: 'a plain grey silk scholar scarf wrapped around the head, two long tails hanging behind',
        body: 'a flowing wide-sleeved robe over light cloth armour',
        lower: 'a long robe hem reaching the ankles over cloth shoes',
        hands: 'right',
        weapon: 'a feather fan',
        bearing: 'a calm and slender strategist, composed and intelligent',
    },
    ranger: {
        head: 'a light iron helmet with a red horsehair plume and a cheek guard',
        body: 'light scale armour with a fur-trimmed cloak flaring behind the shoulders',
        lower: 'reinforced riding trousers and tall boots',
        hands: 'right',
        weapon: 'a single-edged dao sabre',
        bearing: 'a wiry swift cavalryman, restless and ready to charge',
    },
    healer: {
        head: 'a taoist crown with a small lotus motif worn over a coiled topknot',
        body: 'a taoist robe of unbleached cloth with wide sleeves and a hooded shawl',
        lower: 'a long robe hem over cloth shoes',
        hands: 'right',
        weapon: 'a paper talisman, with a small medicine gourd at the waist',
        bearing: 'a calm and otherworldly taoist adept',
    },
};

const IDENTITY = {
    h10011: 'ruler', h10005: 'ruler', h10007: 'ruler',
    H056: 'civil', H057: 'civil', H059: 'civil', H060: 'civil', H093: 'civil',
    H095: 'civil', H096: 'civil', H128: 'civil', H130: 'civil', H131: 'civil',
    H132: 'civil', H164: 'civil', H165: 'civil', H166: 'civil', H167: 'civil',
    H168: 'civil', H033: 'civil', H034: 'civil', H035: 'civil', H036: 'civil',
    H070: 'civil', H071: 'civil', H072: 'civil', H108: 'civil', H140: 'civil',
    H175: 'civil', H176: 'civil', H177: 'civil', H178: 'civil', H179: 'civil',
    H180: 'civil',
    h10004: 'scholar', H020: 'scholar', H021: 'scholar', H022: 'scholar',
    H023: 'scholar', H024: 'scholar', H058: 'scholar', H091: 'scholar',
    H092: 'scholar', H094: 'scholar', H032: 'scholar',
    H127: 'taoist', H129: 'taoist', H144: 'taoist',
    H139: 'physician', H141: 'physician', H142: 'physician', H143: 'physician',
    H067: 'noble', H068: 'noble', H069: 'noble', h10031: 'noble',
    H104: 'noble', H105: 'noble', H106: 'noble',
    H107: 'femaleWarrior', H133: 'femaleWarrior', H136: 'femaleWarrior',
    H135: 'barbarian', H137: 'barbarian', H138: 'barbarian',
};

/** 身份 → 穿戴。覆盖职业基线（class.json 的 6 档是玩法定位，不是历史身份）。 */
const IDENTITY_LOOK = {
    ruler: {
        head: 'a tall flat-topped imperial crown with a short fringe of small bead strings hanging down in front of the forehead',
        body: 'a wide-sleeved imperial robe in imperial ochre yellow with heavy gold trim and a dark coiled dragon motif',
        lower: 'a long embroidered robe hem over decorated boots',
        hands: 'both',
        weapon: 'a jade ceremonial tablet held upright before the chest',
        bearing: 'an imposing sovereign, a ruler of the realm, dignified and commanding',
    },
    civil: {
        head: 'a tall black official cap worn squarely on the head',
        body: 'a wide-sleeved court robe with a straight hem, a jade belt and a small rank badge at the chest',
        lower: 'a long robe hem over black cloth shoes',
        hands: 'right',
        weapon: 'a flat ivory tablet',
        bearing: 'a composed scholar-official, dignified and gentle, a man of letters',
    },
    scholar: {
        head: 'a plain grey silk scholar scarf wrapped around the head, two long tails hanging behind the shoulders',
        body: 'a flowing robe over light cloth armour, a narrow belt',
        lower: 'a long robe hem over cloth shoes',
        hands: 'right',
        weapon: 'a feather fan, with a rolled bamboo slip tucked in the belt',
        bearing: 'a calm and slender strategist, composed and intelligent',
    },
    taoist: {
        head: 'a taoist lotus crown over a coiled topknot',
        body: 'a taoist robe of unbleached cloth with wide sleeves and a hooded shawl',
        lower: 'a long robe hem over cloth shoes',
        hands: 'right',
        weapon: 'a paper talisman, with a small medicine gourd at the waist',
        bearing: 'an otherworldly taoist adept, serene and faintly strange',
    },
    physician: {
        head: 'a plain scholar headscarf tied over the hair',
        body: 'an undyed long robe of coarse cloth, sleeves tied at the wrist',
        lower: 'a plain robe hem over cloth shoes',
        hands: 'right',
        weapon: 'a small medicine gourd, with a wooden medicine case on the back',
        bearing: 'a kind scholarly herbalist, plain and unhurried',
    },
    noble: {
        head: 'a phoenix crown with a slender hairpin and a dangling bead ornament',
        body: 'flowing wide-sleeved court dress with a long silk shawl over the shoulders',
        lower: 'a long embroidered skirt hem over silk slippers',
        hands: 'right',
        weapon: 'a round silk fan',
        bearing: 'an elegant noblewoman, refined and graceful',
    },
    femaleWarrior: {
        head: 'a light steel helmet over tied-back hair, a red ribbon streaming behind',
        body: 'light lamellar armour over a short tunic, a bright sash at the waist',
        lower: 'a short skirt of armour plates over cloth trousers and boots',
        hands: 'right',
        weapon: 'a long spear with a leaf-shaped blade',
        bearing: 'a proud young female general, spirited and handsome',
    },
    barbarian: {
        head: 'a headdress of feathers and carved bone over wild braided hair',
        body: 'a beast-hide cloak over the shoulders with bone and tooth ornaments, bare arms',
        lower: 'a short hide skirt over wrapped legs and bare feet',
        hands: 'right',
        weapon: 'a ring-pommel sabre',
        bearing: 'a muscular tribal warlord, wild and untamed',
    },
};

/**
 * 名将专属：整段替换职业基线（不再叠加），并给出应有的相貌与气质。
 * 这些人的形象是玩家最熟悉的，兵器与气质写错最刺眼。
 */
const STARR_LOOK = {
    h10001: {
        head: 'a neatly wrapped dark green silk headscarf with the two ends falling behind the shoulders, the whole face fully exposed',
        body: 'a green war robe under gilded lamellar armour with dragon-shaped shoulder guards',
        lower: 'a green silk skirt over armoured greaves and boots',
        hands: 'both',
        weapon: 'one Green Dragon Crescent Blade guandao: a broad heavy straight-edged dao blade as wide as a forearm, the spine of the blade lined with sharp serrations, a phoenix-wing shaped tip, and a jade-green dragon coiled in relief along the flat of the blade',
        bearing: 'a revered general of overwhelming presence, dignified and fierce',
        palette: 'jade green and warm gold with a little black',
        face: 'a noble readable face of a man in his forties: a healthy ruddy tone on the cheeks and the nose with normal skin tone elsewhere, long phoenix eyes with clearly visible bright irises, heavy straight eyebrows, a broad straight nose, firm well drawn lips, a strong square jaw, a neat short moustache and a sparse thin beard of separate individual strands lying flat against the chin and upper chest with skin visible between the strands, the mouth and chin clearly visible',
    },
    h10002: {
        head: 'a tiger-head helmet, the roaring tiger face glaring above the brow',
        body: 'a black and gold lamellar armour with a thick fur collar',
        lower: 'a black skirt of armour plates over cloth trousers and boots',
        hands: 'right',
        weapon: 'a long snake-headed spear with a broad leaf-shaped blade',
        bearing: 'a roaring warrior, fierce and hot-tempered',
        face: 'a heavy dark-bearded face with glaring tiger eyes and thick flared brows',
        palette: 'black and dark gold with a little crimson',
    },
    h10003: {
        head: 'a white silver helmet with a smooth rounded crown, a short white horsehair plume at the front and neat cheek guards',
        body: 'white and silver lamellar armour over a white silk robe, a white cloak behind the shoulders',
        lower: 'a white cloth skirt over silver greaves and white boots',
        hands: 'right',
        weapon: 'a yajiao spear — a serpent-headed spear whose wavy silver blade undulates like a snake — held upright',
        bearing: 'a noble and graceful young hero, poised and effortless',
        palette: 'white and silver with pale gold trim',
        face: 'a beautiful young face of a man about twenty five years old: completely clean-shaven, absolutely no beard, no moustache and no stubble anywhere, smooth soft skin, clear bright eyes, a straight delicate nose, a slim clean jaw line, a handsome and youthful look',
    },
    H115: {
        head: 'a purple-gold crown with two tall pheasant feathers',
        body: 'a heavy black and purple lamellar armour with a beast-head collar over the shoulders',
        lower: 'a dark skirt of armour plates over cloth trousers and heavy boots',
        hands: 'both',
        weapon: 'a fangtian huaji — a long halberd with one great crescent blade and a heavy pointed head',
        bearing: 'a towering and arrogant warlord, overwhelming and cruel',
        face: 'a handsome but arrogant face, a narrow moustache and a short pointed beard',
        palette: 'black and deep purple with gold trim',
    },
    H119: {
        head: 'a silver helmet with a white horsehair plume',
        body: 'white and silver scale armour over a white robe, a white cloak behind',
        lower: 'a white skirt over silver greaves',
        hands: 'right',
        weapon: 'a silver spear with a leaf-shaped blade held upright',
        bearing: 'a proud young warlord of the west, handsome and dashing',
        face: 'a handsome youthful face with sharp eyes and a determined jaw',
        palette: 'white and silver with pale gold trim',
    },
    h10027: {
        head: 'a wide bamboo hat over tied-back hair with a patterned headscarf',
        body: 'a short dark travelling outfit with light leather straps across the chest',
        lower: 'short trousers over cloth wraps and straw sandals',
        hands: 'right',
        weapon: 'a short curved sabre',
        bearing: 'a bronzed roguish river raider, bold and grinning',
        face: 'a swarthy laughing face with a rough stubble and one scarred cheek',
        palette: 'dark teal and bronze with a little crimson',
    },
    H039: {
        head: 'a plain iron helmet with a heavy neck guard',
        body: 'blackened heavy plate armour with thick shoulder guards',
        lower: 'a dark skirt of armour plates over greaves and boots',
        hands: 'both',
        weapon: 'a pair of long iron halberds — one in each hand, gripped upright',
        bearing: 'a hulking and ferocious bodyguard, brutal and loyal',
        face: 'a heavy-jawed brute of a face, small deep-set eyes under a heavy brow',
        palette: 'dark iron grey and dull bronze',
    },
    h10006: {
        head: 'a heavy iron helmet with a black cloth eye patch covering the left eye',
        body: 'heavy dark lamellar armour over a deep blue robe',
        lower: 'a dark skirt of armour plates over armoured greaves',
        hands: 'right',
        weapon: 'a broad sabre held low',
        bearing: 'a one-eyed veteran general, grim and unflinching',
        face: 'a hard weathered face, one eye hidden by the patch, a heavy stubbled jaw',
        palette: 'dark iron grey and deep blue',
    },
    H110: {
        head: 'a marshal-general helmet with a tall black plume',
        body: 'a heavy patterned brocade robe over a thick banded armour',
        lower: 'a long brocade hem over heavy boots',
        hands: 'right',
        weapon: 'a heavy iron mace held low',
        bearing: 'a gross and imposing warlord, heavy and cruel',
        face: 'a heavy-jowled face with small cruel eyes and a thick neck',
        palette: 'black and heavy gold',
    },
    H112: {
        head: 'a white helmet with a white horsehair crest',
        body: 'white plated armour with a white cloak behind the shoulders',
        lower: 'a white skirt of plates over white greaves',
        hands: 'right',
        weapon: 'a long spear held upright',
        bearing: 'a proud northern warlord, immaculate and commanding',
        face: 'a noble handsome face with a fine moustache',
        palette: 'white and silver with pale gold trim',
    },
    h10022: {
        head: 'an old warrior helmet with a worn grey plume, greying temples showing',
        body: 'worn yellow-brown lamellar armour over an ochre robe',
        lower: 'a weathered skirt of plates over greaves',
        hands: 'right',
        weapon: 'a large recurve bow held upright',
        bearing: 'a venerable grey-haired master archer, calm and proud',
        face: 'a deeply lined old face, heavy brows, long grey moustache and beard',
        palette: 'worn yellow-brown and ochre',
    },
};

/** 资质 → 气势（只讲气势，不讲装备：参考图模式下装备由穿戴描述给）。 */
const TIER_PRESENCE = {
    1: 'a common soldier, humble and unassuming',
    2: 'a seasoned officer, calm and reliable',
    3: 'a proven veteran, steady and capable',
    4: 'a celebrated general with presence',
    5: 'a legendary hero, imposing and commanding',
};

/** 资质 → 气势与装备档次（style 模式用）。 */
const TIER_LOOK = {
    1: 'plain and worn gear, a common soldier look, humble and unassuming',
    2: 'neatly kept gear with simple ornament, a seasoned rank and file officer',
    3: 'well forged gear with a few engraved details, a proven battlefield veteran',
    4: 'elaborately engraved gilded armour and a decorated weapon, a celebrated general with presence',
    5: 'magnificent gilded armour with fine relief carving and a grand weapon, a legendary overwhelming hero, imposing presence',
};

/** 阵营 → 主色。守五阵营各自的识别色，别让 180 张都一个色。 */
const CAMP_LOOK = {
    '蜀': 'jade green and dark teal with gold trim',
    '魏': 'deep indigo blue and steel grey with silver trim',
    '吴': 'dark crimson and warm bronze with gold trim',
    '群': 'weathered ochre, umber and dull olive with iron trim',
    '晋': 'dark violet and wine red with pale gold trim',
};

/** 背景变体。多数用雾山远景（和主城同一片山水），少数换室内军帐。 */
const BACKDROPS = [
    'a misty grey-green Chinese mountain landscape at dusk with a distant dark tiled pagoda roof silhouette and a few warm orange lanterns, heavily blurred and low contrast so the character dominates',
    'a misty grey-green Chinese mountain landscape at dusk with a distant dark tiled pagoda roof silhouette and a few warm orange lanterns, heavily blurred and low contrast so the character dominates',
    'a misty grey-green Chinese mountain landscape at dusk with a distant dark tiled pagoda roof silhouette and a few warm orange lanterns, heavily blurred and low contrast so the character dominates',
    'the dim interior of an ancient Chinese military command tent, dark ink wooden beams and hanging oil lanterns casting warm orange light, heavy shadow, no people',
];

/** 姿势变体，避免 180 张都是同一个站姿。 */
const POSES = [
    'standing straight and square facing the viewer, weapon held at the side',
    'standing at a slight three quarter angle, weapon resting on the shoulder',
    'standing with arms crossed over the chest, calm and imposing',
    'standing with the long weapon planted point down on the ground before him',
    'standing with one hand on the hip, weight shifted to one leg',
    'standing frontally, hands folded calmly in front, head slightly raised',
    'standing frontally with both hands resting on the weapon held upright before the chest',
    'standing at a slight three quarter angle, weapon resting against the shoulder and the free hand on the hip',
];

/**
 * 男相变体：年龄、脸型、发式、胡须。
 *
 * <p>为什么要扩充：原来只有 6 种，180 张脸会明显趋同。
 * 每条都写「五官清晰可见」，别让胡须糊住半张脸。
 */
const FACES = [
    'a square determined face with a full dark beard and cropped hair, the eyes clearly drawn',
    'a lean weathered face, hair tied in a high topknot, a thin moustache and a goatee, sharp eyes clearly visible',
    'a broad round face, hair in a loose bun, a thick moustache, cheerful eyes',
    'a gaunt sharp-featured face, greying hair, a sparse long beard, deep-set eyes clearly drawn',
    'a strong square face, a heavy black beard falling to the chest, the mouth still visible, bold eyes',
    'a calm oval face, hair bound under a cloth wrap, clean shaven',
    'a broad cheerful face, short beard, laughing eyes',
    'a long narrow aristocratic face, a thin moustache and a neatly trimmed beard, keen eyes',
    'a rugged weathered face with a scar across one cheek, short beard, steady eyes',
    'a heavy-jowled plain face, a short cropped beard, small honest eyes',
    'a dignified lined face, greying temples, a full grey beard, calm clear eyes',
    'a sharp youthful face, short tousled hair, a faint moustache, bright alert eyes',
    'a swarthy rough face with a thick black beard, small fierce eyes',
    'a refined handsome face, neatly styled hair, a small moustache and otherwise clean shaven, clear eyes',
];

/** 女相变体：全是无胡须的女性面孔。 */
const FEMALE_FACES = [
    'a calm oval face, fine delicate features, hair ornaments, clean shaven, no facial hair',
    'a spirited round face, hair in a double coil, a faint smile, clean shaven',
    'a graceful heart-shaped face, hair in a high bun with a gold pin, clean shaven',
    'a gentle mature face, hair coiled with a jade hairpin, clean shaven',
    'a beautiful oval face, long hair falling over the shoulders, clean shaven',
    'a charming face with a dimple, hair in a coiled bun, clean shaven',
    'an elegant slender face, hair in a high ponytail with ribbons, clean shaven',
    'a warm round face, hair in a simple coil, a soft smile, clean shaven',
    'a lovely young face, hair partly loose over one shoulder, clean shaven',
    'a refined mature face, hair in a low bun, clean shaven',
    'a graceful face with a small beauty mark, hair in a coiled updo, clean shaven',
    'a fair delicate face, hair held by a wide hairpin, clean shaven',
];


/** 由 heroId 派生稳定随机（同一个人每次出图提示词一样，可复现）。 */
function seedOf(text) {
    let h = 2166136261;
    for (let i = 0; i < text.length; i += 1) {
        h ^= text.charCodeAt(i);
        h = Math.imul(h, 16777619);
    }
    return (h >>> 0);
}

function pick(list, seed, salt) {
    return list[(seed + salt * 2654435761) % list.length];
}

/**
 * JSON 接口请求走 curl.exe。
 *
 * <p>为什么不用 node 自带的 http 客户端：服务高负载时它会把 2KB 以上的响应
 * 截断成一个字节（status 还在 202，正文没了），curl 在同样条件下 100% 正常。
 * 这个坑的表现是「任务已经进队列了，但脚本以为没提交成功」，于是反复重投，
 * 队列被重复任务塞满，越跑越糟。
 *
 * <p>multipart 上传仍走 node：http 客户端只截断响应，上传的响应体很小，不受影响。
 */
function request(method, urlPath, body) {
    const args = ['-s', '-X', method, '-w', '\n__CODE__%{http_code}', API + urlPath];
    if (body) args.push('-H', 'Content-Type: application/json', '--data-binary', '@-');
    let out = '';
    try {
        out = execFileSync('curl.exe', args, {
            input: body ? JSON.stringify(body) : '',
            encoding: 'utf8',
            maxBuffer: 64 * 1024 * 1024,
        });
    } catch (e) {
        out = String(e.stdout || '') + String(e.stderr || '');
    }
    const mark = out.lastIndexOf('\n__CODE__');
    const text = mark >= 0 ? out.slice(0, mark) : out;
    const status = mark >= 0 ? Number(out.slice(mark + 8).trim()) : 0;
    try {
        return { status, json: text ? JSON.parse(text) : null, text };
    } catch (e) {
        return { status, json: null, text };
    }
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function uploadAsset(file) {
    const buf = fs.readFileSync(file);
    const mime = file.endsWith('.png') ? 'image/png' : (file.endsWith('.webp') ? 'image/webp' : 'image/jpeg');
    const boundary = '----sgcityfigure' + Date.now();
    const head = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="'
        + path.basename(file) + '\r\nContent-Type: ' + mime + '\r\n\r\n', 'utf8');
    const tail = Buffer.from('\r\n--' + boundary + '--\r\n', 'utf8');
    const body = Buffer.concat([head, buf, tail]);
    return new Promise((resolve, reject) => {
        const req = http.request(API + '/api/assets', {
            method: 'POST',
            headers: { 'content-type': 'multipart/form-data; boundary=' + boundary, 'content-length': body.length },
            timeout: 120000,
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                try {
                    const json = JSON.parse(Buffer.concat(chunks).toString('utf8'));
                    if (res.statusCode !== 201) {
                        reject(new Error('参考图上传失败 ' + res.statusCode + ' ' + JSON.stringify(json)));
                        return;
                    }
                    resolve(json.id);
                } catch (e) {
                    reject(new Error('参考图上传响应异常：' + e.message));
                }
            });
        });
        req.on('timeout', () => req.destroy(new Error('请求超时')));
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function waitJob(id) {
    for (let i = 0; i < 900; i += 1) {
        const r = await request('GET', '/api/jobs/' + id);
        const job = r.json;
        // 高负载时这个响应也可能被截断，解析不出来就继续轮询，别把任务判死。
        if (!job) {
            await sleep(2000);
            continue;
        }
        if (job.status === 'succeeded' || job.status === 'completed') return job;
        if (job.status === 'failed' || job.status === 'cancelled' || job.status === 'interrupted') {
            throw new Error('任务失败：' + (job.error || job.status));
        }
        await sleep(2000);
    }
    throw new Error('任务超时：' + id);
}


/**
 * 提交出图任务，必要时认领已经进了队列的任务。
 *
 * <p>为什么需要认领：服务高负载时 /api/jobs 的 202 响应偶尔只回来一个字节，
 * 解析失败——但任务其实已经进队列了。这时不能重投（会出两张一样的图），
 * 只能回头按提示词在最近的任务里找到同一条，认领它的 id。
 */
async function submitJob(body) {
    // 服务高负载时 POST /api/jobs 的 202 响应偶尔被截成一个字节，解析不了。
    // 两种可能：任务其实已经入队（认领它），或者根本没进去（重投）。
    // 重投不会出两张不同的图——种子由 heroId 派生，同一个人每次出图完全一致。
    for (let attempt = 0; attempt < 8; attempt += 1) {
        const submitted = await request('POST', '/api/jobs', body);
        if (submitted.json && submitted.json.id) return submitted.json.id;
        if (submitted.status === 429) {
            // 队列上限 4，等前面的任务出完再投。
            await sleep(5000);
            continue;
        }
        for (let i = 0; i < 8; i += 1) {
            const list = await request('GET', '/api/jobs?limit=4');
            // 必须整段提示词一致才算同一个任务：
            // 同一个武将改过配色后，开头 80 个字是一样的，
            // 只比开头会认领到旧任务，拿回一张过期的图。
            const same = (list.json || []).filter((j) => j.request
                && j.request.prompt === body.prompt);
            if (same.length) {
                console.log('响应体被截断，认领已入队任务：' + same[0].id);
                return same[0].id;
            }
            await sleep(800);
        }
        await sleep(1500);
    }
    throw new Error('提交失败：响应体无法解析且任务未入队');
}

async function download(job, out) {
    const url = job.image_url.split('?')[0];
    const buf = await new Promise((resolve, reject) => {
        http.get(API + url, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => resolve(Buffer.concat(chunks)));
        }).on('error', reject);
    });
    if (buf.length < 2000 || buf.slice(0, 4).toString('hex') !== '89504e47') {
        throw new Error('下载的不是 PNG：' + buf.length + 'B');
    }
    fs.writeFileSync(out, buf);
    return buf.length;
}

/**
 * 性别硬约束。
 *
 * <p>为什么必须显式写：之前头像提示词通篇没提性别，女性角色被画成男的、
 * 甄姬甚至长出胡子——模型只能从参考图猜，参考图的脸本身又不总是清晰可辨。
 * 现在每次都写明这是男人还是女人，女性还要写「无胡须」。
 */
/**
 * 通用硬约束：脸必须看得清。
 *
 * <p>为什么加：用户拿专业关羽立绘比对后指出「你生成的关羽的脸能看吗」——
 * 胡须画成一坨黑毛糊住下半张脸、头盔压住额头，五官全糊。
 * 这条对全部 180 张生效：头饰不遮眼鼻嘴，胡须不遮嘴。
 */
function faceVisibleText() {
    return [
        'The face is the most carefully painted part of the picture and must read clearly at a small size:',
        'clearly delineated individual eyebrows, visible eyelids and visible irises, a nose modelled with defined nostrils and bridge,',
        'properly drawn lips with a defined mouth line, a clean jaw line, and subtle warm shading and blush on the cheeks;',
        'the headwear must not cover the eyes, the nose or the mouth;',
        'any facial hair is drawn as separate individual strands and never as a solid black mass, and it never hides the mouth, the chin or the jaw line;',
        'no flat blank areas on the face, every feature is modelled with fine brush detail;',
    ].join(' ');
}

function genderText(female) {
    return female
        ? 'The character is a woman: unmistakably female, soft delicate feminine features, a gentle rounded jawline, smooth skin, long hair, and absolutely no beard, no moustache and no facial hair of any kind.'
        : 'The character is a man: a strong masculine face, a firm jawline and natural masculine facial hair.';
}

/**
 * 把一套穿戴写成逐项成句的话。
 *
 * <p>为什么要拆开写：原来是一串并列的属性短语（甲、兵器、身形堆在一起），
 * 模型分不清哪句管哪个部位，于是关羽左手一杆枪、右手一把刀，典韦左手刀右手剑。
 * 现在固定顺序：头 → 上装 → 下装 → 手持 → 气质，逐项一句，
 * 并由模板统一加排他句（只有这一件武器、另一只手空着）。
 */
/**
 * 手持句。
 *
 * <p>为什么单独抽出来：全身立绘（参考图＝旧全身像）与「半身像→全身像」两条路子
 * 要同一套排他句——「只有这一件武器、另一只手空着」，
 * 但两条路子钉住的东西不同，句子的拼装位置也不同，抽出来免得改一处漏一处。
 */
function handsText(look, female) {
    const p = female ? 'her' : 'his';
    if (look.hands === 'both') {
        return 'Held in BOTH hands together: ' + look.weapon
            + '. Both hands grip the one single shaft of that one weapon in front of the body, one hand above the other;'
            + ' exactly one weapon in the whole picture and nothing else is held.';
    }
    return 'Held in the right hand: ' + look.weapon + '. The left hand is empty and rests at ' + p + ' side. There is no second weapon and no shield in the picture.';
}

function outfitText(look, female, withFace) {
    const parts = [];
    parts.push('Head: ' + look.head + '.');
    parts.push('Upper body: ' + look.body + '.');
    parts.push('Lower body and footwear: ' + look.lower + '.');
    parts.push(handsText(look, female));
    parts.push('Overall bearing: ' + look.bearing + '.');
    if (withFace && look.face) parts.push('Face: ' + look.face + '.');
    return parts.join(' ');
}

/**
 * 立绘提示词。
 *
 * <p>figure 模式：参考图是旧立绘，脸、姿态、背景都锁住（除非这名武将另有指定的相貌），
 * 只让模型换衣服与头饰——「保持同一张脸」写进第一句，顺序不能换。
 */
function buildPrompt(hero, seed, mode) {
    const camp = CAMP_LOOK[hero.camp] || CAMP_LOOK['群'];
    const identity = IDENTITY[hero.id];
    const starr = STARR_LOOK[hero.id];
    // 名将专属整段替换职业基线，不叠加——叠加会让模型同时画出两件兵器。
    const look = starr || (identity ? IDENTITY_LOOK[identity] : (CLASS_LOOK[hero.classId] || CLASS_LOOK.guard));
    // 名将专属配色优先：赵云该是白银全白，不能被「蜀＝绿」压成绿甲白裙。
    const palette = look.palette || camp;
    const female = FEMALE.has(hero.id);

    if (mode === 'portrait') {
        // 参考图是半身像：脸是唯一要保住的东西，其余按穿戴描述重画。
        return [
            '<Picture 1> is a head-and-shoulders portrait of a Three Kingdoms character, painted as a Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
            'Redraw the SAME character shown in <Picture 1> as a FULL BODY standing character illustration, in that IDENTICAL style:',
            'keep exactly the same face, the same age, the same skin tone, the same facial hair, the same hairstyle, the same headwear and the same upper clothing as in <Picture 1>;',
            genderText(female) + ' ' + faceVisibleText(),
            'Lower body and footwear: ' + look.lower + '.',
            handsText(look, female),
            'Overall bearing: ' + look.bearing + '.',
            'The whole outfit follows one coherent colour scheme: ' + palette + '.',
            'Background: ' + pick(BACKDROPS, seed, 11) + '.',
            'thick visible oil brush strokes, same muted grey-green and warm lantern palette, same soft misty light, same rendering of skin and cloth.',
            'Full body visible from head to toe with margins on all sides, feet near the bottom edge.',
            'No text, no signature, no border, no frame, no watermark.',
        ].join(' ');
    }

    if (mode === 'figure') {
        const lock = look.face
            ? 'keep the same build, the same stance and the same background from <Picture 1>; the face should match the description below;'
            : 'keep exactly the same face as in <Picture 1> (same age, same facial hair, same skin tone), the same build, the same stance and the same background;';
        return [
            '<Picture 1> is a Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
            'Redraw the SAME character shown in <Picture 1> as a full body standing character illustration, in that IDENTICAL style:',
            lock,
            genderText(female) + ' ' + faceVisibleText(),
            'change the clothing and the headwear to exactly this: ' + outfitText(look, female, true) + ' ',
            // 参考图里若左右手各拿着东西（上一轮出错的那些），模型会照抄，
            // 所以明确命令：参考图左手拿的东西一律不要。
            'Ignore anything the left hand holds in <Picture 1>: in this picture the left hand must be empty, except for the weapons explicitly named above.',
            'The whole outfit follows one coherent colour scheme: ' + palette + '.',
            'thick visible oil brush strokes, same muted grey-green and warm lantern palette, same soft misty light, same rendering of skin and cloth.',
            'Full body visible from head to toe with margins on all sides, feet near the bottom edge.',
            'No text, no signature, no border, no frame, no watermark.',
        ].join(' ');
    }

    const tier = TIER_LOOK[hero.aptitudeTier] || TIER_LOOK[1];
    const face = look.face || (female ? pick(FEMALE_FACES, seed, 5) : pick(FACES, seed, 5));
    const pose = female
        ? pick([
            'standing straight facing the viewer, hands folded calmly in front',
            'standing at a slight three quarter angle, sleeve resting on the hilt of a sword',
            'standing frontally with both hands folded at the waist, head slightly raised',
            'standing at a slight three quarter angle, one hand holding the fan at the chest',
            'standing with one hand holding the hem of the robe, the other sleeve hanging loose',
            'standing frontally, one hand holding a small object at the chest, calm gaze',
        ], seed, 7)
        : pick(POSES, seed, 7);
    const backdrop = pick(BACKDROPS, seed, 11);
    const subject = female
        ? 'a woman of the Three Kingdoms era, elegant and resolute'
        : 'a man of the Three Kingdoms era, strong and weathered';
    return [
        '<Picture 1> is a Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
        'Paint the Three Kingdoms ' + (female ? 'heroine' : 'general') + ' ' + hero.name + ' as a full body standing character illustration in that IDENTICAL style:',
        'Subject: ' + subject + '. ' + genderText(female) + ' ' + faceVisibleText() + ' ' + outfitText(look, female, false) + ' ',
        'Colour scheme: ' + palette + '.',
        'Presence: ' + tier + '.',
        'Face: ' + face + '.',
        'Pose: ' + pose + '.',
        'Background: ' + backdrop + '.',
        'thick visible oil brush strokes, same muted grey-green and warm lantern palette, same soft misty light.',
        'Full body visible from head to toe with margins on all sides, feet near the bottom edge.',
        'No text, no signature, no border, no frame, no watermark.',
    ].join(' ');
}

async function main() {
    const heroes = JSON.parse(fs.readFileSync(path.join(CONFIG, 'hero.json'), 'utf8'));
    let targets = heroes;
    if (ONLY.length) {
        targets = heroes.filter((h) => ONLY.indexOf(h.id) >= 0);
    }
    const outDir = path.join(STAGE, 'figure');
    fs.mkdirSync(outDir, { recursive: true });

    let todo = targets;
    if (!ALL) {
        todo = targets.filter((h) => {
            if (FORCE) return true;
            const out = path.join(outDir, h.id + '.png');
            return !(fs.existsSync(out) && fs.statSync(out).size > 2000);
        }).slice(0, LIMIT);
    }
    console.log('目标 ' + todo.length + ' / 全部 ' + targets.length + '，尺寸 ' + W + 'x' + H + '，步数 ' + STEPS
        + '，参考图模式 ' + REF_MODE);
    if (DRY || todo.length === 0) {
        return;
    }

    let styleRefId = null;
    if (REF_MODE === 'figure' || REF_MODE === 'portrait') {
        console.log('参考图模式 ' + REF_MODE + '：逐人用自己的参考图当参考，保留长相');
    } else {
        styleRefId = await uploadAsset(STYLE_REF);
        console.log('画风参考图已上传：' + styleRefId);
        if (REF_MODE === 'hybrid') {
            console.log('混合模式 hybrid：有名将专属设定的重新生成，其余锁脸换装');
        }
    }

    let done = 0;
    for (const hero of todo) {
        const out = path.join(outDir, hero.id + '.png');
        if (!FORCE && fs.existsSync(out) && fs.statSync(out).size > 2000) {
            console.log('跳过 ' + hero.id + '（已有）');
            continue;
        }
        const seed = seedOf(hero.id);
        // 参考图优先级：外部素材参考图 → 半身像参考图 → 纯提示词。
        const refPath = findRef(FIG_REF_DIR, hero.id);
        const portraitPath = findRef(PORTRAIT_REF_DIR, hero.id);
        let mode = REF_MODE;
        let useRef = refPath;
        if (REF_MODE === 'hybrid') {
            if (refPath) {
                mode = 'figure';
            } else if (portraitPath) {
                mode = 'portrait';
                useRef = portraitPath;
            } else {
                mode = 'style';
            }
        } else if (REF_MODE === 'portrait') {
            mode = 'portrait';
            useRef = portraitPath;
        }
        let refId = styleRefId;
        if (mode === 'figure' || mode === 'portrait') {
            if (!useRef) {
                console.log(hero.id + ' 缺参考图，跳过：' + (mode === 'portrait' ? PORTRAIT_REF_DIR : FIG_REF_DIR));
                continue;
            }
            try {
                refId = await uploadAsset(useRef);
            } catch (e) {
                console.log(hero.id + ' 参考图上传失败：' + e.message);
                continue;
            }
        }
        const body = {
            mode: 'edit',
            prompt: buildPrompt(hero, seed, mode),
            width: W,
            height: H,
            steps: STEPS,
            generation_area: 'requested',
            seed: seed % 2000000,
            conditions: [{ asset_id: refId }],
        };
        const started = Date.now();
        let jobId;
        try {
            jobId = await submitJob(body);
        } catch (e) {
            console.log(hero.id + ' 提交失败：' + e.message);
            continue;
        }
        try {
            const job = await waitJob(jobId);
            const bytes = await download(job, out);
            done += 1;
            console.log(hero.id + ' ' + hero.name + ' → ' + bytes + 'B，'
                + Math.round((Date.now() - started) / 1000) + 's（' + done + '/' + todo.length + '）');
        } catch (e) {
            console.log(hero.id + ' ' + hero.name + ' 失败：' + e.message);
        }
    }
    console.log('本轮完成 ' + done + ' 张。');
}

// 形象分档与文案模板由半身像脚本共用——「改一处要改两处」的坑在这里堵上。
module.exports = {
    CLASS_LOOK,
    IDENTITY,
    IDENTITY_LOOK,
    STARR_LOOK,
    TIER_LOOK,
    TIER_PRESENCE,
    CAMP_LOOK,
    BACKDROPS,
    POSES,
    FACES,
    FEMALE_FACES,
    FEMALE,
    outfitText,
    handsText,
    genderText,
    faceVisibleText,
    seedOf,
    pick,
};

if (require.main === module) {
    main().catch((error) => {
        console.error(error.stack || error.message);
        process.exit(1);
    });
}
