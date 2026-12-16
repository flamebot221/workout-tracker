// Supabase Edge Function. Tokens live only for the duration of this request.
const headers = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, apikey, x-client-info, content-type",
  "Cache-Control": "no-store",
};
const reply = (body: unknown, status = 200) =>
  Response.json(body, { headers, status });

export async function handle(req: Request) {
  if (req.method === "OPTIONS") return new Response(null, { headers });
  if (req.method !== "POST") return reply({}, 405);
  try {
    const authorization = req.headers.get("Authorization");
    if (!authorization) return reply({}, 401);
    const user = await fetch(Deno.env.get("SUPABASE_URL") + "/auth/v1/user", {
      headers: { authorization, apikey: Deno.env.get("SUPABASE_ANON_KEY")! },
    });
    if (!user.ok || !(await user.json()).id) return reply({}, 401);

    const client_id = Deno.env.get("STRAVA_CLIENT_ID");
    const client_secret = Deno.env.get("STRAVA_CLIENT_SECRET");
    if (!client_id || !client_secret) return reply({}, 503);
    const { code, gps } = await req.json();
    if (code === undefined) return reply({ client_id });
    if (typeof code !== "string" || !code || code.length > 512) {
      return reply({}, 400);
    }
    const token = await fetch("https://www.strava.com/oauth/token", {
      method: "POST",
      body: new URLSearchParams({
        client_id,
        client_secret,
        code,
        grant_type: "authorization_code",
      }),
    });
    if (!token.ok) return reply({}, token.status);
    const { access_token } = await token.json();
    const result = await fetch(
      "https://www.strava.com/api/v3/athlete/activities?per_page=50",
      {
        headers: { Authorization: "Bearer " + access_token },
      },
    );
    if (!result.ok) return reply({}, result.status);
    const activities = [];
    for (const a of await result.json()) {
      if (
        !["Run", "Walk", "Ride", "EBikeRide", "VirtualRide", "VirtualRun"]
          .includes(a.type)
      ) continue;
      activities.push({
        id: String(a.id),
        sport: a.type.endsWith("Ride")
          ? "Ride"
          : a.type.endsWith("Run")
          ? "Run"
          : "Walk",
        local: a.start_date_local.slice(0, 19),
        end: new Date(Date.parse(a.start_date) + a.elapsed_time * 1000)
          .toISOString(),
        meters: a.distance,
        moving: a.moving_time,
        elapsed: a.elapsed_time,
        gain: a.total_elevation_gain ?? null,
        route: gps === true ? a.map?.summary_polyline || "" : "",
      });
    }
    return reply({ activities });
  } catch {
    return reply({}, 502);
  }
}
