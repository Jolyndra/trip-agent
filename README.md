# Trip Agent · AI Travel Copilot

面向课程项目的旅行规划网页。用户输入出发城市、目的地、日期范围、人数、偏好标签、自定义要求与全程总预算后，DeepSeek 生成包含景点、每日餐饮、过夜住宿、往返及市内交通的结构化行程；用户可通过自然语言提出修改，先审阅前后差异，再选择应用或放弃。网页还提供逐日天气、费用构成、路线地图、本地保存、撤销、手动编辑和 Markdown/JSON 导出。

## 项目结构

课程材料按 `01-AI旅行助手/` 编号目录组织：需求调研、需求建模、分析模型、架构设计、数据设计、源码、部署说明与演示脚本。可运行程序在 `01-AI旅行助手/06.源代码/trip-agent/`。

换账号或换成员接手时，先阅读[项目交接说明](01-AI旅行助手/07.部署文件/项目交接说明.md)。

## 课程提交材料

“代码实现版本”的材料已整理：含需求分析、实现方案、真实场景验证与效果评估的[项目报告](01-AI旅行助手/09.项目报告/项目报告.md)、[可编辑 Word 报告](01-AI旅行助手/09.项目报告/TripAgent项目报告.docx)，以及约 **4 分 6 秒**的[演示视频](01-AI旅行助手/08.演示视频和照片/TripAgent演示Demo.mp4)。视频由真实网页操作截图分镜剪辑，配中文合成旁白和字幕，省略接口等待时间。提交位置与验证依据见[提交清单](01-AI旅行助手/09.项目报告/提交清单.md)。

## 队员快速预览：无需密钥

准备 Python 3.10 或更新版本、Git 和浏览器。在终端执行：

```bash
git clone https://github.com/Jolyndra/trip-agent.git
cd trip-agent
./01-AI旅行助手/06.源代码/trip-agent/start-local.sh
```

浏览器打开 [http://127.0.0.1:8765/](http://127.0.0.1:8765/)，点击首页的**「无需密钥，打开完整示例行程」**。示例可查看逐日活动、餐饮、住宿、往返及市内交通、费用构成、天气和地图；无需安装 Python 第三方包。天气与地图底图需要网络，示例地点标记可在不调用 DeepSeek 的情况下显示。按 `Ctrl+C` 停止服务。

## 使用 DeepSeek

从项目负责人处取得有权限使用的 DeepSeek 密钥，保存在**仓库之外**的纯文本文件中，每个文件只放一行密钥。然后在仓库根目录执行：

```bash
TRIP_AGENT_KEY_FILE=/absolute/path/to/deepseek.key ./01-AI旅行助手/06.源代码/trip-agent/start-local.sh
```

检查 `http://127.0.0.1:8765/api/health` 是否返回 `"ready": true`。此时可用表单生成新行程，并通过 Copilot 对话调整。网页和密钥都由本机同一个 Python 服务提供；密钥内容不会进入浏览器。若密钥不可读取，启动脚本会报错。完整服务器部署和故障处理见[部署说明](01-AI旅行助手/07.部署文件/部署说明.md)。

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
