import {
  type ChannelPlugin,
  type ChannelAccountSnapshot,
} from "openclaw/plugin-sdk";
import { resolveWeComAccount, type ResolvedWeComAccount } from "../../../src/wecom/accounts.js";
import { sendMessageWeCom, sendMarkdownWeCom } from "../../../src/wecom/send.js";

// ─── 渠道元数据（内联，不依赖核心注册表） ────────────────────────────────────
const CHANNEL_META = {
  id: "wecom-notification" as const,
  label: "WeCom Notification" as const,
  selectionLabel: "企业微信通知 (Agent API)",
  detailLabel: "企业微信通知",
  docsPath: "/channels/wecom-notification",
  docsLabel: "wecom-notification",
  blurb: "通过企业微信应用 API 发送主动通知消息。",
};

// ─── 辅助函数 ────────────────────────────────────────────────────────────────

/** 判断账户凭据是否已填写完整 */
function isAccountConfigured(account: ResolvedWeComAccount): boolean {
  return Boolean(
    account.corpId?.trim() &&
    account.secret?.trim() &&
    account.agentId?.trim() &&
    account.agentId !== "0",
  );
}

/**
 * 从配置中探测可用账户列表。
 * 优先读取 channels["wecom-notification"]，其次 channels.wecom。
 */
function detectAccountIds(cfg: {
  channels?: Record<string, unknown>;
}): string[] {
  const channels = cfg.channels ?? {};

  // 检查 wecom-notification 命名空间（UI 填写后保存到这里）
  const notif = channels["wecom-notification"];
  if (notif && typeof notif === "object") {
    const n = notif as Record<string, unknown>;
    if (n.corpId) return ["default"];
    const accounts = n.accounts;
    if (accounts && typeof accounts === "object") {
      const keys = Object.keys(accounts as Record<string, unknown>);
      if (keys.length > 0) return keys;
    }
  }

  // 回退到 channels.wecom（向后兼容）
  const wecom = channels.wecom;
  if (wecom && typeof wecom === "object") {
    const w = wecom as Record<string, unknown>;
    if (w.corpId) return ["default"];
    const accounts = w.accounts;
    if (accounts && typeof accounts === "object") {
      const keys = Object.keys(accounts as Record<string, unknown>);
      if (keys.length > 0) return keys;
    }
  }

  return [];
}

// ─── 插件定义 ─────────────────────────────────────────────────────────────────

export const wecomPlugin: ChannelPlugin<ResolvedWeComAccount> = {
  id: "wecom-notification",
  meta: CHANNEL_META,
  capabilities: {
    chatTypes: ["direct"],
    media: false,
    threads: false,
    reactions: false,
    nativeCommands: false,
  },
  reload: { configPrefixes: ["channels.wecom-notification", "channels.wecom"] },

  // ── 配置 Schema（修复了 agentId 无 type 的问题） ───────────────────────────
  configSchema: {
    schema: {
      $schema: "http://json-schema.org/draft-07/schema#",
      type: "object",
      additionalProperties: false,
      required: ["corpId", "secret", "agentId"],
      properties: {
        corpId: {
          type: "string",
          description: "企业ID (CorpID)",
        },
        secret: {
          type: "string",
          description: "应用 Secret",
        },
        agentId: {
          type: "string",
          description: "应用 AgentID（数字，如 1000000）",
        },
        toUser: {
          type: "string",
          description: "接收消息的成员 ID，多个用 | 分隔，@all 表示全部",
          default: "@all",
        },
        enabled: {
          type: "boolean",
          description: "是否启用此渠道",
          default: true,
        },
      },
    },
    uiHints: {
      secret: {
        sensitive: true,
        label: "应用 Secret",
      },
      corpId: {
        label: "企业 ID (CorpID)",
        placeholder: "ww...",
      },
      agentId: {
        label: "应用 AgentID",
        placeholder: "1000000",
      },
      toUser: {
        label: "接收用户",
        placeholder: "@all",
        help: "@all 表示应用可见范围内所有人，多个成员用 | 分隔",
      },
    },
  },

  // ── 配置适配器 ──────────────────────────────────────────────────────────────
  config: {
    listAccountIds: (cfg) => {
      try {
        return detectAccountIds(cfg as { channels?: Record<string, unknown> });
      } catch {
        return [];
      }
    },

    resolveAccount: (cfg, accountId) => {
      try {
        return resolveWeComAccount({ cfg, accountId });
      } catch {
        return {
          accountId: accountId ?? "default",
          corpId: "",
          secret: "",
          agentId: "",
          toUser: "@all",
          enabled: false,
        } as ResolvedWeComAccount;
      }
    },

    isConfigured: (account) => isAccountConfigured(account),

    unconfiguredReason: (account) => {
      if (!account.corpId?.trim()) return "缺少企业 ID（corpId）配置";
      if (!account.secret?.trim()) return "缺少应用 Secret 配置";
      if (!account.agentId?.trim() || account.agentId === "0") return "缺少应用 AgentID 配置";
      return "未配置";
    },

    describeAccount: (account): ChannelAccountSnapshot => ({
      accountId: account.accountId,
      name: isAccountConfigured(account)
        ? `WeCom AgentID=${account.agentId} → ${account.toUser}`
        : "未配置",
      enabled: account.enabled,
      configured: isAccountConfigured(account),
      // 纯发送渠道，视为始终在线（无需 WebSocket 连接）
      running: isAccountConfigured(account) && account.enabled,
    }),

    resolveDefaultTo: ({ cfg, accountId }) => {
      try {
        const acct = resolveWeComAccount({ cfg, accountId });
        return acct.toUser || "@all";
      } catch {
        return "@all";
      }
    },

    resolveAllowFrom: () => ["*"],
  },

  // ── Status 适配器：让 UI 显示正确的运行状态 ──────────────────────────────
  status: {
    // 默认运行时状态（gateway 启动前的初始值）
    defaultRuntime: {
      accountId: "default",
      running: false,
      lastStartAt: null,
      lastStopAt: null,
      lastError: null,
    } as ChannelAccountSnapshot,

    // 根据配置和启用状态决定显示的账户状态
    resolveAccountState: ({ account, configured, enabled }) => {
      if (!enabled) return "disabled";
      if (!configured) return "not configured";
      // 企业微信应用消息是纯下行通知，无需维持长连接，配置即运行
      return "configured";
    },

    // 提供给 UI channels 面板的状态快照
    buildAccountSnapshot: ({ account }) => ({
      accountId: account.accountId,
      name: isAccountConfigured(account)
        ? `WeCom AgentID=${account.agentId} → ${account.toUser}`
        : "未配置",
      enabled: account.enabled,
      configured: isAccountConfigured(account),
      running: isAccountConfigured(account) && account.enabled,
      connected: isAccountConfigured(account) && account.enabled,
      lastStartAt: null,
      lastStopAt: null,
      lastError: null,
    } as ChannelAccountSnapshot),
  },

  // ── 出站适配器 ──────────────────────────────────────────────────────────────
  outbound: {
    deliveryMode: "direct",
    textChunkLimit: 4000,

    sendText: async ({ to, text, accountId, cfg }) => {
      const result = await sendMessageWeCom(to, text, { accountId }, cfg);
      return {
        channel: "wecom-notification",
        messageId: result.messageId,
        toJid: result.toUser,
      };
    },

    sendMedia: async ({ to, text, accountId, cfg }) => {
      // 纯通知渠道，媒体降级为文本
      const result = await sendMessageWeCom(to, text, { accountId }, cfg);
      return {
        channel: "wecom-notification",
        messageId: result.messageId,
        toJid: result.toUser,
      };
    },

    sendPayload: async ({ to, payload, accountId, cfg }) => {
      const text = (payload as Record<string, unknown>)?.text as string | undefined ?? "";
      const result = await sendMarkdownWeCom(to, text, { accountId }, cfg);
      return {
        channel: "wecom-notification",
        messageId: result.messageId,
        toJid: result.toUser,
      };
    },
  },

  // 目录：纯下行通知，不支持历史记录
  directory: {
    self: async () => null,
    listPeers: async () => [],
    listGroups: async () => [],
  },
};
