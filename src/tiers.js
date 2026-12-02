/* 机型库结构定义 + 档位表
 * 机型数据（PHONES）由 src/gen.js 从 ZOL 抓取结果生成，写在 src/phones.js
 *
 * PHONES 字段：
 *   brand 品牌 / name 型号 / os 系统 / size 屏幕英寸
 *   screen 屏档 / nits 峰值亮度(0=未知) / hz 刷新率 / eye 护眼认证档(0~2)
 *   chip 芯档 / chipName 芯片型号（空=厂商未公布）
 *   cam 影档 / main 主摄描述 / teleX 长焦光变倍数(0=无长焦)
 *   battery mAh（null=厂商未公布）/ charge 有线W / wireless 无线W(0=无)
 *   wl 是否支持无线充 / weight g / thick mm / ip 防护等级（空=未标注）
 *   storage 起售GB / year 上市年份
 *   pros / cons 买家点评里出现最多的点（带提及条数）
 *   reviewCount 抓到点评条数 / zolId 中关村在线机型 ID
 */

const DIMS = [
  { id: 'perf',    label: '性能',     weight: 0.18 },
  { id: 'battery', label: '续航',     weight: 0.16 },
  { id: 'camera',  label: '拍照',     weight: 0.18 },
  { id: 'screen',  label: '屏幕',     weight: 0.14 },
  { id: 'build',   label: '手感重量', weight: 0.10 },
  { id: 'charge',  label: '充电',     weight: 0.10 },
  { id: 'durable', label: '防水耐用', weight: 0.14 },
];

const TIERS = {
  screen: [
    { label: 'LCD 高刷 / 60Hz',  short: 'LCD',         score: 42 },
    { label: 'OLED 常规',        short: 'OLED',        score: 58 },
    { label: '1.5K 120Hz',       short: '1.5K 120Hz',  score: 78 },
    { label: '2K LTPO 120Hz',    short: '2K LTPO',     score: 96 },
  ],
  chip: [
    { label: '中端芯',           short: '中端',        score: 48 },
    { label: '次旗舰',           short: '次旗舰',      score: 70 },
    { label: '当季旗舰',         short: '旗舰',        score: 88 },
    { label: '旗舰超频版',       short: '旗舰+',       score: 100 },
  ],
  cam: [
    { label: '主摄够用',         short: '够用',        score: 46 },
    { label: '主摄扎实',         short: '扎实',        score: 65 },
    { label: '多摄均衡',         short: '均衡',        score: 85 },
    { label: '三摄+大底潜望',    short: '潜望',        score: 100 },
  ],
};
