(function () {
  'use strict';

  /* 题库结构变过（选项数量/顺序改过），旧答案的索引会对不上新题，直接换 key 让它失效 */
  const LS = 'phonePicker.v6';
  const $ = s => document.querySelector(s);
  const $$ = s => Array.from(document.querySelectorAll(s));
  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
  const fmt = (v, n) => {
    if (v === null || v === undefined || v === '') return '—';
    const d = n === undefined ? 0 : n;
    return Number(v).toLocaleString('zh-CN', { maximumFractionDigits: d, minimumFractionDigits: 0 });
  };

  /* ---------- 状态 ---------- */
  /* 机型库统一补 id（搜索去重、示例按钮都依赖它） */
  PHONES.forEach((p, i) => { if (!p.id) p.id = 'p' + i; });

  /* 旧版本存的是 tele / ip68 两个布尔，迁移到 teleX / ip */
  function normalizePick(p) {
    const o = Object.assign({}, p);
    if (o.teleX === undefined) o.teleX = o.tele ? 3 : 0;
    if (o.ip === undefined) o.ip = o.ip68 ? 'IP68' : '';
    if (o.thick === undefined) o.thick = null;
    if (o.nits === undefined) o.nits = 0;
    if (o.hz === undefined) o.hz = 60;
    if (o.eye === undefined) o.eye = 0;
    if (o.wireless === undefined) o.wireless = 0;
    if (o.wl === undefined) o.wl = (o.wireless || 0) > 0;
    if (o.chipName === undefined) o.chipName = '';
    if (o.main === undefined) o.main = '';
    if (o.battery === undefined) o.battery = null;
    delete o.tele; delete o.ip68; delete o.est;
    return o;
  }

  /* 厂商没公布的关键参数（不猜，界面直说未公布） */
  const unknowns = p => {
    const out = [];
    if (!p.battery) out.push('电池容量');
    if (!p.charge) out.push('有线充电');
    return out;
  };

  let state = {
    picks: [],
    answers: {},
    phase: 1,
    qi: 0,
    weights: null,
    alpha: 1,
  };

  function load() {
    try {
      const raw = localStorage.getItem(LS) || localStorage.getItem('phonePicker.v5');
      if (!raw) return;
      const o = JSON.parse(raw);
      if (o && Array.isArray(o.picks)) {
        const legacy = !localStorage.getItem(LS);
        state = Object.assign(state, {
          picks: o.picks.map(normalizePick),
          answers: o.answers || {},
          phase: o.phase || 1,
          qi: legacy ? 0 : (o.qi || 0),
          weights: o.weights || null,
          alpha: typeof o.alpha === 'number' ? o.alpha : 1,
        });
        if (legacy) save();
      }
    } catch (e) { }
  }

  function save() {
    try {
      localStorage.setItem(LS, JSON.stringify({
        picks: state.picks, answers: state.answers,
        phase: state.phase, qi: state.qi, weights: state.weights, alpha: state.alpha,
      }));
    } catch (e) { }
  }

  function toast(msg, ms) {
    const el = $('#toast');
    el.textContent = msg;
    el.classList.add('on');
    clearTimeout(toast._t);
    toast._t = setTimeout(() => el.classList.remove('on'), ms || 2600);
  }

  /* ---------- 机型卡片 ---------- */
  const OS_LIST = ['iOS', 'Android', 'HarmonyOS'];

  function opt(list, cur, valKey) {
    return list.map((t, i) => `<option value="${i}" ${cur === i ? 'selected' : ''}>${esc(t.label || t)}</option>`).join('');
  }

  function pcard(p, i) {
    const letter = String.fromCharCode(65 + i);
    const screenOpts = TIERS.screen.map((t, k) => `<option value="${k}" ${p.screen === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
    const chipOpts = TIERS.chip.map((t, k) => `<option value="${k}" ${p.chip === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
    const camOpts = TIERS.cam.map((t, k) => `<option value="${k}" ${p.cam === k ? 'selected' : ''}>${esc(t.label)}</option>`).join('');
    const osOpts = OS_LIST.map(o => `<option value="${o}" ${p.os === o ? 'selected' : ''}>${o}</option>`).join('');
    const IP_LIST = ['IP69K', 'IP69', 'IP68', 'IP67', 'IP66', 'IP65', 'IP58', 'IP48', ''];
    const ipOpts = IP_LIST.map(v => `<option value="${v}" ${(p.ip || '') === v ? 'selected' : ''}>${v || '未标注'}</option>`).join('');
    const unk = unknowns(p);
    const scan = [
      p.res ? p.res + (p.ppi ? ' / ' + p.ppi + 'PPI' : '') : '',
      p.front ? '前置 ' + p.front : '',
      p.ap ? p.ap + ' 光圈' : '',
      p.rom ? p.rom : '',
      p.cpuHz ? p.cpuHz + 'GHz 主频' : '',
      p.nits ? '峰值 ' + p.nits + 'nit' : '',
    ].filter(Boolean).join(' · ');

    return `<div class="card pcard" data-key="${p.key}">
      <div class="pcard-head">
        <span class="slot">${letter}</span>
        <span class="pname">${esc((p.brand ? p.brand + ' ' : '') + (p.name || '未命名机型'))}</span>
        <span class="pbrand">${esc(p.chipName || '')}${unk.length ? '<span class="tag-est">' + esc(unk.join('、')) + ' 未公布</span>' : ''}</span>
        <span class="spacer"></span>
        <button class="btn btn-sm btn-ghost" data-del>移除</button>
      </div>
      <div class="prow">
        <div class="pf price"><label>到手价（元）</label><input type="number" data-f="price" min="0" step="100" value="${p.price || ''}" placeholder="必填"></div>
        <div class="pf"><label>存储（GB）</label><input type="number" data-f="storage" min="0" step="64" value="${p.storage || ''}"></div>
        <div class="pf"><label>屏幕尺寸（英寸）</label><input type="number" data-f="size" min="0" step="0.01" value="${p.size || ''}"></div>
      </div>
      <div class="prow">
        <div class="pf"><label>屏幕档位</label><select data-f="screen">${screenOpts}</select></div>
        <div class="pf"><label>芯片档位</label><select data-f="chip">${chipOpts}</select></div>
        <div class="pf"><label>芯片型号</label><input type="text" data-f="chipName" value="${esc(p.chipName || '')}" placeholder="${p.chipName ? '' : '厂商未公布'}"></div>
      </div>
      <div class="prow">
        <div class="pf"><label>影像档位</label><select data-f="cam">${camOpts}</select></div>
        <div class="pf wide"><label>主摄规格</label><input type="text" data-f="main" value="${esc(p.main || '')}" placeholder="如 50MP 1/1.28&quot; OIS"></div>
        <div class="pf"><label>长焦（光变倍）</label><input type="number" data-f="teleX" min="0" max="10" step="0.1" value="${p.teleX || 0}"></div>
      </div>
      <div class="prow">
        <div class="pf"><label>电池（mAh）</label><input type="number" data-f="battery" min="0" step="100" value="${p.battery || ''}" placeholder="${p.battery ? '' : '未公布'}"></div>
        <div class="pf"><label>重量（g）</label><input type="number" data-f="weight" min="0" step="1" value="${p.weight || ''}"></div>
        <div class="pf"><label>厚度（mm）</label><input type="number" data-f="thick" min="0" step="0.05" value="${p.thick || ''}"></div>
      </div>
      <div class="prow">
        <div class="pf"><label>有线充电（W）</label><input type="number" data-f="charge" min="0" step="5" value="${p.charge || ''}" placeholder="${p.charge ? '' : '未公布'}"></div>
        <div class="pf"><label>无线充电（W）</label><input type="number" data-f="wireless" min="0" step="5" value="${p.wireless || 0}" placeholder="${p.wl ? '支持，功率未标' : ''}"></div>
        <div class="pf"><label>刷新率（Hz）</label><input type="number" data-f="hz" min="0" step="1" value="${p.hz || ''}"></div>
      </div>
      <div class="prow">
        <div class="pf"><label>护眼（0-2）</label><input type="number" data-f="eye" min="0" max="2" step="1" value="${p.eye || 0}"></div>
        <div class="pf"><label>防护等级</label><select data-f="ip">${ipOpts}</select></div>
        <div class="pf"><label>系统</label><select data-f="os">${osOpts}</select></div>
      </div>
      <div class="pnote">${scan ? '<span class="pscan">' + esc(scan) + '</span><br>' : ''}${esc(p.note || ('来源：中关村在线参数页' + (p.zolId ? '（ID ' + p.zolId + '）' : '') + '，可改。' + (p.reviewCount ? '买家点评 ' + p.reviewCount + ' 条。' : '')))}</div>
    </div>`;
  }

  function updateHint() {
    const priced = state.picks.filter(p => p.price > 0).length;
    $('#hint').textContent = state.picks.length
      ? state.picks.length + ' 款已加入 · ' + priced + ' 款填了价格' + (priced >= 2 ? '，可以开始答题' : '（至少 2 款填价格才能比性价比）')
      : '至少 2 款才能比';
  }

  function renderPicks() {
    const box = $('#list');
    if (!state.picks.length) {
      box.innerHTML = `<div class="card guide">
        <div class="g-t">先加入你正在纠结的机型</div>
        <div class="g-b">在上面的框里搜「iPhone 17」「小米 17」「华为 Mate 80」这类型号，内置 ${PHONES.length} 款常见机型会自动带参数；库里没有就点「手动加一款」，参数照着商品页勾选即可。<br>有商品截图更省事：点上面「传截图」，型号和价格会自动填上。想先看效果就点「用一组示例」。</div>
      </div>`;
      updateHint();
      return;
    }
    box.innerHTML = state.picks.map(pcard).join('');
    updateHint();
  }

  /* ---------- 搜索 ---------- */
  const BRAND_EN = {
    苹果: 'apple iphone', 小米: 'xiaomi mi', 红米: 'redmi', 一加: 'oneplus',
    OPPO: 'oppo', vivo: 'vivo', iQOO: 'iqoo', 华为: 'huawei', 荣耀: 'honor',
    三星: 'samsung galaxy', 真我: 'realme', moto: 'motorola', 努比亚: 'nubia',
  };
  /* 机型名在库里是干净的「15」「K90」，人要搜的是「一加15」「红米K90」，
   * 所以把品牌和型号拼在一起也当成可命中的串 */
  function hayOf(p) {
    const b = p.brand || '';
    const en = BRAND_EN[b] || '';
    return [
      b + p.name, b + ' ' + p.name, en ? en + ' ' + p.name : '',
      p.name, p.brand, en, p.chipName || '', p.main || '', p.note || '',
    ].join(' ').toLowerCase();
  }
  function search(q) {
    const s = (q || '').trim().toLowerCase();
    if (!s) return [];
    const tight = s.replace(/[\s·]/g, '');
    const picked = state.picks.map(p => p.id);
    return PHONES.filter(p => {
      if (picked.indexOf(p.id) >= 0) return false;
      const hay = hayOf(p);
      if (hay.indexOf(s) >= 0) return true;
      return hay.replace(/[\s·]/g, '').indexOf(tight) >= 0;
    }).slice(0, 8);
  }

  function renderSug(list) {
    const box = $('#sug');
    if (!list.length) { box.classList.remove('on'); box.innerHTML = ''; return; }
    box.innerHTML = list.map(p =>
      `<div class="sug" data-add="${p.id}"><b>${esc(p.brand + ' ' + p.name)}</b><span>${esc(p.chipName || '芯片未公布')} · ${p.battery ? fmt(p.battery) + 'mAh' : '电池未公布'} · ${fmt(p.size, 2)}″</span></div>`
    ).join('');
    box.classList.add('on');
  }

  function addPhone(src, isCustom) {
    if (state.picks.length >= 5) { toast('最多放 5 款，多了判断会失焦'); return false; }
    const base = isCustom
      ? {
        brand: '', name: '', screen: 2, chip: 1, cam: 1, battery: null, weight: 190, thick: 8.2,
        charge: null, wireless: 0, wl: false, nits: 0, hz: 120, eye: 0, teleX: 0, ip: '', os: 'Android',
        size: 6.6, storage: 256, chipName: '', main: '', note: '手动录入，参数按你了解的填',
      }
      : src;
    const key = 'k' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
    const pick = normalizePick(base);
    pick.key = key;
    pick.price = null;
    state.picks.push(pick);
    renderPicks(); save();
    return true;
  }

  /* ---------- 截图识别（本机 OCR，型号+价格，参数仍从库里出） ---------- */
  const OCR_API = 'http://127.0.0.1:8123/ocr';
  let shotLog = [];

  const norm = s => String(s == null ? '' : s).toLowerCase().replace(/[\s\u3000·\-_/\\（）()：:，,。."'“”]/g, '');

  /* 一款机型能被人写出的几种样子：全名 / 中文品牌+型号 / 去掉品牌后缀 / 品牌末字+型号
   * 阈值 4 字符：太短的「17」会乱命中，「小米17」「Mate80」这种刚够特异
   * 品牌末字键是为了容忍 OCR 把「小」认成「刂」这类单字错读 */
  function keysOf(p) {
    const bare = norm(p.name);
    const brand = norm(p.brand);
    const out = [];
    if (bare.length >= 4) out.push(bare);
    const tail = bare.replace(/^(redmi|vivo|iqoo|oppo|iphone|galaxy|moto|honor)/, '');
    if (brand && bare.indexOf(brand) < 0) {
      out.push(brand + bare);
      if (tail !== bare && tail.length >= 2) out.push(brand + tail);
    }
    /* 品牌末字 + 品牌后面的型号：容忍「小」被 OCR 认成「刂」这类单字错读 */
    const afterBrand = (brand && bare.indexOf(brand) === 0) ? bare.slice(brand.length) : '';
    if (brand.length >= 2 && afterBrand.length >= 4) {
      out.push(brand.charAt(brand.length - 1) + afterBrand);
    }
    /* 短键阈值 4 字符；像 K90 / Z70 这种 3 字符但含两位数字的也放行 */
    if (tail !== bare && (tail.length >= 4 || (tail.length >= 3 && /\d{2}/.test(tail)))) out.push(tail);
    return out;
  }

  /* 品牌线索：图里出现哪个品牌词，就只在该品牌里认，避免「17promax」被 iPhone 抢走 */
  const BRAND_WORDS = [
    { brand: '苹果', words: ['iphone', '苹果', 'ipad', 'apple'] },
    { brand: '红米', words: ['红米', 'redmi'] },
    { brand: '小米', words: ['小米', 'xiaomi', '米'] },
    { brand: '一加', words: ['一加', 'oneplus'] },
    { brand: 'OPPO', words: ['oppo', 'findx', 'reno', '一加ace'] },
    { brand: 'iQOO', words: ['iqoo', 'neo'] },
    { brand: 'vivo', words: ['vivo', 'x300', 'x200', 'xfold'] },
    { brand: '荣耀', words: ['荣耀', 'honor', 'magic'] },
    { brand: '三星', words: ['三星', 'samsung', 'galaxy'] },
    { brand: '华为', words: ['华为', 'huawei', 'mate', 'pura', 'nova', '鸿蒙'] },
    { brand: '真我', words: ['真我', 'realme'] },
    { brand: '努比亚', words: ['努比亚', 'nubia', '红魔', 'redmagic'] },
    { brand: 'moto', words: ['moto', '摩托罗拉'] },
  ];

  function brandsIn(text) {
    const t = norm(text);
    const set = new Set();
    BRAND_WORDS.forEach(b => { if (b.words.some(w => t.indexOf(w) >= 0)) set.add(b.brand); });
    /* 红米也含「米」，同时会出现「小米」，两个都在集合里时以红米为准 */
    if (set.has('红米') && set.has('小米') && t.indexOf('redmi') < 0 && t.indexOf('红米') < 0) set.delete('红米');
    return set;
  }

  /* 长键先匹配并吃掉，避免 X300 抢了 X300 Pro 的字
   * 返回 [{ phone, key, full, score }]，full=true 表示命中的是「品牌+型号」的完整写法，更可信 */
  const MATCH_CANDS = (() => {
    const out = [];
    PHONES.forEach((p, i) => {
      const brandKey = norm(p.brand);
      keysOf(p).forEach(k => out.push({ key: k, idx: i, full: !!(brandKey && k.indexOf(brandKey) >= 0) }));
    });
    out.sort((a, b) => b.key.length - a.key.length);
    return out;
  })();

  function scan(text) {
    let t = text;
    const hits = [];
    const used = new Set();
    MATCH_CANDS.forEach(c => {
      if (used.has(c.idx)) return;
      const at = t.indexOf(c.key);
      if (at < 0) return;
      used.add(c.idx);
      hits.push({ phone: PHONES[c.idx], key: c.key, full: c.full, score: c.key.length + (c.full ? 10 : 0) });
      t = t.slice(0, at) + '\u0000'.repeat(c.key.length) + t.slice(at + c.key.length);
    });
    return hits;
  }

  function matchPhones(lines) {
    /* 商品列表通常一款一行：逐行匹配能把「小米17 / 17 Pro / 17 Pro Max」分开
     * 再叠加一次全文匹配，兜住跨行排版的情况；同一机型只留分最高的那次 */
    const bag = [];
    (lines || []).forEach(l => {
      const s = norm(l);
      if (s) scan(s).forEach(h => bag.push(h));
    });
    scan(norm((lines || []).join(' '))).forEach(h => bag.push(h));

    const best = new Map();
    bag.forEach(h => {
      const cur = best.get(h.phone.id);
      if (!cur || h.score > cur.score) best.set(h.phone.id, h);
    });

    let out = Array.from(best.values());
    /* 图里能确定品牌时，只留这个品牌的机型：宁可认不出，也不要认成别的牌子 */
    const brands = brandsIn((lines || []).join(' '));
    if (brands.size === 1) {
      const only = Array.from(brands)[0];
      out = out.filter(h => h.phone.brand === only);
    }
    return out.sort((a, b) => b.score - a.score);
  }

  function matchPrice(lines) {
    const t = lines.join(' ');
    const re = /[¥￥]\s*([0-9][0-9,]{1,6})|([0-9][0-9,]{2,6})\s*元|到手价\s*[:：]?\s*([0-9][0-9,]{2,6})/g;
    let m;
    while ((m = re.exec(t))) {
      const raw = m[1] || m[2] || m[3];
      if (!raw) continue;
      const v = Number(raw.replace(/,/g, ''));
      if (v >= 300 && v <= 20000) return v; /* 商品页最先露出的那个数通常是价 */
    }
    return null;
  }

  function readAsDataUrl(file) {
    return new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(new Error('读不了这个文件'));
      fr.readAsDataURL(file);
    });
  }

  /* 送 OCR 前先在前端放大一遍：Windows OCR 对小字（<1000px 宽的整图）识别很差，
   * 放大 2 倍再转无损 PNG，型号认对率明显高一截；太宽的长截图反而要缩 */
  function prepShot(file) {
    return new Promise(res => {
      const img = new Image();
      const url = URL.createObjectURL(file);
      const done = v => { URL.revokeObjectURL(url); res(v); };
      img.onload = () => {
        let scale = 1;
        if (img.width < 1000) scale = 2;
        if (img.width > 3600) scale = 0.6;
        let w = Math.round(img.width * scale);
        let h = Math.round(img.height * scale);
        if (h > 12000) { const k = 12000 / h; w = Math.round(w * k); h = 12000; }
        try {
          const c = document.createElement('canvas');
          c.width = w; c.height = h;
          const ctx = c.getContext('2d');
          ctx.imageSmoothingEnabled = true;
          ctx.imageSmoothingQuality = 'high';
          ctx.drawImage(img, 0, 0, w, h);
          done(c.toDataURL('image/png'));
        } catch (e) { done(null); }
      };
      img.onerror = () => done(null);
      img.src = url;
    });
  }

  function postOcr(dataUrl) {
    return fetch(OCR_API, {
      method: 'POST',
      /* 用 text/plain 发 JSON：简单请求不触发预检，file:// 打开时也能通 */
      headers: { 'Content-Type': 'text/plain;charset=UTF-8' },
      body: JSON.stringify({ image: dataUrl }),
    }).then(r => {
      if (!r.ok) throw new Error('HTTP ' + r.status);
      return r.json();
    });
  }

  function shotRender(loading) {
    const panel = $('#shotPanel');
    panel.hidden = false;
    panel.innerHTML = [
      loading ? `<div class="sp-row"><span class="sp-dot"></span>${esc(loading)}</div>` : '',
      shotLog.map(s => {
        if (s.err) return `<div class="sp-block"><div class="sp-row sp-bad">✕ ${esc(s.file)}：${esc(s.err)}</div>
          ${(s.lines && s.lines.length) ? `<details class="sp-raw"><summary>看识别原文</summary><pre>${esc(s.lines.join('\n'))}</pre></details>` : ''}</div>`;
        const chips = [
          (s.added || []).map(n => `<span class="sp-chip">${esc(n)} 已加入</span>`).join(''),
          (s.dup || []).map(n => `<span class="sp-chip dup">${esc(n)} 已在列表</span>`).join(''),
        ].join('') || '<span class="sp-none">没认出机型，看下面原文或手动加</span>';
        const cands = (s.cand && s.cand.length)
          ? `<div class="sp-cand"><span class="sp-cand-l">图里还看到：</span>${s.cand.map(c =>
            `<button class="sp-add" data-spadd="${esc(c.id)}">＋ ${esc(c.name)}</button>`).join('')}</div>`
          : '';
        const why = (s.hits && s.hits.length)
          ? `<div class="sp-why">识别依据：${s.hits.map(h => esc(h.phone.brand + ' ' + h.phone.name) + ' ← 「' + esc(h.key) + '」').join('；')}</div>`
          : '';
        return `<div class="sp-block">
          <div class="sp-row sp-ok">✓ ${esc(s.file)}：认出 ${(s.phones || []).length} 款，新加入 ${(s.added || []).length} 款${s.price ? '，价格 ¥' + fmt(s.price) : ''}</div>
          <div class="sp-chips">${chips}</div>
          ${cands}
          ${why}
          ${s.price ? '<div class="sp-tip">价格是识别出来的，可能混进别的数字，在卡片里核对一下。</div>' : ''}
          <details class="sp-raw"><summary>看识别原文</summary><pre>${esc((s.lines || []).join('\n'))}</pre></details>
        </div>`;
      }).join(''),
      (shotLog.length && !loading) ? '<div class="sp-foot"><button class="btn btn-sm btn-ghost" id="spClear">清掉识别记录</button></div>' : '',
    ].join('');
  }

  function probeOcr() {
    const el = $('#shotHint');
    if (!el) return;
    fetch(OCR_API.replace('/ocr', '/health'), { cache: 'no-store' })
      .then(r => (r.ok ? r.json() : null))
      .catch(() => null)
      .then(j => {
        if (j && j.ok) { el.textContent = '识别引擎已就绪，商品页、详情页截图都行，可多张'; return; }
        el.textContent = '要先双击 start.bat 打开服务，识别才能用；不跑也能手动输型号';
        el.classList.add('warn');
      });
  }

  async function shotFiles(files) {
    const list = Array.from(files).filter(f => /^image\//.test(f.type)).slice(0, 5);
    if (!list.length) return;
    for (let i = 0; i < list.length; i++) {
      const f = list[i];
      shotRender('正在识别第 ' + (i + 1) + ' 张：' + (f.name || '截图'));
      let lines = [];
      let err = '';
      try {
        const dataUrl = (await prepShot(f)) || (await readAsDataUrl(f));
        const r = await postOcr(dataUrl);
        if (!r.ok) err = r.error || '识别失败';
        else lines = r.lines || [];
      } catch (e) {
        err = '连不上本机识别服务，先用 start.bat 打开';
      }
      const hits = err ? [] : matchPhones(lines);
      const price = err ? null : matchPrice(lines);
      const added = [];
      const dup = [];
      /* 只自动加最可信的那一款：一张图里混着「17 / 17 Pro / 17 Pro Max」时，
       * 全塞进去最容易错，其余的留给用户点一下再加 */
      const auto = hits.slice(0, 1);
      const rest = hits.slice(1, 5);
      auto.forEach(h => {
        const p = h.phone;
        const ex = state.picks.find(x => x.name === p.name && x.brand === p.brand);
        if (ex) {
          if (!ex.price && price) ex.price = price; /* 已有卡片没填价，补上 */
          dup.push(p.brand + ' ' + p.name);
          return;
        }
        if (state.picks.length >= 5) return;
        if (!addPhone(p)) return;
        const last = state.picks[state.picks.length - 1];
        if (last && price) last.price = price;
        added.push(p.brand + ' ' + p.name);
      });
      shotLog.push({
        file: f.name || '截图', lines, hits, phones: hits.map(h => h.phone), price, added, dup, err,
        cand: rest.map(h => ({ id: h.phone.id, name: h.phone.brand + ' ' + h.phone.name, key: h.key, score: h.score })),
      });
    }
    renderPicks(); save(); shotRender();
    const added = shotLog.reduce((n, s) => n + (s.added || []).length, 0);
    if (added) toast('已从截图加入 ' + added + ' 款，价格核对一下');
    else if (shotLog.length && shotLog.every(s => s.err)) toast('截图识别要先跑 start.bat，也可以直接输型号');
    else toast('没从截图里认出机型，手动加一款更稳');
  }

  /* ---------- 答题 ---------- */
  function renderQuiz() {
    const q = QUESTIONS[state.qi];
    const total = QUESTIONS.length;
    const pct = Math.round(((state.qi + 1) / total) * 100);
    const answered = state.answers[q.id];

    $('#quiz').innerHTML = `
      <div class="q-meta">
        <span>第 ${state.qi + 1} / ${total} 题</span>
        <span class="q-tag">${esc(q.tag)}</span>
        <div class="q-bar"><i style="width:${pct}%"></i></div>
      </div>
      <div class="q-title">${esc(q.title)}</div>
      <div class="q-sub">${esc(q.sub || '')}${state.qi === 0 ? ' · 不确定时选「先都比较」即可' : ''}</div>
      ${q.kind === 'level' ? `<div class="q-scale"><span>不在意</span>${[1, 2, 3, 4, 5].map(n => `<i class="sc${answered === n - 1 ? ' sc-on' : ''}">${n}</i>`).join('')}<span>很在意</span></div>` : ''}
      <div class="opts">
        ${q.options.map((o, i) => `
          <button class="opt ${answered === i ? 'on' : ''}" data-opt="${i}">
            <span class="dot"></span>
            <span class="opt-main">
              <span class="ot">${esc(o.label)}</span>
              ${o.desc ? `<span class="od">${esc(o.desc)}</span>` : ''}
            </span>
          </button>`).join('')}
      </div>
      <div class="q-foot">
        <button class="btn btn-sm btn-ghost" id="btnPrev" ${state.qi === 0 ? 'disabled' : ''}>上一题</button>
        <span class="spacer"></span>
        <span class="q-hint">${answered !== undefined ? '已选，可改' : '选一个自动进入下一题'}</span>
        <button class="btn btn-sm btn-primary" id="btnNext">${state.qi === QUESTIONS.length - 1 ? '看结论' : '下一题'}</button>
      </div>`;
  }

  function answer(i) {
    const q = QUESTIONS[state.qi];
    state.answers[q.id] = i;
    $$('#quiz .opt').forEach((el, k) => el.classList.toggle('on', k === i));
    $$('#quiz .q-scale i').forEach((el, k) => el.classList.toggle('sc-on', k === i));
    save();
    setTimeout(() => {
      if (state.qi < QUESTIONS.length - 1) { state.qi++; renderQuiz(); save(); }
      else finish();
    }, 320);
  }

  /* ---------- 结果 ---------- */
  function currentRun() {
    const priced = state.picks.filter(p => p.price > 0);
    if (priced.length < 2) return null;
    return Engine.run(priced, state.answers, { alpha: 1 });
  }

  function finish() {
    const res = currentRun();
    if (!res) { toast('至少 2 款填了价格才能算'); return; }
    state.phase = 3;
    renderResult(res);
    setStep(3);
    save();
    $('.sec3').scrollIntoView({ block: 'start', behavior: 'smooth' });
  }

  function winnerCard(res) {
    const w = res.winner;
    if (!w) {
      return `<div class="card winner">
        <div class="w-eyebrow">没有合格候选</div>
        <div class="w-name">全被条件筛掉了</div>
        <div class="w-reason">${esc(Engine.reason(res))}</div>
      </div>`;
    }
    const h = w.battMin ? Math.floor(w.battMin / 60) : 0;
    const m = w.battMin ? w.battMin % 60 : 0;
    const realLine = [
      w.perfReal ? '芯片级综合 ' + fmt(w.perfReal, 1) + ' 分' + (w.perfSrc === 2 ? '（同代换算）' : '（榜单实测）') : '',
      w.battMin ? '整机 5G 续航实测 ' + h + ' 小时 ' + m + ' 分' : '',
    ].filter(Boolean).join(' · ');
    const reviewN = Number(w.reviewCount) || 0;
    return `<div class="card winner">
      <div class="w-eyebrow">${res.qualified.length ? '最适合你的一款' : '没有一款完全达标，最接近的是'}</div>
      <div class="w-name">${esc(w.brand + ' ' + w.name)}</div>
      <div class="w-price">到手 ¥${fmt(w.price)} · ${esc(w.chipName || '芯片未公布')}</div>
      ${realLine ? `<div class="w-real">${esc(realLine)}</div>` : ''}
      <div class="w-reason">${esc(Engine.reason(res))}</div>
      <div class="w-evidence">评分依据：${w.battMin ? '有整机续航实测' : '续航按电池容量估算'}；${w.perfReal ? (w.perfSrc === 2 ? '性能按同代芯片换算' : '性能参考芯片级榜单实测') : '性能按芯片档位估算'}。拍照、屏幕、手感、充电和防护不是整机实验室测评，按公开规格推估；${reviewN ? 'ZOL ' + reviewN + ' 条买家点评主题只作小幅修正。' : '暂无可用的买家点评主题修正。'}</div>
      <div class="w-stats">
        <div class="stat"><div class="k">性价比指数</div><div class="v">${fmt(w.V, 2)}<span class="u">分/百元</span></div></div>
        <div class="stat"><div class="k">综合得分</div><div class="v">${fmt(w.S, 1)}<span class="u">/100</span></div></div>
        <div class="stat"><div class="k">要求线</div><div class="v">${res.floor || '—'}<span class="u">分</span></div></div>
      </div>
      <div class="weak">${esc(Engine.weakPoint(res))}</div>
    </div>`;
  }

  function needsBlock() {
    const rows = [
      ['日常场景', 'usecase'], ['游戏负载', 'gameuse'], ['拍摄对象', 'photouse'],
      ['充电环境', 'batteryuse'], ['重量上限', 'carry'], ['当前痛点', 'pain'],
    ].map(([label, id]) => {
      const q = QUESTIONS.find(x => x.id === id);
      const opt = q && q.options[state.answers[id]];
      return opt ? `<div class="need-line"><b>${esc(label)}</b><span>${esc(opt.label)}</span></div>` : '';
    }).filter(Boolean).join('');
    if (!rows) return '';
    return `<div class="sec-head" style="margin:6px 0 8px"><div class="sec-title" style="font-size:14px">我理解的你的需求</div>
      <div class="sec-sub">核对场景和限制是否符合你的本意；点「改答案」可调整</div></div>
      <div class="card need-profile">${rows}</div>`;
  }

  /* 手机竖屏放不下并排三列，同一份数据再出一份「一款一张卡」的窄屏版 */
  function stacked(items, winner, fields) {
    return `<div class="stack">${items.map(it => `<div class="stack-c${it.id === winner.id ? ' win' : ''}">
      <div class="stack-h">${esc(it.brand + ' ' + it.name)}${it.price ? ' · ¥' + fmt(it.price) : ''}</div>
      ${fields.map(f => `<div class="stack-r"><span>${esc(f[0])}</span><b>${f[1](it)}</b></div>`).join('')}
    </div>`).join('')}</div>`;
  }

  function scoreTable(res) {
    const items = res.items;
    if (!items.length) return '';
    const dimIds = DIMS.map(d => d.id);
    const head = items.map(it => `<th class="${it.id === res.winner.id ? 'winner-col' : ''}">${esc(it.brand + ' ' + it.name)}</th>`).join('');
    const rows = dimIds.map(id => {
      const label = DIMS.find(d => d.id === id).label;
      const wgt = Math.round((res.weights[id] || 0) * 100);
      const cells = items.map(it => {
        const d = it.dims.find(x => x.id === id);
        const tag = evidenceTag(d);
        return `<td>${fmt(d.score, 0)}${tag}</td>`;
      }).join('');
      return `<tr><td class="dim">${label}<span class="w">${wgt}%</span></td>${cells}</tr>`;
    }).join('');

    const total = `
      <tr class="total"><td>综合分 S</td>${items.map(it => `<td>${fmt(it.S, 1)}</td>`).join('')}</tr>
      <tr class="total"><td>每百元得分 V</td>${items.map(it => `<td>${fmt(it.V, 2)}</td>`).join('')}</tr>
      <tr class="total"><td>到手价</td>${items.map(it => `<td>¥${fmt(it.price)}</td>`).join('')}</tr>`;

    const fields = dimIds.map(id => {
      const label = DIMS.find(d => d.id === id).label + ' ' + Math.round((res.weights[id] || 0) * 100) + '%';
      return [label, it => {
        const d = it.dims.find(x => x.id === id) || {};
        return fmt(d.score, 0) + evidenceTag(d);
      }];
    }).concat([
      ['综合分 S', it => fmt(it.S, 1)],
      ['每百元得分 V', it => fmt(it.V, 2)],
      ['到手价', it => '¥' + fmt(it.price)],
    ]);

    return `<div class="card tbl-wrap"><table class="cmp">
      <thead><tr><th>维度（权重）</th>${head}</tr></thead>
      <tbody>${rows}${total}</tbody></table>${stacked(items, res.winner, fields)}</div>`;
  }

  function evidenceTag(d) {
    if (!d || !d.evidence) return '';
    const est = /估|换算|缺资料|规格|重量|功率|容量|档位/.test(d.evidence);
    const detail = (d.reviewCount ? '相关买家点评主题 ' + d.reviewCount + ' 条，仅作小幅修正。' : '') + '评分依据：' + d.evidence;
    return `<span class="real-tag${est ? ' est' : ''}" title="${esc(detail)}">${esc(d.evidence)}</span>`;
  }

  function specTable(res) {
    const items = res.items;
    if (!items.length) return '';
    const head = items.map(it => `<th class="${it.id === res.winner.id ? 'winner-col' : ''}">${esc(it.brand + ' ' + it.name)}</th>`).join('');
    const FIELDS = [
      ['芯片', it => esc(it.chipName || '厂商未公布') + '<span class="sub">' + esc(TIERS.chip[it.chip] ? TIERS.chip[it.chip].short : '') + (it.cpuHz ? ' · ' + fmt(it.cpuHz, 1) + 'GHz 主频' : '') + '</span>'],
      ['芯片级性能参考', it => {
        if (!it.perfReal) return '<span class="sub">芯片档位估算，非整机游戏测试</span>';
        const note = it.perfSrc === 2 ? '同代换算' : '极客湾芯片榜单实测；非整机游戏测试';
        const warn = /缩水/.test(it.perfTag || '') ? '缩水版' : /超频/.test(it.perfTag || '') ? '超频版' : '';
        return fmt(it.perfReal, 1) + ' 分<span class="sub">' + [note, warn].filter(Boolean).join(' · ') + '</span>';
      }],
      ['整机实测续航', it => {
        if (!it.battMin) return '<span class="sub">未上榜，按 ' + (it.battery ? fmt(it.battery) + 'mAh 粗估' : '容量不明，按中性值') + '</span>';
        const h = Math.floor(it.battMin / 60), m = it.battMin % 60;
        return h + 'h' + String(m).padStart(2, '0') + 'min<span class="sub">极客湾 5G 实测</span>';
      }],
      ['屏幕', it => {
        const sh = TIERS.screen[it.screen] ? TIERS.screen[it.screen].short : '—';
        const sub = [/Hz/i.test(sh) ? '' : (it.hz ? fmt(it.hz) + 'Hz' : ''), it.nits ? '峰值 ' + fmt(it.nits) + 'nit' + (it.nits > 5000 ? '（厂商宣传）' : '') : ''].filter(Boolean).join(' · ');
        return fmt(it.size, 2) + '″ ' + esc(sh) + (sub ? '<span class="sub">' + esc(sub) + '</span>' : '');
      }],
      ['分辨率', it => (it.res ? esc(it.res) : '<span class="sub">未公布</span>') + (it.ppi ? '<span class="sub">' + fmt(it.ppi) + ' PPI</span>' : '')],
      ['影像', it => {
        const n = it.rear ? ({ 1: '单摄', 2: '双摄', 3: '三摄', 4: '四摄' }[it.rear] || '') : '';
        const cap = TIERS.cam[it.cam] ? TIERS.cam[it.cam].short : '';
        const tail = it.teleX >= 3 ? '含 ' + fmt(it.teleX, 1) + 'x 长焦' : '';
        return (n ? esc(n) : '<span class="sub">未公布</span>') + '<span class="sub">' + [cap ? '影像 ' + cap : '', tail].filter(Boolean).join(' · ') + '</span>';
      }],
      ['主摄', it => esc(it.main || '—') + (it.ap ? '<span class="sub">' + esc(it.ap) + ' 光圈</span>' : '')],
      ['前置', it => (it.front ? esc(it.front) + '<span class="sub">自拍</span>' : '<span class="sub">未公布</span>')],
      ['长焦', it => {
        if (!it.hasTele) return '<span class="sub">无</span>';
        const head = it.teleX > 0
          ? fmt(it.teleX, 1) + 'x 光变'
          : (it.teleKind === '潜望' ? '潜望长焦' : '长焦');
        const bits = [it.telePx, it.teleAp].filter(Boolean).join(' · ');
        const tail = [bits, it.teleX > 0 ? '' : '倍数未公布'].filter(Boolean).join(' · ');
        return esc(head) + (tail ? '<span class="sub">' + esc(tail) + '</span>' : '');
      }],
      ['电池', it => it.battery ? fmt(it.battery) + ' mAh' : '<span class="sub">未公布</span>'],
      ['充电', it => it.charge ? fmt(it.charge) + ' W' : '<span class="sub">未公布</span>'],
      ['无线充', it => (it.wireless > 0 ? fmt(it.wireless) + ' W'
        : it.wl === 1 ? '支持，功率未标'
          : it.wl === 0 ? '不支持' : '<span class="sub">未标注</span>')],
      ['重量 / 厚度', it => fmt(it.weight) + ' g' + (it.thick ? '<span class="sub">' + fmt(it.thick, 2) + ' mm</span>' : '')],
      ['防护', it => it.ip ? esc(it.ip) : '<span class="sub">未标注</span>'],
      ['实用功能', it => {
        const bits = [];
        if (it.nfc !== null && it.nfc !== undefined) bits.push(it.nfc ? 'NFC' : '<span class="sub">无 NFC</span>');
        if (it.ir !== null && it.ir !== undefined) bits.push(it.ir ? '红外' : '');
        if (it.fp) bits.push(it.fp === '有' ? '指纹' : it.fp + '指纹');
        if (!bits.length) return '<span class="sub">未公布</span>';
        return bits.filter(Boolean).map(b => (b.startsWith('<') ? b : esc(b))).join(' · ');
      }],
      ['影音', it => {
        const a = it.spk ? esc(it.spk) : '<span class="sub">扬声器未标</span>';
        const b = it.ois === 1 ? 'OIS 光学防抖' : (it.ois === 0 ? '<span class="sub">无 OIS</span>' : '<span class="sub">防抖未标</span>');
        return a + '<span class="sub">' + b + '</span>';
      }],
      ['系统', it => esc(it.os)],
      ['存储', it => fmt(it.storage) + ' GB 起' + (it.rom ? '<span class="sub">' + esc(it.rom) + '</span>' : '')],
    ];
    const row = (label, fn) => `<tr><td class="dim">${label}</td>${items.map(it => `<td>${fn(it)}</td>`).join('')}</tr>`;
    const body = FIELDS.map(f => row(f[0], f[1])).join('');
    const missNote = items.some(it => !it.battery || !it.charge || !it.ip)
      ? '<div class="est-note">「未公布」是该厂商没公开这项数据，不做估算；想要精确值可以照着商品页在机型卡里改。</div>' : '';
    return `<div class="card tbl-wrap"><table class="cmp">
      <thead><tr><th>参数</th>${head}</tr></thead><tbody>${body}</tbody></table>
      ${stacked(items, res.winner, FIELDS)}${missNote}</div>`;
  }

  /* 买家口碑：来自 ZOL 用户点评里出现最多的点，正负都列 */
  function reviewBlock(res) {
    const items = res.items.filter(it => (it.rvw && Object.keys(it.rvw).length) ||
      (it.pros && it.pros.length) || (it.cons && it.cons.length));
    if (!items.length) return '';
    const winner = res.winner;

    /* 对照表：只挑这几款机型被提得最多的主题，一行一个维度 */
    const weightOf = {};
    items.forEach(it => Object.keys(it.rvw || {}).forEach(k => {
      const q = it.rvw[k] || [0, 0];
      weightOf[k] = (weightOf[k] || 0) + q[0] + q[1];
    }));
    const topics = Object.keys(weightOf).sort((a, b) => weightOf[b] - weightOf[a]).slice(0, 6);
    const tbl = topics.length ? `<div class="rvw-tbl" style="--n:${items.length}">
      <div class="rvw-row rvw-head"><span class="rvw-k">买家说</span>${items.map(it =>
      `<span class="rvw-v${it.id === winner.id ? ' rvw-win' : ''}">${esc(it.brand + ' ' + it.name)}</span>`).join('')}</div>
      ${topics.map(k => `<div class="rvw-row"><span class="rvw-k">${esc(k)}</span>${items.map(it => {
        const q = (it.rvw || {})[k];
        if (!q) return '<span class="rvw-v dim">—</span>';
        const p = q[0], n = q[1];
        return '<span class="rvw-v">' + (p ? '<b class="rvw-p">＋' + p + '</b> ' : '') +
          (n ? '<b class="rvw-n">－' + n + '</b>' : (p ? '' : '—')) + '</span>';
      }).join('')}</div>`).join('')}
    </div>` : '';
    const note = '<div class="rvw-note">＋ 是该维度被夸的条数，－ 是被吐槽的条数，都从这款的用户点评里数出来的；空着表示没人提。</div>';

    return `<div class="sec-head" style="margin:14px 0 8px"><div class="sec-title" style="font-size:14px">买家怎么说</div>
      <div class="sec-sub">${res.items.length ? res.items.filter(it => it.reviewCount > 0).length : 0} 款的用户点评按维度数过一遍，好坏都留着</div></div>
      <div class="card reviews">
        ${tbl}${note}
        ${items.map(it => `<div class="rv${it.id === winner.id ? ' rv-win' : ''}">
          <div class="rv-head"><b>${esc(it.brand + ' ' + it.name)}</b><span>¥${fmt(it.price)}${it.reviewCount ? ' · ' + it.reviewCount + ' 条点评' : ''}</span></div>
          <div class="rv-body">
            ${(it.pros || []).map(t => `<span class="rv-p">＋ ${esc(t)}</span>`).join('')}
            ${(it.cons || []).map(t => `<span class="rv-c">－ ${esc(t)}</span>`).join('')}
            ${!(it.pros || []).length && !(it.cons || []).length ? '<span class="rv-c">点评里没有形成集中的说法</span>' : ''}
          </div>
        </div>`).join('')}
      </div>`;
  }

  function outsBlock(res) {
    if (!res.out.length) return '';
    return `<div class="sec-head" style="margin:6px 0 8px"><div class="sec-title" style="font-size:14px">被条件筛掉的</div>
      <div class="sec-sub">不是不好，是不符合你这次的要求</div></div>
      <div class="card outs">
        ${res.out.map(o => `<div class="out-item"><span class="x">✕</span>
          <div><b>${esc(o.phone.name)}</b> <span>${esc(o.reasons.join(' / '))}</span></div></div>`).join('')}
      </div>`;
  }

  /* 权重只展示不给调：占比来自答题时选的在意程度 */
  function tuneBlock(res) {
    return `<div class="tune-wrap">
      <div class="sec-head" style="margin:6px 0 8px"><div class="sec-title" style="font-size:14px">这次的权重</div>
      <div class="sec-sub">由你答题选的在意程度换算，改动请点右上「改答案」</div></div>
      <div class="card tune tune-read">
        ${DIMS.map(d => `<div class="tune-row">
          <label>${esc(d.label)}</label>
          <div class="wbar"><i style="width:${Math.round((res.weights[d.id] || 0) * 100)}%"></i></div>
          <span class="v">${Math.round((res.weights[d.id] || 0) * 100)}%</span>
        </div>`).join('')}
      </div>
    </div>`;
  }

  function renderResult(res) {
    const box = $('#result');
    const power = Engine.powerNote(res);
    const has = res.items.length > 0;
    box.innerHTML = [
      winnerCard(res),
      needsBlock(),
      power ? `<div class="card power">要不要加钱：${esc(power)}</div>` : '',
      has ? `<div class="sec-head" style="margin:6px 0 8px"><div class="sec-title" style="font-size:14px">分数怎么来的</div>
      <div class="sec-sub">每格 0–100；标签标出实测、换算、规格估分和口碑修正</div></div>` : '',
      has ? scoreTable(res) : '',
      has ? `<div class="evidence-legend">「芯片实测」是芯片榜单分，不是整机游戏测试；「整机实测」是统一条件下的续航测试；「换算 / 规格估」不是实测。「口碑」只表示抓取到的相关买家点评主题对该项作了小幅修正。</div>` : '',
      has ? `<div class="sec-head" style="margin:6px 0 8px"><div class="sec-title" style="font-size:14px">参数对比</div>
        <div class="sec-sub">续航优先用整机测试；性能数据是芯片级榜单分，不代表该手机的持续帧率或温度</div></div>` : '',
      has ? specTable(res) : '',
      reviewBlock(res),
      outsBlock(res),
      tuneBlock(res),
    ].join('');
  }

  /* ---------- 重算 ---------- */
  function refresh() {
    const res = currentRun();
    if (res) renderResult(res);
    save();
  }

  /* ---------- 步骤 ---------- */
  function setStep(n) {
    $$('.step').forEach(s => {
      const k = Number(s.dataset.step);
      s.classList.toggle('on', k === n);
      s.classList.toggle('done', k < n);
    });
    $('.sec1').style.display = n === 1 ? '' : 'none';
    $('.sec2').style.display = n === 2 ? '' : 'none';
    $('.sec3').style.display = n === 3 ? '' : 'none';
    state.phase = n;
  }

  /* ---------- 事件 ---------- */
  function bind() {
    const q = $('#q');
    q.addEventListener('input', () => renderSug(search(q.value)));
    q.addEventListener('keydown', e => {
      if (e.key === 'Enter') { addTyped(); }
    });
    $('#sug').addEventListener('click', e => {
      const el = e.target.closest('[data-add]');
      if (!el) return;
      const p = PHONES.find(x => x.id === el.dataset.add);
      if (p) addPhone(p);
      q.value = '';
      renderSug([]);
    });
    $('#btnAddTyped').addEventListener('click', addTyped);
    $('#btnShot').addEventListener('click', () => $('#shotFile').click());
    $('#shotFile').addEventListener('change', e => {
      shotFiles(e.target.files);
      e.target.value = '';
    });
    const shotbar = $('.shotbar');
    ['dragenter', 'dragover'].forEach(ev => shotbar.addEventListener(ev, e => {
      e.preventDefault(); shotbar.classList.add('on');
    }));
    ['dragleave', 'dragend', 'drop'].forEach(ev => shotbar.addEventListener(ev, e => {
      e.preventDefault(); shotbar.classList.remove('on');
    }));
    shotbar.addEventListener('drop', e => {
      if (e.dataTransfer && e.dataTransfer.files && e.dataTransfer.files.length) shotFiles(e.dataTransfer.files);
    });
    $('#shotPanel').addEventListener('click', e => {
      if (e.target.closest('#spClear')) { shotLog = []; $('#shotPanel').hidden = true; $('#shotPanel').innerHTML = ''; return; }
      const add = e.target.closest('[data-spadd]');
      if (add) {
        const p = PHONES.find(x => x.id === add.dataset.spadd);
        if (p) {
          if (state.picks.length >= 5) { toast('最多放 5 款'); return; }
          if (!addPhone(p)) return;
          renderPicks(); save();
          add.disabled = true;
          add.textContent = '已加入';
          toast('已加入 ' + p.brand + ' ' + p.name + '，价格记得填');
        }
      }
    });
    $('#btnManual').addEventListener('click', () => { addPhone(null, true); });
    $('#btnDemo').addEventListener('click', () => {
      state.picks = [];
      const demo = [['苹果 iPhone 17', 5799], ['小米 17', 4199], ['vivo X300', 4199]];
      demo.forEach(([full, price]) => {
        const p = PHONES.find(x => (x.brand + ' ' + x.name) === full) || PHONES.find(x => x.name === full);
        if (!p) return;
        addPhone(p);
        const last = state.picks[state.picks.length - 1];
        if (last) last.price = price;
      });
      renderPicks(); save();
      toast('已放入 3 款示例，价格可以改成你看到的实价');
    });

    $('#list').addEventListener('input', e => {
      const cardEl = e.target.closest('.pcard');
      if (!cardEl) return;
      const p = state.picks.find(x => x.key === cardEl.dataset.key);
      const f = e.target.dataset.f;
      if (!p || !f) return;
      if (f === 'ip' || f === 'os' || f === 'chipName' || f === 'main') p[f] = e.target.value;
      else if (f === 'screen' || f === 'chip' || f === 'cam') p[f] = Number(e.target.value);
      else p[f] = e.target.value === '' ? null : Number(e.target.value);
      updateHint(); save();
    });

    $('#list').addEventListener('click', e => {
      if (!e.target.closest('[data-del]')) return;
      const key = e.target.closest('.pcard').dataset.key;
      state.picks = state.picks.filter(x => x.key !== key);
      renderPicks(); save();
    });

    $('#quiz').addEventListener('click', e => {
      const o = e.target.closest('[data-opt]');
      if (o) { answer(Number(o.dataset.opt)); return; }
      if (e.target.closest('#btnPrev')) {
        if (state.qi > 0) { state.qi--; renderQuiz(); save(); }
        return;
      }
      if (e.target.closest('#btnNext')) {
        if (state.answers[QUESTIONS[state.qi].id] === undefined) return toast('先选一个');
        if (state.qi < QUESTIONS.length - 1) { state.qi++; renderQuiz(); save(); }
        else finish();
      }
    });

    $('#btnStart').addEventListener('click', () => {
      const priced = state.picks.filter(p => p.price > 0).length;
      if (state.picks.length < 2) return toast('先加至少 2 款机型');
      if (priced < 2) return toast('至少 2 款要填到手价，不然没法比性价比');
      state.qi = 0;
      setStep(2);
      renderQuiz();
      save();
      $('.sec2').scrollIntoView({ block: 'start', behavior: 'smooth' });
    });

    $('#btnRetake').addEventListener('click', () => {      state.qi = 0;
      setStep(2);
      renderQuiz();
      save();
      $('.sec2').scrollIntoView({ block: 'start', behavior: 'smooth' });
    });
    $('#btnPrint').addEventListener('click', () => window.print());

    $('#btnReset').addEventListener('click', () => {
      if (!confirm('清空所有机型与答案，从头开始？')) return;
      state = { picks: [], answers: {}, phase: 1, qi: 0, weights: null, alpha: 1 };
      save();
      setStep(1);
      renderPicks();
      $('#q').value = '';
      renderSug([]);
    });
  }

  function addTyped() {
    const v = $('#q').value.trim();
    if (!v) return toast('先输个型号');
    const list = search(v);
    if (list.length) {
      if (addPhone(list[0])) {
        $('#q').value = '';
        renderSug([]);
      }
      return;
    }
    // 库里没有：建一个空卡，名字用输入值
    if (!addPhone(null, true)) return;
    const last = state.picks[state.picks.length - 1];
    if (last) { last.name = v; renderPicks(); save(); }
    toast('库里没有这款，已建空卡，按你了解的参数填一下');
    $('#q').value = '';
    renderSug([]);
  }

  /* ---------- 启动 ---------- */
  /* 暴露几个纯函数，方便在控制台核对识别结果（不影响正常使用） */
  window.__picker = { matchPhones, matchPrice, keysOf, PHONES };

  load();
  renderPicks();
  bind();
  probeOcr();

  if (state.phase === 2) {
    setStep(2);
    renderQuiz();
  } else if (state.phase === 3 && state.picks.filter(p => p.price > 0).length >= 2) {
    setStep(3);
    const res = currentRun();
    if (res) renderResult(res);
  } else {
    setStep(1);
  }
})();

