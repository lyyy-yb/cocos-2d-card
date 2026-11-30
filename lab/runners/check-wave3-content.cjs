#!/usr/bin/env node
/**
 * 波 3 商业化内容 + 活动 3 模板门禁（纯 lab，不依赖 serve 业务实现）。
 *
 * 覆盖：
 *  - commercial.json 字段/类型/价格/币种/dropId/限购/VIP/月卡口径；
 *  - provisional 1/2/5/7 的价格与 dropId 锚点不漂移；
 *  - activity-template.json 三模板（SIGNIN/ACCUMULATE/EXCHANGE）参数与 claimed 位图；
 *  - 商业化/活动词条可解析且类型正确，drop 只含货币 key；
 *  - const.payment.enabled=0 / minor.daily_recharge_limit=0 默认关；
 *  - 并发/幂等负向用例契约（lab/fixtures/wave3-negative/cases.json）。
 *
 * 用法：node lab/runners/check-wave3-content.cjs
 */
'use strict';

const fs = require('fs');
const path = require('path');
const { ROOT, saveReport } = require('./lib/runner-utils.cjs');

const load = (f) => JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', f), 'utf8'));
const commercial = load('commercial.json');
const activity = load('activity-template.json');
const term = load('term.json');
const drop = load('drop.json');
const signin = load('signin.json');
const constRows = load('const.json').rows;
const negative = JSON.parse(fs.readFileSync(
  path.join(ROOT, 'lab/fixtures/wave3-negative/cases.json'), 'utf8'));

const termById = new Map(term.rows.map((r) => [r.id, r]));
const dropById = new Map(drop.rows.map((r) => [r.id, r]));
const CURRENCY_KEYS = new Set(['coin', 'silver', 'stamina', 'diamond']);
const TYPES = new Set(['RECHARGE', 'FIRST_RECHARGE', 'MONTH_CARD', 'GIFT_PACK', 'VIP']);
// 波 3b 在 9 字段末尾追加可选 descTerm；前 9 字段必须与 CommercialDef 一致。
const ROW_FIELDS = ['id', 'type', 'nameTerm', 'price', 'currency', 'dropId', 'limit', 'vipLevel', 'days', 'descTerm'];
const ANCHORS = {
  1: { type: 'FIRST_RECHARGE', price: 600, dropId: 9911, limit: 1, vipLevel: 0, days: 0 },
  2: { type: 'RECHARGE', price: 600, dropId: 9911, limit: 0, vipLevel: 0, days: 0 },
  5: { type: 'MONTH_CARD', price: 3000, dropId: 9913, limit: 0, vipLevel: 0, days: 0 },
  7: { type: 'VIP', price: 9800, dropId: 9916, limit: 0, vipLevel: 1, days: 30 },
};
const NEW_DROP_IDS = [9920, 9921, 9922, 9923, 9924, 9925, 9926, 9927, 9928, 9929,
  9931, 9932, 9933, 9934, 9941, 9942, 9943];

const checks = [];
const check = (name, ok, detail) => checks.push({ name, ok: !!ok, detail });

/** 递归收集对象里某个字段的全部取值（用于嵌套 tier.nameTerm / dropId）。 */
function collect(obj, key, out = []) {
  if (Array.isArray(obj)) {
    obj.forEach((v) => collect(v, key, out));
  } else if (obj && typeof obj === 'object') {
    if (Object.prototype.hasOwnProperty.call(obj, key)) out.push(obj[key]);
    Object.values(obj).forEach((v) => collect(v, key, out));
  }
  return out;
}

/** 递归收集对象里出现过的所有 key（用于负向用例 relatedConfig 字段校验）。 */
function deepKeys(obj, out = new Set()) {
  if (Array.isArray(obj)) {
    obj.forEach((v) => deepKeys(v, out));
  } else if (obj && typeof obj === 'object') {
    for (const [k, v] of Object.entries(obj)) {
      out.add(k);
      deepKeys(v, out);
    }
  }
  return out;
}

function resolveTerm(id, expectType, where) {
  const t = termById.get(id);
  check(`${where} termId=${id} 可解析`, !!t, t ? t.zh : 'term.json 中不存在');
  if (t) check(`${where} termId=${id} 类型为 ${expectType}`, t.type === expectType, `实际 ${t.type}`);
}

function resolveDrop(id, where) {
  const d = dropById.get(id);
  check(`${where} dropId=${id} 存在且非空`, !!d && Array.isArray(d.items) && d.items.length > 0,
    d ? JSON.stringify(d.items) : 'drop.json 中不存在');
  if (d) {
    check(`${where} dropId=${id} 仅含货币 key`,
      d.items.every((it) => CURRENCY_KEYS.has(it.key) && Number(it.count) > 0),
      JSON.stringify(d.items));
  }
}

// --- 商业化商品表 -------------------------------------------------------
check('commercial 表名为 commercial', commercial.table === 'commercial', commercial.table);
const cRows = commercial.rows || [];
check('commercial 至少 7 行', cRows.length >= 7, `rows=${cRows.length}`);
const cIds = cRows.map((r) => r.id);
check('commercial id 唯一', new Set(cIds).size === cIds.length, cIds.join(','));

for (const r of cRows) {
  const at = `商品 ${r.id}`;
  check(`${at} 字段顺序与 CommercialDef 一致`,
    Object.keys(r).join(',') === ROW_FIELDS.join(','), Object.keys(r).join(','));
  check(`${at} type 合法`, TYPES.has(r.type), r.type);
  check(`${at} price 为正整数`, Number.isSafeInteger(r.price) && r.price > 0, `price=${r.price}`);
  check(`${at} currency=CNY`, r.currency === 'CNY', r.currency);
  check(`${at} limit/vipLevel/days 非负`,
    r.limit >= 0 && r.vipLevel >= 0 && r.days >= 0,
    `limit=${r.limit} vip=${r.vipLevel} days=${r.days}`);
  check(`${at} nameTerm 非 0`, r.nameTerm > 0, `nameTerm=${r.nameTerm}`);
  resolveTerm(r.nameTerm, 'FEATURE_NAME', at);
  resolveDrop(r.dropId, at);
  if (r.type === 'VIP') {
    check(`${at} VIP 必须配 vipLevel>0`, r.vipLevel > 0, `vipLevel=${r.vipLevel}`);
  } else {
    check(`${at} 非 VIP 不得配 vipLevel`, r.vipLevel === 0, `vipLevel=${r.vipLevel}`);
  }
  if (r.type === 'MONTH_CARD') {
    check(`${at} 月卡 days=0 走自然月`, r.days === 0, `days=${r.days}`);
  }
}

// provisional 锚点：MiniMax 集成测试写死了 1/2/5/7，改了就是合并态红。
for (const [id, want] of Object.entries(ANCHORS)) {
  const r = cRows.find((x) => x.id === Number(id));
  check(`provisional 锚点商品 ${id} 存在`, !!r, id);
  if (!r) continue;
  const actual = {
    type: r.type, price: r.price, dropId: r.dropId,
    limit: r.limit, vipLevel: r.vipLevel, days: r.days,
  };
  check(`provisional 锚点商品 ${id} 未漂移`,
    JSON.stringify(actual) === JSON.stringify(want),
    `实际 ${JSON.stringify(actual)} 期望 ${JSON.stringify(want)}`);
}

// --- 活动 3 模板 --------------------------------------------------------
check('activity-template 表名为 activityTemplate', activity.table === 'activityTemplate', activity.table);
const aRows = activity.rows || [];
const expectTypes = ['SIGNIN', 'ACCUMULATE', 'EXCHANGE'];
check('活动模板恰好 3 行', aRows.length === 3, `rows=${aRows.length}`);
check('活动模板类型为 SIGNIN/ACCUMULATE/EXCHANGE',
  expectTypes.every((t) => aRows.some((r) => r.type === t)),
  aRows.map((r) => r.type).join(','));
const configIds = aRows.map((r) => r.configId);
check('活动 configId 唯一', new Set(configIds).size === configIds.length, configIds.join(','));
// 波 6 签到合并落地：SIGNIN 翻 1（活动页委托 SigninService，见 wave5-signin-merge-plan）；
// ACCUMULATE/EXCHANGE 仍 0——enabled=0 = 只登记参数、不注册实例（ActivityTemplateBootstrap 冻结口径）。
check('活动模板 enabled：SIGNIN=1（合并已落地），ACCUMULATE/EXCHANGE=0（只登记不注册）',
  aRows.every((r) => r.enabled === (r.type === 'SIGNIN' ? 1 : 0)),
  aRows.map((r) => `${r.type}:${r.enabled}`).join(','));

for (const r of aRows) {
  const at = `活动 ${r.type}`;
  check(`${at} params 存在`, !!r.params && typeof r.params === 'object', typeof r.params);
  check(`${at} activityId 带期号`, /^[A-Z]+_\d{6}$/.test(r.activityId || ''), r.activityId);
  const s = Date.parse(r.window && r.window.start);
  const e = Date.parse(r.window && r.window.end);
  check(`${at} 时间窗合法`, Number.isFinite(s) && Number.isFinite(e) && e > s,
    `${r.window && r.window.start} -> ${r.window && r.window.end}`);
  resolveTerm(r.nameTerm, 'FEATURE_NAME', at);
  resolveTerm(r.descTerm, 'TASK_DESC', at);

  const bits = r.params && r.params.claimedBits;
  check(`${at} claimedBits 含第 0 位且无重复`,
    Array.isArray(bits) && bits[0] === 0 && new Set(bits).size === bits.length,
    JSON.stringify(bits));
  check(`${at} claimedBits 落在 0~6`,
    Array.isArray(bits) && bits.every((b) => Number.isInteger(b) && b >= 0 && b <= 6),
    JSON.stringify(bits));
}

const signinRow = aRows.find((r) => r.type === 'SIGNIN');
if (signinRow) {
  const p = signinRow.params;
  check('SIGNIN 复用 signin.json', p.source === 'signin.json', p.source);
  check('SIGNIN 自然日 00:00', p.resetHour === 0 && p.timeZone === 'Asia/Shanghai',
    `${p.resetHour} ${p.timeZone}`);
  check('SIGNIN 7 档与 signin.json 逐行一致',
    p.days.length === 7 && signin.rows.length === 7 && p.days.every((d, i) => {
      const s = signin.rows[i];
      return d.day === s.day && d.nameTerm === s.nameTerm
        && d.dropId === s.dropId && d.makeupCost === s.makeupCost;
    }), JSON.stringify(p.days.map((d) => d.day)));
}

const accumulateRow = aRows.find((r) => r.type === 'ACCUMULATE');
if (accumulateRow) {
  const p = accumulateRow.params;
  check('ACCUMULATE 进度来自已支付订单（分）',
    p.progressSource === 'COMMERCIAL_ORDER_PAID' && p.amountUnit === 'FEN',
    `${p.progressSource}/${p.amountUnit}`);
  check('ACCUMULATE 按 player 累计', p.accountScoped === false, String(p.accountScoped));
  const targets = p.tiers.map((t) => t.target);
  check('ACCUMULATE 档位锚点 600/3000/9800/19800',
    JSON.stringify(targets) === JSON.stringify([600, 3000, 9800, 19800]), targets.join(','));
  check('ACCUMULATE drop 9931~9934',
    JSON.stringify(p.tiers.map((t) => t.dropId)) === JSON.stringify([9931, 9932, 9933, 9934]),
    p.tiers.map((t) => t.dropId).join(','));
}

const exchangeRow = aRows.find((r) => r.type === 'EXCHANGE');
if (exchangeRow) {
  const p = exchangeRow.params;
  check('EXCHANGE 使用现网 coin 代币', p.currencyKey === 'coin', p.currencyKey);
  check('EXCHANGE 按 player 累计', p.accountScoped === false, String(p.accountScoped));
  const costs = p.tiers.map((t) => t.cost);
  check('EXCHANGE 消耗档位严格递增',
    costs.every((c, i) => i === 0 || c > costs[i - 1]), costs.join(','));
  check('EXCHANGE drop 9941~9943',
    JSON.stringify(p.tiers.map((t) => t.dropId)) === JSON.stringify([9941, 9942, 9943]),
    p.tiers.map((t) => t.dropId).join(','));
}

// 所有嵌套词条 / drop 引用都能解析（防止新增 tier 时漏配）。
for (const r of aRows) {
  // 签到 7 档沿用 signin.json 的历史词条类型 GACHA_NAME（不回改现网表），
  // 累充/兑换档位是本次新增，统一 FEATURE_NAME。
  const tierTermType = r.type === 'SIGNIN' ? 'GACHA_NAME' : 'FEATURE_NAME';
  for (const id of collect(r, 'nameTerm').filter((v) => v !== r.nameTerm)) {
    resolveTerm(id, tierTermType, `${r.type} 档位`);
  }
  for (const id of collect(r, 'dropId')) resolveDrop(id, `${r.type} 档位`);
}

// --- 支付 / 未成年人开关 ------------------------------------------------
const kv = new Map(constRows.map((r) => [r.key, Number(r.value)]));
check('const.payment.enabled=0（默认关）', kv.get('payment.enabled') === 0, kv.get('payment.enabled'));
check('const.minor.daily_recharge_limit=0（不写死限额）',
  kv.get('minor.daily_recharge_limit') === 0, kv.get('minor.daily_recharge_limit'));

// --- 新增 drop 号段 -----------------------------------------------------
for (const id of NEW_DROP_IDS) resolveDrop(id, '波3新增');

// --- 并发/幂等负向用例契约 ---------------------------------------------
const negCases = negative.cases || [];
check('负向用例至少 6 条', negCases.length >= 6, `cases=${negCases.length}`);
const negIds = negCases.map((c) => c.id);
check('负向用例 id 唯一', new Set(negIds).size === negIds.length, negIds.join(','));
const negRids = negCases.filter((c) => c.rid).map((c) => c.rid);
check('负向用例 rid 唯一', new Set(negRids).size === negRids.length, negRids.join(','));

for (const c of negCases) {
  const at = `负向 ${c.id}`;
  check(`${at} endpoint/method 齐全`, !!c.endpoint && !!c.method, `${c.method} ${c.endpoint}`);
  check(`${at} 有不变量声明`, c.expect && Object.keys(c.expect).length > 0, JSON.stringify(c.expect));
  check(`${at} 声明了防重复不变量`,
    Object.keys(c.expect || {}).some((k) => /Once|noSecond|replayed|noOrderPersisted|featureLocked/.test(k)),
    JSON.stringify(c.expect));
  if (c.rid) {
    check(`${at} 幂等用例 repeat>=2`, Number(c.repeat) >= 2, `repeat=${c.repeat}`);
  }
  const rel = c.relatedConfig;
  if (!rel || !rel.file || !Array.isArray(rel.fields) || rel.fields.length === 0) {
    check(`${at} relatedConfig 合法`, false, JSON.stringify(rel));
    continue;
  }
  let cfg;
  try {
    cfg = load(rel.file);
  } catch {
    check(`${at} relatedConfig 文件存在`, false, rel.file);
    continue;
  }
  const keys = deepKeys(cfg);
  check(`${at} relatedConfig 字段存在`, rel.fields.every((f) => keys.has(f)),
    rel.fields.filter((f) => !keys.has(f)).join(',') || rel.fields.join(','));
}

const ok = checks.every((c) => c.ok);
const result = {
  checkedAt: new Date().toISOString(),
  kind: 'wave3-commerce-content',
  ok,
  commercialRows: cRows.length,
  activityTemplates: aRows.map((r) => r.type),
  newDropIds: NEW_DROP_IDS.length,
  checks,
  reproduce: 'node lab/runners/check-wave3-content.cjs',
};
const file = saveReport('check-wave3-content', result);
for (const c of checks) console.log(`[波3] ${c.ok ? 'OK  ' : 'FAIL'} ${c.name}`);
console.log(`[波3] 报告 ${file}`);
if (!ok) process.exit(1);
