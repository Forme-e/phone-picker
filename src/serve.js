/* 本地预览：node src/serve.js（127.0.0.1:8123，根目录 = 项目目录）
 * 额外提供 POST /ocr：把图片写到临时文件，交给 Windows 自带 OCR 识别，返回文本行
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawn } = require('child_process');

const root = path.resolve(__dirname, '..');
const port = Number(process.env.PORT) || 8123;
const types = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.json': 'application/json; charset=utf-8',
};

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'Content-Type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function sendJSON(res, code, obj) {
  res.writeHead(code, Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, CORS));
  res.end(JSON.stringify(obj));
}

/* 调 Windows PowerShell 5.1 跑 ocr.ps1（PS7 不支持 WinRT，必须用 5.1） */
function runOcr(filePath) {
  return new Promise(resolve => {
    const outFile = filePath + '.json';
    const ps = spawn('powershell.exe', [
      '-NoProfile', '-ExecutionPolicy', 'Bypass',
      '-File', path.join(__dirname, 'ocr.ps1'),
      '-Image', filePath, '-Out', outFile,
    ], { windowsHide: true });

    let err = '';
    ps.stderr.on('data', d => { err += d.toString(); });
    ps.on('close', () => {
      const done = (r) => { fs.unlink(outFile, () => { }); resolve(r); };
      let txt = '';
      try { txt = fs.readFileSync(outFile, 'utf8'); } catch (e) { }
      if (!txt.trim()) return done({ ok: false, error: 'OCR 无输出：' + (err || '').slice(0, 200) });
      try { done(JSON.parse(txt)); } catch (e) { done({ ok: false, error: 'OCR 输出解析失败' }); }
    });
    ps.on('error', e => resolve({ ok: false, error: '启动 powershell 失败：' + e.message }));
    setTimeout(() => { try { ps.kill(); } catch (e) { } }, 20000);
  });
}

function readBody(req) {
  return new Promise(resolve => {
    let data = '';
    let tooBig = false;
    req.on('data', d => {
      data += d;
      if (data.length > 14 * 1024 * 1024) { tooBig = true; req.destroy(); }
    });
    req.on('end', () => resolve(tooBig ? null : data));
    req.on('error', () => resolve(null));
  });
}

const server = http.createServer((req, res) => {
  const p = decodeURIComponent((req.url || '/').split('?')[0]);

  if (req.method === 'OPTIONS') {
    res.writeHead(204, CORS);
    return res.end();
  }

  if (p === '/ocr' && req.method === 'POST') {
    return readBody(req).then(body => {
      if (!body) return sendJSON(res, 413, { ok: false, error: '图片太大，压到 12MB 以内' });
      let b64 = body;
      let ext = '.jpg';
      try { b64 = JSON.parse(body).image || ''; } catch (e) { /* 允许直接传 base64 */ }
      const m = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/.exec(b64);
      if (m) { ext = '.' + (m[1] === 'jpeg' ? 'jpg' : m[1]); b64 = b64.slice(m[0].length); }
      if (!b64) return sendJSON(res, 400, { ok: false, error: '没有收到图片数据' });

      const tmp = path.join(os.tmpdir(), 'phoneshot-' + Date.now() + '-' + Math.random().toString(36).slice(2, 8) + ext);
      try {
        fs.writeFileSync(tmp, Buffer.from(b64, 'base64'));
      } catch (e) {
        return sendJSON(res, 500, { ok: false, error: '写临时文件失败' });
      }

      runOcr(tmp).then(r => {
        fs.unlink(tmp, () => { });
        sendJSON(res, 200, r);
      });
    });
  }

  if (p === '/health') return sendJSON(res, 200, { ok: true, ocr: 'Windows.Media.Ocr' });

  let f = p === '/' ? '/index.html' : p;
  if (f === '/app') f = '/手机筛选器.html';
  const full = path.join(root, f);
  fs.readFile(full, (e, d) => {
    if (e) { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('404'); }
    res.writeHead(200, { 'Content-Type': types[path.extname(full).toLowerCase()] || 'application/octet-stream' });
    res.end(d);
  });
});

server.listen(port, '127.0.0.1', () => console.log('serve ' + root + ' at http://127.0.0.1:' + port));
