/* 把 ZOL 抓取结果转成 phones.js 用的机型数组
 * node src/gen.js  ->  src/data/phones.generated.js
 */
const fs = require('fs');
const path = require('path');
const REAL = require('./data/real.js');

/* 极客湾实测数据匹配：芯片名两边都做规范化（去品牌前缀、空格、大小写），再按最长 key 命中 */
function normKey(s) {
  return String(s || '')
    .replace(/^(高通|联发科|海思|华为|苹果|三星|紫光展锐|展讯|Qualcomm|MediaTek|Apple|Samsung)\s*/i, '')
    .replace(/\s+/g, '')
    .toLowerCase();
}
const CHIP_KEYS = Object.keys(REAL.chip).sort((a, b) => b.length - a.length);
const EST_KEYS = Object.keys(REAL.est).sort((a, b) => b.length - a.length);
function realChip(name) {
  const n = normKey(name);
  if (!n) return null;
  /* Gen6 / Extreme 这一代极客湾还没测，别拿上一代的分硬套 */
  if (/gen6|extreme/.test(n)) return null;
  for (const k of CHIP_KEYS) {
    const kn = k.toLowerCase();
    if (n === kn || n.indexOf(kn) >= 0) return REAL.chip[k];
  }
  for (const k of EST_KEYS) {
    const kn = k.toLowerCase();
    if (n === kn || n.indexOf(kn) >= 0) return [REAL.est[k][0], REAL.est[k][1], true];
  }
  return null;
}
const BATT_KEYS = Object.keys(REAL.battery).map(k => [normKey(k), REAL.battery[k]]);
function realBatt(brand, name) {
  const n = normKey(brand + name);
  for (const [k, v] of BATT_KEYS) if (n === k) return v;
  /* 拿不到精确的，退一步看名字包含（例如「GT8 Pro」对「realme GT8 Pro」） */
  for (const [k, v] of BATT_KEYS) if (n.indexOf(k) >= 0 && k.length >= 6) return v;
  return 0;
}

/* 直接扫 raw 目录，抓取过程中也能生成 */
const RAW = path.join(__dirname, 'data', 'raw');
const raw = fs.readdirSync(RAW)
  .filter(f => f.endsWith('.json'))
  .map(f => { try { return JSON.parse(fs.readFileSync(path.join(RAW, f), 'utf8')); } catch (e) { return null; } })
  .filter(x => x && x.ok && x.spec);

/* ---------- 小工具 ---------- */
const num = s => {
  const m = String(s || '').replace(/,/g, '').match(/(\d+(?:\.\d+)?)/);
  return m ? Number(m[1]) : null;
};

/* ---------- 品牌 ---------- */
const BRAND_RULES = [
  [/iphone|apple|苹果/i, '苹果'],
  [/honor|荣耀/i, '荣耀'],
  [/huawei|华为|mate|pura|nova/i, '华为'],
  [/oneplus|一加/i, '一加'],
  [/redmi|红米/i, '红米'],
  [/xiaomi|小米|^mi\s/i, '小米'],
  [/iqoo/i, 'iQOO'],
  [/vivo/i, 'vivo'],
  [/oppo|find x|find n|reno|k13/i, 'OPPO'],
  [/samsung|galaxy|三星/i, '三星'],
  [/realme|真我/i, '真我'],
  [/moto|摩托罗拉/i, 'moto'],
  [/nubia|努比亚|红魔/i, '努比亚'],
  [/meizu|魅族/i, '魅族'],
  [/zte|中兴/i, '中兴'],
  [/nokia|诺基亚/i, '诺基亚'],
  [/coolpad|酷派/i, '酷派'],
  [/^索野|^小辣椒|^金立/i, '其他'],
];

function brandOf(text) {
  const t = String(text || '');
  for (const [re, b] of BRAND_RULES) if (re.test(t)) return b;
  return '';
}

/* 只保留这些品牌（其余杂牌不进口径） */
const KEEP_BRANDS = ['苹果', '小米', '红米', '一加', 'OPPO', 'vivo', 'iQOO', '华为', '荣耀', '三星', '真我', 'moto', '努比亚', '魅族'];

/* ---------- 型号名清洗 ---------- */
function cleanName(title) {
  return String(title || '')
    .replace(/\d+GB\/\d+GB.*$/, '')
    .replace(/手机$/, '')
    .replace(/（.*?）/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/* 品牌名去掉，只留型号主体（用于去重） */
function modelKey(name, brand) {
  return name.replace(new RegExp('^' + brand, 'i'), '').replace(/\s+/g, '').toUpperCase();
}

/* ---------- 档位判断（对齐 phones.js 的 TIERS：0 中端 / 1 次旗舰 / 2 当季旗舰 / 3 旗舰超频） ---------- */
/* ZOL 偶尔把整句卖点塞进「CPU型号」（「骁龙8至尊版2亿像素超大底主摄…」），只留芯片名 */
function cleanCpu(t) {
  const s = String(t || '');
  if (s.length <= 22 && !/像素|大底|屏幕|电池|快充|存储|影像/.test(s)) return s;
  const m = s.match(/(骁龙\s?8\s?Elite(?:[\s\-]?(?:Extreme|Gen\s?\d))?|骁龙\s?8\s?至尊版|第二代骁龙\s?7s|骁龙\s?[468][sS]?\s?Gen\s?\d|骁龙\s?[468]\s?Gen\s?\d|天玑\s?\d{3,4}(?:[\s\-]?[A-Za-z]+)?|麒麟\s?\d{3,4}[A-Za-z]*|A1[6-9](?:\s?Pro)?|Exynos\s?\d{4}|玄戒\s?[A-Za-z0-9]+|(?:紫光展锐|展讯)\s?T\d+)/i);
  return m ? m[0].replace(/\s+/g, ' ').trim() : s.slice(0, 22);
}

function chipTier(cpu) {
  const s = String(cpu || '').toLowerCase().replace(/\s+/g, ' ');
  /* 缩水版先判：天玑 9500S、骁龙 8s Gen4 这类是同代减配，不能按满血旗舰算 */
  if (/天玑 ?9500s/.test(s)) return 2;
  if (/天玑 ?9400e|8s gen ?4|8sgen4/.test(s)) return 1;
  /* 档 3：当年顶级 */
  if (/8 elite extreme|8 elite gen ?[6-9]|8 elite gen ?5|8 gen ?5|8gen5|骁龙8至尊版|天玑 ?9[5-9]00|dimensity ?9[5-9]00|a19 pro|a20|麒麟 ?9[0-9]{3} ?pro|kirin ?9[0-9]{3} ?pro|玄戒 ?o[3-9]/.test(s)) return 3;
  /* 档 2：上一代旗舰 / 次旗舰。8 Gen2 必须在这里，否则会被当成低端 */
  if (/8 elite|8elite|8 gen ?[234]|8gen[234]|天玑 ?9[2-4]00|dimensity ?9[2-4]00|a19|a18 pro|麒麟 ?9[0-9]{3}|kirin ?9[0-9]{3}|exynos ?2[5-8]00|玄戒 ?o[1-2]/.test(s)) return 2;
  /* 档 1：中端主力。天玑 8xxx（8350/8450/8550 这类四位数）和骁龙 7 系都算 */
  if (/8s gen|8sgen|7\+ gen|第二代骁龙 ?7s|骁龙 ?7|天玑 ?8[0-9]{2,3}|dimensity ?8[0-9]{2,3}|a18|a17|麒麟 ?8[0-9]{3}|kirin ?8[0-9]{3}|exynos ?1[4-5]00/.test(s)) return 1;
  return 0;
}

function screenTier(spec) {
  const r = String(spec['分辨率'] || '');
  const m = r.match(/(\d{3,4})\s*[x×*]\s*(\d{3,4})/);
  /* 用短边判档：1440=2K，1200=1.5K，1080=FHD */
  const short = m ? Math.min(Number(m[1]), Number(m[2])) : 0;
  const oled = /OLED|AMOLED|POLED/i.test(String(spec['屏幕材质'] || spec['屏幕类型'] || ''));
  if (short >= 1440 && oled) return 3;
  if (short >= 1200) return 2;
  if (short >= 1000 && oled) return 1;
  /* 分辨率没写、但材质明确是 OLED：不能因为缺分辨率就当成 LCD 低价屏 */
  if (!short && oled) return 1;
  return 0;
}

/* ---- 体验类小参数：有/没有就是心里那杆秤 ---- */
function yesOf(spec, key) {
  const s = String(spec[key] || '');
  if (!s) return null;
  if (/不支持|没有|无$/.test(s) && !/支持.*(NFC|红外|防抖)/.test(s)) return 0;
  return /支持|有|存在|配备/.test(s) ? 1 : (s.length > 1 ? 1 : 0);
}
/* 指纹：超声波 > 光学 > 侧边，体验差别明显，单独归一成短词 */
function fpOf(spec) {
  const s = String(spec['指纹识别'] || '');
  if (!s || /不支持/.test(s)) return '';
  if (/超声波/.test(s)) return '超声波';
  if (/光学|屏下/.test(s)) return '屏下光学';
  if (/侧边|侧面|电源键/.test(s)) return '侧边';
  return '有';
}
/* 扬声器：立体声双扬声器 vs 单扬，看剧 / 外放听歌差别大 */
function spkOf(spec) {
  const s = String(spec['扬声器'] || '');
  if (!s) return '';
  if (/立体|双扬声|双扬|对称式/.test(s)) return '立体双扬';
  if (/单扬声|单扬/.test(s)) return '单扬';
  return '';
}
/* 防抖：只认 OIS 光学防抖，EIS 纯电子的不算 */
function oisOf(spec) {
  const s = String(spec['防抖功能'] || '') + ' ' + String(spec['后置拍照功能'] || '');
  if (!s.trim()) return null;
  if (/OIS|光学防抖/.test(s)) return 1;
  return 0;
}

/* 长焦光变倍数：兼容「5倍光学变焦」「支持 3.5 倍光学变焦」「2倍光学变焦（缩小）」
 * 1 倍光学=没有长焦，ZOL 常这么写，按 0 处理 */
function teleOf(spec) {
  const z = String(spec['变焦倍数'] || '');
  if (!z) return 0;
  const hits = [];
  /* 按「最近一次出现的后置/前置」判断这段是不是后置长焦 */
  const segOf = idx => {
    const before = z.slice(0, idx);
    return before.lastIndexOf('前置') > before.lastIndexOf('后置') ? 'front' : 'rear';
  };
  const push = (v, idx) => {
    if (!(v > 2)) return;                 /* 2x 多是主摄裁切，不算独立长焦 */
    if (segOf(idx) !== 'rear') return;     /* 「前置支持 3 倍光学变焦」不是后置长焦 */
    const tail = z.slice(idx, idx + 16);
    if (/缩小/.test(tail)) return;         /* 「(缩小)」是超广角/裁切 */
    if (/范围/.test(tail)) return;         /* 「4 倍光学变焦范围」是区间不是镜头倍数 */
    hits.push(v);
  };
  for (const m of z.matchAll(/(\d+(?:\.\d+)?)\s*倍\s*光学变焦/g)) push(Number(m[1]), m.index);
  /* 「5X光学变焦」「3.5x 光学变焦」这种不带「倍」字的写法，ZOL 也很常见 */
  for (const m of z.matchAll(/(\d+(?:\.\d+)?)\s*[xX]\s*光学变焦/g)) push(Number(m[1]), m.index);
  for (const m of z.matchAll(/光学变焦\s*([\d.]+)\s*倍(?:\s*(?:和|、|,|或)\s*([\d.]+)\s*倍)?/g)) {
    push(Number(m[1]), m.index);
    if (m[2]) push(Number(m[2]), m.index);
  }
  if (hits.length) return Math.max.apply(null, hits);
  /* iPhone Air/标准版只写「光学品质变焦」且没有独立长焦镜头，这里也按半数估计 */
  const q = z.match(/(\d+(?:\.\d+)?)\s*倍\s*光学品质变焦/);
  if (q) { const v = Number(q[1]) / 2; return v > 2 ? v : 0; }
  const m2 = z.match(/(\d+(?:\.\d+)?)\s*X\s*光变/i);
  return m2 && Number(m2[1]) > 2 ? Number(m2[1]) : 0;
}

function camTier(spec, teleIn) {
  const tele = teleIn !== undefined ? teleIn : teleOf(spec);
  const total = String(spec['摄像头总数'] || '');
  const pxText = String(spec['像素'] || '');
  /* 后摄数量：优先「后三」这种写法，其次数「后置摄像头1/2/3」的条数 */
  const rearMap = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };
  const rm = total.match(/后([一二三四五1-9])/);
  let rear = rm ? (rearMap[rm[1]] || Number(rm[1]) || 0) : 0;
  if (!rear) rear = (pxText.match(/后置摄像头\s*\d/g) || []).length;
  const sensor = String(spec['传感器尺寸'] || '');
  const bigSensor = /1\/1\.2|1英寸|1\/1\.28|1\/1\.3|1\/1\.4|1\/1\.56/.test(sensor);
  const teleName = /长焦|潜望|望远/.test(String(spec['摄像头名称'] || ''));
  /* 有长焦才算得上「能拍远」，没长焦的三摄只按主摄成色给分 */
  if (tele >= 4 || (tele >= 2 && bigSensor)) return 3;
  if (tele >= 2) return 2;
  if (tele >= 1.5) return 1;
  if (bigSensor || rear >= 3 || teleName) return 1;
  return 0;
}

/* 有长焦结构但倍数没写：参数表单独注明，不编倍数 */
function hasTeleOf(spec) {
  if (teleOf(spec) > 0) return true;
  return /长焦|潜望|望远/.test(String(spec['摄像头名称'] || ''));
}

/* 长焦那颗镜头的真实规格：是不是潜望、多少像素、光圈多大。
 * ZOL 的写法是「后置摄像头2：徕卡潜望长焦」，像素/光圈按同样的序号排，按序号对齐取 */
/* 长焦那颗镜头的真实规格：是不是潜望、多少像素、光圈多大。
 * ZOL 写法是「后置摄像头2：徕卡潜望长焦」，像素和光圈按同样序号排，按序号对齐取 */
function teleSpecOf(spec) {
  const nm = String(spec['摄像头名称'] || '');
  const pxText = String(spec['像素'] || '');
  const apText = String(spec['光圈'] || '');
  const order = [];
  const segs = nm.split(/(?=前置摄像头|后置摄像头)/);
  segs.forEach(s => {
    const m = s.match(/后置摄像头\s*(\d)\s*[：:]([\s\S]*)/);
    if (m) order.push({ n: Number(m[1]), body: m[2] });
  });
  let hit = null;
  order.forEach(o => { if (!hit && /长焦|潜望|望远/.test(o.body)) hit = o; });
  if (!hit) return { kind: '', px: '', ap: '' };
  const n = hit.n;
  const pxm = pxText.match(new RegExp('后置摄像头\\s*' + n + '\\s*[：:]([^：:]*)'));
  const apm = apText.match(new RegExp('后置摄像头\\s*' + n + '\\s*[：:]([^：:]*)'));
  const pxRaw = pxm ? pxm[1] : '';
  const px = (pxRaw.match(/[\d.]+\s*(万像素|亿像素)/) || [''])[0].replace(/\s+/g, '');
  const apRaw = apm ? apm[1] : '';
  const ap = (apRaw.match(/f\s*\/\s*[\d.]+/i) || [''])[0].replace(/\s+/g, '');
  return { kind: /潜望/.test(hit.body) ? '潜望' : '长焦', px, ap };
}

/* 苹果把 8x 光学品质变焦写成「8 倍光学变焦」，真光变是 4x，按 4 记 */
function fixTele(brand, spec) {
  const v = teleOf(spec);
  if (v) return (brand === '苹果' && v === 8) ? 4 : v;
  /* 变焦倍数没写，但镜头名字里带「5X潜望长焦」「3x长焦」的，按名字里的倍数补 */
  const nm = String(spec['摄像头名称'] || '');
  const m = nm.match(/(\d+(?:\.\d+)?)\s*[xX倍]\s*(?:潜望|长焦|超长焦)/);
  if (m) { const n = Number(m[1]); return n > 2 ? n : 0; }
  return 0;
}

/* ---------- 数值字段 ---------- */
function parseIp(spec, fallback) {
  const m = String(spec['三防功能'] || '').match(/IP(69K|69|68|67|66|65|64|58)/);
  if (m) return 'IP' + m[1];
  /* 其余字段里也可能写着防护等级 */
  const m2 = Object.values(spec).join(' ').match(/IP(69K|69|68|67|66|65|64|58)/);
  return m2 ? 'IP' + m2[1] : (fallback || '');
}

/* ---------- 公开可查的补丁值（ZOL 对 iPhone 不写 mAh 与芯片型号） ---------- */
const PATCH = {
  'iPhone 16': { battery: 3561, cpu: 'A18', chip: 2, charge: 30 },
  'iPhone 16 Pro': { battery: 3582, cpu: 'A18 Pro', chip: 2, charge: 30 },
  'iPhone 16 Pro Max': { battery: 4685, cpu: 'A18 Pro', chip: 2, charge: 30 },
  'iPhone 17': { battery: 3692, cpu: 'A19', chip: 2, charge: 40 },
  'iPhone 17 Pro': { battery: 3988, cpu: 'A19 Pro', chip: 3, charge: 40 },
  'iPhone 17 Pro Max': { battery: 4823, cpu: 'A19 Pro', chip: 3, charge: 40 },
  'iPhone Air': { battery: 3149, cpu: 'A19 Pro', chip: 3, charge: 30 },
  /* 三星：ZOL 参数页不写有线功率，这几款是发布时的官方标称 */
  'Galaxy S24 Ultra': { charge: 45 },
  'Galaxy S25': { charge: 25 },
  'Galaxy S25 Edge': { charge: 25 },
  'Galaxy S25 Ultra': { charge: 45 },
  'Galaxy S26': { charge: 45 },
  'Galaxy S26+': { charge: 45 },
  'Galaxy Z Flip7': { charge: 25 },
  /* 魅族 ZOL 只写了充电协议（QC3+/PD），没写功率，公开标称 80W */
  '魅族 22': { charge: 80 },
  /* 华为：ZOL 参数页不写 CPU 型号，这几款是发布时公布的芯片 */
  'Mate X6': { cpu: '麒麟 9020', chip: 2 },
  'Pura 70 Pro': { cpu: '麒麟 9010', chip: 2 },
  'Pura 80 Pro': { cpu: '麒麟 9020', chip: 2 },
  'Pura 80 Ultra': { cpu: '麒麟 9020', chip: 2 },
  'nova 13': { cpu: '麒麟 8000A', chip: 1 },
  'nova 14 Pro': { cpu: '麒麟 8020', chip: 1 },
  'novaFlip': { cpu: '麒麟 8000', chip: 1 },
};
/* iPhone 18 系列：电池与芯片型号苹果未公布，保持空值由界面标注「未公布」 */
const IPHONE_IP = 'IP68';

/* 刷新率：120Hz / 165Hz / 144Hz */
function hzOf(spec) {
  const m = String(spec['屏幕刷新率'] || '').match(/(\d{2,3})\s*Hz/i);
  return m ? Number(m[1]) : 60;
}

/* 护眼：TÜV/莱茵认证 + 高频调光 → 0~2 */
function eyeOf(spec) {
  const blob = [spec['其他屏幕参数'], spec['屏幕色彩'], spec['屏幕类型']].join(' ');
  let n = 0;
  if (/莱茵|TUV|TÜV|低蓝光|护眼认证/i.test(blob)) n += 1;
  const hz = String(blob).match(/(\d{3,4})\s*Hz\s*(?:高频|PWM)?/i);
  if (/高频调光|PWM调光|DC调光/.test(blob) || (hz && Number(hz[1]) >= 1920)) n += 1;
  return Math.min(n, 2);
}

/* 屏幕亮度：ZOL 常写「全局默认最高 800nits / 全局激发最高 1800nits」，
 * 默认亮度只是典型值，真正决定户外能不能看清的是激发（HBM）亮度。
 * 按分句（空格/标点）切开，每句只认自己那句里的数字和关键词，避免把下一句的「全局峰值」算到上一句头上。
 * 优先级：激发 0 > 全局峰值 2 > 峰值 3 > 局部 4 > 默认/典型 5 */
function nitsOf(spec) {
  const blob = [spec['屏幕亮度'], spec['其他屏幕参数'], spec['HDR技术']].join(' ');
  const hits = [];
  blob.split(/[，,；;。、\s|]+/).forEach(seg => {
    const re = /(\d{3,5})\s*(?:nits?|尼特)/i;
    const m = seg.match(re);
    if (!m) return;
    let rank = 5;
    /* 「最高亮度可达 10000nits」这类是理论激发上限，不是实测，排到最低优先级 */
    if (/可达|最高可/.test(seg)) rank = 6;
    else if (/激发/.test(seg)) rank = 0;
    else if (/全局/.test(seg) && /(峰值|最高|最大)/.test(seg) && !/默认/.test(seg)) rank = 2;
    else if (/多场景/.test(seg)) rank = 1;
    else if (/(峰值|最高)/.test(seg) && !/默认/.test(seg)) rank = 3;
    else if (/局部/.test(seg)) rank = 4;
    hits.push({ v: Number(m[1]), rank });
  });
  if (!hits.length) return 0;
  hits.sort((a, b) => (a.rank - b.rank) || (b.v - a.v));
  return hits[0].v;
}

function osOf(spec) {
  const s = [spec['操作系统'], spec['出厂系统内核']].join(' ');
  /* \b 边界必须留着：Flyme AIOS / Nebula AIOS 里的 "AIOS" 会误命中 iOS */
  if (/\biOS\b|iPadOS/.test(s)) return 'iOS';
  if (/HarmonyOS|鸿蒙/.test(s)) return 'HarmonyOS';
  return 'Android';
}

/* 有线充电：只认带 W 的数字，避免把充电协议里的「5V 3.5A」当成 3W；60W 以上统一取整到常见档位 */
function chargeOf(spec) {
  const s = String(spec['有线充电'] || '');
  const m = s.match(/(\d{1,4}(?:\.\d)?)\s*[wW]/);
  if (m) return Number(m[1]);
  const m2 = s.match(/(\d{1,3})\s*[wW]/);
  return m2 ? Number(m2[1]) : 0;
}

/* 无线充电：只认明确写了 W 的功率；只写「支持」的另记 wl=true */
function wirelessOf(spec) {
  const s = String(spec['无线充电'] || '');
  const m = s.match(/(\d+)\s*[wW]/);
  return m ? Number(m[1]) : 0;
}
function hasWireless(spec) {
  const s = String(spec['无线充电'] || '');
  return /支持|MagSafe|Qi|无线/.test(s) && !/不支持/.test(s);
}

/* 芯片兜底：ZOL 对部分华为机型不写 CPU 型号，从买家点评里找 */
function chipFromReviews(reviews) {
  const txt = ((reviews && reviews.good) || []).concat((reviews && reviews.bad) || []).join(' ');
  const m = txt.match(/麒麟\s?9[0-9]{3}[A-Z]*|麒麟\s?8[0-9]{3}[A-Z]*|骁龙\s?8\s?Elite(?:\s?Gen\s?[0-9])?|骁龙\s?8\s?Gen\s?[0-9]|骁龙\s?7[+s]?\s?Gen\s?[0-9]|天玑\s?9[0-9]{3}[A-Z]*|天玑\s?8[0-9]{3}[A-Z]*|A1[6-9]\s?Pro|A1[6-9]/i);
  return m ? m[0].replace(/\s+/g, ' ').trim() : '';
}

/* 主摄像素描述 */
function mainOf(spec) {  const px = String(spec['像素'] || '');
  const m = px.match(/后置摄像头1[：:]([^；;，,。]+?像素)/) || px.match(/([0-9.]+\s*万像素|[0-9.]+\s*亿像素)/);
  return m ? m[1].replace(/\s+/g, '').replace(/^20000万/, '2亿').replace(/^5000万/, '5000万') : '';
}

/* 后置摄像头数量：ZOL 写「四摄像头（后三）」或逐个列「后置摄像头1/2/3」 */
const CN_NUM = { 一: 1, 二: 2, 三: 3, 四: 4, 五: 5 };
function rearOf(spec) {
  /* 先用「摄像头名称」里带编号的后置项数，这个比括号里的「后双」可靠：
     ZOL 常把「主摄 + 超广角 + 长焦」写成「三摄像头（后双）」 */
  const nm = String(spec['摄像头名称'] || '');
  const n = (nm.match(/后置摄像头/g) || []).length;
  if (n >= 2) return Math.min(n, 5);
  const t = String(spec['摄像头总数'] || '');
  const m = t.match(/后\s*([一二三四五])/) || t.match(/后\s*(\d)/);
  if (m) return CN_NUM[m[1]] || Number(m[1]) || 0;
  const px = String(spec['像素'] || '');
  const cnt = (px.match(/后置摄像头\d[：:]/g) || []).length;
  return cnt;
}

function hasWireless(spec) {
  const s = String(spec['无线充电'] || '');
  return /支持|MagSafe|Qi|无线/.test(s) && !/不支持/.test(s);
}
/* 无线充三态：1 支持 / 0 明确不支持 / null 厂商没写（别把「没写」当「不支持」） */
function wirelessState(spec) {
  const s = String(spec['无线充电'] || '');
  if (!s.trim()) return null;
  if (/不支持|无无线/.test(s)) return 0;
  return hasWireless(spec) ? 1 : null;
}

/* 分辨率：1792x828px -> 1792×828 */
function resOf(spec) {
  const m = String(spec['分辨率'] || '').match(/(\d{3,5})\s*[xX×*]\s*(\d{3,5})/);
  return m ? m[1] + '×' + m[2] : '';
}
function ppiOf(spec) {
  const m = String(spec['像素密度'] || '').match(/(\d{3,4})\s*ppi/i);
  return m ? Number(m[1]) : null;
}
function frontOf(spec) {
  const m = String(spec['像素'] || '').match(/前置摄像头1[：:]([0-9.]+\s*(?:万|亿)像素)/);
  return m ? m[1].replace(/\s+/g, '') : '';
}
function apertureOf(spec) {
  const s = String(spec['光圈'] || '');
  const m = s.match(/后置摄像头1[：:]\s*(f\/[0-9.]+)/i) || s.match(/(f\/[0-9.]+)/i);
  return m ? m[1] : '';
}
function romTypeOf(spec) {
  const s = String(spec['ROM存储类型'] || '').replace(/[>＞].*$/, '').trim();
  if (!/^UFS|^NVME|^LPDDR/i.test(s)) return '';
  return /^NVME/i.test(s) ? 'NVMe' : s;
}
function cpuHzOf(spec) {
  const m = String(spec['CPU频率'] || '').match(/([0-9.]+)\s*GHz/i);
  return m ? Number(m[1]) : null;
}

/* 存储容量：标题里常是「12GB/256GB」，取较大的（内存不会大于存储） */
function storageOf(title) {
  const t = String(title || '');
  const tb = t.match(/(\d+)\s*TB/i);
  if (tb) return Number(tb[1]) * 1024;
  const nums = Array.from(t.matchAll(/(\d+)\s*GB/gi)).map(x => Number(x[1])).filter(n => n >= 32);
  return nums.length ? Math.max.apply(null, nums) : 256;
}

/* ---------- 点评 -> 好用/槽点 ---------- */
const TOPICS = [
  { key: '续航', words: ['续航', '电池', '掉电', '耗电', '待机', '充电宝'] },
  { key: '充电', words: ['充电', '快充', '回血', '功率'] },
  { key: '拍照', words: ['拍照', '影像', '相机', '夜景', '长焦', '主摄', '成片', '出片'] },
  { key: '屏幕', words: ['屏幕', '显示', '护眼', '调光', '亮度', '观感'] },
  { key: '性能', words: ['流畅', '卡顿', '帧率', '游戏', '性能', '发热', '发烫', '温度'] },
  { key: '手感', words: ['手感', '重量', '很重', '偏重', '轻', '握持', '厚度', '单手握'] },
  { key: '信号', words: ['信号', '网络', '通话', '断流'] },
  { key: '系统', words: ['系统', '广告', 'BUG', 'bug', '卡顿', '更新', '动画'] },
  { key: '做工', words: ['做工', '质感', '边框', '后盖', '指纹沾', '缝隙'] },
  { key: '价格', words: ['价格', '性价比', '贵', '便宜', '降价', '划算'] },
  { key: '扬声器', words: ['扬声器', '外放', '音质', '喇叭'] },
  { key: '相机凸起', words: ['凸起', '厚重', '镜头凸'] },
];

/* 句子切分 + 命中主题，统计正负 */
function digestReviews(reviews) {
  const { good = [], bad = [] } = reviews || {};
  const pos = {};
  const neg = {};
  const bump = (bag, k) => { bag[k] = (bag[k] || 0) + 1; };

  good.forEach(txt => {
    txt.split(/[。！!；;\n]/).forEach(s => {
      if (s.length < 4) return;
      const hit = TOPICS.find(t => t.words.some(w => s.indexOf(w) >= 0));
      if (hit) bump(pos, hit.key);
    });
  });
  bad.forEach(txt => {
    txt.split(/[。！!；;\n]/).forEach(s => {
      if (s.length < 4) return;
      const hit = TOPICS.find(t => t.words.some(w => s.indexOf(w) >= 0));
      if (hit) bump(neg, hit.key);
    });
  });

  /* 好评主题和吐槽主题各自独立排序，好坏都要留下（不做净倾向抵消） */
  const pros = Object.keys(pos).filter(k => pos[k] > 0)
    .sort((a, b) => pos[b] - pos[a]).slice(0, 3)
    .map(k => k + '（' + pos[k] + ' 条提到）');
  const cons = Object.keys(neg).filter(k => neg[k] > 0)
    .sort((a, b) => neg[b] - neg[a]).slice(0, 3)
    .map(k => k + '（' + neg[k] + ' 条吐槽）');
  /* 完整主题计数，给结果页做「谁被夸、谁被骂」的对照表用 */
  const topics = {};
  Object.keys(pos).forEach(k => { topics[k] = [pos[k], neg[k] || 0]; });
  Object.keys(neg).forEach(k => { if (!topics[k]) topics[k] = [0, neg[k]]; });
  return { pros, cons, topics };
}

/* 组装前的名字清洗：去掉内存容量、品牌重复前缀 */
function polishName(rawName, title, brand) {
  let n = String(rawName || title || '')
    .replace(/【.*?】/g, '')
    .replace(/参数.*$/, '')
    .replace(/手机$/, '')
    .replace(/\d+\s*GB[/+]\s*\d+\s*(?:GB|TB)?.*$/i, '')
    .replace(/\s*\d+\s*(?:GB|TB).*$/i, '')
    .replace(/\b(HUAWEI|HONOR|Xiaomi|Redmi|OnePlus|OPPO|vivo|iQOO|Apple|Samsung|realme|Moto|nubia|ZTE|MEIZU)\b/gi, '')
    .replace(/（.*?）/g, '')
    .replace(/\(.*?\)/g, '')
    .replace(/\s+/g, ' ')
    .trim();
  if (n.startsWith(brand)) n = n.slice(brand.length).trim();
  return n;
}

/* ---------- 组装 ---------- */
const out = [];
const seen = new Map();
const stats = { total: raw.length, kept: 0, dropped: 0, noSpec: 0, dup: 0, brandCut: 0, old: 0 };

raw.forEach(r => {
  if (!r.ok || !r.spec) { stats.noSpec++; return; }
  const spec = r.spec;

  /* 上市年份：只要 2024 年之后（2026 年在售主力） */
  const dateStr = spec['上市日期'] || spec['国内发布时间'] || '';
  const yr = num(dateStr);
  if (yr && yr < 2024) { stats.old++; return; }

  const brand = brandOf(spec['产品型号'] || '') || brandOf(r.title) || r.brand;
  if (KEEP_BRANDS.indexOf(brand) < 0) { stats.brandCut++; return; }

  const name = polishName(spec['产品型号'], r.title, brand);
  if (!name || name.length < 2) { stats.dropped++; return; }
  /* 纯型号代号（如三星 SM-S9210）无法识别成人话，丢弃 */
  if (/^[A-Z0-9-]{4,}$/i.test(name) && !/[a-z]{3}/i.test(name.replace(/^[A-Z0-9-]+$/, ''))) {
    if (/^SM-/i.test(name) || /^[A-Z]{2}-/.test(name)) { stats.dropped++; return; }
  }

  const key = brand + '|' + modelKey(name, brand);
  if (seen.has(key)) { stats.dup++; return; }

  const battery = num(spec['电池容量']);
  const weight = num(spec['重量']);
  const size = num(spec['屏幕尺寸']);
  if (!weight || !size) { stats.dropped++; return; }

  const patch = PATCH[brand + ' ' + name] || PATCH[name] || {};
  const rv = digestReviews(r.reviews);
  let cpu = (spec['CPU型号'] || patch.cpu || r.cpu || '').replace(/\s+/g, ' ').replace(/手机.*$/, '').trim();
  if (!cpu) cpu = chipFromReviews(r.reviews);
  cpu = cleanCpu(cpu);

  /* 仍无芯片信息时：按产品线定位给档位（旗舰系列/中端系列），chipName 留空 */
  let chipTierVal = chipTier(cpu);
  if (!cpu) {
    const flagship = /Mate\s?(7|8|9)\d|Mate\s?X|Pura|RS|ULTIMATE|Magic\s?[V]?\d|Find\s?X|X\d{3}|Galaxy\s?[SZ]|iPhone/i.test(name);
    const midLow = /畅享|nova|畅玩|Y\d|A\d|Play|畅行|麦芒|X\d{2}$/i.test(name);
    chipTierVal = flagship ? 2 : midLow ? 1 : 1;
  }
  const chipW = patch.chip !== undefined ? patch.chip : chipTierVal;
  const ts = teleSpecOf(spec);
  /* 极客湾实测：芯片真实性能分 + 整机实测续航分钟（都没有就 0，界面写明「无实测」） */
  const realC = realChip(cpu);

  const item = {
    brand,
    name,
    os: osOf(spec),
    size,
    screen: screenTier(spec),
    nits: nitsOf(spec),
    hz: hzOf(spec),
    eye: eyeOf(spec),
    chip: chipW,
    chipName: cpu,
    perfReal: realC ? realC[0] : 0,
    perfSrc: realC ? (realC[2] ? 2 : 1) : 0,
    perfTag: realC ? realC[1] : '',
    battMin: realBatt(brand, name),
    cam: camTier(spec, fixTele(brand, spec)),
    rear: rearOf(spec),
    main: mainOf(spec),
    ap: apertureOf(spec),
    front: frontOf(spec),
    res: resOf(spec),
    ppi: ppiOf(spec),
    rom: romTypeOf(spec),
    cpuHz: cpuHzOf(spec),
    teleX: fixTele(brand, spec),
    hasTele: hasTeleOf(spec) ? 1 : 0,
    teleKind: ts.kind,
    telePx: ts.px,
    teleAp: ts.ap,
    battery: battery || patch.battery || null,
    charge: chargeOf(spec) || patch.charge || 0,
    wireless: wirelessOf(spec),
    wl: wirelessState(spec),
    weight,
    thick: num(spec['厚度']) || null,
    ip: parseIp(spec, r.ip) || (brand === '苹果' ? IPHONE_IP : ''),
    storage: storageOf(r.title),
    year: yr || 2026,
    nfc: yesOf(spec, 'NFC'),
    ir: yesOf(spec, '红外功能'),
    fp: fpOf(spec),
    spk: spkOf(spec),
    ois: oisOf(spec),
    zolId: r.id,
    pros: rv.pros,
    cons: rv.cons,
    rvw: Object.keys(rv.topics).length ? rv.topics : null,
    reviewCount: (r.reviews && ((r.reviews.good || []).length + (r.reviews.bad || []).length)) || 0,
  };
  seen.set(key, 1);
  out.push(item);
  stats.kept++;
});

/* 输出 phones.js（可直接被 build.js 拼接） */
const ORDER = ['苹果', '三星', '华为', '荣耀', '小米', '红米', '一加', 'OPPO', 'vivo', 'iQOO', '真我', '努比亚', 'moto'];
const sorted = out.slice().sort((a, b) => {
  const ia = ORDER.indexOf(a.brand), ib = ORDER.indexOf(b.brand);
  if (ia !== ib) return (ia < 0 ? 99 : ia) - (ib < 0 ? 99 : ib);
  return a.name.localeCompare(b.name);
});

function js(v) {
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return '[' + v.map(x => JSON.stringify(x)).join(', ') + ']';
  if (typeof v === 'object') {
    /* 主题计数：{ 续航: [好评数, 吐槽数] }，写成紧凑形式省体积 */
    return '{' + Object.keys(v).map(k => JSON.stringify(k) + ': [' + (v[k] || []).join(', ') + ']').join(', ') + '}';
  }
  if (typeof v === 'string') return JSON.stringify(v);
  return String(v);
}

const lines = [];
let curBrand = '';
/* 0 值对这些字段是有意义的（0 档 / 0 倍长焦），必须写出来，不能当空值省掉 */
const MUST = ['screen', 'chip', 'cam', 'size', 'weight', 'year', 'storage', 'wl'];
const KEYS = ['name', 'os', 'size', 'screen', 'nits', 'hz', 'eye', 'chip', 'chipName', 'perfReal', 'perfSrc', 'perfTag', 'battMin', 'cam', 'rear', 'main', 'ap', 'front', 'res', 'ppi', 'rom', 'cpuHz', 'teleX', 'hasTele', 'teleKind', 'telePx', 'teleAp',
  'battery', 'charge', 'wireless', 'wl', 'weight', 'thick', 'ip', 'storage', 'year', 'nfc', 'ir', 'fp', 'spk', 'ois', 'reviewCount', 'zolId', 'pros', 'cons', 'rvw'];
sorted.forEach(p => {
  if (p.brand !== curBrand) { curBrand = p.brand; lines.push('', '  /* ===== ' + curBrand + ' ===== */'); }
  const kv = KEYS.map(k => {
    const v = p[k];
    if (v === undefined) return null;
    if (MUST.indexOf(k) < 0 && (v === '' || v === 0 || v === null || (Array.isArray(v) && !v.length))) return null;
    return k + ': ' + js(v);
  }).filter(Boolean).join(', ');
  lines.push('  { brand: ' + js(p.brand) + ', ' + kv + ' },');
});

const body = 'const PHONES = [\n' + lines.join('\n').replace(/^\n/, '') + '\n];\n';
fs.writeFileSync(path.join(__dirname, 'phones.js'), '/* 机型库：数据来自中关村在线参数页与用户点评，由 src/gen.js 生成，勿手改 */\n\n' + body, 'utf8');
fs.writeFileSync(path.join(__dirname, 'data', 'phones.generated.json'), JSON.stringify(sorted, null, 1), 'utf8');

console.log('原始 ' + stats.total + ' 款');
console.log('  保留 ' + stats.kept + '（品牌外 ' + stats.brandCut + '，缺参数 ' + stats.noSpec + '，缺关键值 ' + stats.dropped + '，重名 ' + stats.dup + '）');
const byBrand = {};
out.forEach(p => { byBrand[p.brand] = (byBrand[p.brand] || 0) + 1; });
console.log('  品牌：' + Object.keys(byBrand).map(b => b + ' ' + byBrand[b]).join(' / '));
console.log('  有点评数据的：' + out.filter(p => p.reviewCount > 0).length + ' 款');
console.log('  有点评主题的：' + out.filter(p => p.pros.length || p.cons.length).length + ' 款');
console.log('  IP 等级有值的：' + out.filter(p => p.ip).length + ' 款');
console.log('  长焦有值的：' + out.filter(p => p.teleX > 0).length + ' 款');
console.log('  -> src/phones.js 已更新');





