/* 查重：哪些机型在库里名字撞了（同名会让搜索串不到一起） */
const fs = require('fs');
const path = require('path');
const src = ['tiers.js', 'phones.js'].map(f => fs.readFileSync(path.join(__dirname, f), 'utf8')).join('\n');
const { PHONES } = new Function(src + '\nreturn { PHONES };')();

const by = {};
PHONES.forEach(p => { (by[p.name] = by[p.name] || []).push(p); });
Object.keys(by).forEach(n => {
  if (by[n].length > 1) {
    console.log('「' + n + '」×' + by[n].length + '：' + by[n].map(p => p.brand + '/' + p.zolId).join(' , '));
  }
});
console.log('--- 名字过短的（搜索容易撞车）---');
PHONES.filter(p => p.name.replace(/\s/g, '').length <= 3).forEach(p => console.log(p.brand + ' | ' + p.name + ' | ' + p.zolId));
