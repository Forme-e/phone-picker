/* 从已抓的 raw 里筛出 2024 年之后的机型 ID，输出给 crawl.js 定向重抓 */
const fs = require('fs');
const path = require('path');
const RAW = path.join(__dirname, 'data', 'raw');
const DATA = path.join(__dirname, 'data');

const files = fs.readdirSync(RAW).filter(f => f.endsWith('.json'));
const keep = [];
const byYear = {};

files.forEach(f => {
  let j;
  try { j = JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')); } catch (e) { return; }
  if (!j.ok || !j.spec) return;
  const d = j.spec['上市日期'] || j.spec['国内发布时间'] || '';
  const m = d.match(/(20\d\d)/);
  const y = m ? Number(m[1]) : 0;
  byYear[y || '未知'] = (byYear[y || '未知'] || 0) + 1;
  if (y >= 2024) keep.push({ id: j.id, year: y, title: j.title });
});

keep.sort((a, b) => b.year - a.year);
fs.writeFileSync(path.join(DATA, 'ids-new.json'), JSON.stringify(keep.map(k => ({ id: k.id })), null, 1), 'utf8');

console.log('已抓 ' + files.length + ' 款；2024 年之后 ' + keep.length + ' 款');
console.log('年份分布：' + Object.entries(byYear).map(([k, v]) => k + ':' + v).join('  '));
console.log('\n2024+ 清单（前 60）：');
keep.slice(0, 60).forEach(k => console.log('  ' + k.year + '  ' + k.title + '  #' + k.id));
