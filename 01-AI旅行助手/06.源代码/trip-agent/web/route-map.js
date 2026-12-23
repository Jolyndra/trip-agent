/* Map is loaded only when the visitor asks to see a day's route. */
const renderTripWithoutMap = renderTrip;
let activeRouteMap = null;

renderTrip = function () {
  if (activeRouteMap) {
    activeRouteMap.remove();
    activeRouteMap = null;
  }
  renderTripWithoutMap();
  if (!current) return;
  const day = current.days[selected] || current.days[0];
  const timeline = document.querySelector('.timeline');
  if (!timeline || !day) return;
  const card = document.createElement('section');
  card.className = 'route-card';
  const locationNote = '仅绘制已有人工参考坐标的地点，尚未经地图服务核验';
  card.innerHTML = `<div class="route-heading"><div><span class="section-kicker">DAY ${day.day} / ROUTE MAP</span><h4>当天路线地图</h4><p>按行程时间顺序查看地点与步行参考路线。</p></div><button class="route-open" type="button">查看地图 ↗</button></div><div class="route-body" hidden><div class="route-canvas" aria-label="第 ${day.day} 天路线地图"></div><div class="route-summary" role="status"></div></div><p class="route-disclaimer">${locationNote}；地图和步行路线仅供规划参考，出发前请用导航核对。</p>`;
  timeline.after(card);
  const open = card.querySelector('.route-open');
  if (day.activities.every(activity => activity.kind === 'free_time')) {
    open.disabled = true;
    open.textContent = '自由活动，无固定路线';
    return;
  }
  open.onclick = () => openDayRoute(card, current, day);
};

async function openDayRoute(card, trip, day) {
  const button = card.querySelector('.route-open');
  const body = card.querySelector('.route-body');
  const summary = card.querySelector('.route-summary');
  if (activeRouteMap) {
    body.hidden = !body.hidden;
    button.textContent = body.hidden ? '显示地图 ↗' : '收起地图 ↑';
    if (!body.hidden) requestAnimationFrame(() => activeRouteMap.invalidateSize());
    return;
  }
  body.hidden = false;
  summary.textContent = '正在定位地点并绘制路线…';
  button.disabled = true;
  button.textContent = '路线绘制中…';
  try {
    const activities = day.activities.filter(activity => activity.kind !== 'free_time');
    const signature = JSON.stringify(activities.map(activity => activity.place));
    const cached = trip.route_cache?.[day.day];
    let route = cached?.signature === signature && cached.data?.expires_at > Date.now()/1000 ? cached.data : null;
    if (!route) {
      route = await apiPost('/api/map/day', {
        destination: trip.destination,
        demo: trip.source === 'demo',
        activities: activities.map(activity => ({place: activity.place}))
      });
    }
    if (!card.isConnected || current?.id !== trip.id || (current.days[selected] || current.days[0])?.day !== day.day) return;
    if (!window.L) throw new Error('地图组件加载失败，请刷新页面');
    if (!trip.route_cache) trip.route_cache = {};
    trip.route_cache[day.day] = {signature, data:route};
    try { localStorage.setItem(KEY, JSON.stringify(trips)); } catch { /* the map still works for this visit */ }
    activeRouteMap = L.map(card.querySelector('.route-canvas'), {scrollWheelZoom:false, zoomControl:true});
    L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
      maxZoom: 18,
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> contributors'
    }).addTo(activeRouteMap);
    route.points.forEach((point, index) => {
      const icon = L.divIcon({className:'route-pin-wrap', html:`<span class="route-pin">${index + 1}</span>`, iconSize:[30,30], iconAnchor:[15,15]});
      L.marker([point.lat, point.lon], {icon}).addTo(activeRouteMap)
        .bindPopup(`<strong>${index + 1}. ${esc(point.name)}</strong><br>${esc(activities[index]?.time || '')}`);
    });
    if (route.path.length >= 2) {
      L.polyline(route.path, {color:route.kind === 'walking' ? '#3377d3' : '#8a98b6', weight:5, opacity:.9, dashArray:route.kind === 'walking' ? null : '8,8'}).addTo(activeRouteMap);
    }
    activeRouteMap.fitBounds(L.latLngBounds(route.points.map(point => [point.lat, point.lon])), {padding:[28,28], maxZoom:14});
    if (route.points.length === 1) activeRouteMap.setZoom(14);
    summary.textContent = route.kind === 'walking'
      ? `已标记 ${route.points.length} 个地点 · 步行道路参考约 ${route.distance_km} 公里${route.duration_min != null ? `、${route.duration_min} 分钟` : ''} · 路线来源：OSRM · 跨区出行请另查公交或驾车导航`
      : `已标记 ${route.points.length} 个地点 · 灰色虚线仅表示游览顺序，暂无可用道路路线`;
    summary.textContent += ' · ' + (route.source || '参考坐标');
    button.disabled = false;
    button.textContent = '收起地图 ↑';
  } catch (error) {
    summary.textContent = error.message || '地图加载失败，请重试';
    button.disabled = false;
    button.textContent = '重试地图 ↗';
  }
}

renderTrip();
