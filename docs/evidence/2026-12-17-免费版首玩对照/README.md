# 涿郡、虎牢与赤壁的三组对照

2026-12-17 · [返回免费单机版体验优化计划](../../三国模拟城池-免费单机版体验优化计划-2026-12-17.md) · `feature/sgcity-all`，HEAD `ae99a2a4`，当时工作树有界面等未提交改动。此次用本地实际配置、[会话与战斗测试工具](../../../app/tests/sg-testkit.ts)在内存运行，未改变游戏规则。无玩家存档、微信触控或真人样本。

## 1. 涿郡能打过，玩家能否看出自己做对了什么

从新档首发五人出征，每条路线用 20 个起始时间，逐格行军。沿途战斗按脚本放技，受伤优先治关羽。抵达张角时复制同一个战前输入，对比不发指令和脚本放技。后者会等到敌人蓄力将尽时安排打断，其余手动技可用就放。两条路线都未在途中招将、换装、等恢复或注入资源。

| 路线 | 到达张角 | 关羽等级 | 战前余粮 / 沿途战数 / 用药中位数 | 无指令胜场与战后生命中位数 | 脚本放技胜场与战后生命中位数 |
| --- | --- | --- | --- | --- | --- |
| 经过草药格，不点烽火 | 20/20 | 5～6 | 41 / 3 / 2 | 20/20，42.8% | 20/20，76.7% |
| 经西、东两处烽火 | 20/20 | 3～5 | 39 / 2 / 1 | 20/20，40.1% | 20/20，74.6% |

两路线脚本放技均有 20 场发生打断。战后生命取引擎的全队剩余生命千分比。两路线的交战次数、等级也变了，不能据此判定点火会降低生命。首领胜负没有区分两种操作，剩余生命有明显差异。建议通过破招、首领护盾和战后反馈传递成就感。保留 [1～2 级教学对照](../2026-12-17-S1-战斗与经济/README.md)，另记走完全程的实际到场等级。

## 2. 虎牢换一件装备能否翻盘

固定首发五人加孙乾，六人各持一把环首刀，关羽另穿义勇皮甲、行军靴、义勇头盔。唯一变动是行军绑腿从周仓换给关羽。等级分组，未进阶，无词条，无强化。用测试存档直接装配到华雄战，战斗种子 1～20，均按脚本放技。

| 全队等级 | 周仓穿绑腿 | 关羽穿绑腿 | 关羽穿，另关闭义勇四件护盾效果 |
| --- | --- | --- | --- |
| 8 | 0/20 胜 | 0/20 胜 | 0/20 胜 |
| 9 | 0/20 胜 | 20/20 胜 | 20/20 胜 |
| 10 | 0/20 胜 | 20/20 胜 | 20/20 胜 |

穿到关羽身上确实凑齐四件。各组未观测到关羽获得护盾的事件，另外只在内存中关闭该四件效果，胜场也未变化。战报应分别列出“已穿齐”“本战触发”和换装后的实际结果。此处仍未分离攻防、速度、受击次序等原因。该样本从多种配装中选出，用作回归案例。首通虎牢前玩家是否能自然取得这些装备、练到这个等级，需另跑新档经济路线。

## 3. 赤壁能否靠战前准备或临场指挥破局

固定 13 级，直接装配周瑜战。每格为 **不发指令胜场 / 脚本放技胜场**，两项各跑 20 个战斗种子。换阵容是另一个实验组。

| 测试队伍 | 无准备，4 敌 | 仅东风，4 敌 | 仅清两船，2 敌 |
| --- | --- | --- | --- |
| 周仓、廖化、关羽、王平、吴普 | 0 / 0 | 0 / 0 | 0 / 0 |
| 关羽、王平、吴普、张飞、诸葛亮 | 0 / 0 | 0 / 0 | 20 / 20 |
| 张飞、诸葛亮、赵云、黄月英、夏侯惇、典韦 | 0 / 20 | 0 / 20 | 20 / 20 |

清船会移除对应舟师，全清后周瑜不再使用焚舟。东风在仍有火船时削弱焚舟。强队可用另一条打法，但后两队含五级酒馆武将，第一队裸装，三者都不能代替自然进度。应补“首发加一级酒馆候选、沿途所得装备”的真实路线，不能承诺清船必胜或东风无用。

### 补测一级酒馆人选与朋友同题挑战

下面三组均为默认首发五人加一名一级酒馆候选。每名武将携带相同装备，未进阶、无强化和词条。每格仍为无指令与脚本放技的各 20 战胜场。阵容和装备直接装配，未模拟招募、打造成本或沿途伤势。

| 队伍和每人装备 | 不准备 | 清一船 | 清一船并借东风 | 清两船 |
| --- | --- | --- | --- | --- |
| 13 级，孙乾，环首刀 | 0 / 0 | 0 / 0 | 0 / 0 | 20 / 20 |
| 13 级，韩当，环首刀 | 0 / 0 | 0 / 0 | 0 / 0 | 20 / 20 |
| 15 级，韩当，环首刀与义勇皮甲 | 0 / 0 | 0 / 20 | 20 / 20 | 20 / 20 |

最后一行可用于“赤壁留一船”。在同一阵容、等级和装备下，借风和手动指挥都能解题。前两行适合检验清船的价值。跨行等级和装备一起改变，不能单独归因于义勇皮甲或等级。

## 复测方法

在已安装项目依赖的 `app/` 下用 PowerShell 运行。脚本通过现有 rolldown 在内存加载 TypeScript，不写游戏文件。涿郡依次输出烽火数、关羽等级序列、两种胜场、实际打断场数、五项中位数与途中异常。虎牢依次输出穿戴者、胜场、关羽获盾事件数、关掉四件护盾后的胜场。赤壁依次输出编队、准备标记数、敌人数与两种胜场。若途中异常或出现缺值，应先核查路线，暂停引用中位数。

<details>
<summary>展开本次执行的复测脚本</summary>

```powershell
@'
import {rolldown} from 'rolldown';
const bundle=await rolldown({input:'tests/sg-testkit.ts', platform:'node', treeshake:true});
const {output}=await bundle.generate({format:'cjs',exports:'named'});
const kit={};
new Function('exports','module',output[0].code)(kit,{exports:kit});
const {config,playBattleTraced,bossBattleInit,newWorld,reopen}=kit;
const base=[[0,10],[0,9],[1,9],[2,9],[3,9],[4,9],[4,8],[5,8],[5,7],[6,7],[6,6],[6,5],[6,4],[7,4],[7,3],[7,2],[7,1],[8,1],[8,0]];
const lit=[...base.slice(0,4),[2,8],[2,9],...base.slice(4,12),[7,5],...base.slice(13)];
for(const route of [base,lit]){
 const stats=[];
 for(let i=0;i<20;i++){
   const {session:s}=newWorld({startNow:1764547200000+1000*i});
   const log={i, battles:0,med:0};
   stats.push(log);
   kit.expectOk(s.startExpedition('map-01'),'go');
   for(const [x,y] of route){
     const step=s.moveTo(x,y);
     if(!step.ok){log.error=step.code;break}
     if(step.value.eventId){
       const event=config.events.find(e=>e.id===step.value.eventId);
       if(!event.options.some(o=>s.chooseEventOption(o.id).ok))throw Error('event');
     }
     if(!step.value.settlementKey) continue;
     const init=s.nodeBattle();
     if(step.value.kind==='boss'){
       log.level=s.state.heroes['hero:h10001'].level;
       log.flags=s.state.expedition.flags.filter(e=>e.startsWith('zhuojun')).length;
       log.rations=s.state.expedition.rations;
       for(const mode of ['manual','auto']){
         const result=playBattleTraced(init,mode);log[mode]=result.summary.outcome;
         log[mode+'Hp']=result.summary.allyHpPermille;
         if(mode==='manual')log.int=result.events.filter(e=>e.type==='chargeInterrupt').length;
       }
       break;
     }
     const {summary,timeline}=playBattleTraced(init,'manual');
     log.battles++;
     kit.expectOk(s.settleBattle(step.value.settlementKey,summary,timeline),'battle');
     if(summary.outcome!=='win'){log.error='lost';break}
     heal:for(const uid of ['hero:h10001',...Object.keys(s.state.heroes).filter(h=>h!=='hero:h10001')]){
       const n=s.state.heroes[uid].injured||0;
       for(let k=0;k<n;k++){if(!s.recoverHero(uid).ok)break heal;log.med++}
     }
   }
 }
 const median=k=>stats.map(x=>x[k]).sort((a,b)=>a-b).slice(9,11).reduce((a,b)=>a+b)/2;
 console.log('涿郡',stats[0].flags,stats.map(x=>x.level),stats.filter(x=>x.auto==='win').length,
   stats.filter(x=>x.manual==='win').length,stats.filter(x=>x.int>0).length,
   ['rations','battles','med','autoHp','manualHp'].map(median),stats.filter(x=>x.error));
}
const key='sgcity.save.main';
function test(lv, sixth, basic, extra, seeds){
 const w=newWorld({unlockAllMaps:true});
 const b=bossBattleInit('map-02',w,'initial',lv);
 const raw=w.storage.get(key), ids=b.allies.map(a=>a.uid);
 const sixthUid='hero:'+sixth;
 if(sixth)ids.push(sixthUid);
 const stats=[];
 for(const uid of [ids[0],ids[2]]){
   const save=JSON.parse(raw),s=save.state;
   if(sixth){
     s.heroes[sixthUid]={uid:sixthUid,heroId:sixth,level:lv,exp:0,promotion:0,equipment:{},injured:0};
     s.squads[0].slots=ids;s.formation=ids;
   }
   for(const owner of ids)for(const id of (owner===uid ? extra:[]).concat(basic).concat(owner==='hero:h10001'?['m8-yiyong-armor','m8-yiyong-boots','m8-yiyong-helmet']:[])){
      const slot=config.equipment.find(e=>e.id===id).slot,item='item:'+id+owner;
      s.items[item]={uid:item,blueprintId:id,enhanceLevel:0,affixes:[]};
      s.heroes[owner].equipment[slot]=item;
   }
   w.storage.set(key,JSON.stringify(save));
   const init=reopen(w).nodeBattle();const who=init.allies.find(a=>a.uid===uid);
   let wins=0,shields=0,without=0;
   for(let seed=1;seed<=seeds;seed++){
      const {summary,events}=playBattleTraced({...init,seed},'manual');
      wins+=Number(summary.outcome==='win');shields+=events.filter(e=>e.type==='shield'&&e.data?.target==='hero:h10001').length;
      const allies=init.allies.map(a=>a.name==='关羽'?{...a,whiteSets:{...a.whiteSets,shield:false}}:a);
      without+=Number(playBattleTraced({...init,allies,seed},'manual').summary.outcome==='win');
   }
   stats.push([who.name,wins,shields,without]);
 }
 return stats;
}
for(const lv of [8,9,10]) console.log('虎牢',lv,test(lv,'H035',['eq-01-wp'],['m8-yiyong-leggings'],20));
for(const squad of ['initialLeveled','mixed','recruited']){
   const w=newWorld({unlockAllMaps:true});
   bossBattleInit('map-03',w,squad,13);
   const env=JSON.parse(w.storage.get(key));
   for(const flags of [[],['wind-east'],['fire-ship-1','fire-ship-2']]){
     env.state.expedition.flags=flags;
     w.storage.set(key,JSON.stringify(env));
     const init=reopen(w).nodeBattle();
     const win=['auto','manual'].map(mode=>Array.from({length:20},(_,i)=>
        playBattleTraced({...init,seed:i+1},mode).summary.outcome).filter(o=>o==='win').length);
     console.log('赤壁',squad,flags.length,init.enemies.length,win);
   }
}
for(const [sixth,lv,gear] of [['H035',13,['eq-01-wp']],['h10093',13,['eq-01-wp']],['h10093',15,['eq-01-wp','m8-yiyong-armor']]]){
   const w=newWorld({unlockAllMaps:true});
   const ids=bossBattleInit('map-03',w,'initial',lv).allies.map(a=>a.uid);
   const env=JSON.parse(w.storage.get(key)),s=env.state,uid='hero:'+sixth;
   s.heroes[uid]={uid,heroId:sixth,level:lv,exp:0,promotion:0,equipment:{},injured:0};
   ids.push(uid);s.squads[0].slots=ids;s.formation=ids;
   for(const owner of ids)for(const id of gear){
      const slot=config.equipment.find(e=>e.id===id).slot,item='item:'+id+owner;
      s.items[item]={uid:item,blueprintId:id,enhanceLevel:0,affixes:[]};
      s.heroes[owner].equipment[slot]=item;
   }
   for(const flags of [[],['fire-ship-1'],['fire-ship-1','wind-east'],['fire-ship-1','fire-ship-2']]){
      s.expedition.flags=flags;
      w.storage.set(key,JSON.stringify(env));
      const init=reopen(w).nodeBattle();
      const win=['auto','manual'].map(mode=>Array.from({length:20},(_,ix)=>
         playBattleTraced({...init,seed:ix+1},mode).summary.outcome).filter(t=>t==='win').length);
      console.log('首组候选',sixth,lv,flags.join('+')||'none',win);
   }
}
await bundle.close()
'@ | node --input-type=module -
```

</details>
