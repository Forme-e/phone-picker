/* 全名单：node src/list.js  —— 看看库里到底有哪些型号，哪些系列缺 */
const fs = require('fs');
const path = require('path');
const src = ['tiers.js', 'phones.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
const { PHONES } = new Function(src + '\nreturn { PHONES };')();

const ORDER = ['苹果', '三星', '华为', '荣耀', '小米', '红米', '一加', 'OPPO', 'vivo', 'iQOO', '真我', '努比亚', 'moto'];
ORDER.forEach(b => {
  const list = PHONES.filter(p => p.brand === b).sort((a, c) => (c.year - a.year) || a.name.localeCompare(c.name));
  console.log('\n' + b + '（' + list.length + '）：' + list.map(p => p.name + '/' + p.year).join(' · '));
});
