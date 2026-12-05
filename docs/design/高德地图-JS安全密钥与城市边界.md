# 高德 Web JS 安全密钥（securityJsCode）

> 2026-12 补充：已配置 JS API 的**安全密钥**，客户端 JS 服务类（DistrictSearch 等）可用。

## 是什么 / 为什么要配

高德 2021-12-02 之后申请的 JS API Key，调用**服务类能力**（行政区查询、POI 检索、路径规划等）时，
必须在加载 JS API 之前注入安全密钥，否则返回 `INVALID_USER_SCODE(10008)`：

```html
<script>
  window._AMapSecurityConfig = { securityJsCode: '<安全密钥>' }
</script>
```

本项目由 `lib/map/amap-loader.ts` 在注入脚本前自动设置，来源为 `NEXT_PUBLIC_AMAP_SECURITY_CODE`（构建期烘焙）。

## 配置（构建期）

```bash
# .env（本地 / 服务器都要有；改完必须重新 build app）
NEXT_PUBLIC_AMAP_SECURITY_CODE=cdeed2fa5b35d5c74fd9b144d8adf13c
```

- `docker-compose.yml` 已把该值作为 build args 传给镜像；
- 客户端 bundle 会包含该密钥 —— 这是高德 JS API 的既定模式，**必须配合 Key 的域名白名单**使用；
- 安全密钥只对「已在控制台绑定的域名」生效，泄露风险由域名白名单兜底。

## 当前用它做了什么

| 能力 | 用途 | 失败兜底 |
| --- | --- | --- |
| `AMap.DistrictSearch` | 选城后按**真实行政区边界**（boundaries → bbox）把地图缩放到城市范围 | 回退到「景点包围盒 → 固定 zoom 11」，不影响地图可用性 |
| （预留）路径规划 / POI 服务 | 当前检索、逆地理、城市景点仍走服务端 Web 服务代理 | 服务端代理已覆盖 |

实现：`lib/map/city-district.ts`（解析边界）+ `lib/map/use-city-district-bounds.ts`（会话级缓存，同城只查一次），
接线在 `CityHighlightsMap`（城市景点预览）与 `PlacePickerSheet`（选点抽屉）。

## 验证

- 单测：`tests/unit/map-city-district.test.ts`（边界解析/对象点兼容/退化输入）；
- dev 实测：`_AMapSecurityConfig.securityJsCode` 已注入；`DistrictSearch.search('北京')` 返回 `complete`、15464 个边界点；
- 截图：`.review-shots/map-ui/121-district-city-section.png`（北京地图自动缩放到市级范围）。

## 注意

- 若更换 Key：新 Key 也必须绑定安全密钥，并同步更新 `.env`；
- 若安全密钥轮换，需重新 build（客户端烘焙），仅改容器环境变量无效。
