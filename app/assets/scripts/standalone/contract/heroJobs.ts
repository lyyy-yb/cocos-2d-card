/** 武将的 jobId 同时是唯一的普通武器类别。classId 仅负责战法与成长。 */
export const heroJobs = {
    blade:   { job:'刀将', name:'战刀', armor:'iron' },
    spear:   { job:'枪将', name:'枪矛', armor:'iron' },
    halberd: { job:'戟将', name:'战戟', armor:'iron' },
    shield:  { job:'护卫', name:'盾牌', armor:'iron' },
    heavy:   { job:'力士', name:'重兵', armor:'iron' },
    sword:   { job:'统帅', name:'佩剑', armor:'iron' },
    bow:     { job:'弓箭手', name:'弓弩', armor:'cloth' },
    feather: { job:'谋士', name:'羽扇', armor:'cloth' },
    fan:     { job:'方士', name:'符扇', armor:'cloth' },
    staff:   { job:'术师', name:'法杖', armor:'cloth' },
    needle:  { job:'医师', name:'针匣', armor:'cloth' },
} as const;

export type JobId = keyof typeof heroJobs;
export const jobIds = Object.keys(heroJobs) as JobId[];
export const tacticNames: Readonly<Record<string, string>> = {
    guard:'守御', warrior:'破阵', archer:'远射', strategist:'策攻', ranger:'追击', healer:'支援',
};

/** 同一分支沿用技能标识和数值，按兵器展示招式。 */
export function techniqueName(job: JobId, id: string, fallback: string): string {
    if (id === 'skill-prof-lightcav-1' && job === 'spear') return '追风连刺';
    if (id === 'skill-prof-lightcav-1' && job === 'blade') return '追风连斩';
    if (id === 'skill-prof-spear-1') {
        if (job === 'blade') return '破阵劈';
        if (job === 'spear') return '破阵突刺';
        if (job === 'halberd') return '破阵戟';
    }
    if (id === 'skill-prof-spear-3') {
        if (job === 'blade') return '无双绝斩';
        if (job === 'spear') return '无双绝刺';
    }
    return fallback;
}
