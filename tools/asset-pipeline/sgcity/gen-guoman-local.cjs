/** 按清单在本机 H3 生成新样稿，不覆盖已有原稿或自动入包。Node 22+。 */
const path = require('node:path');
const fs = require('node:fs');
const { setTimeout: wait } = require('node:timers/promises');
const rows = require('./guoman-portraits.json');
const base = 'http://127.0.0.1:8633';

async function request(route, options) {
    const result = await fetch(base + route, { redirect: 'error', signal: AbortSignal.timeout(120000), ...options });
    if (!result.ok) throw Error(route + ' HTTP ' + result.status);
    return result;
}

async function generate(row, dir) {
    const target = path.join(dir, row.file);
    if (fs.existsSync(target)) return;
    const jobPath = target + '.job.json';
    let job;
    if (fs.existsSync(jobPath)) {
        job = JSON.parse(fs.readFileSync(jobPath, 'utf8'));
    } else {
        const form = new FormData();
        const ref = fs.readFileSync(path.join(dir, row.reference));
        form.append('file', new Blob([ref], { type: 'image/png' }), 'reference.png');
        const asset = await (await request('/api/assets', { method: 'POST', body: form })).json();
        const body = {
            mode: 'edit', width: 1664, height: 2496, steps: 6, generation_area: 'native',
            seed: row.seed, prompt: row.prompt, conditions: [{ asset_id: asset.id }],
        };
        const result = await (await request('/api/jobs', {
            method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
        })).json();
        if (!result.id) throw Error('服务未返回任务编号');
        job = { id: result.id, ...body };
        fs.writeFileSync(jobPath, JSON.stringify(job, null, 2), { flag: 'wx' });
    }
    console.log(row.name, job.id);
    for (let i = 0; i < 300; i++) {
        await wait(3000);
        const current = await (await request('/api/jobs/' + job.id)).json();
        if (['failed', 'cancelled', 'interrupted'].includes(current.status)) throw Error(current.error || current.status);
        if (!['succeeded', 'completed'].includes(current.status)) continue;
        const bytes = Buffer.from(await (await request(current.image_url)).arrayBuffer());
        if (bytes.readUInt32BE(0) !== 0x89504e47) throw Error('输出格式异常');
        fs.writeFileSync(target, bytes, { flag: 'wx' });
        return;
    }
    throw Error('等待超时，再次运行可继续查询同一任务');
}

async function run() {
    const [dir, ...ids] = process.argv.slice(2);
    if (!dir || !ids.length) throw Error('用法：node gen-guoman-local.cjs 原稿目录 h10003 H001 ...');
    for (const id of ids) {
        const row = rows.find(r => r.id === id);
        if (!row?.reference) throw Error(id + ' 无本地生成方案或属于已审原图');
        await generate(row, dir);
    }
}
run().catch(e => { console.error(e.message); process.exitCode = 1; });
