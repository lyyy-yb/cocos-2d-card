/** 战斗静态骨架：标题/回合/施法提示/速度与跳过按钮/两个动态容器。 */
module.exports = {
  out: 'app/assets/bundles/ui/prefabs/ui-battle',
  name: 'ui-battle',
  root: {
    name: 'BattleView', w: 750, h: 1334,
    children: [
      { name: 'title', w: 750, h: 40, y: 610, label: { text: '', size: 34, color: [222, 178, 84] } },
      { name: 'round', w: 750, h: 26, y: 560, label: { text: '', size: 26, color: [140, 146, 160] } },
      { name: 'cast', w: 750, h: 34, y: 0, label: { text: '', size: 30, color: [236, 236, 236] } },
      { name: 'units', w: 750, h: 1334, y: 0 },
      { name: 'result', w: 750, h: 1334, y: 0 },
      { name: 'btn:speed1', w: 120, h: 70, x: -250, y: -600, label: { text: '1x', size: 30 } },
      { name: 'btn:speed2', w: 120, h: 70, x: -110, y: -600, label: { text: '2x', size: 30 } },
      { name: 'btn:skip', w: 160, h: 70, x: 220, y: -600, label: { text: '跳过', size: 30 } },
    ],
  },
};
