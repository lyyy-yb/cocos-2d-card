#!/usr/bin/env node
// 武将立绘生成：本地 MiniMax-H3-Image 服务 + 主城原画作画风参考。
//
// 为什么要用 edit 而不是 t2i：主城是厚涂国风，t2i 出来是 3D 渲染风（见 12-12 探针 A）。
// 把仓库里的主城原画当参考图喂进去，提示词只描述「谁」，画风由参考图定死，
// 这样 180 张立绘和主城是同一套笔触。
//
// 产物落暂存区（仓库外），装包走 install-hero-figure.cjs，不直接改 bundle。
//
// 用法：
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --limit 6
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --all
//   node tools/asset-pipeline/sgcity/gen-hero-figure.cjs --only h10001,H033
'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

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
// style = 参考图是主城原画，只钉画风，人物从零画；
// figure = 参考图是该武将现有立绘，钉住这张脸，只改穿戴（2026-12-13 穿戴分档这一轮用这个）。
const REF_MODE = argValue('--ref-mode') || 'style';
// --force：忽略暂存区里已有的图，重出（口径改了要重出同一个人时用）。
const FORCE = args.includes('--force');
/** figure 模式下逐人取自己的旧立绘当参考图。 */
const FIG_REF_DIR = path.resolve(process.env.SGCITY_FIGURE_REF || 'E:/youxiworkspace/_tmp/sg-hero-figure/stage/figure');

function argValue(name) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
}

/** 13 名女性武将（名字逐个核过：全琮是孙权之子，男性，不在此列）。 */
const FEMALE = new Set(['H033', 'H067', 'H068', 'H069', 'h10031', 'H104', 'H105', 'H106', 'H107', 'H133', 'H175', 'H176', 'H178']);

/** 职业 → 装备与气质。三国味要落在看得见的东西上：甲、兵器、身形。 */
/**
 * 职业 → 穿戴。
 *
 * <p>为什么要把头饰写进来：2026-12-13 用户指出「武将可以带上头盔，文官、方士等
 * 不同职业应该不同穿戴」。原来这里只写了甲、兵器、身形，没有一条头饰，
 * 于是 180 张立绘全是束发无盔——武将、文官、方士从穿戴上看不出身份。
 *
 * <p>头饰要写具体形制（护颈、护额、兽吞、旒冕），不能只写 helmet：
 * 模型对 "helmet" 的理解是现代钢盔，画不出三国兜鍪。
 */
const CLASS_LOOK = {
    guard: 'a heavy iron helmet with a neck guard falling over the shoulders, heavy lamellar armour over a padded tunic, a broad tower shield on the left arm and a heavy straight sabre in the right hand, stocky powerful build, thick stubbled beard',
    warrior: 'a riveted bronze helmet with a beast-shaped brow guard and a short red horsehair plume, bronze scale armour over a short tunic, a long spear (qiang) held upright in one hand, muscular build',
    archer: 'a soft leather helmet with a studded brow band and a short horsehair tail, light leather armour with a lamellar shoulder guard, a recurve bow held at the side and a quiver of arrows on the back, lean agile build',
    strategist: 'a plain grey silk scholar scarf (lianjin) wrapped around the head with two long tails hanging behind, a flowing scholar robe over light armour, a feather fan in one hand and a rolled bamboo slip in the other, slender composed build',
    ranger: 'a light iron helmet with a red horsehair plume, light scale armour with a fur-trimmed cloak flaring behind, a single-edged dao sabre, riding boots, wiry swift build',
    healer: 'a taoist crown with a small lotus motif worn over a coiled topknot, a taoist robe of unbleached cloth with wide sleeves and a hooded shawl, a paper talisman in one hand and a small medicine gourd at the waist, calm dignified build',
};

/**
 * 身份 → 穿戴。覆盖职业基线。
 *
 * <p>为什么要有这层：class.json 的 6 档是玩法定位，不是历史身份。
 * 方士档 30 人里只有张角/李儒/于吉三个真方士，其余是刘备、曹操系文臣、
 * 后妃、医者；谋士档里荀彧张昭田丰这些文臣与诸葛亮郭嘉同档。
 * 直接按职业发衣服，会出现君主、后妃、医者都穿道袍拿符箓。
 *
 * <p>名单逐个对着 hero.json 核过，改配置表要同步改这里。
 */
const IDENTITY = {
    // 君主：冕冠旒冕 / 武弁大冠 + 帝王袍
    h10011: 'ruler', h10005: 'ruler', h10007: 'ruler',
    // 文官朝冠：进贤冠 + 宽袖朝服 + 笏板
    H056: 'civil', H057: 'civil', H059: 'civil', H060: 'civil', H093: 'civil',
    H095: 'civil', H096: 'civil', H128: 'civil', H130: 'civil', H131: 'civil',
    H132: 'civil', H164: 'civil', H165: 'civil', H166: 'civil', H167: 'civil',
    H168: 'civil', H033: 'civil', H034: 'civil', H035: 'civil', H036: 'civil',
    H070: 'civil', H071: 'civil', H072: 'civil', H108: 'civil', H140: 'civil',
    H175: 'civil', H176: 'civil', H177: 'civil', H178: 'civil', H179: 'civil',
    H180: 'civil',
    // 军师：纶巾 + 羽扇 + 竹简
    h10004: 'scholar', H020: 'scholar', H021: 'scholar', H022: 'scholar',
    H023: 'scholar', H024: 'scholar', H058: 'scholar', H091: 'scholar',
    H092: 'scholar', H094: 'scholar', H032: 'scholar',
    // 方士：莲瓣道冠 + 道袍 + 符箓
    H127: 'taoist', H129: 'taoist', H144: 'taoist',
    // 医者：儒巾 + 素袍 + 药葫芦
    H139: 'physician', H141: 'physician', H142: 'physician', H143: 'physician',
    // 后妃贵妇：步摇凤冠 + 广袖襦裙 + 团扇
    H067: 'noble', H068: 'noble', H069: 'noble', h10031: 'noble',
    H104: 'noble', H105: 'noble', H106: 'noble',
    // 女将：女式软兜鍪 / 帻 + 轻甲 + 长枪
    H107: 'femaleWarrior', H133: 'femaleWarrior', H136: 'femaleWarrior',
    // 南蛮：兽皮羽冠 + 骨饰 + 环首刀
    H135: 'barbarian', H137: 'barbarian', H138: 'barbarian',
};

/** 身份 → 头饰 / 服制 / 手持 / 气质。 */
const IDENTITY_LOOK = {
    ruler: 'a tall flat-topped imperial crown (mian) worn on the head with a short fringe of small bead strings hanging down in front of the forehead, a wide-sleeved imperial robe in imperial ochre yellow with heavy gold trim and a dark coiled dragon motif, hands holding a jade ceremonial tablet upright before the chest, an imposing sovereign bearing, clearly a ruler and not a scholar',
    civil: 'a tall black official cap worn squarely on the head, a wide-sleeved court robe with a straight hem and a jade belt, holding a flat ivory tablet before the chest, a composed scholar-official bearing',
    scholar: 'a plain grey silk scholar scarf wrapped around the head with two long tails hanging behind the shoulders, a flowing robe over light armour, a feather fan in one hand and a rolled bamboo slip in the other, a lean calm strategist bearing',
    taoist: 'a taoist lotus crown over a coiled topknot, a taoist robe of unbleached cloth with wide sleeves, a paper talisman held up in one hand and a small medicine gourd at the waist, an otherworldly composed bearing',
    physician: 'a plain scholar headscarf, an undyed long robe, a small medicine gourd held at the chest and a wooden medicine case on the back, a kind scholarly herbalist bearing',
    noble: 'a phoenix crown with a slender hairpin and a dangling bead ornament in the hair, flowing wide-sleeved court dress with a long silk shawl over the shoulders, a round silk fan held in one hand, an elegant noblewoman bearing',
    femaleWarrior: 'a light steel helmet over tied-back hair with a red ribbon streaming behind, light lamellar armour over a short tunic, a long spear held upright, a proud young female general bearing',
    barbarian: 'a headdress of feathers and carved bone over wild braided hair, a beast-hide cloak over the shoulders with bone and tooth ornaments, a ring-pommel sabre or a wolf-tooth club, a muscular tribal warlord bearing',
};

/**
 * 名将专属造型：辨识度高，值得单列（这些人的脸与姿态也最容易被玩家记住）。
 */
const STARR_LOOK = {
    h10001: 'wearing a green war robe with a golden helmet and dragon-shaped shoulder guards, holding a green dragon crescent blade',
    h10002: 'wearing a tiger-head helmet with a beast brow and heavy golden armour',
    h10003: 'wearing white and silver armour with a white plumed helmet and a white cloak, holding a silver spear',
    H115: 'wearing a purple-gold crown and a beast-head collar over the shoulders, holding a vast halberd with a crescent blade',
    h10027: 'wearing a wide bamboo hat over the head and a short dark travelling outfit with a patterned headscarf, holding a short curved blade',
    H039: 'wearing blackened heavy plate armour and a plain iron helmet, holding a pair of long iron halberds, one in each hand',
    h10006: 'wearing a heavy iron helmet with a black cloth eye patch over one eye, holding a broad sabre held low',
    H110: 'wearing a marshal-general helmet with a tall plume and a heavily patterned robe over armour',
    H112: 'wearing white plated armour and a white helmet with a white horsehair crest, holding a long spear',
    h10022: 'wearing an old warrior helmet with a worn plume, holding a large recurve bow upright',
};

/** 阵营 → 主色。守五阵营各自的识别色，别让 180 张都一个色。 */
const CAMP_LOOK = {
    '蜀': 'predominantly jade green and dark teal robes with gold trim',
    '魏': 'predominantly deep indigo blue and steel grey with silver trim',
    '吴': 'predominantly dark crimson and warm bronze with gold trim',
    '群': 'predominantly weathered ochre, umber and dull olive with iron trim',
    '晋': 'predominantly dark violet and wine red with pale gold trim',
};

/** 资质 → 气势（只讲气势，不讲装备：参考图模式下装备由穿戴描述给）。 */
const TIER_PRESENCE = {
    1: 'a common soldier, humble and unassuming',
    2: 'a seasoned officer, calm and reliable',
    3: 'a proven veteran, steady and capable',
    4: 'a celebrated general with presence',
    5: 'a legendary hero, imposing and commanding',
};

/** 资质 → 气势与装备档次。 */
const TIER_LOOK = {
    1: 'plain and worn gear, a common soldier look, humble and unassuming',
    2: 'neatly kept gear with simple ornament, a seasoned rank and file officer',
    3: 'well forged gear with a few engraved details, a proven battlefield veteran',
    4: 'elaborately engraved gilded armour and a decorated weapon, a celebrated general with presence',
    5: 'magnificent gilded armour with fine relief carving and a grand weapon, a legendary overwhelming hero, imposing presence',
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
];

/** 面部变体：年龄、发式、胡须。 */
const FACES = [
    'a square determined face, short cropped hair and a full dark beard',
    'a lean weathered face, hair tied in a high topknot, a thin moustache and goatee',
    'a broad round face, hair in a loose bun, a thick moustache',
    'a gaunt sharp-featured face, greying hair, a sparse long beard',
    'a strong square face, a heavy black beard reaching the chest',
    'a calm oval face, hair bound under a cloth wrap, clean shaven',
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

function request(method, urlPath, body) {
    return new Promise((resolve, reject) => {
        const data = body ? JSON.stringify(body) : null;
        const req = http.request(API + urlPath, {
            method,
            headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {},
            timeout: 120000,
        }, (res) => {
            const chunks = [];
            res.on('data', (c) => chunks.push(c));
            res.on('end', () => {
                const text = Buffer.concat(chunks).toString('utf8');
                try {
                    resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
                } catch (e) {
                    resolve({ status: res.statusCode, json: null, text: text.slice(0, 200) });
                }
            });
        });
        req.on('timeout', () => req.destroy(new Error('请求超时')));
        req.on('error', reject);
        if (data) req.write(data);
        req.end();
    });
}

function sleep(ms) {
    return new Promise((r) => setTimeout(r, ms));
}

async function uploadAsset(file) {
    const buf = fs.readFileSync(file);
    const boundary = '----sgcityfigure' + Date.now();
    const mime = file.endsWith('.png') ? 'image/png' : 'image/jpeg';
    const head = Buffer.from('--' + boundary + '\r\nContent-Disposition: form-data; name="file"; filename="'
        + path.basename(file) + '"\r\nContent-Type: ' + mime + '\r\n\r\n', 'utf8');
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
        req.on('error', reject);
        req.write(body);
        req.end();
    });
}

async function waitJob(id) {
    for (let i = 0; i < 900; i += 1) {
        const r = await request('GET', '/api/jobs/' + id);
        const job = r.json;
        if (job.status === 'succeeded' || job.status === 'completed') return job;
        if (job.status === 'failed' || job.status === 'cancelled') {
            throw new Error('任务失败：' + (job.error || job.status));
        }
        await sleep(2000);
    }
    throw new Error('任务超时：' + id);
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
 * 立绘提示词。
 *
 * <p>结构：先钉死画风（引用参考图的笔触、配色、光），再钉死「谁」（性别、装备、气质、
 * 面部、姿势），最后钉死构图（全身、留边、不写字）。顺序不能换：画风放前面，
 * 人物描述放后面，模型更可能把两者都画出来。
 */
function buildPrompt(hero, seed) {
    const camp = CAMP_LOOK[hero.camp] || CAMP_LOOK['群'];
    const identity = IDENTITY[hero.id];
    // 身份优先于职业：class.json 的 6 档是玩法定位，历史上同档的人穿戴差得很远。
    const outfit = identity ? IDENTITY_LOOK[identity] : (CLASS_LOOK[hero.classId] || CLASS_LOOK.guard);
    const starr = STARR_LOOK[hero.id] ? ' ' + STARR_LOOK[hero.id] : '';
    const female = FEMALE.has(hero.id);
    const body = female
        ? 'a woman of the Three Kingdoms era, elegant and resolute, flowing sleeves'
        : 'a man of the Three Kingdoms era, strong and weathered';

    if (REF_MODE === 'figure') {
        // 参考图模式下脸、姿态、背景都交给参考图：提示词里再写脸型/发型/姿势，
        // 模型会照文字重画，等于把熟悉的长相改掉了——这一轮只允许改穿戴。
        return [
            '<Picture 1> is a Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
            'Redraw the SAME character shown in <Picture 1> as a full body standing character illustration, in that IDENTICAL style and with that IDENTICAL face:',
            'keep exactly the same face, age, facial hair, skin tone, body build, stance and background;',
            'change ONLY the clothing and the headwear to this: ' + outfit + starr + '.',
            'outfit colour scheme: ' + (identity === 'ruler' ? 'imperial ochre yellow, deep crimson and heavy gold trim, imperial colours rather than plain faction colours' : camp) + ';',
            'overall presence: ' + (TIER_PRESENCE[hero.aptitudeTier] || TIER_PRESENCE[1]) + '.',
            'thick visible oil brush strokes, same muted grey-green and warm lantern palette, same soft misty light, same rendering of skin and cloth.',
            'Full body visible from head to toe with margins on all sides, feet near the bottom edge.',
            'No text, no signature, no border, no frame, no watermark.',
        ].join(' ');
    }

    const tier = TIER_LOOK[hero.aptitudeTier] || TIER_LOOK[1];
    const face = female
        ? pick(['a calm oval face, fine features, hair ornaments, clean shaven', 'a spirited round face, hair in a double coil, faint smile, clean shaven'], seed, 5)
        : pick(FACES, seed, 5);
    const pose = female
        ? pick(['standing straight facing the viewer, hands folded calmly in front', 'standing at a slight three quarter angle, sleeve resting on the hilt of a sword'], seed, 7)
        : pick(POSES, seed, 7);
    const backdrop = pick(BACKDROPS, seed, 11);

    return [
        '<Picture 1> is a Chinese national style thick impasto oil painting (visible brush strokes, muted grey-green mountains, warm orange lantern light, dark ink tiled roofs, soft misty atmosphere).',
        'Paint the Three Kingdoms ' + (female ? 'heroine' : 'general') + ' ' + hero.name + ' as a full body standing character illustration in that IDENTICAL style:',
        'thick visible oil brush strokes, same muted grey-green and warm lantern palette, same soft misty light, same rendering of skin and cloth.',
        'Subject: ' + body + ', wearing ' + camp + ', ' + cls + '.',
        'Presence: ' + tier + '.',
        'Face: ' + face + '.',
        'Pose: ' + pose + '.',
        'Background: ' + backdrop + '.',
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
    console.log('目标 ' + todo.length + ' / 全部 ' + targets.length + '，尺寸 ' + W + 'x' + H + '，步数 ' + STEPS);
    if (DRY || todo.length === 0) {
        return;
    }

    let styleRefId = null;
    if (REF_MODE === 'figure') {
        console.log('参考图模式 figure：逐人用自己的旧立绘当参考，只改穿戴，保留长相');
    } else {
        styleRefId = await uploadAsset(STYLE_REF);
        console.log('画风参考图已上传：' + styleRefId);
    }

    let done = 0;
    for (const hero of todo) {
        const out = path.join(outDir, hero.id + '.png');
        if (!FORCE && fs.existsSync(out) && fs.statSync(out).size > 2000) {
            console.log('跳过 ' + hero.id + '（已有）');
            continue;
        }
        const seed = seedOf(hero.id);
        let refId = styleRefId;
        if (REF_MODE === 'figure') {
            const oldFigure = path.join(FIG_REF_DIR, hero.id + '.png');
            if (!fs.existsSync(oldFigure)) {
                console.log(hero.id + ' 缺旧立绘参考图，跳过：' + oldFigure);
                continue;
            }
            try {
                refId = await uploadAsset(oldFigure);
            } catch (e) {
                console.log(hero.id + ' 参考图上传失败：' + e.message);
                continue;
            }
        }
        const body = {
            mode: 'edit',
            prompt: buildPrompt(hero, seed),
            width: W,
            height: H,
            steps: STEPS,
            generation_area: 'requested',
            seed: seed % 2000000,
            conditions: [{ asset_id: refId }],
        };
        const started = Date.now();
        const submitted = await request('POST', '/api/jobs', body);
        if (!submitted.json || !submitted.json.id) {
            console.log(hero.id + ' 提交失败：' + JSON.stringify(submitted.json || submitted.text));
            continue;
        }
        try {
            const job = await waitJob(submitted.json.id);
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

main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
});
