# 架构设计

浏览器页面通过同源 `POST /api/trips/generate` 和 `POST /api/trips/revise` 请求 Python 标准库服务。服务从项目外读取 DeepSeek 密钥，调用模型 JSON 输出接口，并校验出发地、目的地、日期、活动时间、每日餐饮、过夜住宿、去返程及全程预算。局部调整时，服务只合并模型返回的日期，保留其余日期。

浏览器继续使用 localStorage 保存结构化行程。内置规则与地点数据作为无需 API 的演示示例；导出通过浏览器 Blob 下载。用户点击每日地图时，同源接口通过 DeepSeek 估算地点坐标，向 OSRM 查询步行道路；浏览器以 Leaflet 显示 OpenStreetMap 底图。若道路查询失败，退化为标注游览顺序的虚线。每日天气由 Open-Meteo 提供，超出预报范围显示暂无预报。当前不提供高德导航、实时 POI 核验、景点票价、酒店或车票价格查询。
