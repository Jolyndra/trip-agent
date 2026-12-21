/* A complete, illustrative trip that works without a DeepSeek key. */
function makeShowcaseTrip() {
  const start = addDemoDays(new Date().toLocaleDateString('sv-SE', {timeZone: 'Asia/Shanghai'}), 7);
  const days = [
    {
      day: 1, title: '抵达成都 · 茶馆与老街', transport_cost: 60,
      transport_plan: '机场至市区乘地铁，市内按当天地点选择公共交通。',
      activities: [
        {time:'14:30',place:'人民公园',description:'喝盖碗茶，放慢旅行节奏；营业情况请核对。',cost:0,category:'景点',duration_minutes:90},
        {time:'17:00',place:'宽窄巷子',description:'体验成都老街氛围；餐饮另列，不重复计费。',cost:0,category:'街区',duration_minutes:90}
      ],
      meals: [
        {meal_type:'午餐',time:'12:30',place:'市区面馆',description:'两人简餐规划估算。',cost:80},
        {meal_type:'晚餐',time:'19:00',place:'宽窄巷子附近川菜馆',description:'两人正餐规划估算。',cost:180}
      ],
      lodging:{name:'春熙路附近经济型酒店',area:'春熙路地铁站周边',description:'区域与房型建议；具体房源及价格待查询。',cost:300},
      travel_legs:[{phase:'去程',mode:'高铁或飞机',from:'上海',to:'成都',description:'预留半天抵达；实际班次、票价和时长待查询。',cost:1200,duration_minutes:240}]
    },
    {
      day: 2, title: '熊猫与城市文化', transport_cost: 70,
      transport_plan: '地铁与公交为主，景点之间预留换乘时间。',
      activities: [
        {time:'09:00',place:'成都大熊猫繁育研究基地',description:'参观熊猫展区；门票及预约规则请核对。',cost:110,category:'景点',duration_minutes:180},
        {time:'14:00',place:'成都博物馆',description:'了解成都历史；开放时间请核对。',cost:0,category:'博物馆',duration_minutes:120},
        {time:'17:00',place:'春熙路',description:'散步与购物，餐饮费用另列。',cost:0,category:'街区',duration_minutes:90}
      ],
      meals: [
        {meal_type:'早餐',time:'07:30',place:'酒店附近早餐店',description:'两人早餐规划估算。',cost:40},
        {meal_type:'午餐',time:'12:30',place:'熊猫基地附近餐馆',description:'两人午餐规划估算。',cost:120},
        {meal_type:'晚餐',time:'19:00',place:'春熙路附近火锅店',description:'两人晚餐规划估算。',cost:200}
      ],
      lodging:{name:'春熙路附近经济型酒店',area:'春熙路地铁站周边',description:'续住建议；具体房源及价格待查询。',cost:300},
      travel_legs:[]
    },
    {
      day: 3, title: '老街收尾 · 返程', transport_cost: 60,
      transport_plan: '市区至车站或机场预留足够时间，按实际班次调整。',
      activities: [
        {time:'09:30',place:'武侯祠',description:'参观三国文化景点；门票价格请核对。',cost:120,category:'景点',duration_minutes:120},
        {time:'12:00',place:'锦里',description:'轻松漫步后准备返程。',cost:0,category:'街区',duration_minutes:60}
      ],
      meals: [
        {meal_type:'早餐',time:'08:00',place:'酒店附近早餐店',description:'两人早餐规划估算。',cost:40},
        {meal_type:'午餐',time:'13:00',place:'锦里附近餐馆',description:'两人午餐规划估算。',cost:120}
      ],
      lodging:null,
      travel_legs:[{phase:'返程',mode:'高铁或飞机',from:'成都',to:'上海',description:'请按实际班次预留去车站或机场的时间；票价待查询。',cost:1200,duration_minutes:240}]
    }
  ];
  const trip = total({
    id: crypto.randomUUID(), origin:'上海', destination:'成都', start_date:start,
    end_date:addDemoDays(start, 2), duration:3, party_size:2, budget:5000,
    preferences:'美食、博物馆、慢节奏', custom_requirements:'示例：两人出行，优先公共交通',
    source:'demo', complete_plan:true, previous:null, days,
    data_note:'内置演示行程，地点与金额用于展示功能；天气由 Open-Meteo 查询，票价、房源和班次请自行核实。'
  });
  const locations = [
    [[30.6614,104.0574],[30.6656,104.0538]],
    [[30.7387,104.1444],[30.6660,104.0618],[30.6578,104.0800]],
    [[30.6458,104.0485],[30.6483,104.0482]]
  ];
  trip.route_cache = {};
  days.forEach((day, index) => {
    const points = day.activities.map((activity, i) => ({
      name:activity.place, lat:locations[index][i][0], lon:locations[index][i][1]
    }));
    trip.route_cache[day.day] = {
      signature:JSON.stringify(day.activities.map(activity => activity.place)),
      data:{points, path:points.map(point => [point.lat, point.lon]),
        kind:'sequence', distance_km:null, duration_min:null, source:'示例地点坐标'}
    };
  });
  return trip;
}

function addDemoDays(iso, count) {
  const date = new Date(`${iso}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + count);
  return date.toISOString().slice(0, 10);
}

function openShowcaseTrip() {
  selected = 0;
  save(makeShowcaseTrip());
  $('itinerary').scrollIntoView({behavior:'smooth'});
  toast('完整示例已打开：可查看食宿、交通、天气与路线');
}

const plannerShowcase = $('showcase-trip-btn');
if (plannerShowcase) plannerShowcase.onclick = openShowcaseTrip;
const emptyShowcase = $('sample-trip-btn');
if (emptyShowcase) emptyShowcase.onclick = openShowcaseTrip;
