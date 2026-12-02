/* 打包：把 src/* 合并成单文件「手机筛选器.html」
 * 用 split 拼装（不用 String.replace，避免 $ 被当成替换转义） */

const fs = require('fs');
const path = require('path');

const root = path.resolve(__dirname, '..');
const read = f => fs.readFileSync(path.join(root, 'src', f), 'utf8');

const order = ['tiers.js', 'phones.js', 'questions.js', 'engine.js', 'app.js'];
const code = order.map(f => '/* ==== ' + f + ' ==== */\n' + read(f)).join('\n\n');

const tpl = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const MARK = '<!-- @@CODE@@ -->';
const parts = tpl.split(MARK);
if (parts.length !== 2) throw new Error('index.html 里找不到唯一标记 ' + MARK);

const out = parts[0] + '<script>\n' + code + '\n</script>' + parts[1];

/* 结构自检：关键符号不能丢 */
['const PHONES', 'const QUESTIONS', 'const DIMS', 'const Engine', 'const $$ ='].forEach(sym => {
  if (out.indexOf(sym) < 0) throw new Error('打包结果缺少符号：' + sym);
});
if (out.indexOf('const $ = s') < 0) throw new Error('打包结果缺少 $ 定义');

const target = path.join(root, '手机筛选器.html');
fs.writeFileSync(target, out, 'utf8');
console.log('已生成：' + target);
console.log('体积：' + (out.length / 1024).toFixed(1) + ' KB');

/* 同一份成品再写一遍到 docs/index.html，给 GitHub Pages 用（Settings → Pages → main /docs） */
const docs = path.join(root, 'docs');
if (!fs.existsSync(docs)) fs.mkdirSync(docs, { recursive: true });
fs.writeFileSync(path.join(docs, 'index.html'), out, 'utf8');
console.log('已生成：' + path.join(docs, 'index.html') + '（Pages 入口）');
