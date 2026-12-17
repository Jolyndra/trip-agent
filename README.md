# Trip Agent · AI Travel Copilot

面向课程项目的旅行规划网页。用户输入出发城市、目的地、日期范围、人数、偏好标签、自定义要求与全程总预算后，DeepSeek 生成包含景点、每日餐饮、过夜住宿、往返及市内交通的结构化行程；用户可通过自然语言提出修改，先审阅前后差异，再选择应用或放弃。网页还提供逐日天气、费用构成、路线地图、本地保存、撤销、手动编辑和 Markdown/JSON 导出。

## 项目结构

课程材料按 `01-AI旅行助手/` 编号目录组织：需求调研、需求建模、分析模型、架构设计、数据设计、源码、部署说明与演示脚本。可运行程序在 `01-AI旅行助手/06.源代码/trip-agent/`。

换账号或换成员接手时，先阅读[项目交接说明](01-AI旅行助手/07.部署文件/项目交接说明.md)。

## 本地运行

需要 Python 3.10+。DeepSeek 密钥保存在项目外的文件中：

```bash
cd '01-AI旅行助手/06.源代码/trip-agent'
export TRIP_AGENT_KEY_FILE=/path/to/deepseek.key
python3 server.py
```

打开 `http://127.0.0.1:8765/`。默认仅监听本机；远程服务器上可用 SSH 端口转发预览。无需安装 Python 第三方包。未配置密钥时可浏览界面并打开内置成都示例，真实 AI 生成功能会提示服务未就绪。

## 数据与服务

- `POST /api/trips/generate`：DeepSeek 生成行程；服务端检查日期、时间冲突与预算估算。
- `POST /api/trips/revise`：根据自然语言、受保护日期和费用约束提出修改；用户确认后才在浏览器保存。
- `POST /api/map/day`：估算地点坐标并尝试获取 OSRM 步行参考路线。底图由 OpenStreetMap 提供。
- `POST /api/weather/forecast`：通过 Open-Meteo 查询目的地天气；预报最多覆盖未来 16 天，超出日期显示暂无预报。
- 行程保存在浏览器 `localStorage`，没有账号或跨设备同步。地点、开放时间、票价与路线均需在出行前核对。

全程总费用包含全员景点活动、餐饮、住宿、市内及往返交通的规划估算。具体酒店房源、景点票价、车次、航班与售价尚未实时查询；不能据此预订。目前未接入高德地图、景点票务、酒店和铁路价格 API；OSRM 只提供步行道路参考距离与时间，不提供实时导航。

## 首页动画素材

原参考项目的 `src/assets/ae.gif` 来自 [illumineer-frontend](https://gitee.com/yin-lijian/illumineer-frontend)。由于上游仓库未提供明确的素材授权，本公开仓库**不包含该 GIF**；缺少文件时网页会显示 CSS 动态球体。课程演示服务器可自行放入已获授权的 `web/ae.gif`。

Leaflet 1.9.4 的代码与 BSD 2-Clause 许可证保存在 `web/vendor/leaflet/`。

## 验证

```bash
cd '01-AI旅行助手/06.源代码/trip-agent'
python3 -m unittest discover -s tests -v
```
