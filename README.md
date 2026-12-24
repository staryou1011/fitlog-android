# FitLog Android — 离线优先力量训练记录 App

离线优先的 Android 个人力量训练执行终端，支持与 AI 教练双向 JSON 同步、四日轮转（推/拉/腿/休）、正常握/窄握卧推 8×8 与倒金字塔分组、双维度组间休息计时（推荐 vs 实际）、100+ 离线中文通用动作库（支持自定义动作与照片），以及内置 GitHub Releases APK 在线更新。

## 核心文档
- 完整产品需求、共享类型契约、模块边界与验收标准见 [`docs/PRD_AND_ARCHITECTURE.md`](./docs/PRD_AND_ARCHITECTURE.md)。

## 每日训吃看板与同步

在「看板日历」点选任意日期即可查看训练计划、已完成组次、食谱与摄入进度。「今日训练」也可直接打开当天的面板。

- 电脑端把 UTF-8 编码的 `dashboard-feed.v1` JSON 发布到 HTTPS 地址或手机可访问的局域网 HTTP 地址。在「设置 → 看板同步」或看板日历齿轮中输入地址，可另填 Bearer 令牌。
- GitHub 快捷模式填写 `owner/repo`、分支和文件路径，留空分支会使用默认分支。私有仓库可使用只有目标仓库 Contents 读取权限的令牌。自定义 URL 也接受 GitHub Contents API 地址。
- 在同一设置中可导入本地 JSON、测试并立即同步、恢复示例预览或清空同步缓存。App 默认在启动时自动检查已配置的同步源，也可随时手动刷新。
- 同步按日期整条更新 `days`，保留其他日期。若 `logged_totals` 存在，四项营养字段应给出非负数或 `null`。缺失的实录值用 `null`，计划值和餐次营养字段仍用数值。训练实际记录按手机本地的日期键关联。Feed 中的 `training.day_id` 与本地计划一致时，可直接开始该训练日。

```json
{
  "schema_version": "dashboard-feed.v1",
  "feed_id": "demo",
  "generated_at": "2026-01-15T08:00:00+08:00",
  "days": {
    "2026-01-15": {
      "date": "2026-01-15",
      "training": {
        "day_type": "休",
        "title": "休息日",
        "status": "rest",
        "exercises": []
      }
    }
  }
}
```

## 隐私声明
- 本仓库仅包含应用源码、通用动作库数据与 CI 构建配置，**不包含任何个人训练/饮食/体重记录**。
- 训练记录和读取的面板数据保存在手机本地 SQLite。同步请求只读取配置的数据源，应用无账户与遥测上传。
- 同步令牌存放于设备加密存储。HTTPS 由系统校验证书，局域网 HTTP 为明文传输。
