#!/usr/bin/env node
// 首发禁止项扫描（改造计划 §9.3）：对构建产物逐条检索联网线特征，命中即失败。
//
// 用法：node tools/asset-pipeline/check-sgcity-release.cjs <构建产物目录>
//
// 为什么扫产物而不是扫引用链：Cocos 把 assets/ 下所有脚本打进所在 bundle，不按引用裁剪——
// 旧脚本只要还在 assets/ 下就会进包，入口没有引用也一样。产物是唯一可信的最终状态。
// 本脚本与体积门禁（check-sgcity-size.cjs）一起构成提审前的产物检查，两条都过才允许提审。
'use strict';

const fs = require('fs');
const path = require('path');

const target = process.argv[2];
if (!target || !fs.existsSync(target)) {
    console.error('用法：node tools/asset-pipeline/check-sgcity-release.cjs <构建产物目录>');
    process.exit(2);
}

/** 命中即失败的特征。正则对文件全文（UTF-8 文本文件）匹配；二进制文件跳过文本匹配、只查文件名。 */
const PATTERNS = [
    // 旧网络栈：模块名、协议生成代码、传输层
    { re: /protobufjs|ProtobufCodec|JsonCodec|unwrapProtoFrame/, why: '旧协议栈' },
    { re: /HotUpdater|hotupdate|gen-hotupdate/, why: '热更' },
    { re: /ProtoWsTransport|WebSocketClient|WS_SUBPROTOCOL|subscribePush/, why: '旧 WebSocket' },
    { re: /GameApi|GrowthApi|Wave1Api|Wave2Api|SocialApi|CommerceApi|HttpClient|ApiEnvelope|AuthToken|NetworkConfig/, why: '旧 API 层' },
    { re: /ConfigService|configVersion|clientPackageVersion|verifyAgainstServer/, why: '旧配置加载器（新配置走 standalone/data）' },
    // BattleView 已从本规则移除：单机切片自己的战斗页就叫 BattleView（standalone/ui/BattleView.ts，
    // 继承 UIBase、只读 battleEngine 事件）。旧联网页面的真正特征是下面这些联网专属页面；
    // 只按类名一刀切会把单机战斗页误判成联网残留（第二批集成实测）。
    { re: /LobbyView|BattleScreen|ReplayScreen|PlotScreen|TaskView|RankView|ArenaView|MailView|ShopView|ChatView|FriendsView|SocialView|EquipmentView|CardDetailView|DungeonView|TowerBossView|ActivityView|BenefitsView|ArenaSettleView|NetStatusView/, why: '旧联网页面' },
    { re: /StandaloneApp|TitleView/, why: '【自检】新入口应存在（反向规则，missing 时失败）', inverted: true },
    // 旧产品方向：登录、区服、社交、商业化
    { re: /serverList|initLord|saveFormation|手机号|选服|区服/, why: '登录与选服' },
    { re: /requestMidasPayment|virtualPay|月卡|VIP|充值|商城|元宝/, why: '支付与商城' },
    // 英文词加边界：引擎压缩代码里 charAt 之类会误命中裸 "chat"
    { re: /\b(chat|friend|friends|arena|mailbox|worldBoss|gacha)\b|公会|世界Boss|签到|敏感词/, why: '社交与服务端玩法' },
    // 服务端地址与开发残留
    { re: /https?:\/\/(127\.0\.0\.1|localhost|10\.0\.2\.2|8\.145\.55\.171)/, why: '写死的服务端地址' },
    { re: /\/api\//, why: '服务端 REST 路径' },
    { re: /sg_test|devPhone|19000000000/, why: '开发账号残留' },
    { re: /youxiworkspace|E:\\\\|E:\//, why: '写死的本机路径' },
];

const INVERTED = PATTERNS.filter((p) => p.inverted);
const TEXTUAL = PATTERNS.filter((p) => !p.inverted);
/** *.js/*.json 才做文本匹配；png/webp/atlas/bin 等二进制不做（Spine 图集是文本但不含这些特征）。 */
const TEXT_EXT = new Set(['.js', '.json', '.html', '.css', '.xml', '.atlas', '.txt', '.plist']);

function walk(dir, out) {
    for (const name of fs.readdirSync(dir).sort()) {
        const abs = path.join(dir, name);
        const st = fs.statSync(abs);
        if (st.isDirectory()) {
            walk(abs, out);
        } else {
            out.push(abs);
        }
    }
    return out;
}

const files = walk(target, []);
const hits = [];
let textFiles = 0;
for (const file of files) {
    const ext = path.extname(file).toLowerCase();
    if (!TEXT_EXT.has(ext)) {
        continue;
    }
    const raw = fs.readFileSync(file, 'utf8');
    // 构建产物可能带 BOM；按文件逐条正则匹配
    textFiles++;
    for (const p of TEXTUAL) {
        if (p.re.test(raw)) {
            const rel = path.relative(target, file);
            const m = raw.match(p.re);
            hits.push(`${rel}: 命中「${p.why}」→ ${JSON.stringify((m && m[0] || '').slice(0, 40))}`);
        }
    }
}
for (const p of INVERTED) {
    const found = files.some((file) => {
        const ext = path.extname(file).toLowerCase();
        return TEXT_EXT.has(ext) && p.re.test(fs.readFileSync(file, 'utf8'));
    });
    if (!found) {
        hits.push(`未找到「${p.why}」——新入口没有进包？`);
    }
}

if (hits.length > 0) {
    console.error(`[禁止项][FAIL] ${hits.length} 处命中（扫了 ${files.length} 个文件，其中 ${textFiles} 个做了文本匹配）：`);
    for (const h of hits.slice(0, 40)) {
        console.error(`  - ${h}`);
    }
    if (hits.length > 40) {
        console.error(`  …其余 ${hits.length - 40} 条略`);
    }
    process.exit(1);
}
console.log(`[禁止项][OK] ${files.length} 个文件（文本匹配 ${textFiles} 个）零命中，新入口特征在包内`);
