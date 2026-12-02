/* ZOL 抓取器：机型列表 -> 参数页 -> 用户点评
 * 用法：
 *   node src/crawl.js ids            # 只采集机型 ID 清单
 *   node src/crawl.js fetch 20       # 抓前 20 款（试跑）
 *   node src/crawl.js fetch           # 抓全部
 * 数据落在 src/data/，重复跑会复用缓存
 */
const fs = require('fs');
const path = require('path');

const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36';
const DATA = path.join(__dirname, 'data');
const RAW = path.join(DATA, 'raw');
[DATA, RAW].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

const sleep = ms => new Promise(r => setTimeout(r, ms));

/* 解析版本号：解析规则一改就加 1，旧缓存自动失效 */
const VER = 2;
const RVER = 2;

async function get(url, { retry = 2 } = {}) {
  for (let i = 0; i <= retry; i++) {
    try {
      const r = await fetch(url, { headers: { 'User-Agent': UA, 'Referer': 'https://detail.zol.com.cn/' } });
      if (r.status !== 200) throw new Error('HTTP ' + r.status);
      const buf = await r.arrayBuffer();
      const ct = (r.headers.get('content-type') || '').toLowerCase();
      const charset = /gbk|gb2312/.test(ct) ? 'gbk' : 'utf-8';
      return new TextDecoder(charset).decode(buf);
    } catch (e) {
      if (i === retry) throw e;
      await sleep(400 + i * 600);
    }
  }
}

/* 目录号：floor(ID/1000)+1，已在 Turbo 5 Max / 多款点评链接上验证过 */
const dirOf = id => String(Math.floor(Number(id) / 1000) + 1);
const paramUrl = id => `https://detail.zol.com.cn/${dirOf(id)}/${id}/param.shtml`;
const reviewUrl = id => `https://detail.zol.com.cn/${dirOf(id)}/${id}/review.shtml`;

/* 品牌筛选（ZOL 品牌 ID，从列表页品牌导航取） */
const BRAND_IDS = {
  苹果: 544, 三星: 98, 小米: 34645, 红米: 55731, 一加: 35579, OPPO: 1673,
  vivo: 1795, iQOO: 55075, 华为: 613, 荣耀: 50840, 真我: 55535,
  moto: 295, 努比亚: 35005, 魅族: 1434, 中兴: 642, 联想: 1763,
  索尼: 1069, 谷歌: 1922, 黑鲨: 53765,
};

/* ---------- 1. 采集机型 ID ---------- */
async function collectIds(pages, brandId) {
  const ids = new Map();
  for (let p = 1; p <= pages; p++) {
    const url = brandId
      ? `https://detail.zol.com.cn/cell_phone_index/subcate57_${brandId}_list_${p}.html`
      : `https://detail.zol.com.cn/cell_phone_index/subcate57_list_${p}.html`;
    let t = '';
    try { t = await get(url); } catch (e) { console.log('  列表页 ' + p + ' 失败：' + e.message); break; }
    const hits = Array.from(t.matchAll(/cell_phone\/index(\d+)\.shtml/g)).map(m => m[1]);
    hits.forEach(id => { if (!ids.has(id)) ids.set(id, { id }); });
    await sleep(300);
  }
  return Array.from(ids.values());
}

/* 按品牌逐个抓（每品牌 2 页，只取前 N 个最新），合并去重 */
async function collectBrandIds(pagesPerBrand, capPerBrand) {
  const all = new Map();
  for (const [name, bid] of Object.entries(BRAND_IDS)) {
    const list = await collectIds(pagesPerBrand, bid);
    const picked = capPerBrand ? list.slice(0, capPerBrand) : list;
    picked.forEach(x => { if (!all.has(x.id)) all.set(x.id, x); });
    console.log('  ' + name + ' +' + picked.length + '，累计 ' + all.size);
  }
  return Array.from(all.values());
}

/* ---------- 2. 解析参数页 ---------- */
function cleanVal(v) {
  return String(v)
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/g, ' ')
    .replace(/>/g, ' ')
    .replace(/纠错/g, '')
    .replace(/更多[\s\S]{0,40}?手机\s*>?/g, '')
    .replace(/手机性能排行\s*>?/g, '')
    .replace(/[，,、]\s*(?:$|>\s*$)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseParam(t) {
  const names = {};
  const vals = {};
  /* 字段名：有的是 <span id="newPmName_N">，有的是 <a id="newPmName_N"> */
  for (const m of t.matchAll(/<[a-z][^>]*id="newPmName_(\d+)"[^>]*>([^<]*)</g)) {
    const k = m[2].trim();
    if (k) names[m[1]] = k;
  }
  /* 字段值：截到 </td>，避免嵌套 span 截断 */
  for (const m of t.matchAll(/<span id="newPmVal_(\d+)">([\s\S]*?)<\/td>/g)) {
    const v = cleanVal(m[2]);
    if (v) vals[m[1]] = v;
  }

  const spec = {};
  Object.keys(names).forEach(k => { if (vals[k]) spec[names[k]] = vals[k]; });

  /* 标题里的完整型号名 */
  const tm = t.match(/<title>([^<]*)<\/title>/);
  let title = tm ? tm[1] : '';
  title = title.replace(/【.*?】/g, '').replace(/参数.*$/, '').trim();

  const brand = (spec['品牌'] || '').replace(/手机$/, '').trim();

  /* 三防：优先取「三防功能」字段，其次全文搜 IP 等级 */
  let ip = '';
  const ipm = String(spec['三防功能'] || '').match(/IP(69K|69|68|67|66|65|64|58)/);
  if (ipm) ip = 'IP' + ipm[1];
  else {
    const ipm2 = t.match(/IP(69K|69|68|67|66|65|64|58)/);
    if (ipm2) ip = 'IP' + ipm2[1];
  }

  /* CPU 型号：现在能正确取到「CPU型号」字段 */
  let cpu = spec['CPU型号'] || '';
  if (!cpu) {
    const cm = t.match(/(联发科|高通|骁龙|天玑|麒麟|Exynos|紫光)[^<，,]{0,20}/);
    if (cm) cpu = cm[0].trim();
  }

  return { title, brand, spec, ip, cpu };
}

/* ---------- 3. 解析点评页 ---------- */
/* ZOL 点评页结构：每条点评一个 <div class="words"><strong class="good">最满意</strong><p>正文</p> */
function parseReview(t) {
  const good = [];
  const bad = [];
  const scores = {};

  for (const m of t.matchAll(/process="(\d+)%"[\s\S]{0,200}?circle-value">([^<]+)<\/div>[\s\S]{0,120}?circle-text">([^<]+)</g)) {
    scores[m[3].trim()] = Number(m[2].trim());
  }

  const re = /<strong class="(good|bad)">[^<]*<\/strong>\s*<p>([\s\S]{5,3000}?)<\/p>/g;
  for (const m of t.matchAll(re)) {
    const txt = m[2].replace(/<[^>]+>/g, '').replace(/&nbsp;/g, ' ').replace(/\s+/g, ' ').trim();
    if (txt.length < 5) continue;
    (m[1] === 'good' ? good : bad).push(txt);
  }

  /* 从「最满意」里拆出负面句子：买家夸的时候常带一句转折，这才是真实槽点 */
  const NEG_WORDS = /发热|发烫|烫手|偏重|很重|太重|厚重|偏厚|掉电|耗电|续航一般|卡顿|掉帧|信号差|断流|广告多|贵|涨价|失望|一般|可惜|不足|差点|偏小|偏慢|充电慢|噪|bug|BUG|难用|不跟手|烫/;
  good.forEach(txt => {
    txt.split(/[。！!；;]/).forEach(s => {
      if (s.length >= 4 && NEG_WORDS.test(s)) bad.push(s.trim());
    });
  });

  return {
    good: good.slice(0, 30),
    bad: bad.slice(0, 30),
    scores,
  };
}

/* wap 点评页：item-content 是编辑聚合的用户观点，新机也常有 */
function parseWapReview(t) {
  const good = [];
  const bad = [];
  const NEG = /发热|发烫|偏重|很重|太重|厚重|掉电|耗电|卡顿|掉帧|信号差|断流|广告|贵|失望|一般|不足|偏小|充电慢|噪|bug|BUG|难用|卖不动|劝退|就算了|缺点/;
  const items = Array.from(t.matchAll(/<div class="item-content">([\s\S]{5,1500}?)<\/div>/g)).map(m => cleanVal(m[1]));
  items.forEach(txt => {
    if (!txt || txt.length < 8) return;
    if (/^缺点|缺点[:：]/.test(txt)) { bad.push(txt); return; }
    if (/^优点|优点[:：]/.test(txt)) {
      good.push(txt.replace(/^优点[:：]\s*/, ''));
      const tail = txt.match(/缺点[:：]([\s\S]+)$/);
      if (tail) bad.push(tail[1].trim());
      return;
    }
    if (NEG.test(txt)) bad.push(txt);
    else if (txt.length > 20) good.push(txt);
  });
  return { good: good.slice(0, 30), bad: bad.slice(0, 30) };
}

async function fetchOne(item, onlyReviews) {
  const cache = path.join(RAW, item.id + '.json');
  let out = fs.existsSync(cache) ? JSON.parse(fs.readFileSync(cache, 'utf8')) : null;
  const hasSpec = out && out.ok && out.v === VER;
  const hasReviews = out && out.rv === RVER && out.wv === 2 && out.reviews && Array.isArray(out.reviews.good) &&
    (out.reviews.good.length || (out.reviews.bad || []).length);
  if (hasSpec && hasReviews) return out;
  if (onlyReviews && hasSpec && hasReviews) return out;

  out = out || { id: item.id, ok: false };

  if (!hasSpec && !onlyReviews) {
    try {
      const pt = await get(paramUrl(item.id));
      const { title, brand, spec, ip, cpu } = parseParam(pt);
      out.title = title;
      out.brand = brand;
      out.spec = spec;
      out.ip = ip;
      out.cpu = cpu;
      out.ok = !!Object.keys(spec).length;
      out.v = VER;
    } catch (e) {
      out.err = 'param: ' + e.message;
    }
    await sleep(300);
  }

  /* 点评：详情页「最满意」为主，少于 4 条时用 wap 页补 */
  if (out.rv !== RVER || !out.reviews || out.wv !== 2) {
    if (out.rv !== RVER || !out.reviews || !out.reviews.good) {
      try {
        const rt = await get(reviewUrl(item.id));
        const rv = parseReview(rt);
        out.reviews = rv;
        out.rv = RVER;
      } catch (e) {
        out.reviews = { good: [], bad: [], scores: {} };
        out.rv = RVER;
      }
    }
    if ((out.reviews.good || []).length < 4 && out.wv !== 2) {
      try {
        const wt = await get(`https://wap.zol.com.cn/${dirOf(item.id)}/${item.id}/review.html`);
        const wr = parseWapReview(wt);
        out.reviews.good = (out.reviews.good || []).concat(wr.good).slice(0, 30);
        out.reviews.bad = (out.reviews.bad || []).concat(wr.bad).slice(0, 30);
        out.wv = 2;
      } catch (e) {
        out.wv = 2;
      }
    } else {
      out.wv = 2;
    }
  }
  fs.writeFileSync(cache, JSON.stringify(out), 'utf8');
  return out;
}

(async () => {
  const mode = process.argv[2] || 'ids';
  const limit = process.argv[3] ? Number(process.argv[3]) : 0;
  const onlyReviews = mode === 'reviews';
  const useNew = mode === 'new' || mode === 'reviews' || mode === 'brand';

  const idFile = path.join(DATA, mode === 'brand' ? 'ids-brand.json' : useNew ? 'ids-new.json' : 'ids.json');
  let items;
  if (mode === 'brand') {
    const pages = Number(process.argv[4] || 2);
    const cap = Number(process.argv[5] || 22);
    console.log('按品牌采集机型 ID（每品牌 ' + pages + ' 页，取前 ' + cap + ' 个）...');
    items = await collectBrandIds(pages, cap);
    fs.writeFileSync(idFile, JSON.stringify(items, null, 1), 'utf8');
    console.log('共 ' + items.length + ' 个机型 ID -> src/data/ids-brand.json');
    /* 已经抓全的（参数 + 点评都在）不再请求，省掉限流 */
    const done = items.filter(it => {
      const c = path.join(RAW, it.id + '.json');
      if (!fs.existsSync(c)) return true;
      try {
        const o = JSON.parse(fs.readFileSync(c, 'utf8'));
        const rv = (o.reviews && ((o.reviews.good || []).length + (o.reviews.bad || []).length)) || 0;
        return !(o.ok && o.v === VER && rv > 0);
      } catch (e) { return true; }
    });
    console.log('其中还需要抓的 ' + done.length + ' 个');
    items = done;
    if (!limit) return;
  } else if (fs.existsSync(idFile) && mode !== 'ids') {
    items = JSON.parse(fs.readFileSync(idFile, 'utf8'));
  } else {
    console.log('采集机型 ID（列表页 1–12）...');
    items = await collectIds(12);
    fs.writeFileSync(idFile, JSON.stringify(items, null, 1), 'utf8');
    console.log('共 ' + items.length + ' 个机型 ID -> src/data/ids.json');
    if (mode === 'ids') return;
  }

  const list = limit ? items.slice(0, limit) : items;
  console.log('\n开始抓 ' + list.length + ' 款' + (onlyReviews ? '（只补点评）' : '') + '...');
  const ok = [];
  for (let i = 0; i < list.length; i++) {
    const it = list[i];
    const got = await fetchOne(it, onlyReviews);
    if (got.ok) ok.push(got);
    if ((i + 1) % 10 === 0 || i === list.length - 1) {
      console.log('  ' + (i + 1) + '/' + list.length + '  成功 ' + ok.length +
        (got.title ? '  最新：' + got.title : '') +
        (got.reviews ? '  点评 ' + (got.reviews.good.length + got.reviews.bad.length) + ' 条' : ''));
    }
  }
  fs.writeFileSync(path.join(DATA, 'crawl.json'), JSON.stringify(ok, null, 1), 'utf8');
  console.log('完成：' + ok.length + ' 款有参数 -> src/data/crawl.json');
})();
