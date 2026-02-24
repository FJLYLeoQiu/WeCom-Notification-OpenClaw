/**
 * 企业微信（WeCom）应用消息发送模块
 *
 * 功能：
 * - 通过 CorpID + Secret 获取 access_token
 * - 使用企业微信 "send" API 向指定用户发送文本消息
 * - 缓存 access_token（有效期 7200 秒，提前 300 秒刷新）
 *
 * API 文档：
 * - 获取 Token: https://developer.work.weixin.qq.com/document/path/91039
 * - 发送消息:   https://developer.work.weixin.qq.com/document/path/90236
 */

import { createSubsystemLogger } from "../logging/subsystem.js";
import { resolveWeComAccount } from "./accounts.js";
import type { ResolvedWeComAccount } from "./accounts.js";
import type { OpenClawConfig } from "../config/config.js";

const log = createSubsystemLogger("wecom/send");

const QYAPI_BASE = "https://qyapi.weixin.qq.com/cgi-bin";

/** access_token 缓存项 */
type TokenCache = {
  token: string;
  expiresAt: number; // Unix timestamp (ms)
};

/** 按 corpId:secret 缓存 access_token */
const tokenCacheMap = new Map<string, TokenCache>();

/** access_token 过期前多少毫秒提前刷新 */
const REFRESH_BEFORE_MS = 300_000; // 5 分钟

type WeComTokenResponse = {
  errcode?: number;
  errmsg?: string;
  access_token?: string;
  expires_in?: number;
};

type WeComSendResponse = {
  errcode?: number;
  errmsg?: string;
  msgid?: string;
  invaliduser?: string;
};

/**
 * 获取企业微信 access_token（自动缓存与刷新）
 */
async function getAccessToken(account: ResolvedWeComAccount): Promise<string> {
  const cacheKey = `${account.corpId}:${account.secret}`;
  const cached = tokenCacheMap.get(cacheKey);
  const now = Date.now();

  if (cached && cached.expiresAt - now > REFRESH_BEFORE_MS) {
    log.debug(`WeComAccessToken: using cached token (expires in ${Math.round((cached.expiresAt - now) / 1000)}s)`);
    return cached.token;
  }

  log.info("WeComAccessToken: fetching new token...");

  const url =
    `${QYAPI_BASE}/gettoken` +
    `?corpid=${encodeURIComponent(account.corpId)}` +
    `&corpsecret=${encodeURIComponent(account.secret)}`;

  const resp = await fetch(url, {
    method: "GET",
    headers: { "User-Agent": "openclaw/wecom-send" },
    signal: AbortSignal.timeout(10_000),
  });

  if (!resp.ok) {
    throw new Error(`企业微信获取 access_token 失败，HTTP ${resp.status} ${resp.statusText}`);
  }

  const data = (await resp.json()) as WeComTokenResponse;

  if (data.errcode && data.errcode !== 0) {
    throw new Error(
      `企业微信 gettoken API 错误: errcode=${data.errcode} errmsg=${data.errmsg ?? "unknown"}`,
    );
  }

  const token = data.access_token?.trim();
  if (!token) {
    throw new Error("企业微信 gettoken 返回空 access_token");
  }

  const expiresInSec = typeof data.expires_in === "number" ? data.expires_in : 7200;
  const expiresAt = now + expiresInSec * 1000;

  tokenCacheMap.set(cacheKey, { token, expiresAt });
  log.info(`WeComAccessToken: token refreshed, expires in ${expiresInSec}s`);

  return token;
}

export type WeComSendOpts = {
  /** 接收消息的用户 ID，多个用 | 分隔；不填则使用账户默认值 */
  toUser?: string;
  /** 接收消息的部门 ID，多个用 | 分隔 */
  toParty?: string;
  /** 接收消息的标签 ID，多个用 | 分隔 */
  toTag?: string;
  /** 账户 ID（多账户场景） */
  accountId?: string | null;
};

export type WeComSendResult = {
  messageId: string;
  toUser: string;
};

/**
 * 发送企业微信文本消息
 *
 * @param to     接收人（企业微信 userid，多个用 | 分隔）
 * @param text   消息内容
 * @param opts   附加选项（accountId 等）
 * @param cfg    OpenClaw 应用配置（用于读取账户信息）
 */
export async function sendMessageWeCom(
  to: string,
  text: string,
  opts: WeComSendOpts = {},
  cfg?: OpenClawConfig,
): Promise<WeComSendResult> {
  // 读取账户配置
  let account: ResolvedWeComAccount;
  if (cfg) {
    account = resolveWeComAccount({ cfg, accountId: opts.accountId });
  } else {
    // 无配置时必须通过环境变量提供
    const corpId = process.env.WECOM_CORP_ID ?? "";
    const secret = process.env.WECOM_SECRET ?? "";
    const agentId = process.env.WECOM_AGENT_ID ?? "0";
    if (!corpId || !secret) {
      throw new Error(
        "企业微信配置缺失：请在 openclaw.json channels.wecom 中配置 corpId/secret，" +
          "或设置环境变量 WECOM_CORP_ID / WECOM_SECRET",
      );
    }
    account = {
      accountId: "default",
      corpId,
      secret,
      agentId,
      toUser: to || "@all",
      enabled: true,
    };
  }

  if (!account.enabled) {
    throw new Error(`企业微信账户 "${account.accountId}" 已禁用`);
  }

  const accessToken = await getAccessToken(account);

  // 确定实际接收人
  const effectiveTo = to?.trim() || opts.toUser?.trim() || account.toUser || "@all";

  const payload: Record<string, unknown> = {
    touser: effectiveTo,
    toparty: opts.toParty ?? "",
    totag: opts.toTag ?? "",
    msgtype: "text",
    agentid: Number(account.agentId),
    text: {
      content: text,
    },
    safe: 0,
    enable_id_trans: 0,
    enable_duplicate_check: 0,
    duplicate_check_interval: 1800,
  };

  const sendUrl =
    `${QYAPI_BASE}/message/send?access_token=${encodeURIComponent(accessToken)}`;

  log.debug(`WeComSend: touser=${effectiveTo} agentid=${account.agentId}`);

  const sendResp = await fetch(sendUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });

  if (!sendResp.ok) {
    throw new Error(`企业微信发送消息失败，HTTP ${sendResp.status} ${sendResp.statusText}`);
  }

  const sendData = (await sendResp.json()) as WeComSendResponse;

  if (sendData.errcode && sendData.errcode !== 0) {
    // errcode=81013 表示接收人全部无效，但消息可能仍部分发出
    if (sendData.errcode === 81013) {
      log.warn(
        `WeComSend: 所有接收人均无效 (errcode=81013)，接收人: ${effectiveTo}`,
      );
    } else {
      throw new Error(
        `企业微信 message/send 错误: errcode=${sendData.errcode} errmsg=${sendData.errmsg ?? "unknown"}`,
      );
    }
  }

  if (sendData.invaliduser?.trim()) {
    log.warn(`WeComSend: 部分用户无效: ${sendData.invaliduser}`);
  }

  const messageId = sendData.msgid ?? `wecom-${Date.now()}`;
  log.info(`WeComSend: 消息发送成功 msgid=${messageId} touser=${effectiveTo}`);

  return {
    messageId,
    toUser: effectiveTo,
  };
}

/**
 * 使用 access_token 发送企业微信 Markdown 消息
 *
 * 注意：Markdown 仅在部分客户端版本支持
 */
export async function sendMarkdownWeCom(
  to: string,
  markdown: string,
  opts: WeComSendOpts = {},
  cfg?: OpenClawConfig,
): Promise<WeComSendResult> {
  let account: ResolvedWeComAccount;
  if (cfg) {
    account = resolveWeComAccount({ cfg, accountId: opts.accountId });
  } else {
    const corpId = process.env.WECOM_CORP_ID ?? "";
    const secret = process.env.WECOM_SECRET ?? "";
    const agentId = process.env.WECOM_AGENT_ID ?? "0";
    if (!corpId || !secret) {
      throw new Error("企业微信配置缺失，请检查 WECOM_CORP_ID 和 WECOM_SECRET");
    }
    account = {
      accountId: "default",
      corpId,
      secret,
      agentId,
      toUser: to || "@all",
      enabled: true,
    };
  }

  const accessToken = await getAccessToken(account);
  const effectiveTo = to?.trim() || opts.toUser?.trim() || account.toUser || "@all";

  // WeCom markdown 消息内容有 4096 字节限制
  const truncated = markdown.length > 4000 ? `${markdown.slice(0, 3980)}...\n\n[消息过长，已截断]` : markdown;

  const payload = {
    touser: effectiveTo,
    toparty: opts.toParty ?? "",
    totag: opts.toTag ?? "",
    msgtype: "markdown",
    agentid: Number(account.agentId),
    markdown: { content: truncated },
    safe: 0,
  };

  const sendUrl = `${QYAPI_BASE}/message/send?access_token=${encodeURIComponent(accessToken)}`;

  const sendResp = await fetch(sendUrl, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10_000),
  });

  if (!sendResp.ok) {
    throw new Error(`企业微信发送 Markdown 失败，HTTP ${sendResp.status}`);
  }

  const sendData = (await sendResp.json()) as WeComSendResponse;
  if (sendData.errcode && sendData.errcode !== 0 && sendData.errcode !== 81013) {
    throw new Error(
      `企业微信 markdown send 错误: errcode=${sendData.errcode} errmsg=${sendData.errmsg ?? ""}`,
    );
  }

  return {
    messageId: sendData.msgid ?? `wecom-md-${Date.now()}`,
    toUser: effectiveTo,
  };
}
