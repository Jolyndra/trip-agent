# Trip Agent 源码

本目录的 `web/` 是浏览器界面，`server.py` 同源提供页面和 DeepSeek 接口。旅行数据仍由浏览器 localStorage 保存；API 密钥仅从服务器外部的文件读取，不发送给浏览器。

功能：出发城市、日期范围与人数输入、偏好多选标签、自定义要求、DeepSeek 生成景点/餐饮/住宿/交通完整行程、全程预算校验、按指定日期对话调整、Open-Meteo 每日天气、本地保存、每日路线地图、手动编辑、撤销、导出 Markdown/JSON。成都示例仍可离线演示，使用本地规则调整；旧行程可继续查看，但不会自动补出食宿交通建议。

运行：

```bash
export TRIP_AGENT_KEY_FILE=/path/to/deepseek.key
python3 server.py
```

默认只监听 `127.0.0.1:8765`，通过 SSH 转发访问。地图在访客点击后使用 DeepSeek 估算地点坐标、OSRM 查步行道路并显示 OpenStreetMap 底图；具体路线和地点位置必须在出行前核对。天气由 Open-Meteo 提供，未来最多 16 天。未接入高德导航、实时开放时间、景点票价、酒店房源或车票价格 API；食宿交通金额均为全员规划估算。
