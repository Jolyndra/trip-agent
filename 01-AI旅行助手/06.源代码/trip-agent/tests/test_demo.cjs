// Optional Node check: parses a real regression input and renders all result helpers.
const fs = require('node:fs');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const path = require('node:path');
const root = path.resolve(__dirname, '..');
const {createTripStore} = require('../web/trip-store.js');

async function checkTabs() {
  let saved = JSON.stringify([{id:'a', time:'09:00'}, {id:'b', time:'08:00'}]);
  const storage = {getItem:() => saved, setItem:(key, value) => {saved = value;}};
  let queue = Promise.resolve();
  const locks = {request(key, write) {
    const result = queue.then(write);
    queue = result.catch(() => {});
    return result;
  }};
  const first = createTripStore(storage, locks);
  const second = createTripStore(storage, locks);
  const [a] = first.read();
  const [stale, b] = second.read();
  a.time = '10:00';
  await first.write(a);
  await second.write({id:'c', time:'11:00'}, null);
  assert.deepEqual(JSON.parse(saved).map(t => t.time), ['11:00', '10:00', '08:00']);
  stale.time = '12:00';
  await assert.rejects(second.write(stale), /其他标签页/);
  stale.weather = '晴';
  await assert.rejects(second.write(stale, stale, false), /其他标签页/);
  assert.equal(JSON.parse(saved)[1].time, '10:00');
  b.time = '09:30';
  await second.write(b, b, false);
  assert.deepEqual(JSON.parse(saved).map(t => t.time), ['11:00', '10:00', '09:30']);
  const [left] = first.read();
  const [right] = second.read();
  left.time = '13:00';
  right.time = '14:00';
  const results = await Promise.allSettled([first.write(left), second.write(right)]);
  assert.deepEqual(results.map(r => r.status), ['fulfilled', 'rejected']);
  assert.equal(JSON.parse(saved)[0].time, '13:00');
  await first.write({id:'c', time:'11:00'}, left);
  assert.equal(JSON.parse(saved)[0].time, '11:00');
  await assert.rejects(first.write(left, left, false), /其他标签页/);
  assert.equal(JSON.parse(saved)[0].time, '11:00');
  const legacy = createTripStore(storage);
  const [old] = legacy.read();
  await first.write({id:'d', time:'12:00'}, null);
  old.time = '15:00';
  await legacy.write(old);
  assert.deepEqual(JSON.parse(saved).map(t => t.id), ['c','d','a','b']);
  const snapshot = saved;
  storage.setItem = () => { throw new Error('quota'); };
  await assert.rejects(first.write({id:'e'}, null), /quota/);
  assert.equal(saved, snapshot);
  console.log('PASS 多标签页保存、并发冲突、后台刷新与撤销');
}
checkTabs().catch(error => {console.error(error); process.exitCode = 1;});

async function checkManualEdit() {
  const free = '自由安排（不指定景点）';
  const trip = {budget:5000, sparse_policy:'relaxed', days:[
    {day:1, activities:[{place:'莫言旧居', time:'10:00', cost:0}]},
    {day:2, activities:[{place:free, time:'10:00', cost:0, kind:'free_time', category:'自由活动'}]},
  ]};
  const input = ['莫言旧居','自选地点','11:00','0'];
  const ui = vm.createContext({
    prompt:() => input.shift(), selected:1, current:trip, copy:structuredClone,
    total:t => ({...t, estimated_total:0}), apiPost:async () => ({ok:true}),
    save:async () => true, toast:message => {ui.message = message;},
  });
  const script = fs.readFileSync(path.join(root,'web/local-store.js'),'utf8');
  vm.runInContext(script.slice(script.indexOf('async function editActivity'), script.indexOf('async function undoTrip')), ui);
  await ui.editActivity(0);
  assert.match(ui.message, /第1天已有/);
  assert.equal(trip.days[1].activities[0].place, free);
  await ui.editActivity(0);
  assert.equal(trip.days[1].activities[0].kind, undefined);
  assert.equal(trip.days[1].activities[0].category, '景点');
  assert.equal(trip.previous.days[1].activities[0].kind, 'free_time');
  console.log('PASS 手动编辑跨天去重、自由活动分类与撤销快照');
}
checkManualEdit().catch(error => {console.error(error); process.exitCode = 1;});
const context = vm.createContext({console, Date, URLSearchParams, document:{addEventListener(){}}});
context.window = context;
vm.runInContext(fs.readFileSync(path.join(root, 'web/wish.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'web/facts-ui.js'), 'utf8'), context);
vm.runInContext(fs.readFileSync(path.join(root, 'web/demo.js'), 'utf8').replace(/\ninit\(\);\s*$/, ''), context);
const parsed = vm.runInContext("parseWish('从高密出发，在高密玩10天，1个人，预算10000')", context);
assert.equal(parsed.origin, '高密');
assert.equal(parsed.destination, '高密');
assert.equal(parsed.days, 10);
assert.equal(parsed.partySize, 1);
context.trip = JSON.parse(fs.readFileSync(path.join(root, 'web/demo-sample.json'), 'utf8'));
const output = vm.runInContext('budgetDonutHtml(trip) + checksHtml(trip) + weatherHtml(trip) + tripMarkdown(trip)', context);
assert(output.includes('预计花费'));
assert(output.includes('数据来源'));
const ticket = {unit_price:55, status:'official_current', checked_at:'2026-12-23', expires_at:'2020-01-01T00:00:00Z'};
const row = {day:2, name:'熊猫基地', url:'https://www.panda.org.cn/cn/service/', source_label:'官方票务依据', ticket};
const plan = {evidence:{notice:'价格参考', activities:[row]}};
assert.match(context.TripFacts.markdown(plan), /历史参考价/);
ticket.expires_at = new Date(Date.now() + 3600000).toISOString();
assert.match(context.TripFacts.markdown(plan), /官网公布票价/);
assert.match(context.TripFacts.markdown(plan), /panda\.org\.cn/);
const free = vm.runInContext("activityRows({activities:[{place:'自由安排（不指定景点）',kind:'free_time'}]}, '高密')", context);
assert(!free.includes('openstreetmap.org'));
const facts = context.TripFacts;
const food = {role:'food',id:'B123',name:'杭帮菜馆',address:'湖滨路<script>',cuisine:'杭帮菜',per_person:55,city:'杭州'};
assert.equal(facts.poi({place:'换过的店名',poi:food}), '');
const merchant = facts.poi({place:food.name,poi:food});
assert.match(merchant,/人均参考 ¥55/);
assert.match(merchant,/湖滨路&lt;script&gt;/);
assert.match(facts.poi({name:food.name,poi:{...food,role:'hotel'}}),/未查房价与库存/);
const q = {provider:'amap',kind:'rail',status:'reference',low:78,high:87,party_size:2,
  date:'2026-12-31',departure:'杭州东',arrival:'上海虹桥',seat:'二等座',checked_at:'2026-12-20'};
assert.match(facts.fare({fare:q}),/¥78–87\/人 × 2 人 · 未核实余票/);
assert.match(facts.fare({fare:q}),/kyfw\.12306\.cn/);
assert.match(facts.fare({fare:{...q,status:'manual',provider:'user'}}),/手动录入/);
assert.match(facts.fare({fare:{...q,provider:'juhe',status:'quoted',available:'有'}}),/报价已过期/);
assert.match(facts.fare({fare:{kind:'flight',status:'unknown',reason:'no_key'}}),/未配置票价服务/);
const meals = [{place:food.name,poi:food}];
const transfers = [{start:'湖滨',end:food.name,gap:3,meters:500,minutes:8}];
assert.match(facts.walks({transfers}),/时间不足/);
const detail = facts.markdown({days:[{day:1,meals,transfers,travel_legs:[{fare:q}]}]});
assert.match(detail,/杭帮菜馆 · 高德 B123/);
assert.match(detail,/高德跨城规划 · 参考价/);
assert.match(detail,/步行约 8 分钟/);
const backupPlan = {evidence:{notice:'备选地点不代表当日开放', activities:[], weather_backups:[
  {day:1,status:'sourced',places:[{name:'四川博物院',url:'https://www.scmuseum.cn/'}]},
  {day:2,status:'unverified',places:[]}
]}};
assert.match(facts.markdown(backupPlan), /天气备选依据/);
assert.match(facts.markdown(backupPlan), /\[四川博物院\]\(https:\/\/www.scmuseum.cn\/\)/);
assert.match(facts.markdown(backupPlan), /原备选未核验/);
const mixed = vm.runInContext("activityRows({activities:[{place:'人民公园',description:'虚构水族馆免费'}, {place:'自由安排（不指定景点）',kind:'free_time',description:'虚构海底世界'}]}, '成都')", context);
assert.match(mixed, /设施、体验及价格待核实/);
assert.doesNotMatch(mixed, /虚构海底世界/);
assert.match(mixed, /自行安排/);
assert.match(output, /设施、体验及价格待核实/);
const stale = {checks:{items:[{id:'weather_backup_source_1',status:'passed'}]},
  evidence:{activities:[],weather_backups:[{day:1,status:'unverified',reason:'当日通常闭馆',places:[]}]}};
facts.refreshChecks(stale);
assert.equal(stale.checks.items[0].status, 'unverified');
assert.match(facts.backupDescription(stale,{day:1,weather_backup:'成都博物馆'}), /通常闭馆/);
assert.match(facts.markdown(stale), /通常闭馆/);
async function checkSourceRefresh() {
  const day = {day:1, activities:[], weather_backup:'成都博物馆'};
  const trip = {destination:'成都', start_date:'2026-12-28', party_size:2, days:[day],
    checks:{items:[{id:'weather_backup_source_1',status:'passed'}]},
    evidence:{activities:[],weather_backups:[{day:1,status:'sourced',places:[]}]}};
  let click, html, request;
  const button = {addEventListener(type, handler) { click = handler; }};
  const card = {isConnected:true, remove(){}, querySelector(selector) {
    return selector === '[data-facts-refresh]' ? button : {};
  }};
  const container = {insertAdjacentHTML(_, text){ html = text; }, querySelector(){ return card; },
    querySelectorAll(){ return []; }};
  facts.mount(container, trip, day, async (path, body) => {
    request = {path, body};
    return {evidence:stale.evidence};
  });
  await click({currentTarget:button});
  assert.equal(request.path, '/api/trips/evidence');
  assert.equal(request.body.trip.start_date, '2026-12-28');
  assert.equal(trip.checks.items[0].status, 'unverified');
  assert.match(html, /当日通常闭馆/);
  assert.equal(day.weather_backup, '成都博物馆');
}
checkSourceRefresh().then(() => console.log('PASS 来源刷新提交日期并更新闭馆提示'));
console.log('PASS 高密行程、预算与天气、商户与票价、分段步行、Markdown 导出');
