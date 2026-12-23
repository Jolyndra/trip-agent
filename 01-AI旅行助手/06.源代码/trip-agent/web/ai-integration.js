/* Live DeepSeek planning, layered over the local demonstration features. */
const baseRenderTrip = renderTrip;
const cleanSummary = value => String(value || '').replace(/[。！？!?.]+$/u, '');
const weatherPending = new Set();
const weatherNames = code => code == null ? '天气未知' : code === 0 ? '晴' : code <= 3 ? '多云' : code <= 48 ? '雾' : code <= 67 ? '雨' : code <= 77 ? '雪' : code <= 82 ? '阵雨' : code <= 86 ? '阵雪' : code <= 99 ? '雷雨' : '天气未知';
const addDays = (iso, days) => { const d = new Date(`${iso}T00:00:00Z`); d.setUTCDate(d.getUTCDate() + days); return d.toISOString().slice(0, 10); };
const dayDate = (trip, day) => trip.start_date ? addDays(trip.start_date, day - 1) : '';
const dateLabel = iso => iso ? `${Number(iso.slice(5, 7))}月${Number(iso.slice(8, 10))}日` : '';
const tripClientId = (() => {
  try {
    let id = localStorage.getItem('trip-agent-client-v1');
    if (!/^[A-Za-z0-9_-]{8,64}$/.test(id || '')) {
      id = (crypto.randomUUID?.() || `browser-${Date.now()}-${Math.random().toString(36).slice(2)}`).slice(0, 64);
      localStorage.setItem('trip-agent-client-v1', id);
    }
    return id;
  } catch { return `browser-${Date.now()}-${Math.random().toString(36).slice(2)}`.slice(0, 64); }
})();

function updateWeatherCard(trip) {
  const card = document.querySelector('.weather-card');
  if (!card || !trip.start_date) return;
  const date = dayDate(trip, (trip.days[selected] || trip.days[0]).day);
  const value = trip.weather?.days?.[date];
  if (value) {
    card.dataset.kind = 'forecast';
    const icon = value.code >= 71 && value.code <= 86 ? '❄' : value.code >= 51 ? '☂' : value.code >= 45 ? '◌' : '☀';
    card.innerHTML = `<strong>${icon} ${esc(dateLabel(date))} · ${esc(weatherNames(value.code))}</strong><span>${esc(value.low)}–${esc(value.high)}°C</span><span>降水概率 ${esc(value.rain ?? '—')}%</span><small>Open-Meteo 预报，出行前请复查</small>`;
  } else {
    card.dataset.kind = 'unavailable';
    card.textContent = trip.weather?.status === 'location_not_found' ? '未找到目的地天气位置，请核对城市名称。' : trip.weather_error || (!trip.weather_checked_at ? '正在查看天气预报…' : '该日期暂无天气预报；Open-Meteo 最多提供未来 16 天。');
  }
}

async function ensureWeather(trip) {
  if (!trip.start_date || weatherPending.has(trip.id) || (trip.weather_checked_at && Date.now() - trip.weather_checked_at < 1800000)) return;
  if (trip.end_date < new Date().toLocaleDateString('sv-SE', {timeZone:'Asia/Shanghai'})) return;
  weatherPending.add(trip.id);
  try {
    trip.weather = await apiPost('/api/weather/forecast', {destination:trip.destination, start_date:trip.start_date, end_date:trip.end_date});
    trip.weather_error = '';
  } catch (error) {
    trip.weather_error = `天气暂时无法读取：${error.message}`;
  } finally {
    trip.weather_checked_at = Date.now();
    weatherPending.delete(trip.id);
    persistTripState();
    if (current?.id === trip.id) updateWeatherCard(trip);
  }
}

async function apiPost(path, body) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: {'Content-Type': 'application/json', 'X-Trip-Client': tripClientId},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000)
    });
  } catch {
    throw new Error('连接行程服务失败，请检查网络后重试');
  }
  let result;
  try { result = await response.json(); } catch { throw new Error('服务返回的数据无法读取'); }
  if (!response.ok) { const error = new Error(result.error || '请求失败，请稍后重试'); error.details = result; throw error; }
  return result;
}

renderTrip = function () {
  if (current?.data_note) current.data_note = current.data_note.replace(/。{2,}/g, '。');
  baseRenderTrip();
  if (!current) return;
  const label = document.querySelector('.trip-head p');
  if (label) label.textContent = `偏好：${current.preferences || '随心探索'} · ${current.source === 'deepseek' ? 'DeepSeek AI 规划' : '本地规则示例'}`;
  if (current.start_date) {
    label?.insertAdjacentHTML('afterend', `<p class="trip-meta">${current.origin ? `${esc(current.origin)} → ${esc(current.destination)} · ` : ''}${esc(current.start_date)} 至 ${esc(current.end_date)} · ${esc(current.party_size || 1)} 人</p>`);
    document.querySelectorAll('.day-tab').forEach((button, i) => button.insertAdjacentHTML('beforeend', `<small>${esc(dateLabel(dayDate(current, i + 1)))}</small>`));
    document.querySelector('.day-title').insertAdjacentHTML('afterend', '<div class="weather-card" role="status">正在查看天气预报…</div>');
    updateWeatherCard(current);
    ensureWeather(current);
  }
  if (!current.complete_plan) {
    document.querySelectorAll('.stats .stat small').forEach((node, index) => {
      node.textContent = ['活动交通预算', '活动交通估算', '剩余预算'][index];
    });
  }
  renderCostsAndEssentials(current);
  renderTrustChecks(current);
  const help = document.querySelector('.assistant-box p');
  if (help && current.source === 'deepseek') help.textContent = '告诉助手想调整哪一天、希望保留什么，以及预算或节奏要求。仅更新相关日期，可撤销上次修改。';
  if (current.source === 'deepseek') renderCopilotControls(current);
};

function persistTripState() {
  try { localStorage.setItem(KEY, JSON.stringify(trips)); }
  catch { toast('浏览器存储空间不足'); }
}

function checkBadge(item) {
  const passed = item.status === 'passed';
  return `<span class="trust-check ${passed ? 'check-pass' : 'check-warn'}" title="${esc(item.detail || '')}">${passed ? '✓' : '△'} ${esc(item.label)}</span>`;
}

function renderTrustChecks(trip) {
  const items = Array.isArray(trip.checks?.items) ? trip.checks.items : [];
  const note = document.querySelector('.trip-view .note');
  if (!items.length || !note) return;
  const box = document.createElement('div');
  box.className = 'trust-checks';
  box.innerHTML = `<span class="trust-title">系统核对</span>${items.map(checkBadge).join('')}`;
  note.after(box);
}

function renderCostsAndEssentials(trip) {
  if (!trip.complete_plan) return;
  const totals = trip.days.reduce((sum, day) => {
    sum.activities += day.activities.reduce((n, item) => n + item.cost, 0);
    sum.meals += (day.meals || []).reduce((n, item) => n + item.cost, 0);
    sum.lodging += day.lodging?.cost || 0;
    sum.transport += day.transport_cost + (day.travel_legs || []).reduce((n, item) => n + item.cost, 0);
    return sum;
  }, {activities:0, meals:0, lodging:0, transport:0});
  document.querySelector('.stats').insertAdjacentHTML('afterend', `<div class="expense-breakdown"><span>费用构成 · ${esc(trip.party_size)} 人合计</span><b>景点体验 ${money(totals.activities)}</b><b>餐饮 ${money(totals.meals)}</b><b>住宿 ${money(totals.lodging)}</b><b>交通 ${money(totals.transport)}</b></div>`);
  const day = trip.days[selected] || trip.days[0];
  const mealRows = (day.meals || []).map(meal => `<div class="essential-row"><span>${esc(meal.time)} · ${esc(meal.meal_type)}</span><strong>${esc(meal.place)}</strong><small>${esc(meal.description)}</small><b>${money(meal.cost)}</b></div>`).join('') || '<p>当天未安排餐饮。</p>';
  const lodging = day.lodging ? `<div class="essential-row"><strong>${esc(day.lodging.name)}</strong><span>${esc(day.lodging.area)}</span><small>${esc(day.lodging.description)}</small><b>${money(day.lodging.cost)}</b></div>` : '<p>返程日，无过夜住宿。</p>';
  const legs = (day.travel_legs || []).map(leg => `<div class="essential-row"><span>${esc(leg.phase)} · ${esc(leg.mode)}</span><strong>${esc(leg.from)} → ${esc(leg.to)}</strong><small>${esc(leg.description)} · 参考约 ${esc(leg.duration_minutes)} 分钟</small><b>${money(leg.cost)}</b></div>`).join('');
  const card = document.createElement('section');
  card.className = 'trip-essentials';
  card.innerHTML = `<div class="essentials-heading"><span class="section-kicker">STAY · EAT · MOVE</span><h4>当天生活与交通安排</h4><p>金额均为全员规划估算，房源、票价和班次尚未查询。</p></div><div class="essential-grid"><article><h5>🍜 餐饮</h5>${mealRows}</article><article><h5>⌂ 住宿</h5>${lodging}</article><article><h5>↗ 交通</h5><div class="essential-row"><span>市内交通</span><strong>${esc(day.transport_plan || '按当日行程选择')}</strong><b>${money(day.transport_cost)}</b></div>${legs}</article></div>`;
  document.querySelector('.timeline').after(card);
}

function renderCopilotControls(trip) {
  const box = document.querySelector('.assistant-box');
  box.querySelector('h4').textContent = '✦ Trip Agent Copilot';
  const chips = box.querySelector('.prompt-chips');
  const guards = document.createElement('div');
  guards.className = 'copilot-guards';
  guards.innerHTML = `<div class="guard-heading"><strong>规划约束</strong><span>AI 会检查受保护日期、预算和时间冲突</span></div><div class="guard-days"><span>保护日期</span>${trip.days.map(day => `<button type="button" class="guard-day ${trip.protected_days?.includes(day.day) ? 'active' : ''}" data-lock-day="${day.day}" aria-pressed="${trip.protected_days?.includes(day.day) ? 'true' : 'false'}">第 ${day.day} 天</button>`).join('')}</div><label class="guard-cost"><input type="checkbox" id="keep-cost" ${trip.keep_cost ? 'checked' : ''}> 全程费用估算不增加</label>`;
  chips.after(guards);
  guards.querySelectorAll('[data-lock-day]').forEach(button => {
    button.onclick = () => {
      const day = Number(button.dataset.lockDay);
      const locked = new Set(trip.protected_days || []);
      if (locked.has(day)) locked.delete(day); else locked.add(day);
      if (locked.size === trip.duration) return toast('至少保留一天可供 AI 调整');
      trip.protected_days = [...locked].sort((a,b) => a-b);
      button.classList.toggle('active', locked.has(day));
      button.setAttribute('aria-pressed', String(locked.has(day)));
      persistTripState();
    };
  });
  guards.querySelector('#keep-cost').onchange = event => {
    trip.keep_cost = event.target.checked;
    persistTripState();
  };
  const history = document.createElement('div');
  history.className = 'copilot-history';
  const entries = (trip.conversation || []).slice(-6);
  history.innerHTML = `<div class="copilot-history-title">对话记录 <span>${(trip.conversation || []).length / 2 || 0} 轮</span></div>${entries.length ? entries.map(entry => `<div class="copilot-message ${entry.role === 'user' ? 'from-user' : 'from-agent'}"><span>${entry.role === 'user' ? '你' : 'Trip Agent'}</span><p>${esc(entry.text)}</p></div>`).join('') : '<p class="history-empty">生成行程后，在这里提出修改要求，AI 的建议会先显示供你确认。</p>'}`;
  guards.after(history);
};

function selectedPreferences() { return [...document.querySelectorAll('[data-preference][aria-pressed="true"]')].map(button => button.dataset.preference).join('、'); }
function setPreferences(values) { document.querySelectorAll('[data-preference]').forEach(button => { const active = values.includes(button.dataset.preference); button.setAttribute('aria-pressed', String(active)); }); }
document.querySelectorAll('[data-preference]').forEach(button => button.onclick = () => button.setAttribute('aria-pressed', String(button.getAttribute('aria-pressed') !== 'true')));
const today = new Date().toLocaleDateString('sv-SE', {timeZone:'Asia/Shanghai'});
$('start-date').min = today;
$('end-date').min = today;
$('start-date').max = addDays(today, 365);
$('end-date').max = addDays(today, 374);
$('start-date').value = addDays(today, 7);
$('end-date').value = addDays(today, 9);
$('start-date').onchange = () => { $('end-date').min = $('start-date').value; if ($('end-date').value < $('start-date').value) $('end-date').value = addDays($('start-date').value, 2); };
document.querySelectorAll('[data-preset]').forEach(button => button.onclick = () => {
  $('destination').value = button.dataset.preset;
  setPreferences({成都:['美食','Citywalk','慢节奏'],高密:['慢节奏','摄影'],上海:['博物馆','Citywalk','摄影'],杭州:['自然风光','慢节奏','摄影']}[button.dataset.preset] || []);
  $('destination').focus();
});

$('plan-form').onsubmit = async event => {
  event.preventDefault();
  const origin = $('origin').value.trim();
  const destination = $('destination').value.trim();
  const start_date = $('start-date').value;
  const end_date = $('end-date').value;
  const duration = Math.round((Date.parse(`${end_date}T00:00:00Z`) - Date.parse(`${start_date}T00:00:00Z`)) / 86400000) + 1;
  const party_size = Number($('party-size').value);
  const budget = Number($('budget').value);
  const preferences = selectedPreferences();
  const custom_requirements = $('custom-requirements').value.trim();
  if (!origin) return toast('请输入出发城市');
  if (!destination) return toast('请输入目的地');
  if (!start_date || !end_date || start_date < today || !Number.isInteger(duration) || duration < 1 || duration > 10) return toast('请选择未来 1–10 天的日期范围');
  if (!Number.isInteger(party_size) || party_size < 1 || party_size > 12) return toast('人数应为 1–12 人');
  if (!Number.isInteger(budget) || budget < 100 || budget > 100000) return toast('预算应为 100–100000 元');
  const button = $('generate-btn');
  button.disabled = true;
  button.innerHTML = 'DeepSeek 正在规划…';
  try {
    const result = await TripFacts.request(apiPost, '/api/trips/generate', {origin, destination, start_date, end_date, duration, party_size, budget, preferences, custom_requirements});
    const trip = total({
      id: crypto.randomUUID(), origin, destination, start_date, end_date, duration, party_size, budget, preferences, custom_requirements,
      source: 'deepseek', previous: null, days: result.days,
      complete_plan: true, protected_days: [], keep_cost: false, conversation: [],
      checks: result.checks, evidence: result.evidence, sparse_policy: result.sparse_policy,
      data_note: `DeepSeek 规划参考：${cleanSummary(result.summary)}。部分景点公布票价见来源面板；食宿交通等其余金额为 ${party_size} 人预算估算，房源和班次未查询。`
    });
    selected = 0;
    save(trip);
    $('itinerary').scrollIntoView({behavior:'smooth'});
    toast('DeepSeek 行程已生成并保存在当前浏览器');
  } catch (error) {
    toast(error.message || '生成失败，请重试');
  } finally {
    button.disabled = false;
    button.innerHTML = '生成我的行程 <span>↗</span>';
  }
};

revise = async function (event) {
  event.preventDefault();
  const instruction = $('instruction').value.trim();
  if (!instruction) return toast('请输入调整要求');
  const button = $('revise-form').querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'DeepSeek 正在调整…';
  const before = copy(current);
  try {
    const result = await apiPost('/api/trips/revise', {
      trip: {origin: before.origin, destination: before.destination, start_date: before.start_date, duration: before.duration, party_size: before.party_size || 1, budget: before.budget, complete_plan: !!before.complete_plan, sparse_policy: before.sparse_policy || 'strict', days: before.days},
      instruction, protected_days: before.protected_days || [], keep_cost: !!before.keep_cost
    });
    if (current?.id !== before.id) return toast('当前行程已切换，请在新行程中重新提交调整');
    showRevisionPreview(before, result, instruction, button);
  } catch (error) {
    toast(error.message || '调整失败，请重试');
    button.disabled = false;
    button.textContent = '调整行程 ↗';
  }
};

const previewFieldLabels = {title:'每日标题', transport_cost:'市内交通费用', transport_plan:'市内交通安排', activities:'景点与活动', meals:'餐饮', lodging:'住宿', travel_legs:'往返交通'};

function previewFieldText(day, field) {
  if (field === 'title') return day.title || '';
  if (field === 'transport_cost') return money(day.transport_cost);
  if (field === 'transport_plan') return `${day.transport_plan || '按当日行程选择'} · ${money(day.transport_cost)}`;
  if (field === 'activities') return (day.activities || []).map(a => `${a.time} ${a.place} · ${money(a.cost)} · ${a.duration_minutes ?? '—'} 分钟`).join('\n') || '无';
  if (field === 'meals') return (day.meals || []).map(m => `${m.time} ${m.meal_type} ${m.place} · ${money(m.cost)}`).join('\n') || '无';
  if (field === 'lodging') return day.lodging ? `${day.lodging.name}（${day.lodging.area}） · ${money(day.lodging.cost)}\n${day.lodging.description || ''}` : '无（返程日）';
  if (field === 'travel_legs') return (day.travel_legs || []).map(l => `${l.phase} ${l.mode}：${l.from} → ${l.to} · ${money(l.cost)}，约 ${l.duration_minutes} 分钟`).join('\n') || '无';
  return '';
}

function showRevisionPreview(before, result, instruction, submitButton) {
  document.querySelector('.revision-preview')?.remove();
  const oldCost = total(copy(before)).estimated_total;
  const newCost = total({days:result.days}).estimated_total;
  const delta = newCost - oldCost;
  const checkItems = Array.isArray(result.checks?.items) ? result.checks.items : [];
  const warnings = checkItems.filter(item => item.status !== 'passed').map(item => item.detail).filter(Boolean);
  const serverFields = new Map((result.changes || []).map(change => [change.day, (change.fields || []).map(item => item.field)]));
  const changedDays = result.changed_days || [];
  const card = document.createElement('section');
  card.className = 'revision-preview';
  card.innerHTML = `<div class="preview-top"><span class="section-kicker">REVIEW AI CHANGES</span><h4>先看改动，再决定是否应用</h4><p>${esc(result.summary)}</p></div><div class="preview-checks">${checkItems.map(checkBadge).join('')}<span class="trust-check check-cost">估算费用${delta > 0 ? '增加' : delta < 0 ? '减少' : '不变'}${delta === 0 ? '' : ` ${money(Math.abs(delta))}`}</span></div>${warnings.length ? `<p class="preview-caveat">△ ${esc(warnings.join(' '))}</p>` : ''}${changedDays.map(n => {
    const old = before.days[n-1], next = result.days[n-1];
    const fields = serverFields.get(n) || Object.keys(previewFieldLabels).filter(field => JSON.stringify(old[field] ?? null) !== JSON.stringify(next[field] ?? null));
    const fieldRows = fields.map(field => `<div class="preview-field"><h6>${esc(previewFieldLabels[field] || field)}</h6><div class="preview-columns"><div><strong>原计划</strong><p class="preview-diff-text">${esc(previewFieldText(old, field))}</p></div><div><strong>AI 建议</strong><p class="preview-diff-text">${esc(previewFieldText(next, field))}</p></div></div></div>`).join('');
    return `<div class="preview-day"><h5>第 ${n} 天 · ${esc(next.title)} <small>${fields.length} 项变更</small></h5>${fieldRows || '<p class="preview-unchanged">该日没有字段差异。</p>'}</div>`;
  }).join('')}<div class="preview-actions"><button type="button" class="preview-dismiss">放弃建议</button><button type="button" class="preview-apply">应用修改</button></div>`;
  document.querySelector('.assistant-box').append(card);
  card.scrollIntoView({behavior:'smooth', block:'center'});
  const close = () => {card.remove(); submitButton.disabled=false; submitButton.textContent='调整行程 ↗';};
  card.querySelector('.preview-dismiss').onclick = () => {close(); toast('已放弃这次建议，原行程保持不变');};
  card.querySelector('.preview-apply').onclick = () => {
    if (current?.id !== before.id || JSON.stringify(current.days) !== JSON.stringify(before.days) ||
        JSON.stringify(current.protected_days || []) !== JSON.stringify(before.protected_days || []) ||
        !!current.keep_cost !== !!before.keep_cost) {
      close(); return toast('行程或约束已变化，请重新生成建议');
    }
    const old = copy(before); old.previous = null;
    current.days = result.days;
    current.previous = old;
    current.checks = result.checks;
    current.evidence = result.evidence;
    current.route_cache = {};
    current.data_note = `DeepSeek 调整：${cleanSummary(result.summary)}。公布票价见来源面板；食宿交通为 ${current.party_size || 1} 人预算估算，房源和班次未查询。`;
    current.conversation = [...(current.conversation || []), {role:'user', text:instruction}, {role:'agent', text:result.summary}].slice(-12);
    save(total(current));
    toast(`已应用第 ${result.changed_days.join('、')} 天的修改，可撤销`);
  };
}

renderTrip();
fetch('/api/health', {cache:'no-store'})
  .then(response => response.ok ? response.json() : null)
  .then(status => {
    if (status?.ready) {
      document.querySelector('.nav-tag').innerHTML = '<i class="status-dot"></i> DeepSeek API 已配置';
      document.querySelector('.form-footnote').textContent = 'DeepSeek 全程规划 · Open-Meteo 天气 · 酒店房源和交通票价未实时核验';
    } else {
      document.querySelector('.nav-tag').innerHTML = '<i class="status-dot status-off"></i> AI 服务未就绪';
    }
  })
  .catch(() => {
    document.querySelector('.nav-tag').innerHTML = '<i class="status-dot status-off"></i> AI 服务未就绪';
  });
