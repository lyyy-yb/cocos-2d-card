#!/usr/bin/env node
'use strict';
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { execFileSync } = require('child_process');

const BASE = (process.env.H3_BASE_URL || 'http://127.0.0.1:8633').replace(/\/+$/, '');
const STAGE = 'E:/youxiworkspace/_tmp/round4-ground-4mp';
const DST = 'e:/youxiworkspace/game-sg/app/assets/bundles/ui/atlas/bg-grid-ground.jpg';

const PROMPT = 'Strictly 90-degree flat orthographic top-down seamless game map ground texture of Late Han northern wilderness earth: dark weathered packed dirt, subtle mossy olive-brown winter grass tufts, scattered flat slate pebbles, faint wagon rut marks. Fine Chinese ink-and-color muted dark palette (#1c221d to #2c2a21), even flat ambient lighting with no directional shadows, no trees, no buildings, no characters, no torch, no grid lines, no text, seamless tileable surface.';

async function main() {
    fs.mkdirSync(STAGE, { recursive: true });
    const raw = path.join(STAGE, 'bg-grid-ground.png');
    if (!fs.existsSync(raw) || fs.statSync(raw).size < 5000) {
        const res = await fetch(`${BASE}/api/jobs`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ mode: 't2i', prompt: PROMPT, width: 2048, height: 2048, seed: 48001, steps: 6, generation_area: 'native' }),
        });
        const job = await res.json();
        if (!job?.id) throw new Error('No job id');
        for (;;) {
            const st = await (await fetch(`${BASE}/api/jobs/${job.id}`)).json();
            if (st.status === 'completed' && st.image_url) {
                const buf = Buffer.from(await (await fetch(`${BASE}${st.image_url}`)).arrayBuffer());
                fs.writeFileSync(raw, buf);
                break;
            }
            if (st.status === 'failed' || st.status === 'interrupted') throw new Error(st.error || st.status);
            await new Promise((r) => setTimeout(r, 1000));
        }
    }
    execFileSync('python', ['-c', `from PIL import Image; Image.open(r'${raw}').convert('RGB').resize((512,512), Image.Resampling.LANCZOS).save(r'${DST}', 'JPEG', quality=82, optimize=True)`]);
    const mp = `${DST}.meta`;
    if (!fs.existsSync(mp)) {
        const hex = crypto.createHash('sha256').update('sgcity-bg:bg-grid-ground').digest('hex').slice(0, 32);
        const uuid = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
        fs.writeFileSync(mp, JSON.stringify({
            ver: '1.0.27', importer: 'image', imported: true, uuid, files: ['.json', '.jpg'],
            subMetas: {
                '6c48a': {
                    importer: 'texture', uuid: `${uuid}@6c48a`, displayName: 'bg-grid-ground', id: '6c48a', name: 'texture',
                    userData: { wrapModeS: 'repeat', wrapModeT: 'repeat', minfilter: 'linear', magfilter: 'linear', mipfilter: 'none', anisotropy: 0, isUuid: true, imageUuidOrDatabaseUri: uuid, visible: false },
                    ver: '1.0.22', imported: true, files: ['.json'], subMetas: {},
                },
            },
            userData: { type: 'texture', hasAlpha: false, fixAlphaTransparencyArtifacts: false, redirect: `${uuid}@6c48a` },
        }, null, 2) + '\n');
    }
    console.log('GROUND_OK', Math.round(fs.statSync(DST).size / 1024) + 'KB');
}
main().catch((e) => { console.error(e); process.exit(1); });
