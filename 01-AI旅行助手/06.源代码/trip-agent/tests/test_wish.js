// Optional, dependency-free unit tests for the one-sentence form.
const test = require('node:test');
const assert = require('node:assert/strict');
const {parseWish, shiftDate} = require('../web/wish.js');
const parse = text => parseWish(text, '2026-12-23');

test('relative departure dates and family counts feed the total budget', () => {
  const wish = parseWish('明天从上海去成都玩三天，两大一小，每人预算1500', '2026-12-24');
  assert.deepEqual([wish.start_date, wish.end_date, wish.partySize, wish.budget],
    ['2026-12-25', '2026-12-27', 3, 4500]);
  assert.deepEqual(wish.assumptions, []);
  assert.equal(parse('后天去成都，2大2小').partySize, 4);
  assert.equal(parse('后天去成都，2大2小').start_date, '2026-12-25');
  assert.equal(parse('今天去成都，1个大人和2个孩子').partySize, 3);
  assert.equal(parse('今天去成都').start_date, '2026-12-23');
  assert.equal(parse('下周五去成都').start_date, '2027-01-01');
  assert.equal(parse('周末去成都').start_date, '2026-12-26');
  assert.equal(parseWish('明天去成都', '2026-12-31').start_date, '2027-01-01');
  assert.ok(parse('去成都，12大1小').error);
  assert.ok(parse('去成都，2人，两大一小').error);
});

test('compound budgets include every denomination and respect the total limit', () => {
  for (const [phrase, value] of [
    ['预算三千五百元', 3500], ['预算三千五', 3500], ['预算1万2', 12000],
    ['预算一万二千三百四十五', 12345], ['预算一万零五十', 10050],
    ['预算2千5百', 2500], ['每人预算两千五百元', 5000], ['三千五百元预算', 3500],
    ['预算5 千', 5000], ['预算十万', 100000], ['预算1万2000', 12000],
  ]) assert.equal(parse('去成都，2人，' + phrase).budget, value, phrase);
  assert.ok(parse('去成都，预算10万2').error);
  assert.ok(parse('去成都，预算三千五百六千').error);
});

test('excluded cities cannot override the destination, including local trips', () => {
  const local = parse('从高密出发，在高密玩十天，不去青岛');
  assert.deepEqual([local.origin, local.destination, local.days], ['高密', '高密', 10]);
  assert.equal(parse('从高密出发，不去青岛，去成都玩3天').destination, '成都');
  assert.equal(parse('从上海去宁波玩3天，不去杭州').destination, '宁波');
  assert.equal(parse('我在上海，想去成都玩3天').destination, '成都');
  assert.ok(parse('我在高密，不去青岛').error);
  assert.ok(parse('从高密出发，不去青岛').error);
});

test('per-person amounts are converted to a total exactly once', () => {
  for (const phrase of ['每人预算2000', '每人2000元', '人均预算2000', '预算2000元/人']) {
    assert.equal(parse('从上海去成都玩3天，2个人，' + phrase).budget, 4000, phrase);
  }
  assert.equal(parse('去成都，3人，每人预算1.2千').budget, 3600);
  assert.equal(parse('去成都，2人，总预算2000').budget, 2000);
  assert.ok(parse('去成都，2人，每人预算6万').error);
});

test('spending target can precede the budget label', () => {
  assert.equal(parse('上海去杭州三天，2人，10万预算').budget,100000);
  assert.equal(parse('到东京玩三天，8千的总预算').budget,8000);
});

test('dates in a sentence are not mistaken for duration or budget', () => {
  const input = '上海→成都，2026-12-29到2026-12-31，2人，人均2,500，喜欢美食和摄影';
  const wish = parse(input);
  assert.deepEqual([wish.origin, wish.destination, wish.start_date, wish.end_date, wish.days],
    ['上海','成都','2026-12-29','2026-12-31',3]);
  assert.equal(wish.budget,5000);
  assert.equal(wish.custom_requirements,input);
  assert.deepEqual(wish.assumptions,[]);
  assert.equal(wish.preferences,'美食、摄影');
});

test('Chinese date ranges, overnight stays and a year boundary', () => {
  for (const phrase of ['12月29日到31日', '12月29号至12月31号','2026-12-29到31', '12月29日住两晚']) {
    const wish = parse('从上海去成都，' + phrase);
    assert.equal(wish.end_date, '2026-12-31', phrase);
  }
  const january = parse('从上海去杭州，12月31号到1月2号，预算五千');
  assert.equal(january.days,3);
  assert.equal(january.end_date,'2027-01-02');
  assert.equal(january.budget,5000);
  assert.equal(shiftDate('2028-02-29',1),'2028-03-01');
  assert.equal(shiftDate('2027-02-29',1),null);
});

test('out of range or contradictory input is rejected before any online submission', () => {
  for (const phrase of [
    '0天','11天','零天','-1天','13人','0人','负2人','预算99','预算-1000','预算0',
    '预算20万','2026-13-42','2026年12月22日','2月29日','2027-12-24',
    '12月29日至12月31日玩2天','2026-12-30至2026-12-29',
  ]) {
    assert.ok(parse('从上海去成都，' + phrase).error,phrase);
  }
  assert.ok(parse('不知道去哪儿').error);
});

test('same-city trips and city pairs with no explicit 从', () => {
  const local = parse('我在成都，本地游一天');
  assert.deepEqual([local.origin,local.destination,local.days],['成都','成都',1]);
  const pair = parse('上海到杭州，1个人，2天，预算2.5k');
  assert.deepEqual([pair.origin,pair.destination,pair.partySize,pair.days,pair.budget],['上海','杭州',1,2,2500]);
  const unknown = parse('从宁波去洛阳玩４天，３个人，预算1.2万');
  assert.deepEqual([unknown.origin,unknown.destination,unknown.days,unknown.partySize,unknown.budget],
    ['宁波','洛阳',4,3,12000]);
});

test('defaults are explicit and an instruction about day two is not a two-day trip', () => {
  const wish = parse('去成都，第二天上午去看熊猫');
  assert.equal(wish.assumptions.length,5);
  assert.equal(wish.start_date,'2026-12-30');
  assert.equal(wish.days,3);
  assert.equal(wish.partySize,2);
});
