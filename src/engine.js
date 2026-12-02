/* 打分与推荐引擎：纯函数，不依赖网络与模型
 * 流程：答题 → 合并权重与硬条件 → 筛选 → 逐维度打分 → 综合分 S → 性价比 V → 划要求线 → 出结论 */

const Engine = (() => {
  'use strict';

  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  const round = (v, n) => {
    const f = Math.pow(10, n === undefined ? 1 : n);
    return Math.round(v * f) / f;
  };
  const rangeScore = (v, lo, hi) => 12 + clamp((v - lo) / (hi - lo || 1), 0, 1) * 88;

  function tierScore(tiers, idx) {
    const t = tiers[idx];
    return t ? t.score : 50;
  }

  /* 防护等级 -> 分数：IP69K > IP69 > IP68 > IP67 > IP66 > IP65 > IP58 > 无 */
  function ipScore(ip) {
    if (!ip) return 50;
    const s = String(ip).toUpperCase();
    if (s.indexOf('69K') >= 0) return 100;
    if (s.indexOf('69') >= 0) return 96;
    if (s.indexOf('68') >= 0) return 90;
    if (s.indexOf('67') >= 0) return 78;
    if (s.indexOf('66') >= 0) return 68;
    if (s.indexOf('65') >= 0) return 60;
    if (s.indexOf('64') >= 0) return 56;
    if (s.indexOf('58') >= 0 || s.indexOf('48') >= 0) return 50;
    return 45;
  }

  function hasTele(p) { return (p.teleX || 0) > 0 || !!p.tele || !!p.hasTele; }
  function hasIp68(p) { return /IP6[89]|IP69K/i.test(p.ip || ''); }

  /* ZOL 点评主题只用于小幅校正，避免少量买家留言压过实测或被误当成总体评分。 */
  function reviewSignal(p, topics) {
    let good = 0, bad = 0;
    topics.forEach(topic => {
      const pair = p.rvw && p.rvw[topic];
      if (Array.isArray(pair)) { good += Number(pair[0]) || 0; bad += Number(pair[1]) || 0; }
    });
    const mentions = good + bad;
    return {
      good, bad, mentions,
    };
  }

  function withReview(base, p, topics) {
    const r = reviewSignal(p, topics);
    const adjustment = clamp((r.good - r.bad) * 1.4, -8, 8) * Math.min(1, r.mentions / 4);
    return {
      score: clamp(base + adjustment, 0, 100),
      reviewCount: r.mentions,
      evidence: r.mentions >= 3 ? '口碑' : '',
    };
  }

  /* 折叠屏：展开尺寸、形态都不一样，尺寸题要单独算 */
  const FOLD_RE = /Fold|Flip|XTs|TriFold|Mate\s?X|W2[67]|Find\s?N|Magic\s?V|Pura\s?X|razr/i;
  function isFold(p) { return FOLD_RE.test((p.brand || '') + ' ' + (p.name || '')); }

  /* 在意程度 1–5 → 该维度占的点数（后面统一归一成百分比） */
  const LEVEL_W = { 1: 4, 2: 9, 3: 14, 4: 20, 5: 26 };

  /* ---------- 1. 答题汇总 ---------- */
  function collect(answers) {
    const weights = {};
    const levelDim = {};
    const bonus = {};
    DIMS.forEach(d => { weights[d.id] = 0; });
    const req = {
      maxPrice: null, minSize: null, maxSize: null, maxWeight: null,
      tele: false, teleMin: 0, ip68: false, os: null, minStorage: 0, tolerance: 1,
    };
    const picked = [];

    QUESTIONS.forEach(q => {
      const idx = answers[q.id];
      if (idx === undefined || idx < 0) return;
      const opt = q.options[idx];
      if (!opt) return;
      picked.push({ q, opt });

      /* 「你有多在意」题：选项顺序 1–5 就是在意程度 */
      if (q.kind === 'level' && q.dim) {
        levelDim[q.dim] = LEVEL_W[idx + 1] || 14;
        if (q.dim === 'durable' && idx === 4) req.ip68 = true;
      }

      if (opt.add) Object.keys(opt.add).forEach(k => {
        bonus[k] = (bonus[k] || 0) + opt.add[k];
      });
      if (opt.req) {
        const r = opt.req;
        if (r.maxPrice !== undefined) req.maxPrice = r.maxPrice;
        if (r.maxWeight !== undefined) req.maxWeight = r.maxWeight;
        if (r.minSize !== undefined) req.minSize = r.minSize;
        if (r.maxSize !== undefined) req.maxSize = r.maxSize;
        if (r.tele) req.tele = true;
        if (r.teleMin) req.teleMin = r.teleMin;
        if (r.ip68) req.ip68 = true;
        if (r.os) req.os = r.os.slice();
        if (r.minStorage) req.minStorage = r.minStorage;
        if (r.priceTolerance) req.tolerance = r.priceTolerance;
      }
    });

    /* 权重 = 在意程度（没答就用这份档位表的基准）× 加上痛点/换机年限的额外加权 */
    DIMS.forEach(d => {
      const base = levelDim[d.id] !== undefined ? levelDim[d.id] : d.weight * 100;
      weights[d.id] = Math.max(0, base + (bonus[d.id] || 0));
    });

    let sum = 0;
    DIMS.forEach(d => { sum += weights[d.id]; });
    DIMS.forEach(d => { weights[d.id] = sum ? weights[d.id] / sum : d.weight; });
    return { weights, req, picked, levelDim };
  }

  /* ---------- 2. 硬条件筛选 ---------- */
  function screen(phones, req) {
    const pass = [];
    const out = [];
    const limit = req.maxPrice ? req.maxPrice * req.tolerance : null;

    phones.forEach(p => {
      const reasons = [];
      if (!p.price || p.price <= 0) reasons.push('还没填价格');
      if (limit && p.price > limit) reasons.push('超预算 ¥' + Math.round(p.price - limit));
      if (req.maxWeight && p.weight > req.maxWeight) reasons.push(p.weight + 'g，超过你能接受的重量');
      if (req.minSize && p.size && p.size < req.minSize) reasons.push(fmtSize(p.size) + ' 屏比你要的小');
      if (req.maxSize && p.size && p.size > req.maxSize) reasons.push(fmtSize(p.size) + ' 屏比你要的大');
      if (req.teleMin) {
        /* 已经要 5x 的，就别重复报「没有长焦」 */
        if (!hasTele(p)) reasons.push('没有长焦');
        else if (p.teleX && p.teleX < req.teleMin) reasons.push('长焦只有 ' + round(p.teleX, 1) + 'x，不到你要的 ' + req.teleMin + 'x');
        else if (!p.teleX && p.teleKind !== '潜望') reasons.push('长焦倍数没公布，够不到 ' + req.teleMin + 'x');
      } else if (req.tele && !hasTele(p)) reasons.push('没有长焦');
      if (req.ip68 && !hasIp68(p)) reasons.push('不支持 IP68 级防水');
      if (req.os && req.os.indexOf(p.os) < 0) reasons.push('系统不是你要的 ' + req.os.join('/'));

      if (reasons.length) out.push({ phone: p, reasons });
      else pass.push(p);
    });
    return { pass, out, limit };
  }

  function fmtSize(s) { return round(s, 2) + '″'; }

  /* ---------- 3. 单机打分 ---------- */
  function scorePhone(p, weights) {
    const w = p.weight || 200;
    const t = p.thick || 8.5;
    /* 手感：重量为主（230g→0，158g→满分），厚度做小幅修正 */
    const buildBase = 8 + clamp((230 - w) / (230 - 158), 0, 1) * 78 + clamp((9.5 - t) / 3.0, 0, 1) * 14;
    const buildReview = withReview(buildBase, p, ['手感', '做工']);
    const buildScore = buildReview.score;

    /* 影像：档位打底，长焦光变倍数做加成（有长焦但只有 2x 只算半个） */
    const teleX = p.teleX || 0;
    /* 倍数没写但明确是潜望结构的，按 3x 级别给分，别和白牌长焦一个待遇 */
    const teleBonus = teleX >= 8 ? 8 : teleX >= 5 ? 6 : teleX >= 3 ? 4 : teleX > 0 ? 1 : (p.teleKind === '潜望' ? 2 : 0);
    /* OIS 光学防抖直接影响夜景成片率，比多一颗凑数镜头更值钱 */
    const oisBonus = p.ois === 1 ? 4 : 0;
    const camBase = clamp(tierScore(TIERS.cam, p.cam) + teleBonus + oisBonus, 0, 100);
    const camReview = withReview(camBase, p, ['拍照']);
    const camScore = camReview.score;

    /* 屏幕：档位打底，再加上峰值亮度、刷新率、护眼认证三项真实差异 */
    /* 屏幕：档位打底，再加上峰值亮度、刷新率、护眼认证三项真实差异
       亮度超过 5000nit 的多是厂商宣传的实验室峰值，评分时封顶，避免被夸张数字带跑 */
    const nits = Math.min(p.nits || 0, 5000);
    const nitsBonus = nits >= 3000 ? 5 : nits >= 2400 ? 4 : nits >= 1800 ? 2 : 0;
    const hz = p.hz || 60;
    const hzBonus = hz >= 165 ? 3 : hz >= 120 ? 2 : 0;
    const eye = p.eye || 0;
    const eyeBonus = eye >= 2 ? 4 : eye >= 1 ? 2 : 0;
    const spkBonus = p.spk === '立体双扬' ? 2 : 0;
    const screenBase = clamp(tierScore(TIERS.screen, p.screen) + nitsBonus + hzBonus + eyeBonus + spkBonus, 0, 100);
    const screenReview = withReview(screenBase, p, ['屏幕']);
    const screenScore = screenReview.score;

    /* 充电：有线为主，无线做加成。缺功率数据时给中性分，不硬扣 */
    const ch = p.charge || 0;
    const chScore = ch > 0 ? rangeScore(ch, 20, 120) : 50;
    const hasWl = (p.wireless || 0) > 0 || p.wl === 1 || p.wl === true;
    const chargeBase = ch > 0
      ? clamp(chScore * 0.86 + (hasWl ? 12 : 0), 0, 100)
      : (hasWl ? 62 : 50);
    const chargeReview = withReview(chargeBase, p, ['充电']);
    const chargeScore = chargeReview.score;

    /* 性能：优先用极客湾实测综合分（骁龙865=100 基准，400 分封顶为满分）
       没有上榜的芯片才退回档位估值，避免「官方型号漂亮、实测一般」被误判 */
    const perfBase = p.perfReal > 0
      ? clamp((p.perfReal - 60) / 3.4, 0, 100)
      : tierScore(TIERS.chip, p.chip);
    const perfReview = withReview(perfBase, p, ['性能']);
    const perfScore = perfReview.score;

    /* 续航：极客湾实测时长优先（5h 给 0，12.5h 给满分）
       没上榜的只能按容量估：官方 mAh 普遍虚，估算区间收窄（3800–8800），别让估分盖过实测 */
    const battBase = p.battMin > 0
      ? rangeScore(p.battMin / 60, 5, 12.5)
      : (p.battery ? rangeScore(p.battery, 3800, 8800) : 50);
    const battReview = withReview(battBase, p, ['续航']);
    const battScore = battReview.score;

    const perfEvidence = p.perfReal > 0 ? (p.perfSrc === 2 ? '换算' : '芯片实测') : '档位估';
    const battEvidence = p.battMin > 0 ? '整机实测' : (p.battery ? '容量估' : '缺资料');
    const camEvidence = camReview.reviewCount >= 3 ? '规格+口碑' : '规格估';
    const screenEvidence = screenReview.reviewCount >= 3 ? '规格+口碑' : '规格估';
    const buildEvidence = buildReview.reviewCount >= 3 ? '重量+口碑' : '重量估';
    const chargeEvidence = ch > 0 ? (chargeReview.reviewCount >= 3 ? '功率+口碑' : '功率估') : '缺资料';
    const durableEvidence = p.ip ? 'IP 标称' : '缺资料';

    const dims = [
      { id: 'perf', score: perfScore, real: p.perfReal > 0 ? (p.perfSrc === 2 ? 2 : 1) : 0, evidence: perfEvidence, reviewCount: perfReview.reviewCount },
      { id: 'battery', score: battScore, real: p.battMin > 0 ? 1 : 0, evidence: battEvidence, reviewCount: battReview.reviewCount },
      { id: 'camera', score: camScore, evidence: camEvidence, reviewCount: camReview.reviewCount },
      { id: 'screen', score: screenScore, evidence: screenEvidence, reviewCount: screenReview.reviewCount },
      { id: 'build', score: buildScore, evidence: buildEvidence, reviewCount: buildReview.reviewCount },
      { id: 'charge', score: chargeScore, evidence: chargeEvidence, reviewCount: chargeReview.reviewCount },
      { id: 'durable', score: ipScore(p.ip), evidence: durableEvidence, reviewCount: 0 },
    ];

    let S = 0;
    dims.forEach(d => { S += d.score * (weights[d.id] || 0); });
    dims.forEach(d => { d.weight = weights[d.id] || 0; d.label = dimLabel(d.id); });

    const alpha = p._alpha || 1;
    const V = p.price > 0 ? S / Math.pow(p.price / 100, alpha) : 0;
    return { S: round(S, 1), V: round(V, 2), dims };
  }

  function dimLabel(id) {
    const d = DIMS.find(x => x.id === id);
    return d ? d.label : id;
  }

  /* ---------- 4. 主流程 ---------- */
  function run(phones, answers, opts) {
    const o = opts || {};
    const { weights, req, picked } = collect(answers);
    if (o.weights) Object.keys(o.weights).forEach(k => { weights[k] = o.weights[k]; });

    let sc = screen(phones, req);
    let relaxed = '';
    /* 尺寸/重量这类偏好容易把候选筛空：真筛空了就先松开这两条，别让用户面对一张空白页 */
    if (!sc.pass.length && phones.length) {
      const soft = Object.assign({}, req, { minSize: null, maxSize: null, maxWeight: null });
      const r2 = screen(phones, soft);
      if (r2.pass.length) {
        sc = r2;
        const relaxedBits = [];
        if (req.minSize || req.maxSize) relaxedBits.push('屏幕尺寸');
        if (req.maxWeight) relaxedBits.push('重量');
        relaxed = relaxedBits.join('和');
      }
    }
    const { pass, out, limit } = sc;

    const items = pass.map(p => {
      const s = scorePhone(Object.assign({}, p, { _alpha: o.alpha || 1 }), weights);
      return Object.assign({}, p, s);
    }).sort((a, b) => b.V - a.V);

    const maxS = items.length ? Math.max.apply(null, items.map(i => i.S)) : 0;
    const floor = items.length > 1 ? round(clamp(maxS * 0.78, 50, 86), 1) : 0;

    const qualified = items.filter(i => i.S >= floor);
    const below = items.filter(i => i.S < floor);

    const winner = qualified[0] || items[0] || null;

    // 加钱档：只认「比冠军贵、且综合分真的更高」的款；否则不推荐加钱
    let power = null;
    if (qualified.length && winner) {
      const ups = qualified.filter(i => i.id !== winner.id && i.price > winner.price && i.S > winner.S);
      power = ups.length ? ups.reduce((a, b) => (b.S > a.S ? b : a)) : null;
    }

    return {
      weights, req, picked, items, qualified, below, out, limit,
      floor, winner, power, maxS, relaxed,
    };
  }

  /* ---------- 5. 文案 ---------- */
  function keyHits(res) {
    const w = res.winner;
    if (!w) return [];
    /* 按「你自己选的权重」排，而不是按贡献分排——文案说的是「你最在意的」 */
    const dims = w.dims.slice().sort((a, b) => (b.weight - a.weight) || (b.score - a.score));
    return dims.slice(0, 2);
  }

  function reason(res) {
    const w = res.winner;
    if (!w) {
      /* 把真正卡住的条件列出来，别一律怪预算 */
      const bits = [];
      if (res.limit) bits.push('预算 ¥' + Math.round(res.limit));
      if (res.req.teleMin) bits.push('长焦 ' + res.req.teleMin + 'x 以上');
      else if (res.req.tele) bits.push('必须有长焦');
      if (res.req.minSize || res.req.maxSize) bits.push('屏幕尺寸');
      if (res.req.maxWeight) bits.push('重量 ≤' + res.req.maxWeight + 'g');
      if (res.req.ip68) bits.push('IP68 防水');
      if (res.req.os) bits.push(res.req.os.join('/') + ' 系统');
      if (res.req.minStorage) bits.push(res.req.minStorage + 'G 以上存储');
      return '按你的条件（' + (bits.length ? bits.join('、') : '不限') +
        '）把所有机型都筛掉了。放宽其中一项再试一次。';
    }
    const n = res.items.length;
    const q = res.qualified.length;
    const hits = keyHits(res);
    const head = n <= 1
      ? '只有 ' + w.name + ' 通过了你的硬条件，没有第二款能比。'
      : q === 0
        ? n + ' 款里没有一款够到要求线（' + res.floor + ' 分），只能挑相对最能打的一款。'
        : q === 1
          ? n + ' 款里只有 ' + w.name + ' 达到要求线（' + res.floor + ' 分），没有对手。'
          : n + ' 款里 ' + q + ' 款达到要求线，它每 100 元买到的分数最高。';
    const tail = res.relaxed
      ? '（按你选的' + res.relaxed + '没有剩下候选，这些条件先放宽了）'
      : '';
    const realBits = [];
    if (w.perfReal) realBits.push('芯片级综合分 ' + w.perfReal + '（骁龙865=100）' + (w.perfSrc === 2 ? '，同代换算' : '，榜单实测'));
    if (w.battMin) realBits.push('整机 5G 续航实测 ' + Math.floor(w.battMin / 60) + ' 小时 ' + (w.battMin % 60) + ' 分');
    const real = realBits.length ? '公开横测：' + realBits.join('，') + '。' : '';
    const body = '综合 ' + w.S + ' 分，每百元 ' + w.V + ' 分。「' +
      hits[0].label + '」占 ' + round(hits[0].weight * 100, 0) + '% 权重，它这一项 ' + round(hits[0].score, 0) + ' 分' +
      (hits[1] ? '；「' + hits[1].label + '」占 ' + round(hits[1].weight * 100, 0) + '%，' + round(hits[1].score, 0) + ' 分' : '') + '。' + real;
    return head + body + tail;
  }

  function weakPoint(res) {
    const w = res.winner;
    if (!w) return '';
    const worst = w.dims.slice().sort((a, b) => (a.score * a.weight) - (b.score * b.weight))[0];
    if (!worst || worst.score >= 70) return '没有明显短板，挑不出大毛病。';
    return '相对短板是「' + worst.label + '」，' + round(worst.score, 0) + ' 分，' +
      (worst.score < 55 ? '这一点要有心理准备。' : '日常够用，但别指望它拔尖。');
  }

  function powerNote(res) {
    const w = res.winner;
    if (!w || !w.S) return '';
    const p = res.power;
    if (!p) {
      /* 没有「更贵且更强」的选项：要么它已是最贵，要么贵的都不如它 */
      const pricier = (res.qualified || []).filter(i => i.price > w.price && i.S <= w.S);
      if (!pricier.length) return '';
      return '比它贵的 ' + pricier.slice(0, 2).map(i => i.name).join('、') +
        ' 综合分都没超过它，加钱换不到更好的体验，省下来更实在。';
    }
    const dp = p.price - w.price;
    const ds = p.S - w.S;
    const per100 = round((ds / dp) * 100, 2);
    const verdict = per100 >= 3 ? '加这些钱是值的' : per100 >= 1 ? '加了有点用，但不算惊喜' : '主要买的是上限和品牌，性价比一般';
    return p.name + ' 贵 ¥' + Math.round(dp) + '，综合分只高出 ' + round(ds, 1) +
      ' 分，折合每多花 100 元换 ' + per100 + ' 分 —— ' + verdict + '。';
  }

  return { collect, screen, scorePhone, run, reason, weakPoint, powerNote, round, DIMS, hasTele, hasIp68, ipScore, isFold, LEVEL_W };
})();


