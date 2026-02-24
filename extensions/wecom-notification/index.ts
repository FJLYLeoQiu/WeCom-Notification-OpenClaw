import type { ChannelPlugin, OpenClawPluginApi } from "openclaw/plugin-sdk";
import { emptyPluginConfigSchema } from "openclaw/plugin-sdk";
import { wecomPlugin } from "./src/channel.js";

const plugin = {
  id: "wecom-notification",
  name: "WeCom Notification",
  description: "Enterprise WeChat (WeCom) notification plugin",
  configSchema: emptyPluginConfigSchema(),
  register(api: OpenClawPluginApi) {
    api.registerChannel({ plugin: wecomPlugin as ChannelPlugin });
  },
};

export default plugin;
