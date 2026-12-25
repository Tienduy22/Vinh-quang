import { translationHref, type RoutableCollection } from "./site/config/url-policy";
import handler, { createScheduledHandler, PluginBridge } from "@emdash-cms/cloudflare/worker";
import { scheduledRescue } from "./lib/rescue/maintenance.mjs";
import { processRequestNotifications } from "./lib/service-request/request-notifications";

import { scheduledChat } from "./lib/chatbot/sync";
import type { ChatEnv } from "./lib/chatbot/types";

export { PluginBridge };
const emdashScheduled = createScheduledHandler();
export default {
  ...handler,
  scheduled(controller, env, ctx) {
    // A dedicated minute trigger must not accelerate the existing CMS/chatbot jobs.
    if (controller.cron === "* * * * *") {
      ctx.waitUntil(scheduledRescue(env, { cleanup: new Date(controller.scheduledTime).getUTCMinutes() === 0 }).catch(() => console.error("[vq-rescue] scheduled task failed")));
      return;
    }
    emdashScheduled(controller, env, ctx);
    ctx.waitUntil(scheduledChat(env as unknown as ChatEnv,(collection,slug)=>translationHref(collection as RoutableCollection,slug,"vi")).catch(() => console.error("[vq-chat] scheduled sync paused; inspect admin metrics")));
    ctx.waitUntil(processRequestNotifications(env).catch(() => console.error("[vq-notifications] scheduled task failed")));
  },
} satisfies ExportedHandler<Env>;
