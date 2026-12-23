/* Trip Agent · 一句话旅行 Demo. No framework, no build step. */
const $ = id => document.getElementById(id);
const esc = value => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const money = value => '¥' + Math.round(Number(value) || 0).toLocaleString('zh-CN');
const copy = value => JSON.parse(JSON.stringify(value));
const KEY = 'trip-agent-v1';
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

/* ------------------------------------------------------------------ generic helpers */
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
  $('use-profile').disabled = isLoading;
  $('wish').readOnly = isLoading;
  $('examples').querySelectorAll('button').forEach(button => { button.disabled = isLoading; });
  document.body.classList.toggle('is-loading', isLoading);
  const button = $('submit-wish');
  button.disabled = isLoading;
  button.innerHTML = isLoading ? '<span>正在规划…</span><i aria-hidden="true">···</i>' : '<span>生成我的行程</span><i aria-hidden="true">→</i>';
}
function startProgress() {
  $('progress').hidden = false;
  loadingStarted = Date.now();
  $('sample-only').disabled = true;
  clearInterval(progressTimer);
  $('progress-title').textContent = '准备行程…';
  $('progress-time').textContent = '用时 0s';
  progressTimer = setInterval(() => {
    const seconds = Math.floor((Date.now() - loadingStarted) / 1000);
    $('progress-time').textContent = `用时 ${seconds}s`;
  }, 1000);
}
function stopProgress() { $('sample-only').disabled = false; clearInterval(progressTimer); $('progress').hidden = true; }

/* ------------------------------------------------------------------ health / sample */
function paintHealth() {
  $('profile-option').hidden = !state.health || !activeTripProfile();
  if ($('profile-option').hidden) $('use-profile').checked = false;
  const pill = $('ai-status');
  pill.classList.remove('ai-checking','ai-ready','ai-offline');
  if (state.health) {
    pill.classList.add('ai-ready');
    pill.title = '已配置 Modelflare 密钥，在线生成会产生费用';
    pill.innerHTML = '<i aria-hidden="true"></i><span>' + esc(state.model) + ' · 已配置</span>';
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
  const sameCity = trip.origin === trip.destination;
  const inBudget = total > 0 && total <= trip.budget;
  const legs = trip.days.flatMap(d => d.travel_legs.map(leg => ({day:d.day, ...leg})));
  const connected = sameCity ? !legs.length : legs.length === 2 &&
    legs[0].day === 1 && legs[0].phase === '去程' && legs[0].from.startsWith(trip.origin) && legs[0].to.startsWith(trip.destination) &&
    legs[1].day === trip.duration && legs[1].phase === '返程' && legs[1].from.startsWith(trip.destination) && legs[1].to.startsWith(trip.origin);
  const complete = trip.days.length === trip.duration && trip.days.every((d,i) =>
    d.day === i+1 && d.activities.length && d.meals.length && Boolean(d.lodging) === (i+1 < trip.duration));
  const fits = trip.days.every(d => {
    let end = 0;
    return [...d.activities,...d.meals].sort((a,b) => a.time.localeCompare(b.time)).every(item => {
      const [hours,minutes] = item.time.split(':').map(Number);
      const start = hours*60+minutes;
      if (start < end) return false;
      end = start + (item.duration_minutes || 60);
      return end <= 1440;
    });
  });
  const check = (id,label,passed,detail) => ({id,label,status:passed?'passed':'unverified',detail});
  return {estimated_cost:total, budget:trip.budget, within_budget:inBudget, cost_not_increased:true, items:[
    check('structure','天数和每日食宿',complete,'按旅行天数检查游览、餐食和过夜住宿。'),
    check('timeline','活动和用餐时段',fits,'每餐按 60 分钟检查，通勤与车次还需另行核实。'),
    check('travel_legs','往返交通方向与日期',connected,sameCity?'同城行程，无跨城交通。':'首日去程，末日返程。'),
    check('budget',inBudget?'总费用估算不超过全程预算':'样例费用超出预算',inBudget,'估算 '+money(total)+'，预算 '+money(trip.budget)),
    check('price_verification','实时票价、房价与开放时间核验',false,'本地模板未联网查价，不保证满足个性化偏好。请在出行前核对。')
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
  // Show a real overrun when a template does not fit. Never scale prices to force a pass.
  const total = days.reduce((sum, day) => sum + dayTotal(day), 0);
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
  if (!keys.length) return `<p class="weather-note">${esc(trip.weather_error || '暂无天气预报：目的地未找到、服务不可用或日期超出未来 16 天。')}</p>`;
  return `<ul class="weather-list">${keys.map(key => { const w = days[key]; return `<li><span class="w-icon">${WEATHER_ICONS(w.code)}</span><span class="w-date">${dateLabel(key)}</span><span class="w-temp">${esc(w.low ?? "—")}–${esc(w.high ?? "—")}°C</span><span>${esc(trip.weather_guide?.[key]?.label || WEATHER_NAMES(w.code))}</span><span class="w-rain">降水 ${esc(w.rain ?? '—')}%</span></li>`; }).join('')}</ul><p class="weather-note">Open-Meteo 预报 · 出行前请复查</p>`;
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
  const meals = (day.meals || []).map(meal => `<li><b>${esc(meal.meal_type)} ${esc(meal.time)}</b> · ${esc(meal.place)} <span class="sub">${money(meal.cost)}</span><br><span class="sub">${esc(meal.description)}</span></li>`).join('') || '<li>当天未安排餐饮</li>';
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
    ${day.weather_backup ? `<p class="trip-note">天气备选 · ${esc(day.weather_backup)}</p>` : ''}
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
  const perPerson = Math.round(total / Math.max(1, trip.party_size));
  const dateText = `${dateLabel(trip.start_date)} → ${dateLabel(trip.end_date)}`;
  const prefText = trip.preferences && trip.preferences !== '随心探索' ? trip.preferences : '';
  const dayTabs = trip.days.map((d, i) => `<button type="button" class="day-tab${i === 0 ? ' active' : ''}" data-day="${i}"><small>DAY ${d.day}</small><strong>${esc(d.title || `${d.day}`)}</strong></button>`).join('');
  const notice = state.demo
    ? `<div class="notice demo"><span>◌</span><div><strong>当前展示的是演示样例</strong> · ${esc(state.demoReason || '还未连接大模型；配置 Modelflare 密钥后，同一句话会由真实模型生成。')}</div></div>`
    : `<div class="notice live"><span>✓</span><div><strong>真实模型生成</strong> · ${esc(trip.model)} · ${trip.calls} 次模型调用 · ${Number(trip.elapsed_s).toFixed(1)} 秒。可进入完整工作台继续修改。</div></div>`;
  $('result').innerHTML = `<article class="trip-result">
    <header class="result-head">
      <div>
        <div class="kicker">YOUR TRIP · AT A GLANCE</div>
        <h2>${esc(trip.origin)} <span class="arrow">→</span> ${esc(trip.destination)}</h2>
        <div class="result-meta"><span>${esc(dateText)}</span><span class="meta-dot"></span><span>${esc(trip.party_size)} 人</span>${prefText ? `<span class="meta-dot"></span><span>${esc(prefText)}</span>` : ''}</div>
      </div>
      <span class="source-badge ${state.demo ? 'demo' : 'live'}"><i></i>${state.demo ? '演示样例 · 未调用大模型' : esc(trip.model) + ' 在线生成'}</span>
    </header>
    ${notice}
    <p class="summary-line">${esc(trip.summary || '')}</p>
    <p class="trip-note">${esc(trip.data_note || '')}</p>
    <div class="stat-grid">
      <div class="stat-card accent"><small>全程总预算</small><strong>${money(trip.budget)}</strong></div>
      <div class="stat-card"><small>预计花费（全员）</small><strong>${money(total)}</strong></div>
      <div class="stat-card"><small>${remaining < 0 ? '超出预算' : '预算结余'}</small><strong style="color:${remaining < 0 ? '#cf4634' : '#147c68'}">${money(Math.abs(remaining))}</strong></div>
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
  if (trip.weather) $('weather-box').innerHTML = weatherHtml(trip);
  else loadWeather(trip);
}
async function loadWeather(trip) {
  const box = $('weather-box');
  if (!box) return;
  try {
    const data = await apiPost('/api/weather/forecast', {destination:trip.destination, start_date:trip.start_date, end_date:trip.end_date});
    if (state.trip !== trip) return;
    trip.weather = data;
    trip.weather_guide = data.guidance;
    trip.weather_checked_at = Date.now();
    const still = $('weather-box');
    if (still) still.innerHTML = data.status === 'location_not_found' ? '<p class="weather-note">未找到目的地天气位置，请核对城市名称。</p>' : weatherHtml(trip);
  } catch {
    if (state.trip !== trip) return;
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
    if (day.weather_backup) lines.push(`- 天气备选 · ${day.weather_backup}`);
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
  if (action === 'json') return download(`${trip.destination}-一句话行程.json`, JSON.stringify({...trip, previous:undefined, trace:undefined, checks:undefined}, null, 2), 'application/json');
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
async function runWish(rawText, localOnly = false) {
  if (state.loading) return;
  clearError();
  const text = String(rawText || '').trim();
  $('workspace').hidden = false;
  if (!text) return showError('先写一句旅行愿望吧，比如“从上海去成都玩3天，2个人，预算5000”。');
  const parsed = parseWish(text);
  const error = validateParsed(parsed);
  if (error) {
    showError(error);
    $('error-banner').scrollIntoView({block:'nearest'});
    return;
  }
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
  if (!localOnly) await loadHealth();
  if (!localOnly && state.health) {
    try {
      const profile = $('use-profile').checked ? activeTripProfile() : null;
      const request = {
        origin:parsed.origin, destination:parsed.destination,
        start_date:parsed.start_date, end_date:parsed.end_date, duration:parsed.days,
        party_size:parsed.partySize, budget:parsed.budget, preferences:parsed.preferences,
        custom_requirements:parsed.custom_requirements
      };
      const result = await apiPost('/api/trips/generate', request, $('progress-title'), profile);
      trip = {
        ...request, ...runFields(result), id:crypto.randomUUID(), source:'modelflare',
        days:result.days, complete_plan:true, previous:null, protected_days:[], keep_cost:false, conversation:[],
        data_note:'景点、餐饮、住宿与交通均为 '+parsed.partySize+' 人合计估算。具体房源、票价、班次及开放时间尚未实时核验。'
                  + (result.memory_warning || '')
      };
      trip.estimated_total = totalCost(trip);
      state.demo = false;
    } catch (err) {
      stopProgress();
      setLoading(false);
      showError((err.message || '在线规划失败') + '。未保存行程，可重试或选择本地样例。');
      return;
    }
  }
  if (!trip) {
    const sample = await loadSample();
    trip = tripFromSample(parsed, sample) || buildLocalTrip(parsed);
    state.demo = true;
    state.demoReason = localOnly ? '本次选择本地样例，不使用模型。' : '未检测到已配置的模型，当前展示本地样例。';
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
  $('examples').querySelectorAll('[data-wish]').forEach(button => button.addEventListener('click', () => {
    textarea.value = button.dataset.wish;
    updateCount();
    clearError();
    textarea.focus();
  }));
  $('sample-only').addEventListener('click', () => {
    if (!textarea.value.trim()) textarea.value = $('examples').querySelector('[data-wish]').dataset.wish;
    updateCount();
    runWish(textarea.value, true);
  });
  const query = new URLSearchParams(location.search);
  const shared = query.get('wish');
  if (shared) { textarea.value = shared.slice(0, 300); updateCount(); textarea.focus(); }
  updateCount();
  // reflect health state once loaded; also allow clicking the status pill to retry health check
  $('ai-status').addEventListener('click', () => loadHealth());
  document.title = 'Trip Agent · 一句话旅行 Demo';
}
init();
