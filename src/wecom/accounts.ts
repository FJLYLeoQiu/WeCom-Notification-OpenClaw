import type { OpenClawConfig } from "../config/config.js";
import { createSubsystemLogger } from "../logging/subsystem.js";

const log = createSubsystemLogger("wecom/accounts");

/** 企业微信应用消息账户配置 */
export type WeComAccountConfig = {
  /** 企业ID (CorpID) */
  corpId: string;
  /** 应用Secret */
  secret: string;
  /** 应用 AgentID */
  agentId: number | string;
  /** 默认接收消息的用户 ID 列表（企业微信 userid，多个用 | 分隔，"@all" 表示全部） */
  toUser?: string;
  /** 是否启用，默认 true */
  enabled?: boolean;
};

export type ResolvedWeComAccount = {
  accountId: string;
  corpId: string;
  secret: string;
  agentId: string;
  toUser: string;
  enabled: boolean;
};

/**
 * 从 OpenClaw 配置中读取企业微信账户配置。
 *
 * 优先级：
 *  1. channels["wecom-notification"]（插件自有命名空间，UI 保存的位置）
 *  2. channels.wecom（向后兼容，旧的机器人插件留下的配置）
 */
function readWeComConfig(cfg: OpenClawConfig): Record<string, unknown> | undefined {
  const channels = cfg.channels as Record<string, unknown> | undefined;
  if (!channels) return undefined;

  // 优先检查插件自有命名空间
  const wecomNotif = channels["wecom-notification"];
  if (wecomNotif && typeof wecomNotif === "object") {
    const notifCfg = wecomNotif as Record<string, unknown>;
    // 有 corpId 说明用户已在 wecom-notification 下填写了配置
    if (notifCfg.corpId) {
      return notifCfg;
    }
  }

  // 回退到旧的 channels.wecom（迁移兼容）
  const wecom = channels.wecom;
  if (!wecom || typeof wecom !== "object") return undefined;
  return wecom as Record<string, unknown>;
}

function resolveAccountConfig(
  cfg: OpenClawConfig,
  accountId: string,
): WeComAccountConfig | undefined {
  const base = readWeComConfig(cfg);
  if (!base) return undefined;

  // 多账户模式：base.accounts.<accountId>
  const accounts = base.accounts;
  if (accounts && typeof accounts === "object") {
    const accts = accounts as Record<string, unknown>;
    const acct = accts[accountId];
    if (acct && typeof acct === "object") {
      return acct as WeComAccountConfig;
    }
  }

  // 单账户模式：base 本身就是配置
  if (base.corpId || base.corp_id) {
    return {
      corpId: (base.corpId ?? base.corp_id) as string,
      secret: (base.secret ?? base.appSecret) as string,
      agentId: (base.agentId ?? base.agent_id) as string,
      toUser: (base.toUser ?? base.to_user ?? "@all") as string,
      enabled: base.enabled !== false,
    };
  }

  return undefined;
}

export function resolveWeComAccount(params: {
  cfg: OpenClawConfig;
  accountId?: string | null;
}): ResolvedWeComAccount {
  const accountId = params.accountId?.trim() || "default";
  const acct = resolveAccountConfig(params.cfg, accountId);

  if (!acct?.corpId || !acct?.secret) {
    throw new Error(
      `企业微信账户 "${accountId}" 配置缺失 corpId 或 secret。` +
        `请在 channels.wecom 或 channels["wecom-notification"] 中配置 corpId、secret、agentId。`,
    );
  }

  const resolved: ResolvedWeComAccount = {
    accountId,
    corpId: String(acct.corpId).trim(),
    secret: String(acct.secret).trim(),
    agentId: String(acct.agentId ?? 0).trim(),
    toUser: String(acct.toUser ?? "@all").trim(),
    enabled: acct.enabled !== false,
  };

  log.debug(
    `WeComAccount resolved: accountId=${resolved.accountId} agentId=${resolved.agentId} toUser=${resolved.toUser}`,
  );

  return resolved;
}
