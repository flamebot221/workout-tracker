import { handle } from "./handler.ts";

Deno.test("Only authenticated users receive filtered activities and GPS requires opt-in", async () => {
  const original = globalThis.fetch;
  const env = Deno.env.get;
  try {
    Deno.env.get = () => "mock";
    const request = (gps: boolean, authorization = "valid") =>
      handle(
        new Request("https://example.org", {
          method: "POST",
          headers: { authorization },
          body: JSON.stringify({ code: "test", gps }),
        }),
      );
    globalThis.fetch = async (url, options) => {
      if (String(url).endsWith("/user")) {
        return Response.json(
          new Headers(options?.headers).get("authorization") === "valid"
            ? { id: "me" }
            : {},
        );
      }
      if (String(url).endsWith("/token")) {
        return Response.json({ access_token: "private-token" });
      }
      return Response.json([{ type: "Swim" }, {
        type: "Walk",
        id: 1,
        map: { summary_polyline: "coords" },
        start_date_local: "2026-10-01T08:00:00Z",
        start_date: "2026-10-01T08:00:00Z",
        elapsed_time: 100,
        moving_time: 90,
        distance: 120,
      }]);
    };
    if ((await request(true, "invalid")).status !== 401) {
      throw Error("Invalid user accepted");
    }
    for (const gps of [false, true]) {
      const body = await (await request(gps)).text();
      const { activities } = JSON.parse(body);
      if (
        body.includes("private-token") || activities.length !== 1 ||
        activities[0].route !== (gps ? "coords" : "")
      ) throw Error("Unexpected data");
    }
  } finally {
    globalThis.fetch = original;
    Deno.env.get = env;
  }
});
