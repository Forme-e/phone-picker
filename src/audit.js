/* 数据审计：node src/audit.js
 * 比 validate.js 更贴近「这份数据能不能用来打分」：
 * 1) 缺档位（screen/chip/cam 不是 0-3 整数）——会让引擎算出 NaN
 * 2) 缺关键数值
 * 3) 档位与配置互相矛盾（有长焦却没档位感 / 三摄却没长焦）
 */
const fs = require('fs');
const path = require('path');
const src = ['tiers.js', 'phones.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
const { PHONES, TIERS } = new Function(src + '\nreturn { PHONES, TIERS };')();

const bad = [];
const miss = [];
const conflict = [];

const isTier = v => Number.isInteger(v) && v >= 0 && v <= 3;
const fold = p => /Fold|Flip|XTs|TriFold|Mate X|W2[67]|18 Fold|Find N|Magic V/i.test(p.name);

PHONES.forEach(p => {
  const name = p.name;
  ['screen', 'chip', 'cam'].forEach(k => {
    if (!isTier(p[k])) bad.push(name + '：' + k + ' = ' + p[k]);
  });
  const holes = [];
  if (!p.battery) holes.push('battery');
  if (!p.charge) holes.push('charge');
  if (!p.weight) holes.push('weight');
  if (!p.thick) holes.push('thick');
  if (!p.size) holes.push('size');
  if (!p.storage) holes.push('storage');
  if (!p.chipName) holes.push('chipName');
  if (!p.main) holes.push('main');
  if (holes.length) miss.push(name + '（' + p.brand + '）：缺 ' + holes.join('、'));

  if (isTier(p.cam) && p.cam >= 2 && !(p.teleX > 0)) conflict.push(name + '：影像 ' + p.cam + ' 档但无长焦');
  if (isTier(p.cam) && p.cam === 0 && (p.teleX > 0)) conflict.push(name + '：影像 0 档却有长焦 ' + p.teleX + 'x');
});

console.log('机型 ' + PHONES.length + ' 款');
console.log('\n[A] 档位缺失/越界 ' + bad.length + ' 处');
bad.forEach(x => console.log('  · ' + x));
console.log('\n[B] 关键数值缺失 ' + miss.length + ' 处');
miss.forEach(x => console.log('  · ' + x));
console.log('\n[C] 档位与配置矛盾 ' + conflict.length + ' 处');
conflict.forEach(x => console.log('  · ' + x));

/* 分布体检：档位过于集中说明判档规则失效 */
[['screen', '屏幕'], ['chip', '芯片'], ['cam', '影像']].forEach(([k, label]) => {
  const d = [0, 1, 2, 3].map(i => PHONES.filter(p => p[k] === i).length);
  const pct = d.map(n => Math.round(n / PHONES.length * 100));
  console.log('\n' + label + '档位分布 0/1/2/3 = ' + d.join('/') + '（' + pct.join('/') + '%）');
});
