const fs = require('fs');

const file = 'E:/youxiworkspace/game-sg/app/assets/scripts/standalone/ui/heroBiographies.ts';
const source = fs.readFileSync(file, 'utf8');
const heroes = JSON.parse(fs.readFileSync('E:/youxiworkspace/game-sg/shared-config/sgcity/hero.json', 'utf8'));
const e3ol = JSON.parse(fs.readFileSync('E:/youxiworkspace/_tmp/bio-sources-e3ol-full.json', 'utf8'));
const wiki = JSON.parse(fs.readFileSync('E:/youxiworkspace/_tmp/bio-sources-wiki.json', 'utf8'));
const manual = JSON.parse(fs.readFileSync('E:/youxiworkspace/_tmp/bio-sources-manual.json', 'utf8'));

const byId = new Map(heroes.map((h) => [h.id, h]));
const e3ById = new Map(e3ol.map((x) => [x.id, x]));
const wikiById = new Map(wiki.filter((x) => x.extract).map((x) => [x.id, x]));
const manualById = new Map(manual.map((x) => [x.id, x]));

const PLACEHOLDER = /^(暂无资料|暂无相关记载|无资料|-|—)+$/;
const valid = (s) => {
  const v = clean(s);
  const bare = v.replace(/[，。！？；：、（）《》“”『』「」·—-]/g, '');
  return !!v && !PLACEHOLDER.test(v) && bare.length >= 4
    && !/重定向|消歧义|可能指|可以指|本连结/.test(v)
    && !/^《[^》]*$/.test(v)
    && !/^《[^》]+》[。！？；]?$/.test(v);
};

function clean(s) {
  return (s || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&amp;/g, '&')
    .replace(/\s+/g, '')
    .replace(/[◆●]/g, '')
    .replace(/，(?=[。！？；])/g, '')
    .replace(/[。！？]{2,}/g, (m) => m[0])
    .replace(/^[，。；：]+/, '');
}

function closeQuotes(s) {
  let out = s;
  const pairs = [['“', '”'], ['『', '』'], ['「', '」']];
  for (const [open, closeChar] of pairs) {
    const opens = out.split(open).length - 1;
    const closes = out.split(closeChar).length - 1;
    if (opens > closes) out += closeChar.repeat(opens - closes);
  }
  return out;
}

function splitSentences(text) {
  const raw = clean(text);
  const out = [];
  let buf = '';
  let depth = 0;
  for (let i = 0; i < raw.length; i += 1) {
    const ch = raw[i];
    if (ch === '“' || ch === '『' || ch === '「') depth += 1;
    else if (ch === '”' || ch === '』' || ch === '」') depth = Math.max(0, depth - 1);
    buf += ch;
    const next = raw[i + 1] || '';
    const boundary = /[。！？]/.test(ch) && (depth === 0 || /[”』」]/.test(next));
    if (boundary && depth === 0) {
      out.push(buf);
      buf = '';
    } else if (boundary) {
      buf += next;
      depth -= 1;
      i += 1;
      out.push(buf);
      buf = '';
    }
  }
  if (buf) out.push(buf);
  return out.filter(valid).filter((s) => !/重定向|消歧义|可能指|本连结/.test(s));
}

function takeSentences(text, seen, target) {
  const picked = [];
  let n = 0;
  for (const s of splitSentences(text)) {
    if (seen.has(s)) continue;
    if (n === 0 && s.length > target + 36) continue;
    if (n > 0 && n + s.length > target + 24) break;
    picked.push(s);
    seen.add(s);
    n += s.length;
    if (n >= target) break;
  }
  if (!picked.length) {
    const raw = clean(text);
    const limit = Math.min(raw.length, target + 12);
    const balancedBooks = (s) => s.split('《').length === s.split('》').length;
    const commas = [];
    for (let i = 0; i < limit; i += 1) {
      if (raw[i] === '，' && balancedBooks(raw.slice(0, i))) commas.push(i);
    }
    let cut = commas.filter((i) => i >= Math.floor(target * 0.5)).pop() ?? limit;
    if (!balancedBooks(raw.slice(0, cut))) {
      const open = raw.indexOf('《');
      cut = commas.filter((i) => i < open).pop() ?? 0;
    }
    const s = closeQuotes(raw.slice(0, cut).replace(/[，、；：]$/, '') + (cut < raw.length || !/[。！？]$/.test(raw) ? '。' : ''));
    if (valid(s) && !seen.has(s)) {
      picked.push(s);
      seen.add(s);
    }
  }
  return closeQuotes(picked.join(''));
}

function escapeTs(s) {
  return s.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

const eol = source.includes('\r\n') ? '\r\n' : '\n';
const lines = source.split(eol);
let count = 0;
const usedSources = { yanyi: 0, e3History: 0, wiki: 0, manual: 0 };

const out = lines.map((line) => {
  const m = /^(    ([A-Za-z0-9]+): ')(.*)('(, \/\/ .+)?)$/.exec(line);
  if (!m) return line;
  const h = byId.get(m[2]);
  if (!h) throw new Error('hero not found ' + m[2]);
  const original = m[3];
  const seen = new Set(original.split(/[。！？；]/).filter(valid));
  const e3 = e3ById.get(h.id);
  let body = '';
  let label = '';

  if (e3 && valid(e3.yanyi)) {
    body = takeSentences(e3.yanyi, seen, 56);
    label = '按《演义》，';
    usedSources.yanyi += 1;
    if (valid(e3.comment)) {
      const comment = takeSentences(e3.comment, seen, 24);
      if (comment) body += comment;
    }
  } else if (e3 && valid(e3.history)) {
    body = takeSentences(e3.history, seen, 64);
    label = '据史传，';
    usedSources.e3History += 1;
    if (valid(e3.comment)) {
      const comment = takeSentences(e3.comment, seen, 20);
      if (comment) body += comment;
    }
  } else if (wikiById.has(h.id) && valid(wikiById.get(h.id).extract)) {
    body = takeSentences(wikiById.get(h.id).extract, seen, 64);
    label = '据史传，';
    usedSources.wiki += 1;
  } else if (manualById.has(h.id) && valid(manualById.get(h.id).text)) {
    body = takeSentences(manualById.get(h.id).text, seen, 64);
    label = '据史传，';
    usedSources.manual += 1;
  } else {
    throw new Error('no source for ' + h.id + ' ' + h.name);
  }

  const text = original + label + body;
  if (PLACEHOLDER.test(body)) throw new Error('placeholder source for ' + h.id + ' ' + h.name);
  count += 1;
  return m[1] + escapeTs(text) + m[4];
});

if (count !== heroes.length) throw new Error('hero count ' + count);
const header = '/** 演义小传：首句取游戏原有演义场景，后半按《演义》或史传资料总结生平；按武将主键索引，避免串传。 */';
out[0] = header;
fs.writeFileSync(file, out.join(eol), 'utf8');
console.log('built', count, 'sourced biographies', JSON.stringify(usedSources));
