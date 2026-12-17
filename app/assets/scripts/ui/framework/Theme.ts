import { Color } from 'cc';

/**
 * 主题模式：默认跟随微信/系统明暗（auto），也可在设置页手动切换。
 */
export type ThemeMode = 'auto' | 'light' | 'dark';
export type ResolvedTheme = 'light' | 'dark';

const STORAGE_KEY = 'sgcity.themeMode';

interface WxThemeApi {
    getAppBaseInfo?: () => { theme?: string };
    getSystemInfoSync?: () => { theme?: string };
    onThemeChange?: (cb: (res: { theme?: string }) => void) => void;
    getStorageSync?: (key: string) => unknown;
    setStorageSync?: (key: string, value: unknown) => void;
}

/**
 * 动态表面色板（全部 Color 对象原地 `.set()` 更新，组件无需重新引用）。
 *
 * <p>采用「无边线 · 色块分层」语言：
 * - 浅色（月白青瓷）：云雾底纱 `#E3ECE9` → 素白主卡 `#FFFFFF` → 淡青内嵌/次按钮 `#E7F0ED` → 碧玉激活 `#23746E` → 丹砂主按钮 `#C94A3D`
 * - 深色（墨青夜瓷）：夜瓷底纱 `#0F181B` → 深青主卡 `#1B292E` → 雅青内嵌/次按钮 `#26393F` → 碧玉激活 `#2B847C` → 朱印主按钮 `#D95548`
 */
export const ThemeColors = {
    scrimBg: new Color(227, 236, 233, 232),
    titleBarBg: new Color(248, 252, 250, 246),
    cardBg: new Color(255, 255, 255, 255),
    insetBg: new Color(231, 240, 237, 255),
    recessBg: new Color(221, 233, 229, 255),
    btnNormalBg: new Color(231, 240, 237, 255),
    btnNormalText: new Color(28, 102, 96, 255),
    btnPrimaryBg: new Color(201, 74, 61, 255),
    tabActiveBg: new Color(35, 116, 110, 255),
    tabInactiveBg: new Color(231, 240, 237, 255),
    cardShadow: new Color(20, 48, 48, 16),
    modalMask: new Color(18, 34, 36, 152),
    toastBg: new Color(28, 72, 68, 244),
    hudSurface: new Color(248, 252, 250, 238),
    hudChipBg: new Color(231, 240, 237, 240),
    white: new Color(255, 255, 255, 255),
    warmGoldBar: new Color(214, 166, 84, 255),
};

const LIGHT_SURFACE = {
    scrimBg: [227, 236, 233, 232],
    titleBarBg: [248, 252, 250, 246],
    cardBg: [255, 255, 255, 255],
    insetBg: [231, 240, 237, 255],
    recessBg: [221, 233, 229, 255],
    btnNormalBg: [231, 240, 237, 255],
    btnNormalText: [28, 102, 96, 255],
    btnPrimaryBg: [201, 74, 61, 255],
    tabActiveBg: [35, 116, 110, 255],
    tabInactiveBg: [231, 240, 237, 255],
    cardShadow: [20, 48, 48, 16],
    modalMask: [18, 34, 36, 152],
    toastBg: [28, 72, 68, 244],
    hudSurface: [248, 252, 250, 238],
    hudChipBg: [231, 240, 237, 240],
    warmGoldBar: [214, 166, 84, 255],
} as const;

const DARK_SURFACE = {
    scrimBg: [14, 22, 25, 240],
    titleBarBg: [22, 34, 38, 246],
    cardBg: [27, 41, 46, 255],
    insetBg: [38, 57, 63, 255],
    recessBg: [20, 31, 35, 255],
    btnNormalBg: [43, 64, 71, 255],
    btnNormalText: [222, 239, 236, 255],
    btnPrimaryBg: [217, 85, 72, 255],
    tabActiveBg: [43, 132, 124, 255],
    tabInactiveBg: [35, 52, 58, 255],
    cardShadow: [0, 0, 0, 62],
    modalMask: [4, 10, 12, 198],
    toastBg: [40, 100, 95, 246],
    hudSurface: [22, 34, 38, 238],
    hudChipBg: [38, 57, 63, 242],
    warmGoldBar: [228, 180, 96, 255],
} as const;

type SyncFn = (resolved: ResolvedTheme) => void;
type ChangeListener = (resolved: ResolvedTheme, mode: ThemeMode) => void;

const syncHooks: SyncFn[] = [];
const listeners = new Set<ChangeListener>();

let currentMode: ThemeMode = 'auto';
let resolvedTheme: ResolvedTheme = 'light';
let systemWatched = false;

function getWx(): WxThemeApi | undefined {
    return (globalThis as unknown as { wx?: WxThemeApi }).wx;
}

/** 读取微信或浏览器系统主题（默认浅色）。 */
export function detectSystemTheme(): ResolvedTheme {
    const wx = getWx();
    try {
        const raw = wx?.getAppBaseInfo?.()?.theme ?? wx?.getSystemInfoSync?.()?.theme;
        if (raw === 'dark') return 'dark';
        if (raw === 'light') return 'light';
    } catch {
        // 非微信环境忽略。
    }
    try {
        const mm = (globalThis as unknown as { matchMedia?: (q: string) => { matches: boolean } }).matchMedia;
        if (mm && mm('(prefers-color-scheme: dark)').matches) return 'dark';
    } catch {
        // 无 DOM 环境忽略。
    }
    return 'light';
}

function readStoredMode(): ThemeMode {
    const wx = getWx();
    try {
        const raw = wx?.getStorageSync?.(STORAGE_KEY);
        if (raw === 'auto' || raw === 'light' || raw === 'dark') return raw;
    } catch {
        // 忽略存储读取失败。
    }
    try {
        const ls = (globalThis as unknown as { localStorage?: { getItem(k: string): string | null } }).localStorage;
        const raw = ls?.getItem(STORAGE_KEY);
        if (raw === 'auto' || raw === 'light' || raw === 'dark') return raw;
    } catch {
        // 忽略。
    }
    return 'auto';
}

function writeStoredMode(mode: ThemeMode): void {
    const wx = getWx();
    try {
        wx?.setStorageSync?.(STORAGE_KEY, mode);
    } catch {
        // 忽略。
    }
    try {
        const ls = (globalThis as unknown as { localStorage?: { setItem(k: string, v: string): void } }).localStorage;
        ls?.setItem(STORAGE_KEY, mode);
    } catch {
        // 忽略。
    }
}

/** 兼容无头测试里的精简 Color mock（可能无 .set 方法）。 */
export function setColor(c: Color, r: number, g: number, b: number, a = 255): void {
    if (typeof c.set === 'function') {
        c.set(r, g, b, a);
    } else {
        c.r = r;
        c.g = g;
        c.b = b;
        c.a = a;
    }
}

function applySurfaceColors(theme: ResolvedTheme): void {
    const src = theme === 'dark' ? DARK_SURFACE : LIGHT_SURFACE;
    (Object.keys(src) as Array<keyof typeof LIGHT_SURFACE>).forEach((key) => {
        const [r, g, b, a] = src[key];
        setColor(ThemeColors[key], r, g, b, a);
    });
    for (const fn of syncHooks) {
        fn(theme);
    }
}

function resolveMode(mode: ThemeMode): ResolvedTheme {
    return mode === 'auto' ? detectSystemTheme() : mode;
}

function watchSystemTheme(): void {
    if (systemWatched) return;
    systemWatched = true;
    const wx = getWx();
    try {
        wx?.onThemeChange?.((res) => {
            if (currentMode !== 'auto') return;
            const next: ResolvedTheme = res?.theme === 'dark' ? 'dark' : 'light';
            if (next !== resolvedTheme) {
                resolvedTheme = next;
                applySurfaceColors(next);
                listeners.forEach((cb) => cb(next, currentMode));
            }
        });
    } catch {
        // 忽略。
    }
    try {
        const mm = (globalThis as unknown as {
            matchMedia?: (q: string) => { matches: boolean; addEventListener?: (e: string, cb: () => void) => void };
        }).matchMedia;
        mm?.('(prefers-color-scheme: dark)')?.addEventListener?.('change', () => {
            if (currentMode !== 'auto') return;
            const next = detectSystemTheme();
            if (next !== resolvedTheme) {
                resolvedTheme = next;
                applySurfaceColors(next);
                listeners.forEach((cb) => cb(next, currentMode));
            }
        });
    } catch {
        // 忽略。
    }
}

/** 初始化主题状态（幂等，自动监听微信与系统主题变更）。 */
export function initTheme(): void {
    currentMode = readStoredMode();
    resolvedTheme = resolveMode(currentMode);
    applySurfaceColors(resolvedTheme);
    watchSystemTheme();
    (globalThis as unknown as { __sgSetTheme?: (m: ThemeMode) => ResolvedTheme }).__sgSetTheme = (m: ThemeMode) => {
        setThemeMode(m);
        return resolvedTheme;
    };
}

/** 注册色板同步回调（供 Ui.ts / inkstyle.ts 挂载，避免循环依赖）。 */
export function registerPaletteSync(fn: SyncFn): void {
    syncHooks.push(fn);
    fn(resolvedTheme);
}

/** 设置主题模式并立即生效、落盘、通知页面重绘。 */
export function setThemeMode(mode: ThemeMode): void {
    currentMode = mode;
    writeStoredMode(mode);
    const next = resolveMode(mode);
    resolvedTheme = next;
    applySurfaceColors(next);
    listeners.forEach((cb) => cb(next, currentMode));
}

export function getThemeMode(): ThemeMode {
    return currentMode;
}

export function getResolvedTheme(): ResolvedTheme {
    return resolvedTheme;
}

export function isDarkTheme(): boolean {
    return resolvedTheme === 'dark';
}

export function themeModeLabel(mode: ThemeMode = currentMode): string {
    if (mode === 'light') return '浅色（月白青瓷）';
    if (mode === 'dark') return '深色（墨青夜瓷）';
    return `跟随微信（当前${resolvedTheme === 'dark' ? '深色' : '浅色'}）`;
}

/** 订阅主题切换（返回取消订阅函数）。 */
export function onThemeChanged(cb: ChangeListener): () => void {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
}

// 模块加载时立即初始化一次，确保首帧即匹配微信当前主题。
initTheme();
