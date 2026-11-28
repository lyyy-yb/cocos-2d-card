import { assetManager, instantiate, Node, Prefab } from 'cc';

/**
 * Prefab 预载与按名绑定（样板约定，阶段 2 新页面一律沿用）。
 *
 * <p>分工：prefab 承载静态骨架（结构/尺寸/锚点/静态文本），代码承载动态数据与行为。
 * prefab 只含引擎组件（不挂自定义脚本），控制器按节点名绑定——美术在编辑器里
 * 换图/排版不改代码；命名约定：`tab:<code>` 页签、`btn:<action>` 动作、`body` 动态容器。
 */
const cache = new Map<string, Prefab>();

/** 启动期批量预载（build 里同步 instantiate 的前提）。 */
export async function preloadPrefabs(bundle: string, paths: string[]): Promise<void> {
  const b = await new Promise<import('cc').AssetManager.Bundle>((resolve, reject) => {
    assetManager.loadBundle(bundle, (err, bb) => (err || !bb ? reject(err) : resolve(bb)));
  });
  await Promise.all(paths.map((p) => new Promise<void>((resolve, reject) => {
    b.load(p, Prefab, (err, pf) => {
      if (err || !pf) {
        reject(err ?? new Error(`prefab ${p} 缺失`));
        return;
      }
      cache.set(pathOf(p), pf);
      resolve();
    });
  })));
}

function pathOf(p: string): string { return p.split('/').pop() ?? p; }

/** 同步实例化（必须已 preload）。 */
export function instantiatePrefab(name: string): Node {
  const pf = cache.get(name);
  if (!pf) {
    throw new Error(`prefab ${name} 未预载（先 preloadPrefabs）`);
  }
  return instantiate(pf);
}

/** 递归按名查找（精确名，含 `tab:hero` 这类带前缀名）。 */
export function findByName(root: Node, name: string): Node | null {
  if (root.name === name) {
    return root;
  }
  for (const c of root.children) {
    const hit = findByName(c, name);
    if (hit) {
      return hit;
    }
  }
  return null;
}

/** 按前缀收集（如 `tab:` → 所有页签节点）。 */
export function findByPrefix(root: Node, prefix: string): Node[] {
  const out: Node[] = [];
  const walk = (n: Node): void => {
    if (n.name.startsWith(prefix)) {
      out.push(n);
    }
    for (const c of n.children) {
      walk(c);
    }
  };
  walk(root);
  return out;
}
