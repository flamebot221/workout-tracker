# Workout backup on GitHub Pages

The tracker is configured for project `xicuzcaxxbrxjbsupvtn`. The URL and publishable key are already in cloud.js.

1. Run [supabase.sql](supabase.sql) once in the [project SQL Editor](https://supabase.com/dashboard/project/xicuzcaxxbrxjbsupvtn/sql/new). This creates the workout table and restricts access to each signed-in user's rows.
2. In [URL Configuration](https://supabase.com/dashboard/project/xicuzcaxxbrxjbsupvtn/auth/url-configuration), set the Site URL to the deployed tracker URL, including the repository path, for example `https://flamebot221.github.io/workout-tracker/`. Keep email sign-in enabled.
3. Deploy index.html, app.js, cloud.js and sw.js together to the original GitHub Pages site. On the original browser and profile, open Progress and download a JSON copy before signing in. Create a tracker account, confirm the email, sign in and link this browser. The tracker login is separate from the Supabase dashboard account.
4. Check the cloud count, then sign in on a second trusted browser and check a few older workouts and sets. Repeat on each browser holding unique sessions. Keep your local data until verified.

Finished workout sessions sync on sign-in, completion, reconnection and manual sync. Each changed version is saved separately. The tracker displays the latest completion per date and workout day. JSON import adds missing sessions only. In-progress drafts, body metrics, diet and preferences stay local. Signing out leaves local copies and the browser linked to the original account. Use a separate browser profile for each person.

Run `node cloud.test.js` and `node progression.test.js` for local regression checks. These simulate storage and do not test live Supabase authentication or database policies.
