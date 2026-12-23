/* Evidence comes from the same-origin server, never from model prose. */
window.TripFacts = (() => {
  const escape = x => String(x ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
  const time = value => value ? new Date(value).toLocaleString('zh-CN') : '未核验';
  const isCurrent = ticket => ticket?.status === 'official_current' && Date.parse(ticket.expires_at) > Date.now();
  const link = (url, label) => /^https:\/\//.test(url || '') ? `<a href="${escape(url)}" target="_blank" rel="noopener noreferrer">${escape(label)} ↗</a>` : escape(label);

  async function request(api, path, payload, ...args) {
    try { return await api(path, payload, ...args); }
    catch (error) {
      const details = error.details;
      if (details?.code !== 'planning_coverage') throw error;
      if (!details.can_relax) throw error;
      const accepted = await new Promise(resolve => {
        const modal = document.createElement('dialog');
        modal.className = 'facts-dialog';
        modal.innerHTML = `<form method="dialog"><span class="facts-kicker">先确认旅行节奏</span><h3>当前地点数据不足以安排这么多天</h3><p>${escape(details.error)}</p><p>按目前候选库，可先尝试约 <b>${escape(details.recommended_days)} 天</b>。周边城市需要你另行明确选择。</p><div class="facts-actions"><button value="cancel">返回修改日期</button>${details.can_relax ? '<button value="relaxed" class="facts-primary">保留天数，接受自由活动</button>' : ''}</div></form>`;
        document.body.append(modal);
        modal.addEventListener('close', () => { const answer = modal.returnValue === 'relaxed'; modal.remove(); resolve(answer); }, {once:true});
        modal.showModal();
      });
      if (!accepted) throw new Error('未生成行程，请修改日期或补充目的地数据源。');
      return api(path, {...payload, sparse_policy:'relaxed'}, ...args);
    }
  }

  function panel(trip, day) {
    const evidence = trip.evidence;
    if (!evidence) return '<section class="facts-card"><div class="facts-heading"><h4>数据依据</h4><button type="button" data-facts-refresh>更新来源状态</button></div><p>这份行程尚无逐项来源。手动编辑后需重新核对。</p><p data-facts-status role="status"></p></section>';
    const records = (evidence.activities || []).filter(r => r.day === day.day);
    const budget = evidence.budget || {};
    const currentTicketTotal = (evidence.activities || []).filter(r => r.price_matches && isCurrent(r.ticket)).reduce((sum, r) => sum + r.planned_cost, 0);
    return `<section class="facts-card"><div class="facts-heading"><div><span class="facts-kicker">DATA & SOURCES</span><h4>当天地点与票价依据</h4></div><button type="button" data-facts-refresh>更新来源状态</button></div>
      <p class="facts-budget">按官方公布票价核对且与预算相符：<b>¥${escape(currentTicketTotal)}</b> · 其余预算估算：<b>¥${escape((budget.total || 0) - currentTicketTotal)}</b> <small>（全程 / 全员）</small></p>
      ${records.length ? records.map(record => {
        const ticket = record.ticket;
        const fresh = isCurrent(ticket);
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
        const result = await api('/api/trips/evidence', {trip:{destination:trip.destination, party_size:trip.party_size, days:trip.days, source:trip.source}});
        if (!card.isConnected) return;
        trip.evidence = result.evidence;
        persist?.();
        card.remove();
        mount(container, trip, day, api, persist);
      } catch (error) { status.textContent = error.message; button.disabled = false; }
    });
  }

  function poi(item) {
    const p = item?.poi;
    if (!p?.id || p.name !== (item.place ?? item.name)) return '';
    const search = 'https://uri.amap.com/search?' + new URLSearchParams({keyword:p.name, city:p.city});
    const prices = p.role === 'hotel' ? '住宿预算 · 未查房价与库存' :
      p.per_person ? `人均参考 ¥${p.per_person}` : '餐费按预算预留';
    const rating = p.rating ? `评分 ${p.rating} / 5` : '暂无评分';
    return `<div class="merchant-detail"><p>${p.cuisine ? escape(p.cuisine)+' · ' : ''}${escape(rating)} · ${escape(prices)}</p>
      <p>${escape(p.address || p.district)} ${link(search,'高德')}</p>
      <details><summary>查看位置与来源</summary>
      <p>距${escape(p.near)}直线约 ${escape(p.distance_m)} 米</p>
      ${p.role === 'food' ? `<p>${p.hours ? '常规营业时间 '+escape(p.hours) : '营业时间待查'} · 菜品与忌口需到店确认</p>` : ''}
      <p>高德 ${escape(p.id)} · ${escape(time(p.checked_at))}</p></details></div>`;
  }

  function fareText(q) {
    if (q.status === 'manual') {
      return `手动录入 · ${q.date} ${q.departure} → ${q.arrival} · ¥${q.high}/人 × ${q.party_size} 人`;
    }
    const service = ({amap:'高德跨城规划',published:'12306 票价公告',jisu:'极速数据',juhe:'聚合数据',flight:'聚合数据航班'})[q.provider] || '未查询';
    const range = q.low && q.low !== q.high ? `¥${q.low}–${q.high}` : `¥${q.high}`;
    if (q.status === 'unknown') {
      const reason = ({time_conflict:'班次与游览时间不符',out_of_range:'超出日期范围',unavailable:'服务暂不可用',no_match:'没有可用直达报价',no_key:'未配置票价服务'})[q.reason] || '票价待查';
      return `${reason} · 仅预留预算`;
    }
    const label = q.status === 'quoted' ? '查询报价' : '参考价';
    const seats = q.status === 'quoted' ? ` · 查询时${q.available === '有' ? '显示有票' : '余票 '+q.available+' 张'}` : ' · 未核实余票';
    const name = q.number ? `${q.number} ${q.start}–${q.end} · ` : '';
    const route = `${q.departure} → ${q.arrival}`;
    return `${service} · ${label} · ${q.date} ${route} · ${name}${q.seat} ${range}/人 × ${q.party_size} 人${seats}`;
  }

  function fare(leg) {
    const q = leg.fare;
    if (!q) return '';
    const expired = q.status==='quoted' && !(Date.parse(q.checked_at)+5*60000>Date.now());
    const note = q.status === 'manual' ? '按录入金额计算，未核实余票' :
      q.status === 'unknown' ? '请在购票时核对' :
      q.kind === 'flight' ? '直飞参考，不保证含税及行李额' :
      q.status === 'reference' ? '按单程参考上限计入，未锁定车次' : '请在购票时核对';
    const source = q.provider === 'published' ? link('https://www.12306.cn/mormhweb/zxdt/202405/t20240502_41893.html','沪杭段票价公告')+' · ' : '';
    const caveat = q.provider === 'published' ? '2024 年公告适用的沪杭段时速 300 公里及以上动车组，实际折扣请另查' :
      q.provider === 'amap' && q.reason === 'time_conflict' ? '跨城路线样本时刻与当前日程不符，仅用作价格参考' :
      q.provider === 'amap' && q.reason === 'no_match' ? '票务查询未匹配到可售班次' : '';
    return `<div class="merchant-detail fare-detail"><p>${escape(fareText(q))}</p>
      <p>${expired ? '报价已过期 · ' : ''}${escape(note)} · ${escape(time(q.checked_at))}</p>
      ${caveat ? '<p>'+escape(caveat)+'</p>' : ''}
      ${q.kind==='rail' ? source+link('https://kyfw.12306.cn/otn/leftTicketPrice/init','12306 核对票价') : ''}</div>`;
  }

  function walkText(day) {
    return (day.transfers || []).map(t => `${t.start} → ${t.end} · ${t.meters} 米 · 步行约 ${t.minutes} 分钟 · 已留 ${t.gap} 分钟${t.gap<t.minutes?'（时间不足）':''}`).join('\n');
  }

  function walks(day) {
    if (!day.transfers?.length) return '';
    return `<details class="walk-detail" ${day.transfers.some(t => t.gap < t.minutes) ? 'open' : ''}><summary>查看 ${day.transfers.length} 段高德步行衔接</summary><p>${escape(walkText(day))}</p></details>`;
  }

  function sourceNotes(trip) {
    return (trip.days || []).flatMap(d => {
      const items = [...(d.meals || []),d.lodging].filter(x => x?.poi);
      const notes = items.map(({poi:p}) => `${p.name} · 高德 ${p.id} · ${p.address} · ${p.rating ? '评分 '+p.rating : '未收录评分'} · ${p.per_person ? '人均参考 ¥'+p.per_person : '仅预留预算'}${p.hours?' · '+p.hours:''}`);
      (d.travel_legs || []).filter(l => l.fare).forEach(l => notes.push(fareText(l.fare)+' · '+l.fare.checked_at));
      if (d.transfers?.length) notes.push(...walkText(d).split('\n'));
      return notes.map(note => `- 第${d.day}天 ${note}`);
    }).join('\n');
  }

  function markdown(trip) {
    const sources = sourceNotes(trip);
    const extra = sources ? '\n\n## 食宿和交通依据\n\n'+sources : '';
    if (!trip.evidence) return '\n\n数据来源尚未逐项核验。'+extra;
    return '\n\n## 数据依据\n\n' + trip.evidence.notice + '\n\n' + trip.evidence.activities.map(r =>
      `- 第${r.day}天 ${r.name}：[${r.source_label || '待核实'}](${r.url || ''})；资料核对 ${r.checked_at || '无'}；${r.ticket ? `成人参考票价 ¥${r.ticket.unit_price}，状态 ${isCurrent(r.ticket) ? '官网公布票价' : '历史参考价，待复查'}，核对 ${r.ticket.checked_at}` : '票价未核验'}`
    ).join('\n') + extra;
  }
  return {request, mount, markdown, poi, fare, walks, walkText, fareText};
})();
