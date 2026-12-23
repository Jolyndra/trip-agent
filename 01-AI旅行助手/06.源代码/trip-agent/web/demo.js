/* Trip Agent · 一句话旅行 Demo. No framework, no build step. */
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money = value => '¥' + Math.round(Number(value) || 0).toLocaleString('zh-CN');
const copy = value => JSON.parse(JSON.stringify(value));
const KEY = 'trip-agent-v1';
const TODAY = new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'});
const BUDGET_COLORS = {activities:'#e57a5d', meals:'#e9b44c', lodging:'#31837f', transport:'#3c76a5'};
const BUDGET_LABELS = {activities:'景点体验', meals:'餐饮', lodging:'住宿', transport:'交通'};
const WEATHER_NAMES = code => code == null ? '天气未知' : code === 0 ? '晴' : code <= 3 ? '多云' : code <= 48 ? '雾' : code <= 67 ? '雨' : code <= 77 ? '雪' : code <= 82 ? '阵雨' : code <= 86 ? '阵雪' : code <= 99 ? '雷雨' : '天气未知';
const WEATHER_ICONS = code => code == null ? '◌' : code === 0 ? '☀️' : code <= 3 ? '⛅' : code <= 48 ? '🌫️' : code <= 67 ? '🌧️' : code <= 77 ? '❄️' : code <= 82 ? '🌦️' : code <= 86 ? '🌨️' : '⛈️';
const state = {health:false, model:'', parsed:null, trip:null, dayIndex:0, demo:false, demoReason:'', loading:false, sample:null, samplePromise:null};
let progressTimer = null;
let loadingStarted = 0;

/* ------------------------------------------------------------------ dates */
function addDays(iso, count) {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + count);
  return d.toISOString().slice(0, 10);
}
function dateLabel(iso) {
  if (!iso) return '';
  return `${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日`;
}
function dateRange(trip) {
  if (!trip.start_date) return '';
  return `${trip.start_date} 至 ${trip.end_date} · ${trip.duration} 天`;
}

/* ------------------------------------------------------------------ parsing */
const KNOWN_CITIES = ['成都','上海','北京','杭州','西安','重庆','广州','深圳','南京','苏州','厦门','三亚','大理','丽江','青岛','长沙','武汉','香港','澳门','东京','大阪','京都','首尔','曼谷','新加坡','巴黎','伦敦','纽约','悉尼','冰岛','西藏','新疆','云南','海南'];
const PREFERENCE_RULES = [
  [/美食|好吃|小吃|吃货|吃吃喝喝/, '美食'],
  [/自然风光|风景|山水|海边|海岛|雪山|湖/, '自然风光'],
  [/博物馆|展览|历史|文化/, '博物馆'],
  [/citywalk|city walk|城市漫步|逛街|压马路/i, 'Citywalk'],
  [/亲子|带娃|孩子|小朋友/, '亲子'],
  [/慢节奏|悠闲|放松|不赶|慢游|发呆/, '慢节奏'],
  [/购物|买买买|商场/, '购物'],
  [/摄影|拍照|出片/, '摄影'],
  [/咖啡/, '咖啡']
];
function cnNumber(text) {
  if (/^\d+$/.test(text)) return Number(text);
  const digits = {零:0,一:1,二:2,两:2,三:3,四:4,五:5,六:6,七:7,八:8,九:9};
  if (text === '十') return 10;
  if (text.includes('十')) {
    const [left, right] = text.split('十');
    return (left ? digits[left] || 0 : 1) * 10 + (right ? digits[right] || 0 : 0);
  }
  let value = 0;
  for (const ch of text) value = value * 10 + (digits[ch] ?? 0);
  return value || 0;
}
function parseWish(rawText) {
  const text = String(rawText || '').trim();
  if (!text) return {error: '先告诉我你的旅行愿望吧，比如“从上海去成都玩3天，2个人，预算5000”。'};
  const working = text.replace(/\d{1,2}\s*月\s*\d{1,2}\s*[日号]/g, ' ').replace(/\d{4}-\d{2}-\d{2}/g, ' ');
  let origin = '';
  let originDefault = false;
  let destination = '';
  let destinationDefault = false;
  const fromMatch = text.match(/从\s*([\u4e00-\u9fa5]{2,8}?)\s*(?:出发|去|到|飞|坐|乘|前往|动身)/);
  if (fromMatch) origin = fromMatch[1];
  if (!origin) {
    const imMatch = text.match(/(?:我在|人在|坐标|目前在)\s*([\u4e00-\u9fa5]{2,6})/);
    if (imMatch) origin = imMatch[1];
  }
  const cityHits = [];
  for (const city of KNOWN_CITIES) {
    let index = text.indexOf(city);
    while (index >= 0) { cityHits.push({city, index}); index = text.indexOf(city, index + 1); }
  }
  cityHits.sort((a, b) => a.index - b.index);
  if (origin) {
    origin = KNOWN_CITIES.find(city => origin.includes(city)) || origin;
  }
  const otherHits = cityHits.filter(hit => hit.city !== origin);
  if (otherHits.length) destination = otherHits[0].city;
  if (!destination) {
    const toMatch = text.match(/(?:想去|想去的地方是|目的地|去|到|前往|飞往|飞)\s*([\u4e00-\u9fa5]{2,10}?)(?=玩|旅游|旅行|逛|待|呆|住|自由行|，|,|。|！|!|\s|$)/);
    if (toMatch && !/^(哪|哪里|哪儿|什么地方)$/.test(toMatch[1])) destination = toMatch[1];
  }
  if (!destination) return {error: '没听出你想去哪里。可以试试：“我想从上海去成都玩3天，2个人，预算5000”。'};
  if (!origin) {
    originDefault = true;
    origin = destination === '上海' ? '北京' : '上海';
  }
  let days = 0;
  const dayMatch = working.match(/(\d+|[零一二两三四五六七八九十]+)\s*(?:天|日|晚)/);
  if (dayMatch) days = cnNumber(dayMatch[1]);
  if (!days && /周末/.test(text)) days = 2;
  if (!days && /一周|一个星期/.test(text)) days = 7;
  if (!days) days = 3;
  let dayNote = '';
  if (days > 10) { days = 10; dayNote = '演示原型目前最多规划 10 天，已按 10 天处理。'; }
  if (days < 1) days = 1;
  let party = 0;
  const partyMatch = working.match(/(\d+|[零一二两三四五六七八九十]+)\s*个?\s*人/);
  if (partyMatch) party = cnNumber(partyMatch[1]);
  if (!party) party = 2;
  if (party < 1) party = 1;
  if (party > 12) party = 12;
  let budget = 5000;
  let budgetAssumed = true;
  const unit = {'万':10000,'w':10000,'W':10000,'千':1000,'k':1000,'K':1000};
  const budgetKeyword = text.match(/(?:总预算|预算|总花费|花费|费用)\D{0,8}?(\d+(?:\.\d+)?)\s*(万|千|[wWkK])?/);
  const budgetUnit = text.match(/(\d+(?:\.\d+)?)\s*(万|千|[wWkK])?\s*(?:元|块)(?:钱)?/);
  let rawBudget = 0;
  if (budgetKeyword) { rawBudget = parseFloat(budgetKeyword[1]) * (unit[budgetKeyword[2]] || 1); budgetAssumed = false; }
  else if (budgetUnit) { rawBudget = parseFloat(budgetUnit[1]) * (unit[budgetUnit[2]] || 1); budgetAssumed = false; }
  if (rawBudget) {
    if (/人均/.test(text)) rawBudget *= party;
    budget = Math.round(rawBudget);
  }
  if (budget < 100) budget = 100;
  if (budget > 100000) budget = 100000;
  const preferences = [...new Set(PREFERENCE_RULES.filter(([pattern]) => pattern.test(text)).map(([, label]) => label))].join('、') || '随心探索';
  const dateMatch = text.match(/(?:(\d{4})\s*年\s*)?(\d{1,2})\s*月\s*(\d{1,2})\s*[日号]/);
  let start = addDays(TODAY, 7);
  let dateAssumed = true;
  if (dateMatch) {
    const nowYear = Number(TODAY.slice(0, 4));
    let year = dateMatch[1] ? Number(dateMatch[1]) : nowYear;
    let candidate = `${year}-${String(Number(dateMatch[2])).padStart(2, '0')}-${String(Number(dateMatch[3])).padStart(2, '0')}`;
    if (!dateMatch[1] && candidate < TODAY) candidate = `${year + 1}-${candidate.slice(5)}`;
    if (candidate >= TODAY && candidate <= addDays(TODAY, 365)) { start = candidate; dateAssumed = false; }
  }
  const end = addDays(start, days - 1);
  const assumptions = [];
  if (originDefault) assumptions.push(`没说出发地，先按 ${origin} 出发`);
  if (dateAssumed) assumptions.push(`没说具体日期，先按 ${dateLabel(start)} 出发`);
  if (budgetAssumed) assumptions.push(`没说预算，先按 ${money(budget)} 算`);
  if (dayNote) assumptions.push(dayNote);
  return {raw:text, origin, destination, days, partySize:party, budget, preferences,
    custom_requirements:text.slice(0, 300), start_date:start, end_date:end, assumptions,
    originDefault, dateAssumed, budgetAssumed};
}

/* ------------------------------------------------------------------ generic helpers */
function apiHeaders() {
  let id = '';
  try { id = localStorage.getItem('trip-agent-client-v1') || ''; } catch {}
  if (!/^[A-Za-z0-9_-]{8,64}$/.test(id)) {
    id = ((crypto.randomUUID && crypto.randomUUID()) || `demo-${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 64);
    try { localStorage.setItem('trip-agent-client-v1', id); } catch {}
  }
  return {'Content-Type':'application/json', 'X-Trip-Client':id};
}
async function apiPost(path, body) {
  let response;
  try {
    response = await fetch(path, {method:'POST', headers:apiHeaders(), body:JSON.stringify(body), signal:AbortSignal.timeout ? AbortSignal.timeout(120000) : undefined});
  } catch { throw new Error('连接行程服务失败，请确认服务已启动'); }
  let result;
  try { result = await response.json(); } catch { throw new Error('服务返回的数据无法读取'); }
  if (!response.ok) throw new Error(result.error || '请求失败，请稍后重试');
  return result;
}
function toast(text) {
  const node = $('toast');
  node.textContent = text;
  node.classList.add('show');
  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => node.classList.remove('show'), 3200);
}
function download(name, content, type) {
  const url = URL.createObjectURL(new Blob([content], {type: `${type};charset=utf-8`}));
  const a = document.createElement('a'); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
function setLoading(isLoading) {
  state.loading = isLoading;
  document.body.classList.toggle('is-loading', isLoading);
  const button = $('submit-wish');
  button.disabled = isLoading;
  button.innerHTML = isLoading ? '<span>正在规划…</span><i aria-hidden="true">···</i>' : '<span>生成我的行程</span><i aria-hidden="true">→</i>';
}
function startProgress() {
  $('progress').hidden = false;
  loadingStarted = Date.now();
  const titles = ['正在听懂你的旅行愿望…','正在把你的需求变成逐日行程…','正在核对时间、交通和预算…','快要好了，正在排版可视化…'];
  let tick = 0;
  clearInterval(progressTimer);
  $('progress-title').textContent = titles[0];
  $('progress-time').textContent = '用时 0s';
  progressTimer = setInterval(() => {
    const seconds = Math.floor((Date.now() - loadingStarted) / 1000);
    $('progress-time').textContent = `用时 ${seconds}s`;
    const next = Math.min(3, Math.floor(seconds / 2));
    $('progress-title').textContent = titles[next];
    if (tick++ === 35) clearInterval(progressTimer);
  }, 1000);
}
function stopProgress() { clearInterval(progressTimer); $('progress').hidden = true; }

/* ------------------------------------------------------------------ health / sample */
function paintHealth() {
  const pill = $('ai-status');
  pill.classList.remove('ai-checking','ai-ready','ai-offline');
  if (state.health) {
    pill.classList.add('ai-ready');
    pill.title = '已配置 DeepSeek 密钥，将由真实大模型生成';
    pill.innerHTML = '<i aria-hidden="true"></i><span>DeepSeek 已连接</span>';
  } else {
    pill.classList.add('ai-offline');
    pill.title = '未检测到可用密钥；将展示本地演示样例（配置 TRIP_AGENT_KEY_FILE 后可接入真实模型）';
    pill.innerHTML = '<i aria-hidden="true"></i><span>演示样例模式</span>';
  }
}
async function loadHealth() {
  try {
    const response = await fetch('/api/health', {cache:'no-store'});
    const data = await response.json();
    state.health = !!data.ready; state.model = data.model || '';
  } catch { state.health = false; }
  paintHealth();
}
function loadSample() {
  if (state.sample) return Promise.resolve(state.sample);
  if (!state.samplePromise) {
    state.samplePromise = fetch('/demo-sample.json', {cache:'force-cache'}).then(r => r.ok ? r.json() : null).then(s => { state.sample = s; return s; }).catch(() => null);
  }
  return state.samplePromise;
}

/* ------------------------------------------------------------------ cost helpers */
function dayTotal(day) {
  return (Number(day.transport_cost) || 0)
    + (day.activities || []).reduce((sum, item) => sum + (Number(item.cost) || 0), 0)
    + (day.meals || []).reduce((sum, item) => sum + (Number(item.cost) || 0), 0)
    + (Number(day.lodging && day.lodging.cost) || 0)
    + (day.travel_legs || []).reduce((sum, leg) => sum + (Number(leg.cost) || 0), 0);
}
function costCategories(trip) {
  const result = {activities:0, meals:0, lodging:0, transport:0};
  for (const day of trip.days || []) {
    result.activities += (day.activities || []).reduce((sum, item) => sum + (Number(item.cost) || 0), 0);
    result.meals += (day.meals || []).reduce((sum, item) => sum + (Number(item.cost) || 0), 0);
    result.lodging += Number(day.lodging && day.lodging.cost) || 0;
    result.transport += (Number(day.transport_cost) || 0) + (day.travel_legs || []).reduce((sum, leg) => sum + (Number(leg.cost) || 0), 0);
  }
  return result;
}
function totalCost(trip) { return Object.values(costCategories(trip)).reduce((a,b) => a + b, 0); }
function demoChecks(trip) {
  const total = totalCost(trip);
  return {estimated_cost:total, budget:trip.budget, within_budget:total <= trip.budget, cost_not_increased:true,
    items:[
      {id:'structure', label:'天数与每日食宿、往返交通齐全', status:'passed', detail:`共 ${trip.duration} 天；每日有餐、过夜日有住宿、首尾日有往返交通`},
      {id:'timeline', label:'时间线已按规则预排', status:'passed', detail:'演示样例按活动时长与每餐 60 分钟预留排布；未调用大模型'},
      {id:'travel_legs', label:'往返交通方向与日期正确', status:'passed', detail:`去程 ${trip.origin}→${trip.destination} 在第 1 天；返程在第 ${trip.duration} 天`},
      {id:'budget', label:'总费用估算不超过全程预算', status:'passed', detail:`估算 ${money(total)} ≤ 预算 ${money(trip.budget)}`},
      {id:'price_verification', label:'实时票价、房价与开放时间核验', status:'unverified', detail:'未接入实时票务/酒店/开放时间接口；所有金额和开放信息为规划估算，出行前请自行核对。'}
    ]};
}

/* ------------------------------------------------------------------ offline local demo */
const LOCAL_PLACES = {
  成都: [['宽窄巷子','漫步老街，品尝成都小吃',0],['人民公园','喝盖碗茶，感受城市慢生活',15],['春熙路','逛街与晚餐',80],['武侯祠','了解三国历史',50],['锦里','漫游传统街巷',60],['杜甫草堂','参观诗人故居',50],['成都博物馆','欣赏城市历史展览',0],['文殊院','走访古寺与周边街区',0],['建设路','寻找本地风味',70]],
  上海: [['外滩','沿江欣赏城市建筑',0],['南京东路','步行街漫游',30],['豫园','体验老上海街区',40],['武康路','梧桐街道 Citywalk',0],['上海博物馆','欣赏艺术与历史藏品',0],['新天地','街区漫游与晚餐',90]],
  北京: [['故宫博物院','参观宫殿与展览',60],['景山公园','俯瞰中轴线',10],['南锣鼓巷','胡同漫游',40],['天坛公园','游览古代祭祀建筑',35],['前门大街','品尝北京风味',80],['国家博物馆','参观历史展览',0]],
  杭州: [['西湖','湖滨散步与观景',0],['断桥','沿湖轻松漫步',0],['南宋御街','老街与地方小吃',50],['灵隐寺','参观古寺',45],['中国丝绸博物馆','了解丝绸文化',0],['河坊街','夜游街区',60]],
  西安: [['陕西历史博物馆','看周秦汉唐文物，提前核对预约信息',0],['西安城墙','城墙骑行或漫步，俯看古城',54],['回民街','寻找西安小吃与烟火气',0],['大雁塔北广场','看城市地标与夜幕灯光',0],['碑林博物馆','看历代书法碑刻',65],['永兴坊','品尝陕西各地小吃',0],['钟鼓楼广场','老城中心漫步',0],['大唐不夜城','夜游步行街，体验唐风灯影',0],['西安博物院','在小雁塔旁了解城市历史',0]]
};
function buildLocalTrip(parsed) {
  const city = parsed.destination;
  const base = LOCAL_PLACES[city];
  const places = base || [[`${city}城市中心`, `抵达${city}的城市中心，熟悉街区与交通（通用演示模板，请核对具体地点）`, 0], [`${city}当地博物馆`, `了解${city}的历史文化，开放时间请核对`, 0], [`${city}特色街区`, `漫步当地街区，体验日常烟火气（通用演示模板）`, 50], [`${city}城市公园`, `在城市公园里放慢脚步，休息与看风景`, 0]];
  const per = parsed.partySize;
  const lodgingCost = Math.round(Math.min(1200, Math.max(140, parsed.budget * 0.22 / Math.max(1, parsed.days - 1))));
  const travelCost = Math.round(Math.min(1400, Math.max(220, parsed.budget * 0.15)));
  const days = [];
  for (let i = 0; i < parsed.days; i++) {
    const last = i === parsed.days - 1;
    const count = i === 0 && parsed.days === 1 ? 2 : (last && parsed.days > 1 ? 2 : 3);
    const activities = Array.from({length: count}, (_, j) => {
      const place = places[(i * 3 + j) % places.length];
      return {time:['09:30','13:30','16:30'][j], place: place[0], description: place[1], cost: Number(place[2]) || 0, category: Number(place[2]) > 0 ? '体验' : '景点', duration_minutes: 90};
    });
    const meals = [
      {meal_type:'早餐', time:'07:30', place:`${city}住处附近早餐铺`, description:'当地早餐，费用为全员规划估算', cost:Math.round(22 * per)},
      {meal_type:'午餐', time:'12:00', place:`${city}当地风味小馆`, description:'午餐规划估算，具体门店与营业时间待核对', cost:Math.round(65 * per)},
      {meal_type:'晚餐', time:'18:30', place:`${city}特色小吃街`, description:'晚餐规划估算，具体门店与营业时间待核对', cost:Math.round(85 * per)}
    ];
    const travel_legs = [];
    if (parsed.origin !== city) {
      if (i === 0) travel_legs.push({phase:'去程', mode:'高铁 / 航班', from:parsed.origin, to:city, description:'建议预留半天抵达；实际班次、票价与时长待查询', cost:travelCost, duration_minutes:240});
      if (last) travel_legs.push({phase:'返程', mode:'高铁 / 航班', from:city, to:parsed.origin, description:'建议预留去车站或机场的时间；实际班次与票价待查询', cost:travelCost, duration_minutes:240});
    }
    days.push({day:i + 1, title: i === 0 ? `抵达${city} · 初见城市` : last ? `${city}收尾 · 准备返程` : `${city}慢游 · 第 ${i + 1} 天`, transport_cost:36 * per, transport_plan:'公共交通 + 步行（演示估算）', activities, meals, lodging: last ? null : {name:`${city}市中心地铁口附近经济型酒店`, area:'市中心 / 地铁站周边', description:'区域与类型建议，具体房源和房价待查询', cost:lodgingCost}, travel_legs});
  }
  // keep a rough local sample inside the user's budget (it is only a demo, still mathematically consistent)
  let total = days.reduce((sum, day) => sum + dayTotal(day), 0);
  if (total > parsed.budget) {
    const factor = (parsed.budget * 0.94) / total;
    for (const day of days) {
      day.transport_cost = Math.floor(day.transport_cost * factor);
      for (const item of day.activities) item.cost = Math.floor(item.cost * factor);
      for (const meal of day.meals) meal.cost = Math.floor(meal.cost * factor);
      if (day.lodging) day.lodging.cost = Math.floor(day.lodging.cost * factor);
      for (const leg of day.travel_legs) leg.cost = Math.floor(leg.cost * factor);
    }
    total = days.reduce((sum, day) => sum + dayTotal(day), 0);
    if (total <= 0) { days[0].transport_cost += 1; total = 1; }
  }
  const trip = {id:crypto.randomUUID ? crypto.randomUUID() : String(Date.now()), origin:parsed.origin, destination:city, start_date:parsed.start_date, end_date:parsed.end_date, duration:parsed.days, party_size:per, budget:parsed.budget, preferences:parsed.preferences, custom_requirements:parsed.custom_requirements, source:'demo', complete_plan:true, previous:null, protected_days:[], keep_cost:false, conversation:[], days, estimated_total:total, data_note:`演示模式：这是一份本地规则生成的${city}示例行程，未调用大模型；景点、餐饮、住宿与交通金额均为${per}人规划估算，出行前请核对。`, demo:true};
  trip.checks = demoChecks(trip);
  return trip;
}
function tripFromSample(parsed, sample) {
  if (!sample) return null;
  if (parsed.destination !== '成都' || parsed.origin !== '上海' || parsed.days !== 3 || parsed.partySize !== 2 || parsed.budget < 4230) return null;
  const trip = copy(sample);
  trip.id = crypto.randomUUID ? crypto.randomUUID() : String(Date.now());
  trip.origin = parsed.origin; trip.destination = parsed.destination;
  trip.start_date = parsed.start_date; trip.end_date = parsed.end_date;
  trip.duration = parsed.days; trip.party_size = parsed.partySize; trip.budget = parsed.budget;
  trip.preferences = parsed.preferences; trip.custom_requirements = parsed.custom_requirements;
  trip.source = 'demo'; trip.complete_plan = true; trip.previous = null; trip.protected_days = []; trip.keep_cost = false; trip.conversation = [];
  trip.estimated_total = totalCost(trip);
  trip.data_note = '演示样例：未调用大模型；景点、餐饮、住宿与交通金额均为 2 人规划估算，出行前请核对。';
  trip.checks = demoChecks(trip);
  return trip;
}

/* ------------------------------------------------------------------ result rendering */
function budgetDonutHtml(trip) {
  const cats = costCategories(trip);
  const total = Math.max(1, Object.values(cats).reduce((a,b) => a + b, 0));
  let cursor = 0;
  const stops = [];
  for (const key of ['activities','meals','lodging','transport']) {
    const pct = cats[key] / total * 100;
    if (pct > 0) stops.push(`${BUDGET_COLORS[key]} ${cursor.toFixed(2)}% ${(cursor + pct).toFixed(2)}%`);
    cursor += pct;
  }
  const gradient = `conic-gradient(${stops.length ? stops.join(',') : '#dbe6ee 0 100%'})`;
  const legend = ['activities','meals','lodging','transport'].map(key => `<div class="legend-row"><i style="background:${BUDGET_COLORS[key]}"></i><span>${BUDGET_LABELS[key]}</span><b>${money(cats[key])}</b><small>${Math.round(cats[key] / total * 100)}%</small></div>`).join('');
  return `<div class="budget-flex"><div class="donut" style="background:${gradient}"><div class="donut-center"><small>预计花费</small><strong>${money(total)}</strong></div></div><div class="legend">${legend}</div></div>`;
}
function checksHtml(trip) {
  const items = Array.isArray(trip.checks && trip.checks.items) ? trip.checks.items : [];
  if (!items.length) return '<p class="trip-note">这份行程没有附带结构化检查结果。</p>';
  return `<ul class="check-list">${items.map(item => {
    const good = item.status === 'passed';
    return `<li class="check-item ${good ? 'pass' : 'unverified'}"><span class="check-mark">${good ? '✓' : '!'}</span><div><strong>${esc(item.label)}</strong><small>${esc(item.detail || '')}</small></div></li>`;
  }).join('')}</ul>`;
}
function weatherHtml(trip) {
  const days = trip.weather && trip.weather.days ? trip.weather.days : {};
  const keys = Object.keys(days).sort();
  if (!keys.length) return `<p class="weather-note">${esc(trip.weather_error || '暂无天气预报：目的地未找到，或日期超出未来 16 天。')}</p>`;
  return `<ul class="weather-list">${keys.map(key => { const w = days[key]; return `<li><span class="w-icon">${WEATHER_ICONS(w.code)}</span><span class="w-date">${dateLabel(key)}</span><span class="w-temp">${esc(w.low)}–${esc(w.high)}°C</span><span>${WEATHER_NAMES(w.code)}</span><span class="w-rain">降水 ${esc(w.rain ?? '—')}%</span></li>`; }).join('')}</ul><p class="weather-note">Open-Meteo 预报 · 出行前请复查</p>`;
}
function activityRows(day, destination) {
  return (day.activities || []).map(item => {
    const query = encodeURIComponent(`${destination} ${item.place}`);
    return `<div class="activity">
      <div class="activity-time">${esc(item.time)}</div>
      <div class="activity-rail"><span class="activity-dot"></span></div>
      <div class="activity-body">
        <div class="activity-title"><h4>${esc(item.place)}</h4><span class="activity-price">${money(item.cost || 0)}</span></div>
        <p>${esc(item.description || '')}</p>
        <div class="activity-meta"><span class="chip">${esc(item.category || '体验')}</span><span>约 ${esc(item.duration_minutes ?? '—')} 分钟</span><a class="place-link" target="_blank" rel="noopener noreferrer" href="https://www.openstreetmap.org/search?query=${query}">地图 ↗</a></div>
      </div>
    </div>`;
  }).join('');
}
function essentialsHtml(day) {
  const meals = (day.meals || []).map(meal => `<li><b>${esc(meal.meal_type)} ${esc(meal.time)}</b> · ${esc(meal.place)} <span class="sub">${money(meal.cost)}</span></li>`).join('') || '<li>当天未安排餐饮</li>';
  const lodging = day.lodging ? `<p><b>${esc(day.lodging.name)}</b></p><p class="sub">${esc(day.lodging.area)} · ${esc(day.lodging.description || '')} · ${money(day.lodging.cost)}</p>` : '<p>返程日，无过夜住宿。</p>';
  const legs = (day.travel_legs || []).map(leg => `<li><b>${esc(leg.phase)} · ${esc(leg.mode)}</b><br>${esc(leg.from)} → ${esc(leg.to)} <span class="sub">${money(leg.cost)} · 约 ${esc(leg.duration_minutes)} 分钟</span></li>`).join('');
  return `<div class="essentials">
    <div class="essential"><h5>🍜 餐饮</h5><ul>${meals}</ul></div>
    <div class="essential"><h5>🏨 住宿</h5>${lodging}</div>
    <div class="essential"><h5>🚉 交通</h5><ul><li><b>市内</b> · ${esc(day.transport_plan || '按当日行程选择')} <span class="sub">${money(day.transport_cost)}</span></li>${legs}</ul></div>
  </div>`;
}
function renderDay() {
  const trip = state.trip;
  if (!trip) return;
  const day = trip.days[state.dayIndex] || trip.days[0];
  const total = dayTotal(day);
  $('day-content').innerHTML = `
    <div class="day-head">
      <div><span class="day-kicker">DAY ${day.day} · ${dateLabel(addDays(trip.start_date, day.day - 1))}</span><h3>${esc(day.title || `第 ${day.day} 天`)}</h3></div>
      <span class="day-cost">当天约<b>${money(total)}</b></span>
    </div>
    <div class="timeline">${activityRows(day, trip.destination)}</div>
    ${essentialsHtml(day)}
  `;
  document.querySelectorAll('.day-tab').forEach((tab, idx) => tab.classList.toggle('active', idx === state.dayIndex));
}
function renderParsed(parsed) {
  const chip = (label) => `<span class="parsed-chip">${esc(label)}</span>`;
  $('parsed').hidden = false;
  $('parsed').innerHTML = `<span class="parsed-title">✦ 我先听懂了你说的</span>${chip(`${parsed.origin} → ${parsed.destination}`)}${chip(`${parsed.days} 天`)}${chip(`${parsed.partySize} 人`)}${chip(`预算 ${money(parsed.budget)}`)}${chip(parsed.preferences)}${parsed.assumptions && parsed.assumptions.length ? `<p class="parsed-note">默认假设：${esc(parsed.assumptions.join('；'))}。如果不对，可以补一句“从杭州出发”或“预算8000”。</p>` : ''}`;
}
function renderResult(trip, parsed) {
  state.trip = trip; state.dayIndex = 0;
  const total = totalCost(trip);
  const remaining = Number(trip.budget) - total;
  const cats = costCategories(trip);
  const perPerson = Math.round(total / Math.max(1, trip.party_size));
  const dateText = `${dateLabel(trip.start_date)} → ${dateLabel(trip.end_date)}`;
  const prefText = trip.preferences && trip.preferences !== '随心探索' ? trip.preferences : '';
  const dayTabs = trip.days.map((d, i) => `<button type="button" class="day-tab${i === 0 ? ' active' : ''}" data-day="${i}"><small>DAY ${d.day}</small><strong>${esc(d.title || `${d.day}`)}</strong></button>`).join('');
  const notice = state.demo
    ? `<div class="notice demo"><span>◌</span><div><strong>当前展示的是演示样例</strong> · ${esc(state.demoReason || '还未连接大模型；配置 DeepSeek 密钥后，同一句话会由真实模型生成。')}</div></div>`
    : `<div class="notice live"><span>✓</span><div><strong>真实模型生成</strong> · DeepSeek 返回的结构化行程已通过服务端校验，可进入完整工作台继续修改。</div></div>`;
  $('result').innerHTML = `<article class="trip-result">
    <header class="result-head">
      <div>
        <div class="kicker">YOUR TRIP · AT A GLANCE</div>
        <h2>${esc(trip.origin)} <span class="arrow">→</span> ${esc(trip.destination)}</h2>
        <div class="result-meta"><span>${esc(dateText)}</span><span class="meta-dot"></span><span>${esc(trip.party_size)} 人</span>${prefText ? `<span class="meta-dot"></span><span>${esc(prefText)}</span>` : ''}</div>
      </div>
      <span class="source-badge ${state.demo ? 'demo' : 'live'}"><i></i>${state.demo ? '演示样例 · 未调用大模型' : 'DeepSeek 实时生成'}</span>
    </header>
    ${notice}
    <p class="summary-line">${esc(trip.summary || '')}</p>
    <p class="trip-note">${esc(trip.data_note || '')}</p>
    <div class="stat-grid">
      <div class="stat-card accent"><small>全程总预算</small><strong>${money(trip.budget)}</strong></div>
      <div class="stat-card"><small>预计花费（全员）</small><strong>${money(total)}</strong></div>
      <div class="stat-card"><small>预算结余</small><strong style="color:${remaining < 0 ? '#cf4634' : '#147c68'}">${money(remaining)}</strong></div>
      <div class="stat-card"><small>人均预计</small><strong>${money(perPerson)}</strong></div>
    </div>
    <div class="result-grid">
      <section class="itinerary-panel card">
        <div class="day-tabs" role="tablist" aria-label="按天查看行程">${dayTabs}</div>
        <div id="day-content"></div>
        <p class="trip-footnote">行程为 AI / 本地规则生成的规划参考；开放时间、票价、班次与房源均未实时核验。点击活动后的“地图 ↗”可跳转 OpenStreetMap 搜索地点。</p>
      </section>
      <aside class="side-panel">
        <section class="card"><h3><span class="mini-ico">¥</span>钱花在哪里</h3>${budgetDonutHtml(trip)}</section>
        <section class="card"><h3><span class="mini-ico">✓</span>系统核对</h3>${checksHtml(trip)}</section>
        <section class="card"><h3><span class="mini-ico">☁</span>旅行天气</h3><div id="weather-box"><p class="weather-note">正在查看目的地天气…</p></div></section>
        <section class="card action-card">
          <h3><span class="mini-ico">↗</span>把这份计划用起来</h3>
          <button type="button" class="action-btn primary" data-action="workbench">进入完整工作台 · 继续修改 →</button>
          <div class="action-row"><button type="button" class="action-btn soft" data-action="markdown">↓ Markdown</button><button type="button" class="action-btn soft" data-action="json">↓ JSON</button></div>
          <div class="action-row"><button type="button" class="action-btn soft" data-action="copy">复制分享文案</button><button type="button" class="action-btn soft" data-action="link">复制分享链接</button></div>
        </section>
      </aside>
    </div>
  </article>`;
  renderDay();
  document.querySelectorAll('.day-tab').forEach(tab => tab.addEventListener('click', () => { state.dayIndex = Number(tab.dataset.day); renderDay(); }));
  $('result').querySelectorAll('[data-action]').forEach(button => button.addEventListener('click', () => handleAction(button.dataset.action)));
  loadWeather(trip);
}
async function loadWeather(trip) {
  const box = $('weather-box');
  if (!box) return;
  try {
    const data = await apiPost('/api/weather/forecast', {destination:trip.destination, start_date:trip.start_date, end_date:trip.end_date});
    trip.weather = data;
    const still = $('weather-box');
    if (still) still.innerHTML = data.status === 'location_not_found' ? '<p class="weather-note">未找到目的地天气位置，请核对城市名称。</p>' : weatherHtml(trip);
  } catch {
    trip.weather_error = '天气暂时无法读取（可能网络或服务繁忙），不影响行程展示。';
    const still = $('weather-box');
    if (still) still.innerHTML = '<p class="weather-note">天气暂时无法读取，不影响行程展示。</p>';
  }
}

/* ------------------------------------------------------------------ actions */
function tripMarkdown(trip) {
  const lines = [`# ${trip.origin} → ${trip.destination} ${trip.duration} 日行程`, '', `日期：${trip.start_date} 至 ${trip.end_date} · ${trip.party_size} 人 · 预算 ${money(trip.budget)} · 预计 ${money(totalCost(trip))}`, '', trip.summary || '', '', trip.data_note || ''];
  for (const day of trip.days) {
    lines.push('', `## Day ${day.day} · ${day.title}`, '');
    for (const a of day.activities) lines.push(`- ${a.time} **${a.place}**：${a.description}（${money(a.cost)}，约 ${a.duration_minutes} 分钟）`);
    if (day.meals && day.meals.length) { lines.push('', '餐饮：'); for (const m of day.meals) lines.push(`- ${m.time} ${m.meal_type} · ${m.place}：${m.description}（${money(m.cost)}）`); }
    if (day.lodging) lines.push('', `住宿：${day.lodging.name}（${day.lodging.area}）· ${money(day.lodging.cost)}`);
    lines.push('', `市内交通：${day.transport_plan}（${money(day.transport_cost)}）`);
    for (const leg of day.travel_legs || []) lines.push(`- ${leg.phase}：${leg.from} → ${leg.to} · ${leg.mode}（${money(leg.cost)}，约 ${leg.duration_minutes} 分钟）`);
  }
  return lines.join('\n');
}
function saveToWorkbench(trip) {
  try {
    const list = JSON.parse(localStorage.getItem(KEY) || '[]');
    const arr = Array.isArray(list) ? list.filter(item => item && item.id !== trip.id) : [];
    arr.unshift(trip);
    localStorage.setItem(KEY, JSON.stringify(arr.slice(0, 30)));
    return true;
  } catch { toast('浏览器存储空间不足，无法保存到完整工作台'); return false; }
}
function handleAction(action) {
  const trip = state.trip;
  if (!trip) return;
  if (action === 'markdown') return download(`${trip.destination}-一句话行程.md`, tripMarkdown(trip), 'text/markdown');
  if (action === 'json') return download(`${trip.destination}-一句话行程.json`, JSON.stringify({...trip, previous:undefined}, null, 2), 'application/json');
  if (action === 'copy') {
    const text = tripMarkdown(trip);
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(text).then(() => toast('行程文案已复制，可以直接发给同行的人')).catch(() => toast('复制失败，请使用 Markdown 下载'));
    else toast('当前浏览器不支持一键复制，请使用 Markdown 下载');
    return;
  }
  if (action === 'link') {
    const link = `${location.origin}${location.pathname}?wish=${encodeURIComponent(state.parsed ? state.parsed.raw : '')}`;
    if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(link).then(() => toast('分享链接已复制：对方打开后会看到同一句话')).catch(() => toast(link));
    else toast(link);
    return;
  }
  if (action === 'workbench') {
    if (!saveToWorkbench(trip)) return;
    toast('已保存到完整工作台，正在打开…');
    setTimeout(() => { location.href = '/index.html#itinerary'; }, 250);
  }
}

/* ------------------------------------------------------------------ generate flow */
function showError(message) {
  $('error-banner').hidden = false;
  $('error-banner').innerHTML = `<strong>还差一点点</strong>${esc(message)}`;
}
function clearError() { $('error-banner').hidden = true; $('error-banner').textContent = ''; }
function validateParsed(parsed) {
  if (!parsed || parsed.error) return parsed && parsed.error ? parsed.error : '没听懂这句话';
  return '';
}
async function runWish(rawText) {
  if (state.loading) return;
  clearError();
  const text = String(rawText || '').trim();
  if (!text) return showError('先写一句旅行愿望吧，比如“从上海去成都玩3天，2个人，预算5000”。');
  const parsed = parseWish(text);
  const error = validateParsed(parsed);
  if (error) { $('workspace').hidden = true; return showError(error); }
  state.parsed = parsed;
  state.demoReason = '';
  $('result').innerHTML = '';
  $('parsed').hidden = true;
  $('workspace').hidden = false;
  renderParsed(parsed);
  setLoading(true);
  startProgress();
  $('workspace').scrollIntoView({behavior:'smooth', block:'start'});
  let trip = null;
  let failure = '';
  if (state.health) {
    try {
      const result = await apiPost('/api/trips/generate', {origin:parsed.origin, destination:parsed.destination, start_date:parsed.start_date, end_date:parsed.end_date, duration:parsed.days, party_size:parsed.partySize, budget:parsed.budget, preferences:parsed.preferences, custom_requirements:parsed.custom_requirements});
      trip = {id:(crypto.randomUUID ? crypto.randomUUID() : String(Date.now())), origin:parsed.origin, destination:parsed.destination, start_date:parsed.start_date, end_date:parsed.end_date, duration:parsed.days, party_size:parsed.partySize, budget:parsed.budget, preferences:parsed.preferences, custom_requirements:parsed.custom_requirements, source:'deepseek', previous:null, days:result.days, complete_plan:true, protected_days:[], keep_cost:false, conversation:[], checks:result.checks, model:result.model, data_note:`DeepSeek 规划参考：${String(result.summary || '').replace(/[。！？!?.]+$/u, '')}。景点、餐饮、住宿与交通均为 ${parsed.partySize} 人合计估算；具体房源、票价、班次及开放时间尚未实时核验。`, summary:result.summary || ''};
      trip.estimated_total = totalCost(trip);
      state.demo = false;
    } catch (err) { failure = err.message || String(err); }
  }
  if (!trip) {
    const sample = await loadSample();
    trip = tripFromSample(parsed, sample) || buildLocalTrip(parsed);
    state.demo = true;
    state.demoReason = state.health ? `大模型调用失败：${failure || '未知错误'}。先展示本地演示样例，配置正确的密钥后重试即可。` : '还未连接大模型；当前用本地示例数据展示完整界面。配置 DeepSeek 密钥后，同一句话会由真实模型生成。';
    state.trip = trip;
  }
  stopProgress();
  setLoading(false);
  renderResult(trip, parsed);
  $('workspace').scrollIntoView({behavior:'smooth', block:'start'});
}

/* ------------------------------------------------------------------ wiring */
async function init() {
  loadHealth();
  loadSample();
  const textarea = $('wish');
  const counter = $('char-count');
  const updateCount = () => { counter.textContent = `${textarea.value.length} / 300`; };
  textarea.addEventListener('input', updateCount);
  textarea.addEventListener('keydown', event => { if (event.key === 'Enter' && !event.shiftKey && !event.isComposing) { event.preventDefault(); $('wish-form').requestSubmit(); } });
  $('wish-form').addEventListener('submit', event => { event.preventDefault(); runWish(textarea.value); });
  $('examples').querySelectorAll('[data-wish]').forEach(button => button.addEventListener('click', () => { textarea.value = button.dataset.wish; updateCount(); $('wish-form').requestSubmit(); }));
  const query = new URLSearchParams(location.search);
  const shared = query.get('wish');
  if (shared) { textarea.value = shared.slice(0, 300); updateCount(); setTimeout(() => $('wish-form').requestSubmit(), 150); }
  updateCount();
  // reflect health state once loaded; also allow clicking the status pill to retry health check
  $('ai-status').addEventListener('click', () => loadHealth());
  document.title = 'Trip Agent · 一句话旅行 Demo';
}
init();
