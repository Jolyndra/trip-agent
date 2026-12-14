/* Live DeepSeek planning, layered over the local demonstration features. */
const demoRevise = revise;
const baseRenderTrip = renderTrip;
const cleanSummary = value => String(value || '').replace(/[。！？!?.]+$/u, '');

async function apiPost(path, body) {
  let response;
  try {
    response = await fetch(path, {
      method: 'POST',
      headers: {'Content-Type': 'application/json'},
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(100000)
    });
  } catch {
    throw new Error('连接行程服务失败，请检查网络后重试');
  }
  let result;
  try { result = await response.json(); } catch { throw new Error('服务返回的数据无法读取'); }
  if (!response.ok) throw new Error(result.error || '请求失败，请稍后重试');
  return result;
}

renderTrip = function () {
  if (current?.data_note) current.data_note = current.data_note.replace(/。{2,}/g, '。');
  baseRenderTrip();
  if (!current) return;
  const label = document.querySelector('.trip-head p');
  if (label) label.textContent = `偏好：${current.preferences || '随心探索'} · ${current.source === 'deepseek' ? 'DeepSeek AI 规划' : '本地规则示例'}`;
  const help = document.querySelector('.assistant-box p');
  if (help && current.source === 'deepseek') help.textContent = '告诉助手想调整哪一天、希望保留什么，以及预算或节奏要求。仅更新相关日期，可撤销上次修改。';
  if (current.source === 'deepseek') renderCopilotControls(current);
};

function persistTripState() {
  try { localStorage.setItem(KEY, JSON.stringify(trips)); }
  catch { toast('浏览器存储空间不足'); }
}

function renderCopilotControls(trip) {
  const box = document.querySelector('.assistant-box');
  box.querySelector('h4').textContent = '✦ Trip Agent Copilot';
  const chips = box.querySelector('.prompt-chips');
  const guards = document.createElement('div');
  guards.className = 'copilot-guards';
  guards.innerHTML = `<div class="guard-heading"><strong>规划约束</strong><span>AI 会检查受保护日期、预算和时间冲突</span></div><div class="guard-days"><span>保护日期</span>${trip.days.map(day => `<button type="button" class="guard-day ${trip.protected_days?.includes(day.day) ? 'active' : ''}" data-lock-day="${day.day}" aria-pressed="${trip.protected_days?.includes(day.day) ? 'true' : 'false'}">第 ${day.day} 天</button>`).join('')}</div><label class="guard-cost"><input type="checkbox" id="keep-cost" ${trip.keep_cost ? 'checked' : ''}> 活动与市内交通估算不增加</label>`;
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

$('plan-form').onsubmit = async event => {
  event.preventDefault();
  const destination = $('destination').value.trim();
  const duration = Number($('days').value);
  const budget = Number($('budget').value);
  const preferences = $('preferences').value.trim();
  if (!destination) return toast('请输入目的地');
  if (!Number.isInteger(duration) || duration < 1 || duration > 10) return toast('天数应为 1–10 天');
  if (!Number.isInteger(budget) || budget < 100 || budget > 100000) return toast('预算应为 100–100000 元');
  const button = $('generate-btn');
  button.disabled = true;
  button.innerHTML = 'DeepSeek 正在规划…';
  try {
    const result = await apiPost('/api/trips/generate', {destination, duration, budget, preferences});
    const trip = total({
      id: crypto.randomUUID(), destination, duration, budget, preferences,
      source: 'deepseek', previous: null, days: result.days,
      protected_days: [], keep_cost: false, conversation: [],
      data_note: `DeepSeek 规划参考：${cleanSummary(result.summary)}。地点、开放时间、费用和路线尚未实时核验；费用不含住宿与往返交通。`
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
  if (current?.source !== 'deepseek') return demoRevise(event);
  event.preventDefault();
  const instruction = $('instruction').value.trim();
  if (!instruction) return toast('请输入调整要求');
  const button = $('revise-form').querySelector('button[type="submit"]');
  button.disabled = true;
  button.textContent = 'DeepSeek 正在调整…';
  const before = copy(current);
  try {
    const result = await apiPost('/api/trips/revise', {
      trip: {destination: before.destination, duration: before.duration, budget: before.budget, days: before.days},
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

function showRevisionPreview(before, result, instruction, submitButton) {
  document.querySelector('.revision-preview')?.remove();
  const oldCost = total(copy(before)).estimated_total;
  const newCost = total({days:result.days}).estimated_total;
  const delta = newCost - oldCost;
  const card = document.createElement('section');
  card.className = 'revision-preview';
  card.innerHTML = `<div class="preview-top"><span class="section-kicker">REVIEW AI CHANGES</span><h4>先看改动，再决定是否应用</h4><p>${esc(result.summary)}</p></div><div class="preview-checks"><span>✓ 受保护日期未改变</span><span>✓ 时间与预算检查通过</span><span>估算费用${delta > 0 ? '增加' : delta < 0 ? '减少' : '不变'}${delta === 0 ? '' : ` ${money(Math.abs(delta))}`}</span></div>${result.changed_days.map(n => {
    const old = before.days[n-1], next = result.days[n-1];
    const rows = day => day.activities.map(a => `<li><time>${esc(a.time)}</time><span>${esc(a.place)}</span></li>`).join('');
    return `<div class="preview-day"><h5>第 ${n} 天 · ${esc(next.title)}</h5><div class="preview-columns"><div><strong>原计划</strong><ul>${rows(old)}</ul></div><div><strong>AI 建议</strong><ul>${rows(next)}</ul></div></div></div>`;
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
    current.data_note = `DeepSeek 调整：${cleanSummary(result.summary)}。地点、开放时间、费用和路线尚未实时核验；费用不含住宿与往返交通。`;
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
      document.querySelector('.nav-tag').innerHTML = '<i class="status-dot"></i> DeepSeek AI 已连接';
      document.querySelector('.form-footnote').textContent = '由 DeepSeek 生成 · 结果保存在当前浏览器 · 地点和价格请在出行前核对';
    } else {
      document.querySelector('.nav-tag').innerHTML = '<i class="status-dot status-off"></i> AI 服务未就绪';
    }
  })
  .catch(() => {
    document.querySelector('.nav-tag').innerHTML = '<i class="status-dot status-off"></i> AI 服务未就绪';
  });
