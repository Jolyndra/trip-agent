/* Evidence comes from the same-origin server, never from model prose. */
window.TripFacts = (() => {
  const escape = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const time = value => value ? new Date(value).toLocaleString('zh-CN') : '未核验';
  const link = (url, label) => /^https:\/\//.test(url || '') ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : escape(label);

  async function request(api, path, payload) {
    try { return await api(path, payload); }
    catch (error) {
      const details = error.details;
      if (details?.code !== 'planning_coverage') throw error;
      const accepted = await new Promise(resolve => {
        const modal = document.createElement('dialog');
        modal.className = 'facts-dialog';
        modal.innerHTML = `<form method="dialog"><span class="facts-kicker">先确认旅行节奏</span><h3>当前地点数据不足以安排这么多天</h3><p>${escape(details.error)}</p><p>按目前候选库，可先尝试约 <b>${escape(details.recommended_days)} 天</b>。周边城市需要你另行明确选择。</p><div class="facts-actions"><button value="cancel">返回修改日期</button>${details.can_relax ? '<button value="relaxed" class="facts-primary">保留天数，接受自由活动</button>' : ''}</div></form>`;
        document.body.append(modal);
        modal.addEventListener('close', () => { const answer = modal.returnValue === 'relaxed'; modal.remove(); resolve(answer); }, {once:true});
        modal.showModal();
      });
      if (!accepted) throw new Error('未生成行程，请修改日期或补充目的地数据源。');
      return api(path, {...payload, sparse_policy:'relaxed'});
    }
  }

  function panel(trip, day) {
    const evidence = trip.evidence;
    if (!evidence) return '<section class="facts-card"><h4>数据依据</h4><p>这份行程尚无逐项来源。手动编辑后需重新核对，旧行程不会自动获得“已核验”标记。</p></section>';
    const records = (evidence.activities || []).filter(r => r.day === day.day);
    const budget = evidence.budget || {};
    const currentTicketTotal = (evidence.activities || []).filter(r => r.price_matches && r.ticket?.status === 'official_current' && Date.parse(r.ticket.expires_at) > Date.now()).reduce((sum, r) => sum + r.planned_cost, 0);
    return `<section class="facts-card"><div class="facts-heading"><div><span class="facts-kicker">DATA & SOURCES</span><h4>当天地点与票价依据</h4></div><button type="button" data-facts-refresh>更新来源状态</button></div>
      <p class="facts-budget">按官方公布票价核对且与预算相符：<b>¥${escape(currentTicketTotal)}</b> · 其余预算估算：<b>¥${escape((budget.total || 0) - currentTicketTotal)}</b> <small>（全程 / 全员）</small></p>
      ${records.length ? records.map(record => {
        const ticket = record.ticket;
        const fresh = ticket?.status === 'official_current' && Date.parse(ticket.expires_at) > Date.now();
        return `<article class="facts-item"><strong>${escape(record.name)}</strong><span class="facts-badge">${record.status === 'sourced' ? '地点有来源' : '地点待核实'}</span>
          <p>${link(record.url, record.source_label || '暂无来源')} · 地点资料核对：${escape(time(record.checked_at))}</p>
          ${ticket ? `<p><span class="facts-badge ${fresh ? 'verified' : 'pending'}">${fresh ? '官网公布票价' : '历史参考价 · 待复查'}</span> ¥${escape(ticket.unit_price)}/成人 × ${escape(record.party_size)}人 = ¥${escape(ticket.unit_price * record.party_size)} · 活动预算 ¥${escape(record.planned_cost)} ${!record.price_matches ? '（尚未匹配当前公布价）' : ''}<br>${link(ticket.url, '官方票务依据')} · ${escape(time(ticket.checked_at))}${fresh ? ` · 有效至 ${escape(time(ticket.expires_at))}` : ''}</p>` : '<p class="facts-muted">票价未核验；活动预算为 0 也不代表已确认免费。</p>'}
          <p>${escape(record.opening || '')}</p><small>${escape(record.coordinate_status || '')}</small></article>`;
      }).join('') : '<p>当天为自由安排，没有新增或虚构景点。</p>'}
      <p class="facts-muted">${escape(evidence.notice)}</p><small>来源状态生成：${escape(time(evidence.checked_at))} · 官网票价缓存最多 6 小时。${escape(evidence.coverage_note)}</small><p data-facts-status role="status"></p></section>`;
  }

  function mount(container, trip, day, api, persist) {
    container.insertAdjacentHTML('beforeend', panel(trip, day));
    const card = container.querySelector('.facts-card:last-of-type');
    card?.querySelector('[data-facts-refresh]')?.addEventListener('click', async event => {
      const button = event.currentTarget, status = card.querySelector('[data-facts-status]');
      button.disabled = true;
      status.textContent = '正在核对来源；不会自动调整行程费用…';
      try {
        const result = await api('/api/trips/evidence', {trip:{destination:trip.destination, party_size:trip.party_size, days:trip.days}});
        trip.evidence = result.evidence;
        persist?.();
        card.remove();
        mount(container, trip, day, api, persist);
      } catch (error) { status.textContent = error.message; button.disabled = false; }
    });
  }

  function markdown(trip) {
    if (!trip.evidence) return '\n\n数据来源：尚未逐项核验。';
    return '\n\n## 数据依据\n\n' + trip.evidence.notice + '\n\n' + trip.evidence.activities.map(r =>
      `- 第${r.day}天 ${r.name}：[${r.source_label || '待核实'}](${r.url || ''})；资料核对 ${r.checked_at || '无'}；${r.ticket ? `成人参考票价 ¥${r.ticket.unit_price}，状态 ${r.ticket.status}，核对 ${r.ticket.checked_at}` : '票价未核验'}`
    ).join('\n');
  }
  return {request, mount, markdown};
})();

document.addEventListener('DOMContentLoaded', () => {
  if (!document.getElementById('plan-form')) return;
  const base = renderTrip;
  renderTrip = function () {
    base();
    if (!current) return;
    if (current.evidence && current.source !== 'deepseek') {
      const note = document.querySelector('.assistant-box p');
      if (note) note.textContent = '此示例有地点来源；自然语言修改需要配置 DeepSeek API，也可手动编辑。修改仍需通过地点、时间和预算检查。';
    }
    const timeline = document.querySelector('.timeline');
    timeline?.querySelectorAll('.activity').forEach((row, index) => {
      if ((current.days[selected] || current.days[0]).activities[index]?.kind === 'free_time') row.querySelector('.map-link')?.remove();
    });
    if (timeline) TripFacts.mount(timeline.parentElement, current, current.days[selected] || current.days[0], apiPost, persistTripState);
  };
  renderTrip();
});
