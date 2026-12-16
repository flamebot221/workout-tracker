import webPush from "npm:web-push@3.6.7";
import { timingSafeEqual } from "node:crypto";

const responseHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, x-client-info, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { headers: responseHeaders, status });

function validEndpoint(endpoint: unknown): endpoint is string {
  if (typeof endpoint !== "string" || endpoint.length > 2048) return false;
  try {
    const url = new URL(endpoint);
    return url.protocol === "https:" && !url.port && !url.username &&
      !url.password &&
      [
        "fcm.googleapis.com",
        "updates.push.services.mozilla.com",
        "web.push.apple.com",
      ].includes(url.hostname);
  } catch {
    return false;
  }
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { headers: responseHeaders });
  }
  if (req.method !== "POST") return reply({}, 405);
  try {
    const url = Deno.env.get("SUPABASE_URL")!;
    const serviceKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
    const publicKey = Deno.env.get("PUSH_VAPID_PUBLIC_KEY");
    const privateKey = Deno.env.get("PUSH_VAPID_PRIVATE_KEY");
    const subject = Deno.env.get("PUSH_VAPID_SUBJECT");
    const secret = Deno.env.get("PUSH_RELEASE_SECRET");
    const bearer = req.headers.get("Authorization") || "";
    if (!publicKey || !privateKey || !subject || !secret) return reply({}, 503);
    const { action, subscription, release } = await req.json();
    const table = url + "/rest/v1/update_push_subscriptions";
    const dbHeaders = {
      apikey: serviceKey,
      Authorization: "Bearer " + serviceKey,
      "Content-Type": "application/json",
    };
    if (action === "publish") {
      const encoder = new TextEncoder();
      const given = encoder.encode(bearer);
      const expected = encoder.encode("Bearer " + secret);
      if (
        given.length !== expected.length || !timingSafeEqual(given, expected)
      ) return reply({}, 403);
      if (typeof release !== "string" || !/^[a-f0-9]{40}$/.test(release)) {
        return reply({}, 400);
      }
      let cursor = "";
      let sent = 0;
      let failed = 0;
      while (true) {
        const query = new URLSearchParams({
          select: "endpoint,keys",
          order: "endpoint",
          limit: "25",
          endpoint: "gt." + cursor,
        });
        const rows = await fetch(table + "?" + query, { headers: dbHeaders });
        if (!rows.ok) return reply({}, 502);
        const batch = await rows.json();
        if (!batch.length) break;
        cursor = batch.at(-1).endpoint;
        await Promise.all(
          batch.map(
            async (
              row: { endpoint: string; keys: { auth: string; p256dh: string } },
            ) => {
              if (!validEndpoint(row.endpoint)) {
                failed++;
                return;
              }
              try {
                await webPush.sendNotification(
                  row,
                  JSON.stringify({ release }),
                  {
                    vapidDetails: { subject, publicKey, privateKey },
                    TTL: 86400,
                    topic: "myfit-update",
                    timeout: 8000,
                  },
                );
                sent++;
              } catch (error) {
                const code = (error as { statusCode?: number }).statusCode;
                if (code === 404 || code === 410) {
                  const filter = new URLSearchParams({
                    endpoint: "eq." + row.endpoint,
                  });
                  const removed = await fetch(table + "?" + filter, {
                    method: "DELETE",
                    headers: dbHeaders,
                  });
                  if (!removed.ok) failed++;
                } else {
                  failed++;
                }
              }
            },
          ),
        );
      }
      return reply({ sent, failed }, failed ? 502 : 200);
    }
    const account = await fetch(url + "/auth/v1/user", {
      headers: {
        Authorization: bearer,
        apikey: Deno.env.get("SUPABASE_ANON_KEY")!,
      },
    });
    if (!account.ok) return reply({}, 401);
    const { id } = await account.json();
    if (!id) return reply({}, 401);
    if (action === "key") return reply({ publicKey });
    const endpoint = subscription?.endpoint;
    if (!validEndpoint(endpoint)) return reply({}, 400);
    if (action === "remove") {
      const filter = new URLSearchParams({
        endpoint: "eq." + endpoint,
        user_id: "eq." + id,
      });
      const saved = await fetch(table + "?" + filter, {
        method: "DELETE",
        headers: dbHeaders,
      });
      return reply({}, saved.ok ? 200 : 502);
    }
    const { auth, p256dh } = subscription.keys ?? {};
    if (
      action !== "subscribe" || typeof auth !== "string" ||
      typeof p256dh !== "string" ||
      !/^[\w-]{22}$/.test(auth) || !/^[\w-]{87}$/.test(p256dh)
    ) return reply({}, 400);
    const saved = await fetch(table, {
      method: "POST",
      headers: { ...dbHeaders, Prefer: "resolution=merge-duplicates" },
      body: JSON.stringify({ endpoint, user_id: id, keys: { auth, p256dh } }),
    });
    return reply({}, saved.ok ? 200 : 502);
  } catch {
    return reply({}, 502);
  }
});
