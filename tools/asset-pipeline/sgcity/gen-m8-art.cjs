// M8 美术生成：用本地 MiniMax-H3-Image 服务给 180 名武将补角色图。
//
// 只做可恢复、可限量、可 dry-run 的批生成；生成物落到暂存区，不直接改 bundle。
// 装包走既有 install-sgcity 流程，避免绕过资源清单/哈希/UUID 规则。
//
// 用法：
//   node tools/asset-pipeline/sgcity/gen-m8-art.cjs --kind icon --limit 4
//   node tools/asset-pipeline/sgcity/gen-m8-art.cjs --kind card --all --workers 4
//   node tools/asset-pipeline/sgcity/gen-m8-art.cjs --kind icon --dry
const fs = require('fs');
const path = require('path');
const http = require('http');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const CONFIG = path.join(ROOT, 'shared-config', 'sgcity');
const STAGE = path.resolve(process.env.SGCITY_ART_STAGE || 'E:/youxiworkspace/.workbuddy/art-review/m8');
const API = process.env.SGCITY_IMAGE_API || 'http://127.0.0.1:8633';
const args = process.argv.slice(2);
const DRY = args.includes('--dry');
const ALL = args.includes('--all');
const KIND = argValue('--kind') || 'icon';
const LIMIT = ALL ? Infinity : Number(argValue('--limit') || 4);

function argValue(name) {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : undefined;
}

function request(method, urlPath, body) {
    return new Promise((resolve, reject) => {
        const data = body ? JSON.stringify(body) : null;
        const req = http.request(`${API}${urlPath}`, {
            method,
            headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {},
            timeout: 30000,
        }, (res) => {
            let text = '';
            res.on('data', (chunk) => { text += chunk; });
            res.on('end', () => {
                try {
                    resolve({ status: res.statusCode, json: text ? JSON.parse(text) : null });
                } catch (e) {
                    reject(new Error(`非 JSON 响应 ${res.statusCode}: ${text.slice(0, 200)}`));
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
    return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitJob(id) {
    for (let i = 0; i < 120; i += 1) {
        const r = await request('GET', `/api/jobs/${id}`);
        const job = r.json;
        if (job.status === 'succeeded' || job.status === 'completed') return job;
        if (job.status === 'failed' || job.status === 'cancelled') throw new Error(`任务失败：${job.error || job.status}`);
        await sleep(2000);
    }
    throw new Error(`任务超时：${id}`);
}

function promptFor(hero, kind) {
    const camp = hero.camp || '群';
    const tier = hero.aptitudeTier || 1;
    const rarity = ['低阶', '低阶', '中阶', '高阶', '传说'][tier - 1] || '低阶';
    const base = `Chinese Three Kingdoms game character ${hero.name}, ${camp} faction, ${rarity} general, `;
    if (kind === 'icon') return `${base}square portrait icon, head and shoulders, clean dark background, simple game UI icon, high contrast, no text`;
    if (kind === 'card') return `${base}full portrait card art, dramatic pose, fantasy historical costume, dark cinematic background, no text`;
    if (kind === 'battle') return `${base}battle sprite concept, full body, action pose, dark battlefield background, no text`;
    throw new Error(`未知美术类型 ${kind}`);
}

async function main() {
    const heroes = JSON.parse(fs.readFileSync(path.join(CONFIG, 'hero.json'), 'utf8'));
    const manifestPath = path.join(ROOT, 'doc', 'assets', 'asset-manifest.json');
    const manifest = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    // 只看清单里 iconSource !== 'ai' 的武将；已经生成并装包的不再重复。
    const missing = heroes.filter((hero) => manifest.roles?.[hero.artId]?.iconSource !== 'ai');
    const targets = missing.slice(0, LIMIT);
    const outDir = path.join(STAGE, KIND);
    fs.mkdirSync(outDir, { recursive: true });
    console.log(`目标 ${targets.length}/${missing.length} 张，类型 ${KIND}，输出 ${path.relative(ROOT, outDir)}`);
    if (DRY) return;

    let generatedCount = 0;
    for (const hero of targets) {
        const id = hero.id;
        const outFile = path.join(outDir, `${id}-${KIND}.png`);
        if (fs.existsSync(outFile) && fs.statSync(outFile).size > 0) {
            console.log(`跳过 ${id}（已有）`);
            continue;
        }
        const body = {
            prompt: promptFor(hero, KIND),
            width: KIND === 'icon' ? 256 : 512,
            height: KIND === 'icon' ? 256 : 768,
            steps: 2,
            mode: 't2i',
            seed: Number(String(id).replace(/\D/g, '').slice(-6)) || 1,
        };
        const submitted = await request('POST', '/api/jobs', body);
        if (submitted.status !== 200 && submitted.status !== 201 && submitted.status !== 202) {
            throw new Error(`提交失败 ${id}: ${JSON.stringify(submitted.json)}`);
        }
        const done = await waitJob(submitted.json.id);
        const imagePath = done.image_url.split('?')[0];
        const image = await new Promise((resolve, reject) => {
            http.get(`${API}${imagePath}`, (res) => {
                const chunks = [];
                res.on('data', (c) => chunks.push(c));
                res.on('end', () => resolve(Buffer.concat(chunks)));
            }).on('error', reject);
        });
        if (image.length < 1000 || image.slice(0, 4).toString('hex') !== '89504e47') {
            throw new Error(`下载的不是 PNG：${id} ${image.length}B ${image.slice(0, 80).toString()}`);
        }
        fs.writeFileSync(outFile, image);
        generatedCount += 1;
        console.log(`生成 ${id} ${hero.name} → ${path.basename(outFile)} ${image.length}B`);
    }
    console.log(`本轮完成 ${generatedCount} 张；再次运行可继续生成剩余目标。`);
}

main().catch((error) => {
    console.error(error.stack || error.message);
    process.exit(1);
});
