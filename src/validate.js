/* 参数自检：node src/validate.js
 * 只查「能靠常识判定矛盾」的东西——数值越界、档位与配置打架、同名重复。
 * 真机参数是否与官网一致，脚本判定不了，需要人工核对。
 */
const fs = require('fs');
const path = require('path');

const src = ['tiers.js', 'phones.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
const { PHONES, TIERS } = new Function(src + '\nreturn { PHONES, TIERS };')();

const OS_BY_BRAND = {
  苹果: ['iOS'], 华为: ['HarmonyOS', 'Android'], 三星: ['Android'], moto: ['Android'],
  小米: ['Android'], 红米: ['Android'], 一加: ['Android'], OPPO: ['Android'],
  vivo: ['Android'], iQOO: ['Android'], 荣耀: ['Android'], 真我: ['Android'],
  努比亚: ['Android'], 魅族: ['Android'],
};

const issues = [];
const notes = [];
const warn = (name, msg) => issues.push({ name, msg });
const note = (name, msg) => notes.push({ name, msg });
const seen = new Map();

PHONES.forEach((p, i) => {
  const tag = p.name || ('第 ' + (i + 1) + ' 行（无 name）');

  if (!p.brand || !p.name || !p.os || p.size == null) return warn(tag, '缺必填字段');
  const dupKey = p.brand + '|' + p.name;
  if (seen.has(dupKey)) warn(tag, '同品牌下型号重复，和「' + seen.get(dupKey) + '」撞了');
  seen.set(dupKey, tag);

  /* 档位索引 */
  ['screen', 'chip', 'cam'].forEach(k => {
    if (!Number.isInteger(p[k]) || p[k] < 0 || p[k] > 3) warn(tag, k + ' 档位越界：' + p[k]);
  });

  /* 数值合理性 */
  /* 折叠屏单独一套合理范围：展开态又大又薄，合上时厚重 */
  const fold = /Fold|Flip|XTs|TriFold|Mate X|W2[67]|Find N|Magic V|18 Fold/i.test(p.name);
  const range = fold
    ? {
      battery: [2800, 13000, 'mAh'], weight: [130, 320, 'g'],
      charge: [5, 240, 'W'], size: [4.4, 11, '英寸'], storage: [64, 2048, 'GB'],
      thick: [3, 12, 'mm'], wireless: [0, 100, 'W'], teleX: [0, 10, '倍'],
      hz: [40, 260, 'Hz'], eye: [0, 2, '档'], year: [2015, 2030, '年'],
    }
    : {
      battery: [2800, 13000, 'mAh'], weight: [130, 270, 'g'],
      charge: [5, 240, 'W'], size: [4.4, 8.4, '英寸'], storage: [64, 2048, 'GB'],
      thick: [4, 12, 'mm'], wireless: [0, 100, 'W'], teleX: [0, 10, '倍'],
      hz: [40, 260, 'Hz'], eye: [0, 2, '档'], year: [2015, 2030, '年'],
    };
  Object.keys(range).forEach(k => {
    const [lo, hi, unit] = range[k];
    const v = p[k];
    if (v === null || v === undefined) return; /* 允许留空 */
    if (typeof v !== 'number' || !isFinite(v)) return warn(tag, k + ' 不是数字');
    if (v < lo || v > hi) warn(tag, k + ' = ' + v + unit + '，超出常见范围 ' + lo + '–' + hi);
  });

  /* 峰值亮度：0 表示未知。厂商宣传的「局部峰值/最高可达」常见 6000–12000，
     这类在界面会标「厂商宣传」、评分封顶 5000，所以只在超过 15000 时才当数据错误 */
  if (p.nits) {
    if (typeof p.nits !== 'number' || p.nits < 400 || p.nits > 15000) warn(tag, '峰值亮度 ' + p.nits + 'nit 不像真实值');
  }

  /* 防护等级只能是这几种 */
  const IP_OK = ['IP69K', 'IP69', 'IP68', 'IP67', 'IP66', 'IP65', 'IP64', 'IP58', 'IP48', ''];
  if (IP_OK.indexOf(p.ip === undefined ? '' : p.ip) < 0) warn(tag, '防护等级「' + p.ip + '」不在常见取值里');

  /* 能量密度：mAh / g，多数机器在 20–45 */
  if (p.battery && p.weight) {
    const r = p.battery / p.weight;
    if (r < 16) warn(tag, '电池 ' + p.battery + 'mAh / 重量 ' + p.weight + 'g = ' + r.toFixed(1) + '，偏轻于这个容量');
    if (r > 55) warn(tag, '电池 ' + p.battery + 'mAh / 重量 ' + p.weight + 'g = ' + r.toFixed(1) + '，偏重于这个容量（硅碳负极超高密度可放宽）');
  }

  /* 屏幕尺寸 vs 重量：大屏不该很轻（折叠屏展开态例外） */
  if (!fold && p.size >= 6.7 && p.weight < 165) warn(tag, p.size + ' 英寸只有 ' + p.weight + 'g，可能填错');
  if (!fold && p.size <= 6.2 && p.weight > 215) warn(tag, p.size + ' 英寸却 ' + p.weight + 'g，可能填错');

  /* 影像档与长焦必须一致：有长焦才可能"三摄含长焦" */
  const tele = (p.teleX || 0) > 0;
  if (tele && p.cam < 2) warn(tag, '标了长焦 ' + p.teleX + 'x，影像档却是「' + TIERS.cam[p.cam].label + '」');
  if (!tele && p.cam >= 2) warn(tag, '影像档是「' + TIERS.cam[p.cam].label + '」，但没填长焦倍数');
  if (p.cam === 3 && p.chip === 0) warn(tag, '中端芯配大底潜望，像是串行了');
  if (p.teleX >= 5 && p.cam < 2) warn(tag, '长焦 ' + p.teleX + 'x 属潜望级，影像档却只是「' + TIERS.cam[p.cam].label + '」');

  /* 芯片档 vs 定位：旗舰芯不该出现在明显低端机上（用电池/重量反推不靠谱，只看品牌内常识） */
  if (p.chip === 3 && p.cam === 0 && p.charge > 0 && p.charge < 30) warn(tag, '旗舰芯却只有 ' + p.charge + 'W，确认一下');

  /* 系统与品牌 */
  const allow = OS_BY_BRAND[p.brand];
  if (!allow) warn(tag, '品牌「' + p.brand + '」没登记系统规则');
  else if (allow.indexOf(p.os) < 0) warn(tag, p.brand + ' 配 ' + p.os + '，系统可能填错');

  /* 折叠屏尺寸特殊：展开态 >7.5 正常，不当作错误 */
  if (p.size > 7.5) note(tag, '屏幕 ' + p.size + ' 英寸，折叠屏展开态属正常');
});

/* 品牌覆盖统计 */
const byBrand = {};
PHONES.forEach(p => { byBrand[p.brand] = (byBrand[p.brand] || 0) + 1; });

console.log('机型数：' + PHONES.length + ' 款');
console.log('品牌分布：' + Object.keys(byBrand).map(b => b + ' ' + byBrand[b]).join(' / '));
console.log('档位分布：屏 ' + [0, 1, 2, 3].map(i => TIERS.screen[i].label + ' ' + PHONES.filter(p => p.screen === i).length).join(' · '));
console.log('');

if (!issues.length) {
  console.log('✓ 没有发现内部矛盾');
} else {
  console.log('⚠ 发现 ' + issues.length + ' 处待核：');
  issues.forEach((it, i) => console.log('  ' + (i + 1) + '. ' + it.name + '：' + it.msg));
}
if (notes.length) {
  console.log('');
  console.log('· ' + notes.length + ' 条正常情况说明：');
  notes.forEach(it => console.log('  ' + it.name + '：' + it.msg));
}

