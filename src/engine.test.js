/* 引擎自检：node src/engine.test.js */
const fs = require('fs');
const path = require('path');

const src = ['tiers.js', 'phones.js', 'questions.js', 'engine.js']
  .map(f => fs.readFileSync(path.join(__dirname, f), 'utf8'))
  .join('\n');

const { Engine, PHONES, QUESTIONS, DIMS } = new Function(src + '\nreturn { Engine, PHONES, QUESTIONS, DIMS };')();

let fails = 0;
function check(label, cond, extra) {
  if (!cond) { fails++; console.log('  ✗ ' + label + (extra !== undefined ? ' → ' + extra : '')); }
  else console.log('  ✓ ' + label);
}

/* 造一组带价格的机型 */
function findPhone(name) {
  const full = PHONES.find(p => (p.brand + ' ' + p.name) === name);
  if (full) return full;
  const list = PHONES.filter(p => p.name === name);
  if (!list.length) throw new Error('库里没有 ' + name);
  if (list.length > 1) {
    console.log('   ! 「' + name + '」在多品牌下都有（' + list.map(p => p.brand).join('/') + '），取第一款');
  }
  return list[0];
}
function withPrice(names, prices) {
  return names.map((n, i) => {
    const p = findPhone(n);
    return Object.assign({}, p, { key: 'p' + i, price: prices[i] });
  });
}

console.log('\n=== 1. 预算 4500，拍照在意程度 4 ===');
const picks = withPrice(['iPhone 17', '小米 15', 'vivo X300'], [5999, 4499, 4299]);
/* budget:2 = 3000–4500；camera:3 = 在意程度 4；tele:2 = 经常用；os:3 = 无所谓；size:5 = 不挑；flex:0 = 一分不超 */
const ans1 = { budget: 2, camera: 3, tele: 2, battery: 2, os: 3, size: 5, flex: 0 };
const r1 = Engine.run(picks, ans1, { alpha: 1 });
const full = p => p.brand + ' ' + p.name;
console.log('   权重：' + DIMS.map(d => d.label + ' ' + Math.round(r1.weights[d.id] * 100) + '%').join(' / '));
r1.items.forEach(it => console.log('   ' + full(it) + ' ¥' + it.price + ' S=' + it.S + ' V=' + it.V));
check('iPhone 17 因超预算被筛掉', r1.out.some(o => o.phone.name === 'iPhone 17'), r1.out.map(o => full(o.phone)).join(','));
check('冠军是 小米 15 或 vivo X300', ['小米 15', 'vivo X300'].some(n => r1.winner && full(r1.winner) === n), r1.winner && full(r1.winner));
check('有要求线', r1.floor > 0 || r1.items.length === 1, r1.floor);
check('拍照权重高于续航权重（选了 4 vs 3）', r1.weights.camera > r1.weights.battery, Math.round(r1.weights.camera * 100) + '% vs ' + Math.round(r1.weights.battery * 100) + '%');
check('理由文案非空', Engine.reason(r1).length > 20);

console.log('\n=== 2. 只用苹果（硬条件） ===');
const ans2 = { os: 0, budget: 4 };
const r2 = Engine.run(withPrice(['iPhone 17', '小米 15', 'vivo X300'], [5999, 4499, 4299]), ans2, {});
check('非 iOS 全部出局', r2.items.length === 1, r2.items.map(i => i.name).join(','));
check('冠军是 iPhone 17', r2.winner && r2.winner.name === 'iPhone 17', r2.winner && r2.winner.name);
check('单款时要求线为 0', r2.floor === 0, r2.floor);

console.log('\n=== 3. 只要 6.3 英寸以内 ===');
const r3 = Engine.run(withPrice(['iPhone 16', 'iPhone 17', 'vivo X300'], [4999, 5999, 4199]), { size: 0 }, {});
check('超过 6.3 英寸的被筛掉', r3.out.length >= 1, r3.out.map(o => o.phone.name + ':' + o.reasons.join('/')).join(' | '));
check('剩下的都 ≤6.3 英寸', r3.items.every(i => i.size <= 6.3), r3.items.map(i => i.size).join(','));

console.log('\n=== 4. 权重极端化：只看续航 ===');
const w = {};
DIMS.forEach(d => { w[d.id] = d.id === 'battery' ? 100 : 0; });
const r4 = Engine.run(withPrice(['红米 K80', 'iPhone 17'], [2499, 5999]), { budget: 4 }, { weights: w });
check('冠军是电池更大的红米 K80', r4.winner && full(r4.winner) === '红米 K80', r4.winner && full(r4.winner));

console.log('\n=== 5. 全被筛掉时应给出提示 ===');
const r5 = Engine.run(withPrice(['iPhone 17', 'Galaxy S26'], [5999, 4999]), { budget: 0, size: 0 }, {});
check('没有赢家', r5.winner === null || r5.items.length === 0, r5.winner && r5.winner.name);
check('提示文案说放宽条件', /放宽/.test(Engine.reason(r5)));

console.log('\n=== 6. 分数区间合理 ===');
const r6 = Engine.run(withPrice(['小米 15', 'vivo X300', 'Magic7'], [4499, 4299, 4499]), {}, {});
r6.items.forEach(it => {
  check(it.name + ' 综合分在 0–100', it.S >= 0 && it.S <= 100, it.S);
  check(it.name + ' 每百元分在 0–100', it.V >= 0 && it.V <= 100, it.V);
});

console.log('\n=== 7. 新参数（亮度/长焦/无线充/厚度）确实参与打分 ===');
const base = PHONES.find(p => p.name === '小米 17');
const weak = Object.assign({}, base, { key: 'a', price: 4000, nits: 0, teleX: 0, wireless: 0, thick: 9.2 });
const rich = Object.assign({}, base, { key: 'b', price: 4000, nits: 3500, teleX: 5, wireless: 50, thick: 8.1 });
const r7 = Engine.run([weak, rich], {}, {});
const w7 = { a: r7.items.find(i => i.key === 'a'), b: r7.items.find(i => i.key === 'b') };
['camera', 'screen', 'charge', 'build'].forEach(id => {
  const da = w7.a.dims.find(d => d.id === id).score;
  const db = w7.b.dims.find(d => d.id === id).score;
  check(id + ' 上堆参数的更高', db > da, da + ' vs ' + db);
});
check('同价位下堆参数的那款夺冠', r7.winner && r7.winner.key === 'b', r7.winner && r7.winner.key);

console.log('\n=== 8. 防护等级影响耐用分 ===');
const ipScores = ['IP69K', 'IP68', 'IP67', 'IP64', ''].map(ip => ip + '=' + Engine.ipScore(ip));
console.log('   ' + ipScores.join(' / '));
check('IP69K 高于 IP68', Engine.ipScore('IP69K') > Engine.ipScore('IP68'));
check('IP68 高于 IP67', Engine.ipScore('IP68') > Engine.ipScore('IP67'));
check('无防护最低', Engine.ipScore('') < Engine.ipScore('IP64'));

console.log('\n' + (fails ? '✗ 未通过 ' + fails + ' 项' : '✓ 全部通过'));
process.exit(fails ? 1 : 0);


