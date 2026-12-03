// M8 美术装包：把 gen-m8-art.cjs 生成到暂存区的角色图装入 role bundle，
// 并同步 doc/assets/asset-manifest.json 与 config bundle 的 asset-manifest。
//
// 只装已经生成且哈希有效的 PNG；不覆盖已有非占位资源，仍走 Cocos meta/UUID 规则。
//
// 用法：node tools/asset-pipeline/sgcity/install-m8-art.cjs [--dry]
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const ROOT = path.resolve(__dirname, '..', '..', '..');
const STAGE = path.resolve(process.env.SGCITY_ART_STAGE || 'E:/youxiworkspace/.workbuddy/art-review/m8');
const ROLE = path.join(ROOT, 'app', 'assets', 'bundles', 'role');
const CONFIG = path.join(ROOT, 'app', 'assets', 'bundles', 'config');
const MANIFEST = path.join(ROOT, 'doc', 'assets', 'asset-manifest.json');
const RUNTIME_MANIFEST = path.join(CONFIG, 'asset-manifest.json');
const DRY = process.argv.includes('--dry');

function sha256(file) {
    return crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
}

function uuidFor(artId, file) {
    const hex = crypto.createHash('sha256')
        .update(`sgcity-m8:${artId}:${file}`).digest('hex').slice(0, 32);
    return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-a${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}

function dirMeta(dirName, uuid) {
    return { ver: '1.2.0', importer: 'directory', imported: true, uuid, files: [], subMetas: {}, userData: {} };
}

function imageMeta(uuid, displayName) {
    return {
        ver: '1.0.27', importer: 'image', imported: true, uuid,
        files: ['.json', '.png'],
        subMetas: {
            '6c48a': {
                importer: 'texture', uuid: uuid + '@6c48a', displayName,
                id: '6c48a', name: 'texture',
                userData: {
                    wrapModeS: 'repeat', wrapModeT: 'repeat', minfilter: 'linear',
                    magfilter: 'linear', mipfilter: 'none', anisotropy: 0, isUuid: true,
                    imageUuidOrDatabaseUri: uuid, visible: false,
                },
                ver: '1.0.22', imported: true, files: ['.json'], subMetas: {},
            },
        },
        userData: { type: 'texture', fixAlphaTransparencyArtifacts: false, hasAlpha: true, redirect: uuid + '@6c48a' },
    };
}

function writeJson(file, value) {
    if (DRY) return;
    fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`);
}

function main() {
    const manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8'));
    const heroes = JSON.parse(fs.readFileSync(path.join(ROOT, 'shared-config', 'sgcity', 'hero.json'), 'utf8'));
    let installed = 0;

    manifest.roles = manifest.roles || {};
    for (const hero of heroes) {
        const artId = hero.artId || hero.id;
        // 生成器用 hero.id 命名；同时兼容早期按 artId 命名的暂存文件。
        let src = path.join(STAGE, 'icon', `${hero.id}-icon.png`);
        if (!fs.existsSync(src)) src = path.join(STAGE, 'icon', `${artId}-icon.png`);
        if (!fs.existsSync(src)) continue;
        const bytes = fs.readFileSync(src);
        if (bytes.length < 1000 || bytes.slice(0, 4).toString('hex') !== '89504e47') continue;
        const destDir = path.join(ROLE, artId);
        const dest = path.join(destDir, 'icon.png');
        const existing = manifest.roles[artId];
        if (existing && existing.icon && !existing.iconPlaceholder && fs.existsSync(path.join(ROOT, existing.icon))) {
            continue;
        }
        if (!DRY) {
            fs.mkdirSync(destDir, { recursive: true });
            const dirMetaPath = path.join(ROLE, `${artId}.meta`);
            if (!fs.existsSync(dirMetaPath)) writeJson(dirMetaPath, dirMeta(artId, uuidFor(artId, '.dir')));
            fs.copyFileSync(src, dest);
            const uuid = uuidFor(artId, 'icon.png');
            const metaPath = path.join(destDir, 'icon.png.meta');
            if (!fs.existsSync(metaPath)) writeJson(metaPath, imageMeta(uuid, `${hero.name} icon`));
        }
        const hash = sha256(src);
        manifest.roles[artId] = {
            ...(manifest.roles[artId] || {}),
            icon: `role/${artId}/icon.png`,
            iconBytes: bytes.length,
            iconSha256: hash,
            iconPlaceholder: false,
            iconSource: 'ai',
            placeholder: false,
            source: 'ai',
        };
        installed += 1;
    }

    // 运行时清单只保留客户端需要的字段，和 doc 清单同源。
    const runtime = {
        version: manifest.version,
        contractVersion: manifest.contractVersion,
        roles: {},
        skills: manifest.skills,
    };
    for (const [id, entry] of Object.entries(manifest.roles)) {
        // 单机口径：运行时清单只保留本地资源键，不写入远程图床字段（R-01 防再生成）。
        runtime.roles[id] = {
            icon: entry.icon,
            iconLocal: entry.icon || null,
            card: entry.card,
            battle: entry.battle,
            placeholder: entry.placeholder,
            source: entry.source,
        };
    }

    console.log(`[install-m8-art] 新装/更新 ${installed} 张角色图标`);
    writeJson(MANIFEST, manifest);
    writeJson(RUNTIME_MANIFEST, runtime);
}

main();
