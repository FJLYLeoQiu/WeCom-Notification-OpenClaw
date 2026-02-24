# WeCom Notification 源码备份清单

**备份日期**: 2026-02-24  
**版本**: v1.2.0（生产可用）  
**状态**: ✅ 已验证消息发送成功

---

## 📦 备份内容

### 渠道扩展（extensions/wecom-notification/）

| 文件 | 大小 | 说明 |
|------|------|------|
| `index.ts` | ~0.5 KB | 插件入口，注册渠道 |
| `package.json` | ~0.3 KB | 包元数据，依赖声明 |
| `openclaw.plugin.json` | ~0.2 KB | 插件清单，声明 ID 和渠道 |
| `src/channel.ts` | ~7 KB | 核心渠道实现（配置/状态/发送适配器） |
| `README.md` | ~9 KB | 详细说明文档 |

### 核心模块（src/wecom/）

| 文件 | 大小 | 说明 |
|------|------|------|
| `accounts.ts` | ~3 KB | 账户配置读取，支持双命名空间 |
| `send.ts` | ~9 KB | HTTP 通信，access_token 缓存，消息发送 |

---

## 🔑 当前生产配置（已脱敏）

```
corpId:  wwxxxxxxxxxxx （已投产）
agentId: 1000000
toUser:  @all
IP白名单: xx.xx.xx.xx
```

**Secret**: 存储于 `channels["wecom-notification"].secret`，不在此备份。

---

## ✅ 验证记录

验证时间: 2026-02-24 18:46

```
✅ Sent via WeCom Notification.
   Message ID: cgT-8_6jBd9XftD4PxPp...
   toUser: @all
```

---

## 📋 恢复步骤

如需在新环境恢复：

1. 将 `extensions/wecom-notification/` 复制到 `<openclaw-root>/extensions/`
2. 将 `src/wecom/` 复制到 `<openclaw-root>/src/wecom/`
3. 在 `openclaw.json` 中添加配置：

```json
{
  "channels": {
    "wecom-notification": {
      "corpId": "YOUR_CORP_ID",
      "secret": "YOUR_SECRET",
      "agentId": "YOUR_AGENT_ID",
      "toUser": "@all"
    }
  },
  "plugins": {
    "entries": {
      "wecom-notification": { "enabled": true }
    }
  }
}
```

4. 运行 `node scripts/run-node.mjs gateway run`
5. 测试：`node openclaw.mjs message send --channel wecom-notification --target "@all" --message "测试"`

---

## 📂 文件路径映射

```
本备份目录
├── BACKUP_INDEX.md                    ← 本文件
├── extensions/
│   └── wecom-notification/
│       ├── index.ts                   → extensions/wecom-notification/index.ts
│       ├── package.json               → extensions/wecom-notification/package.json
│       ├── openclaw.plugin.json       → extensions/wecom-notification/openclaw.plugin.json
│       ├── README.md                  → extensions/wecom-notification/README.md
│       └── src/
│           └── channel.ts             → extensions/wecom-notification/src/channel.ts
└── src/
    └── wecom/
        ├── accounts.ts                → src/wecom/accounts.ts
        └── send.ts                    → src/wecom/send.ts
```
