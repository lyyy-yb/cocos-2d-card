/** 已有首领各用本人立绘。暂缺本章兵种立绘的守军复用同类型步卒、弓手或力士。 */
export function guardArt(id: string | number): string {
    const key = String(id);
    return /^sgc0[2-8]0[123]$/.test(key) ? 'sgc01' + key.slice(-2) : key;
}
