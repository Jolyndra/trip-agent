/* Evidence comes from the same-origin server, never from model prose. */
window.TripFacts = (() => {
  const escape = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const time = value => value ? new Date(value).toLocaleString('zh-CN') : '未核验';
  const safeUrl = url => /^https?:\/\//i.test(String(url || '')) ? String(url) : '';
  const link = (url, label) => safeUrl(url) ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : escape(label);
  const kindLabel = {source:'地点来源', official:'官网/页面', encyclopedia:'百科', map:'地图', social_search:'小红书搜索'};
  function linkChips(links) {
    return (links || []).filter(item => safeUrl(item.url)).map(item =>
      `<a class="facts-link kind-${escape(item.kind || 'source')}" href="${escape(item.url)}" target="_blank" rel="noopener noreferrer" title="${escape(item.url)}">${escape(item.label || kindLabel[item.kind] || '相关链接')} ↗</a>`
    ).join('');
  }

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

  function overviewHtml(evidence) {
    const ov = evidence.overview;
    if (!ov) return '';
    const links = [
      {label:'百科摘要', url:ov.url, kind:'encyclopedia'},
      {label:'维基百科', url:ov.wikipedia_url, kind:'encyclopedia'},
      {label:'地图', url:ov.map_url, kind:'map'},
      {label:'小红书搜索', url:ov.xhs_url, kind:'social_search'}
    ];
    return `<div class="facts-overview"><span class="facts-kicker">DESTINATION · REAL DATA</span><h4>关于 ${escape(ov.label || '')}</h4>
      <p class="facts-summary">${escape(ov.summary || '')}</p>
      <div class="facts-links">${linkChips(links)}</div>
      <small>${escape(ov.source || '百科摘要')} · 资料核对：${escape(time(ov.checked_at))}${ov.country ? ' · ' + escape(ov.country) : ''} · 出行前请以官网/现场为准</small></div>`;
  }

  function ticketHtml(record, fresh) {
    const ticket = record.ticket;
    if (!ticket) return '<p class="facts-muted">票价未核验；活动预算为 0 也不代表已确认免费。</p>';
    return `<p><span class="facts-badge ${fresh ? 'verified' : 'pending'}">${fresh ? '官网公布票价' : '历史参考价 · 待复查'}</span> ¥${escape(ticket.unit_price)}/成人 × ${escape(record.party_size)}人 = ¥${escape(ticket.unit_price * record.party_size)} · 活动预算 ¥${escape(record.planned_cost)} ${!record.price_matches ? '（尚未匹配当前公布价）' : ''}<br>${link(ticket.url, '官方票务依据')} · ${escape(time(ticket.checked_at))}${fresh ? ` · 有效至 ${escape(time(ticket.expires_at))}` : ''}</p>`;
  }

  function panel(trip, day) {
    const evidence = trip.evidence;
    if (!evidence) return '<section class="facts-card"><h4>数据依据</h4><p>这份行程尚无逐项来源。手动编辑后需重新核对，旧行程不会自动获得“已核验”标记。</p></section>';
    const records = (evidence.activities || []).filter(r => r.day === day.day);
    const budget = evidence.budget || {};
    const currentTicketTotal = (evidence.activities || []).filter(r => r.price_matches && r.ticket?.status === 'official_current' && Date.parse(r.ticket.expires_at) > Date.now()).reduce((sum, r) => sum + r.planned_cost, 0);
    return `<section class="facts-card"><div class="facts-heading"><div><span class="facts-kicker">DATA & SOURCES</span><h4>当天真实地点、简介与来源</h4></div><button type="button" data-facts-refresh>更新来源状态</button></div>
      ${overviewHtml(evidence)}
      <p class="facts-budget">按官方公布票价核对且与预算相符：<b>¥${escape(currentTicketTotal)}</b> · 其余预算估算：<b>¥${escape((budget.total || 0) - currentTicketTotal)}</b> <small>（全程 / 全员）</small></p>
      ${records.length ? records.map(record => {
        const fresh = record.ticket?.status === 'official_current' && Date.parse(record.ticket.expires_at) > Date.now();
        return `<article class="facts-item"><div class="facts-item-head"><strong>${safeUrl(record.primary_url || record.url) ? `<a class="place-name-link" href="${escape(record.primary_url || record.url)}" target="_blank" rel="noopener noreferrer">${escape(record.name)} ↗</a>` : escape(record.name)}</strong><span class="facts-badge">${record.status === 'sourced' ? '地点有来源' : '地点待核实'}</span></div>
          ${record.category || record.address ? `<p class="facts-sub">${escape(record.category || '真实地点')}${record.address ? ' · ' + escape(record.address) : ''}</p>` : ''}
          ${record.summary ? `<p class="facts-summary">${escape(record.summary)}</p>` : ''}
          <div class="facts-links">${linkChips(record.links || [{label:record.source_label || '地点来源', url:record.url, kind:'source'}])}</div>
          <p class="facts-source-line">${link(record.url, record.source_label || '地点来源')} · 资料核对：${escape(time(record.checked_at))}</p>
          ${ticketHtml(record, fresh)}
          <p>${escape(record.opening || '')}${record.fee_note ? ' · ' + escape(record.fee_note) : ''}</p><small>${escape(record.coordinate_status || '')}</small></article>`;
      }).join('') : '<p>当天为自由安排，没有新增或虚构景点。</p>'}
      <p class="facts-muted">${escape(evidence.notice)} 小红书为站外搜索直达链接，未抓取/未验证笔记内容；百科摘要来自 DBpedia，其余说明来自 OSM 标签。</p>
      <small>来源状态生成：${escape(time(evidence.checked_at))} · 官网票价缓存最多 6 小时。${escape(evidence.coverage_note)}</small><p data-facts-status role="status"></p></section>`;
  }

  /* Make every real place name clickable in the timeline and add a compact source-backed intro. */
  function decorateTimeline(container, trip, day) {
    const evidence = trip.evidence;
    const rows = [...container.querySelectorAll('.timeline .activity')];
    if (!rows.length) return;
    const byIndex = new Map((evidence?.activities || []).filter(r => r.day === day.day).map(r => [r.index, r]));
    rows.forEach((row, index) => {
      row.querySelectorAll('.place-inline-meta').forEach(node => node.remove());
      const item = (day.activities || [])[index];
      const record = byIndex.get(index);
      if (!item || !record || item.kind === 'free_time') return;
      const heading = row.querySelector('.activity-title h4') || row.querySelector('strong');
      const primary = safeUrl(record.primary_url || record.url);
      if (heading && primary) heading.innerHTML = `<a class="place-name-link" href="${escape(primary)}" target="_blank" rel="noopener noreferrer" title="打开该地点的真实来源页面">${escape(item.place)} ↗</a>`;
      const body = row.querySelector('.activity-body') || row.querySelector('p')?.parentElement || row;
      const chips = linkChips((record.links || []).filter(link => ['map','encyclopedia','official','social_search'].includes(link.kind)));
      const intro = record.summary || [record.category, record.address].filter(Boolean).join(' · ');
      if (intro || chips) {
        const meta = document.createElement('div');
        meta.className = 'place-inline-meta';
        meta.innerHTML = `${intro ? `<span class="place-inline-intro">${escape(intro)}</span>` : ''}${chips ? `<span class="place-inline-links">${chips}</span>` : ''}`;
        if (body.classList.contains('activity-body')) body.insertBefore(meta, body.querySelector('.activity-meta'));
        else body.append(meta);
      }
    });
  }

  function mount(container, trip, day, api, persist) {
    container.insertAdjacentHTML('beforeend', panel(trip, day));
    const card = container.querySelector('.facts-card:last-of-type');
    decorateTimeline(container, trip, day);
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
    const ov = trip.evidence.overview;
    return '\n\n## 数据依据\n\n' + trip.evidence.notice + (ov ? `\n\n### 目的地速览：${ov.label}\n\n${ov.summary}\n\n${ov.source}：${ov.url}` : '') + '\n\n' + trip.evidence.activities.map(r => {
      const links = (r.links || []).filter(link => safeUrl(link.url)).map(link => `[${link.label}](${link.url})`).join(' · ');
      return `- 第${r.day}天 ${r.name}${r.category ? `（${r.category}）` : ''}：${r.summary || r.source_label || '待核实'}；${links || r.url || ''}；资料核对 ${r.checked_at || '无'}；${r.ticket ? `成人参考票价 ¥${r.ticket.unit_price}，状态 ${r.ticket.status}，核对 ${r.ticket.checked_at}` : '票价未核验'}`;
    }).join('\n');
  }
  return {request, mount, markdown, escape};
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
