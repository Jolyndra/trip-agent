# Trip Agent 源码

本目录的 `web/` 是浏览器界面，`server.py` 同源提供页面和 DeepSeek 接口。旅行数据仍由浏览器 localStorage 保存；API 密钥仅从服务器外部的文件读取，不发送给浏览器。

功能：DeepSeek 生成行程、按指定日期对话调整、本地保存、按天查看、每日路线地图、手动编辑、撤销、导出 Markdown/JSON。成都示例仍可离线演示，使用本地规则调整。

运行：

```bash
export TRIP_AGENT_KEY_FILE=/path/to/deepseek.key
python3 server.py
```

默认只监听 `127.0.0.1:8765`，通过 SSH 转发访问。地图在访客点击后使用 DeepSeek 估算地点坐标、OSRM 查步行道路并显示 OpenStreetMap 底图；具体路线和地点位置必须在出行前核对。未接入实时开放时间或票价 API。
