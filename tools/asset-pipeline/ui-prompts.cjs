/** UI 绘画类素材提示词（背景 3 + 功能图标 5）——几何类由 ui-render.py 程序化出，不经这里。 */
const STYLE_BG = '中国三国题材国漫动画电影场景原画，精致国漫长篇动画背景质感；清晰描线与柔和光影，明快而整体压暗的色彩，画面无人物或人物极小且远离镜头；构图平稳留白多，下半部与边缘更深更暗便于叠放 UI。不要文字、不要水印、不要 logo、不要 UI 元素。';
const STYLE_ICON = '中国三国题材国漫风手游功能图标，图形化设计；清晰描线，平涂上色加柔和阴影，明快色彩，主体居中占画面约六成；背景为深色纯净渐变。不要文字、不要水印、不要 logo。';
module.exports = [
  { output_file: 'ui/bg-city.png',     aspect_ratio: '9:16', area: '1K', prompt: STYLE_BG + ' 画面：三国时期汉风主城全景，城楼与街市屋脊层叠，暮色暖光，中央天空留白开阔。' },
  { output_file: 'ui/bg-field.png',    aspect_ratio: '9:16', area: '1K', prompt: STYLE_BG + ' 画面：雪原战场远景，残破栅栏与战旗，远处地平线，天空阴沉留白。' },
  { output_file: 'ui/bg-citygate.png', aspect_ratio: '9:16', area: '1K', prompt: STYLE_BG + ' 画面：城门下的战场视角，城墙壁立，旌旗猎猎，地面开阔留白。' },
  { output_file: 'ui/tabicon-hero.png',      aspect_ratio: '1:1', area: '1K', prompt: STYLE_ICON + ' 主体：一名持长柄兵器的武将侧面剪影剪影化头像与肩甲。主色青玉。' },
  { output_file: 'ui/tabicon-formation.png', aspect_ratio: '1:1', area: '1K', prompt: STYLE_ICON + ' 主体：三面小战旗并列的编队阵列。主色金。' },
  { output_file: 'ui/tabicon-bag.png',       aspect_ratio: '1:1', area: '1K', prompt: STYLE_ICON + ' 主体：一只束口布行囊，露出卷轴一角。主色褐。' },
  { output_file: 'ui/tabicon-stage.png',     aspect_ratio: '1:1', area: '1K', prompt: STYLE_ICON + ' 主体：一座关隘城门与悬起的关卡木牌。主色青。' },
  { output_file: 'ui/tabicon-shop.png',      aspect_ratio: '1:1', area: '1K', prompt: STYLE_ICON + ' 主体：一只钱袋与货郎招牌。主色金。' },
];
