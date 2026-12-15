#!/usr/bin/env node
// 远程高清立绘 · 视觉取证（测试脚手架，仓库外，不进 git）
//
// 默认直接走公网真链路：https://yebinceshi.top/sgcity/<version>/<path>
// 由服务器自己供图，客户端代码路径与线上完全一致。
// 服务器还没上传该版本时，用 SGCITY_INTERCEPT=1 让 CDP 的 Fetch 域把同一个地址
// 回源到本地待上传目录——URL、清单内容、字节都与将来上服务器完全一致。
//
// 另外为了能在测试档里看到「清单内但尚未招募」的武将，
// 临时把构建产物里 GALLERY_ART_IDS 的队首插一位（只改构建产物，不改仓库源码）。
'use strict';
const fs = require('fs');
const path = require('path');
const { spawn } = require('child_process');

const CHROME = 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const PORT = Number(process.env.SGCITY_CDP_PORT || 9335);
const BASE = (process.env.SGCITY_WEB_URL || 'http://127.0.0.1:8900/') + '?debug=1';
const WT = process.env.SGCITY_WORKTREE || 'E:/youxiworkspace/game-sg/.worktrees/huajuan-batch1';
const WEB_ROOT = WT + '/app/build/web-mobile';
const PAYLOAD_ROOT = WT + '/app/build/sgcity-hd';
const BUILT_MANIFEST = WEB_ROOT + '/assets/config/import/dd/ddc839b9-5c9d-49de-be05-184810fa614e.json';
const REPO_MANIFEST = WT + '/app/assets/bundles/config/remote-portraits.json';
const INDEX_JS = WEB_ROOT + '/assets/main/index.js';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchJson(url, tries = 40) {
    for (let i = 0; i < tries; i += 1) {
        try {
            const res = await fetch(url);
            if (res.ok) return await res.json();
        } catch (e) { /* 浏览器还没起来 */ }
        await sleep(500);
    }
    throw new Error('等不到 ' + url);
}

class Cdp {
    constructor(ws) {
        this.ws = ws;
        this.id = 0;
        this.pending = new Map();
        this.handlers = new Map();
        ws.addEventListener('message', (ev) => {
            const msg = JSON.parse(ev.data);
            if (msg.id && this.pending.has(msg.id)) {
                const { resolve, reject } = this.pending.get(msg.id);
                this.pending.delete(msg.id);
                if (msg.error) reject(new Error(JSON.stringify(msg.error)));
                else resolve(msg.result);
            } else if (msg.method) {
                const h = this.handlers.get(msg.method);
                if (h) h(msg.params);
            }
        });
    }
    send(method, params) {
        this.id += 1;
        const id = this.id;
        return new Promise((resolve, reject) => {
            this.pending.set(id, { resolve, reject });
            this.ws.send(JSON.stringify({ id, method, params: params || {} }));
        });
    }
    on(method, handler) { this.handlers.set(method, handler); }
}

function patchBuiltManifest() {
    if (!fs.existsSync(BUILT_MANIFEST + '.bak')) fs.copyFileSync(BUILT_MANIFEST, BUILT_MANIFEST + '.bak');
    const built = JSON.parse(fs.readFileSync(BUILT_MANIFEST, 'utf8'));
    const manifest = JSON.parse(fs.readFileSync(REPO_MANIFEST, 'utf8'));
    built[5][0][2] = manifest;
    fs.writeFileSync(BUILT_MANIFEST, JSON.stringify(built), 'utf8');
    return manifest;
}

function patchGalleryHead(artId) {
    if (!fs.existsSync(INDEX_JS + '.bak')) fs.copyFileSync(INDEX_JS, INDEX_JS + '.bak');
    const src = fs.readFileSync(INDEX_JS, 'utf8');
    const key = 'GALLERY_ART_IDS",[';
    const i = src.indexOf(key);
    if (i < 0) throw new Error('没找到 GALLERY_ART_IDS 字面量');
    const at = i + key.length;
    if (src.slice(at, at + 12).indexOf('"' + artId + '"') >= 0) return 'already';
    const out = src.slice(0, at) + '"' + artId + '",' + src.slice(at);
    fs.writeFileSync(INDEX_JS, out, 'utf8');
    return 'patched';
}

async function main() {
    const outDir = process.argv[2];
    fs.mkdirSync(outDir, { recursive: true });
    const manifest = patchBuiltManifest();
    const galleryArtId = process.env.SGCITY_GALLERY_ART_ID || '10035';
    console.log('清单版本', manifest.version, '条目', Object.keys(manifest.entries).length, '画廊补丁', patchGalleryHead(galleryArtId));

    const profile = process.env.SGCITY_CHROME_PROFILE || (process.env.TEMP || 'E:/youxiworkspace/_tmp') + '/sgcity-hd-proof-profile';
    const chrome = spawn(CHROME, [
        '--remote-debugging-port=' + PORT,
        '--user-data-dir=' + profile,
        '--window-size=390,844',
        '--window-position=0,0',
        '--no-first-run',
        '--no-default-browser-check',
        '--disable-features=Translate,MediaRouter',
        '--hide-scrollbars',
        '--disable-background-timer-throttling',
        '--disable-backgrounding-occluded-windows',
        '--disable-renderer-backgrounding',
        '--app=' + BASE,
    ], { detached: true, stdio: 'ignore' });
    chrome.unref();

    await fetchJson('http://127.0.0.1:' + PORT + '/json/version');
    const targets = await fetchJson('http://127.0.0.1:' + PORT + '/json/list');
    const page = targets.find((t) => t.type === 'page');
    const ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((resolve, reject) => {
        ws.addEventListener('open', resolve);
        ws.addEventListener('error', () => reject(new Error('ws 连接失败')));
    });
    const cdp = new Cdp(ws);
    await cdp.send('Page.enable');
    await cdp.send('Runtime.enable');
    await cdp.send('Log.enable');

    const served = [];
    // 默认不回源：服务器上就有这一版，直接走公网才是线上真链路。
    const INTERCEPT = process.env.SGCITY_INTERCEPT === '1';
    if (INTERCEPT) cdp.on('Fetch.requestPaused', (p) => {
        const url = p.request.url;
        const m = url.match(/\/sgcity\/([^/]+)\/(.+)$/);
        let file = null;
        if (m) {
            const cand = path.join(PAYLOAD_ROOT, m[1], m[2]);
            if (fs.existsSync(cand)) file = cand;
        }
        if (!file) {
            served.push('404 ' + url);
            cdp.send('Fetch.fulfillRequest', {
                requestId: p.requestId, responseCode: 404,
                responseHeaders: [{ name: 'Content-Type', value: 'text/plain' }],
                body: Buffer.from('not found').toString('base64'),
            });
            return;
        }
        served.push('200 ' + url + ' (' + fs.statSync(file).size + 'B)');
        cdp.send('Fetch.fulfillRequest', {
            requestId: p.requestId, responseCode: 200,
            responseHeaders: [
                { name: 'Content-Type', value: 'image/jpeg' },
                { name: 'Access-Control-Allow-Origin', value: '*' },
                { name: 'Cache-Control', value: 'public, max-age=31536000, immutable' },
            ],
            body: fs.readFileSync(file).toString('base64'),
        });
    });
    if (INTERCEPT) await cdp.send('Fetch.enable', { patterns: [{ urlPattern: 'https://yebinceshi.top/sgcity/*', requestStage: 'Request' }] });

    const consoleLines = [];
    cdp.on('Runtime.consoleAPICalled', (p) => {
        const text = (p.args || []).map((a) => (a.value !== undefined ? String(a.value) : (a.description || a.type))).join(' ');
        consoleLines.push(p.type + ' ' + text);
    });
    cdp.on('Log.entryAdded', (p) => consoleLines.push('LOG-' + p.entry.level + ' ' + p.entry.text));
    cdp.on('Runtime.exceptionThrown', (p) => {
        const d = p.exceptionDetails || {};
        const txt = (d.exception && (d.exception.description || d.exception.value)) || d.text || 'unknown';
        consoleLines.push('EXCEPTION ' + txt);
        console.error('[未捕获异常] ' + txt);
    });

    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await cdp.send('Page.navigate', { url: BASE });
    await sleep(2000);

    const evaluate = async (expr) => {
        const r = await cdp.send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true });
        if (r.exceptionDetails) return 'EXC ' + ((r.exceptionDetails.exception && r.exceptionDetails.exception.description) || r.exceptionDetails.text);
        return r.result && r.result.value;
    };
    const shot = async (name) => {
        const s = await cdp.send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false });
        const file = path.join(outDir, name);
        fs.writeFileSync(file, Buffer.from(s.data, 'base64'));
        console.log('shot', file, fs.statSync(file).size);
    };
    const probe = async (tag) => {
        const v = await evaluate("(function(){try{var ccx=globalThis.cc; return 'frames='+(ccx&&ccx.director?ccx.director.getTotalFrames():'no-cc');}catch(e){return 'err '+e.message;}})()");
        console.log('probe', tag, v);
    };
    const click = async (x, y, wait) => {
        await cdp.send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
        await sleep(60);
        await cdp.send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
        await sleep(wait || 1200);
    };
    const dumpTree = (nodeName) => evaluate("(function(){try{var um=globalThis.__sgcity.uiManager; var out=[]; function walk(n,d){if(!n||d>10)return; if(n.name==='" + nodeName + "'){out.push((n.children||[]).map(function(c){var sp=c.getComponent&&c.getComponent('cc.Sprite');return c.name+(c.active?'':'(hidden)')+(sp&&sp.spriteFrame?('+'+sp.spriteFrame.texture.width+'x'+sp.spriteFrame.texture.height):'');}).join(' | '));} (n.children||[]).forEach(function(c){walk(c,d+1);});} function roots(){var r=[]; var v=um.getOpened?um.getOpened('heroDetail'):null; if(v&&v.root)r.push(v.root); if(v&&v.node)r.push(v.node); return r;} roots().forEach(function(rt){walk(rt,0);}); return JSON.stringify(out);}catch(e){return 'err '+e.message;}})()");

    console.log('handle', await evaluate("new Promise(function(res){var t=0;var iv=setInterval(function(){t+=250; if(globalThis.__sgcity){clearInterval(iv);res('ready');} else if(t>30000){clearInterval(iv);res('timeout');}},250);})"));

    // 打开周仓（初始拥有、画卷内）的详情页
    console.log('openDetail', await evaluate("(function(){try{var s=globalThis.__sgcity.app.session; var uid=Object.keys(s.state.heroes).filter(function(k){return s.state.heroes[k].heroId==='H001';})[0]; if(!uid) return 'no-hero'; globalThis.__sgcity.nav().openHeroDetail({heroUid:uid}); return 'opened '+uid;}catch(e){return 'err '+e.message;}})()"));
    await sleep(4000);
    await probe('详情页');
    await shot('hd-01-详情-周仓-本地兜底.png');

    // 「查看立绘」→ 画卷队首是临时插进去的陈到（清单内、尚未招募）
    await click(315, 458, 8000);
    // 画卷开在周仓（8/37），往前翻到队首陈到（1/37）
    for (let i = 0; i < 7; i += 1) {
        await click(82, 761, 1800);
    }
    await sleep(2500);
    await probe('画卷打开后');
    console.log('gallery', await evaluate("(function(){try{var um=globalThis.__sgcity.uiManager; var v=um.getOpened?um.getOpened('heroDetail'):null; var root=v&&(v.root||v.node); var out=[]; function walk(n,d){if(!n||d>12)return; if(n.name==='gallery-mask'){out.push((n.children||[]).map(function(c){var lb=c.getComponent&&c.getComponent('cc.Label'); return c.name+(lb?(':'+lb.string):'')+(c.active?'':'(hidden)');}).join(' | '));} (n.children||[]).forEach(function(c){walk(c,d+1);});} walk(root,0); return JSON.stringify(out);}catch(e){return 'err '+e.message;}})()"));
    await probe('远程图到位后');
    console.log('galleryArt', await dumpTree('portrait-stage'));
    await shot('hd-02a-画卷-陈到-远程高清-即时.png');
    await sleep(3000);
    await shot('hd-02b-画卷-陈到-远程高清-等3秒.png');
    // 强制焦点 + 制造输入事件，看画布是否重绘
    try { await cdp.send('Emulation.setFocusEmulationEnabled', { enabled: true }); } catch (e) { console.log('focus emu 不可用'); }
    await cdp.send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: 195, y: 500 });
    await sleep(1500);
    await shot('hd-02c-画卷-陈到-远程高清-聚焦后.png');
    await cdp.send('Emulation.setDeviceMetricsOverride', { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
    await sleep(2500);
    await shot('hd-02d-画卷-陈到-远程高清-重排后.png');
    console.log('visibility', await evaluate('JSON.stringify({vis:document.visibilityState, hidden:document.hidden, w:innerWidth, h:innerHeight})'));
    const probeExpr = "(function(){try{var ccx=globalThis.cc; return 'frames='+(ccx&&ccx.director?ccx.director.getTotalFrames():'no-cc')+' raf='+(globalThis.__rafProbe||0)+' canvas='+(()=>{var c=document.querySelector('canvas'); return c? c.width+'x'+c.height:'none';})();}catch(e){return 'err '+e.message;}})()";
    console.log('probe1', await evaluate(probeExpr));
    console.log('rafStart', await evaluate("(function(){globalThis.__rafProbe=0; var f=function(){globalThis.__rafProbe++; requestAnimationFrame(f);}; requestAnimationFrame(f); return 'started';})()"));
    await sleep(2500);
    console.log('probe2', await evaluate(probeExpr));
    const durl = await evaluate("(function(){try{var c=document.querySelector('canvas'); return c.toDataURL('image/png');}catch(e){return 'err '+e.message;}})()");
    console.log('canvasDataUrl len', String(durl).length);
    if (typeof durl === 'string' && durl.startsWith('data:image')) {
        fs.writeFileSync(path.join(outDir, 'canvas-dump.png'), Buffer.from(durl.split(',')[1], 'base64'));
        console.log('canvas dump 已保存');
    }

    fs.writeFileSync(path.join(outDir, 'console.log'), consoleLines.join('\n'), 'utf8');
    fs.writeFileSync(path.join(outDir, 'served.txt'), served.join('\n'), 'utf8');
    console.log('--- 服务端回源 ---');
    console.log(served.join('\n') || '(无)');
    console.log('--- 远程高清相关控制台 ---');
    console.log(consoleLines.filter((l) => /远程高清|attach gallery|attach hero/.test(l)).join('\n') || '(无)');
    ws.close();
    try { process.kill(chrome.pid); } catch (e) { /* 已退 */ }
}
main().catch((e) => { console.error(e.stack || e.message); process.exit(1); });
