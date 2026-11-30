/** 大厅静态骨架（样板）：prefab 承载结构/静态文本，动态数据与行为在 LobbyView 代码里。 */
module.exports = {
  out: 'app/assets/bundles/ui/prefabs/ui-lobby',
  name: 'ui-lobby',
  root: {
    name: 'LobbyView', w: 750, h: 1334,
    children: [
      { name: 'header', w: 750, h: 120, y: 600, children: [
        { name: 'power', w: 750, h: 30, y: 18, label: { text: '战力 --', size: 28, color: [222, 178, 84] } },
        { name: 'wallet', w: 750, h: 26, y: -22, label: { text: '', size: 22, color: [236, 236, 236] } },
        { name: 'btn:task', w: 60, h: 60, x: 330, y: 0, label: { text: '任', size: 24, color: [222, 178, 84] } },
      { name: 'btn:rank', w: 60, h: 60, x: 335, y: -70, label: { text: '榜', size: 22, color: [140, 186, 214] } },
      { name: 'btn:mail', w: 60, h: 60, x: 335, y: -140, label: { text: '邮', size: 22, color: [126, 206, 168] } },
      { name: 'btn:activity', w: 60, h: 60, x: 335, y: -210, label: { text: '活', size: 22, color: [206, 160, 96] } },
      { name: 'btn:social', w: 60, h: 60, x: 335, y: -280, label: { text: '社', size: 22, color: [186, 160, 220] } },
      ]},
      { name: 'body', w: 750, h: 1000, y: 0 },
      { name: 'tab:hero', w: 146, h: 100, x: -300, y: -610, label: { text: '武将', size: 30 } },
      { name: 'tab:formation', w: 146, h: 100, x: -150, y: -610, label: { text: '阵容', size: 30 } },
      { name: 'tab:bag', w: 146, h: 100, x: 0, y: -610, label: { text: '背包', size: 30 } },
      { name: 'tab:stage', w: 146, h: 100, x: 150, y: -610, label: { text: '关卡', size: 30 } },
      { name: 'tab:shop', w: 146, h: 100, x: 300, y: -610, label: { text: '商店', size: 30 } },
      { name: 'btn:report', w: 120, h: 56, x: 300, y: 515, label: { text: '战报', size: 24 } },
    ],
  },
};
