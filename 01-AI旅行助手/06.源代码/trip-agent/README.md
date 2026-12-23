# Trip Agent 源码

本目录的 `web/` 是浏览器界面，`server.py` 同源提供页面和 DeepSeek 接口。旅行数据仍由浏览器 localStorage 保存；API 密钥仅从服务器外部的文件读取，不发送给浏览器。

功能：出发城市、日期范围与人数输入、偏好多选标签、自定义要求、DeepSeek 生成景点/餐饮/住宿/交通完整行程、全程预算校验、按指定日期对话调整、Open-Meteo 每日天气、本地保存、每日路线地图、手动编辑、撤销、导出 Markdown/JSON。成都示例无需密钥即可查看与手动编辑；自然语言修改需要 DeepSeek Key，并通过服务端地点与预算检查。旧行程可继续查看，但没有证据时不会标为已核验。

本分支强化了服务端核对与修订预览：

- 时间校验覆盖活动–活动、活动–用餐、用餐–用餐重叠（每餐预留 60 分钟）和活动/用餐跨午夜；往返交通校验 `from`/`to` 必须指向出发地/目的地（允许“上海虹桥站”“成都东站”这类站名），去程只在首日、返程只在末日；全部费用估算为 0 会被拒绝。活动顺序、餐食数量和住宿/往返完整性继续校验。
- `generate` 与 `revise` 返回 `checks.items`（`status` 为 `passed` / `warning` / `unverified`）；`price_verification` 为 `unverified`，说明余票、房源、班次和临时开放情况未核验；独立 `evidence` 展示部分景点公布票价、地点来源、核对时间与有效期。预算目标未达（70%–100%）或系统微调用餐时间（`meal_repair`）显示 `warning`。修订响应还包含实际变更日 `changed_days`、逐日变更字段 `changes`。
- 预算按消费目标区间处理：目标 70%–100%，建议 85%，提示词给分类目标（交通 25%/住宿 35%/餐饮 20%/体验 20%）；前两次低于下限会把当前/目标分项喂回模型升级，第 3 次仍低只标 warning。生成/修订最多 3 次尝试，仍受 90 秒总时限约束。
- 反水行程：`check_place_quality` 拒绝“城市中心公园/市中心街区/特色街区/当地博物馆”等泛化占位及跨天重复地点；与 `facts.py` 的来源/规范名称/别名去重校验互补。`repair_meal_conflicts` 对模型偶发的活动–用餐冲突按餐别常用时段找最近 60 分钟空档并写入 warning，找不到空档才拒绝。
- 无 Key 示例由 `/api/trips/example` 使用有来源的地点库构造；候选不足时 409 让用户改日期或明确同意自由活动，不用旧占位模板补齐。一句话 Demo 预算解析支持数字在“预算”前（如“10万预算”）。
- **全球真实地点（`world.py`）**：没有人工清单/高德候选时，用 Photon 定位城市 → Overpass 获取 20km 内真实 OSM 地点 → DBpedia 补摘要；约 80 个常见中文海外地名有别名映射；每类设置配额/评分/近邻去重；`evidence` 每条含 `summary/category/address/fee_note/links/primary_url` 与 `overview`；`web/facts-ui.js` 将活动名变可点击来源，并显示简介和官网/维基/地图/小红书搜索 chips。小红书只提供搜索外链，不抓取；OSM/DBpedia 不提供实时票价。
- 修订指令可识别“第一天保持原样/别动/其他天不变”等保护表达，以及“预算不变/花费不能增加/总费用不变”等费用不增加表达；已勾选的 `protected_days` 始终是硬约束。修改预览只列实际变化字段，应用后才能保存，可撤销。
- DeepSeek 调用默认 `thinking` 关闭（`TRIP_AGENT_THINKING=disabled`，可设 `enabled`）；`max_tokens=32000`；单次超时 45 秒、总时限 90 秒（`TRIP_AGENT_MODEL_TIMEOUT`、`TRIP_AGENT_MODEL_BUDGET` 可调）。JSON 解析失败、空输出、响应截断、429/5xx、网络超时及业务校验错误会在总时限内重试，最多 3 次尝试；401/402/403 不重试。请求体上限 200 KB。
- 服务端按 `X-Trip-Client`（缺省回退到 IP）对生成、修订、地图、天气分别限流；前端请求超时 120 秒。手动编辑活动会清空该行程的 `checks`，因为手动改动不经过服务端校验；编辑后请重新核对时间与预算。

从仓库根目录启动无需密钥的完整示例：

```bash
./01-AI旅行助手/06.源代码/trip-agent/start-local.sh
```

点击页面上的「无需密钥，打开完整示例行程」即可查看完整食宿交通和预算。若需调用 DeepSeek，先在仓库外保存密钥文件，然后使用 `TRIP_AGENT_KEY_FILE=/absolute/path/to/deepseek.key` 前缀启动同一脚本。`GET /api/health` 的 `ready` 字段用于确认密钥文件已配置。

默认只监听 `127.0.0.1:8765`，通过 SSH 转发访问。地图使用人工参考坐标、OSRM 步行道路与 OpenStreetMap 底图，不再调用模型猜坐标。暂无可靠坐标时不绘点，步行距离不能替代公交/驾车导航。天气由 Open-Meteo 提供，未来最多 16 天。熊猫基地、武侯祠可核对官网公布成人票价，失败回退为明确标注的历史参考；其余金额为全员预算估算。没有房源、班次、余票或成交价。

## 一句话旅行 Demo

打开 `http://127.0.0.1:8765/demo.html`，输入“我想从上海去成都玩3天，2个人，预算5000，不想早起，喜欢美食和 Citywalk”即可体验。`demo.js` 在浏览器本地把句子解析为出发地、目的地、天数、人数、预算与偏好，再调用现有 `/api/trips/generate`；配置密钥时为真实 DeepSeek 输出，无密钥时调用 `/api/trips/example` 构造有来源的示例；发生模型或数据错误时不会生成任意景点兜底。结果含逐日行程、预算环图、核对项、天气、地图搜索链接、复制/导出/分享，并可保存到完整工作台继续改。相关文件：`web/demo.html`、`web/demo.css`、`web/demo.js`、`web/demo-sample.json`。

## 测试

```bash
python3 -m unittest discover -s tests -v
```

47 个 Python 用例覆盖原有规则、17 项来源/地点/票价/长行程规则、预算目标区间、泛化占位/跨天重复地点、用餐时间自动微调，以及全球地点提供者（中文别名、歧义城市、DBpedia 过滤、外链/evidence 集成）等；可选 `node tests/test_demo.cjs` 检查同城一句话解析、结果组件及导出。并非真实模型质量评测。

## 地点来源与覆盖

静态清单在 `catalog/places.json`，当前人工覆盖成都 7 处、高密 4 处。`facts.py` 在模型规划前读取候选、检查覆盖，规划后按规范名称和别名跨日去重；未知地点被拒绝。`409 planning_coverage` 要求用户改日期或明确同意 `sparse_policy: relaxed`，之后才可留自由活动日，不自动安排周边城市。模型返回空活动日时仅在已同意留白的模式中转换为明确的自由活动。

扩大候选覆盖可设置仓库外的 `TRIP_AGENT_AMAP_KEY_FILE=/absolute/path/to/amap-web.key`，需高德 **Web 服务 Key**。当前适配 v5 地点检索，未取得 Key，因此账号权限、配额和真实服务联通未验证；没有高德公交/驾车导航。`business.cost` 不作为门票价格。

新增 `/api/trips/evidence` 核对当前行程的来源，刷新不自动改动保存价格；修改预览仍需确认后应用。官网票价内存缓存最长 6 小时，地图缓存最长 1 小时，密钥不传给浏览器。实现与实测记录见 `../../12.真实数据与长行程修复/实现与验证.md` 与 `../../13.全球真实地点与可点击来源/实现与验证.md`。

全球城市（无人工清单且未配置高德 Key 时）使用 `world.py`：Photon 地理编码 + OpenStreetMap Overpass + DBpedia Lookup，全部为公开匿名接口；不抓取小红书（仅外链搜索）/Google Places（需 Key 且本机不可达）。首次陌生城市约 10–20 秒并内存缓存 6 小时；OSM 的 `fee/opening_hours` 是社区标签，票价/临时开放/库存仍需现场或官方核验。
