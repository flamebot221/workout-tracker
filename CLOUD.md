# myfit accounts and workout backup

## Enable Google Sign-In

The tracker uses Supabase project `xicuzcaxxbrxjbsupvtn`. The public URL and publishable key are in cloud.js. The workout table is already installed. For a fresh database, use [supabase.sql](supabase.sql).

1. In [Google Auth Platform](https://console.cloud.google.com/auth/clients), configure the app branding and audience. For personal Gmail accounts choose External. If the app is in testing, add every intended user as a test user.
2. Create an OAuth client of type **Web application**. Set the authorized JavaScript origin to `https://flamebot221.github.io`. Set the authorized redirect URI to `https://xicuzcaxxbrxjbsupvtn.supabase.co/auth/v1/callback`.
3. Open [Supabase Auth providers](https://supabase.com/dashboard/project/xicuzcaxxbrxjbsupvtn/auth/providers). Enable Google, enter the client ID and secret, and save. Keep the secret in Supabase. Never put it in GitHub, browser code or chat.
4. In [URL Configuration](https://supabase.com/dashboard/project/xicuzcaxxbrxjbsupvtn/auth/url-configuration), add `https://flamebot221.github.io/workout-tracker/` to the allowed redirect URLs, including the trailing slash. Use this as the Site URL for a dedicated tracker project. Keep email enabled for fallback.
5. Reload [myfit](https://flamebot221.github.io/workout-tracker/) and choose **Continue with Google**. Complete the redirect in the same browser. For an existing account choose the same verified email. Check the name, email and backup status under the top-right avatar.

See [Supabase Google setup](https://supabase.com/docs/guides/auth/social-login/auth-google) and [redirect URLs](https://supabase.com/docs/guides/auth/redirect-urls).

## Existing workouts and shared devices

Open the original browser profile and sign in as the owner before sharing the device. A previously linked account keeps its existing stores. For unlinked browser data, confirm ownership only if the displayed account is correct. Choosing Cancel opens a separate profile for that account and leaves old data in place. Unclaimed data cannot be verified against a previous login. Keep that browser private until claimed.

The avatar menu shows name, email and sync status. Use **Sync now**, **Workout history & backups**, or **Download workouts (.json)**. In Progress, compare the local and cloud session counts. Verify older weights and reps on a second device before clearing anything. JSON import adds missing sessions only.

**Switch account** signs out locally and opens the login screen. Choose Google to select a different account or enter another email. **Sign out** ends the tracker session in this browser. Neither action signs out of Google itself. The app reloads between users and stores each profile separately. Local copies remain accessible to someone with access to browser storage. Use separate browser profiles for privacy on shared devices.

## What syncs

Finished workouts sync on login, workout completion, reconnection and manual sync. Each changed version is saved separately. The tracker displays the latest completion per date and workout day. Drafts, body metrics, diet, checklists and exercise increments stay local to the account. Theme is shared by the browser. The standard workout includes exercises, sets, reps, rest periods and lifting guidance. No body weight, diet or timeline defaults are shared. The selected routine and optional targets are saved per account.

The mobile OTP interface has been removed. No SMS provider is needed. Run `node cloud.test.js` and `node progression.test.js` for local regression checks. Live OAuth requires the provider setup above.

## Routine chooser

After the first successful sync, a fresh profile with no saved choice, prior local use, active draft or finished workouts gets a routine chooser. Closing it leaves the original plan in place. The avatar menu → My workout routine reopens it for any user.

Users can keep the five-day plan or build a weekly schedule. Empty days are rest days. Custom workouts support weighted or bodyweight exercises, set counts, rep ranges and rest times. Save online to store the choice in Supabase user metadata under `myfit_routine_v1`. No SQL changes are needed. To limit authentication token size, custom schedules have a 3,000-byte JSON limit. Changing back to the standard plan replaces the custom schedule. Logged workouts remain in history.

Run `node --test routine.test.js cloud.test.js progression.test.js` to check the chooser, history and weight progression.

## Optional personal goals

New users can set preferences after choosing a routine or skip the form. Anyone can open Personal goals from the avatar menu or dashboard. Clear a field and save to remove that target. A duration without a start date starts today.

Supabase profile metadata stores the user's optional targets under `myfit_goals_v1`. Current weight goes into the account's local weigh-in history only. The progress bar uses the first and latest recorded weights from the selected start date. The chart shows up to 30 logged weigh-ins. The calorie intake target and calorie balance are independent user inputs. No intake, deficit or protein prescription is inferred from body weight.

## Strava activity import

1. [Register a Strava API application](https://www.strava.com/settings/api) with website `https://flamebot221.github.io/workout-tracker/` and Authorization Callback Domain `flamebot221.github.io`. The return page is `https://flamebot221.github.io/workout-tracker/strava-callback.html`.
2. In the Supabase project's Edge Function secrets, set `STRAVA_CLIENT_ID` and `STRAVA_CLIENT_SECRET`. Keep the secret out of Git, chat and browser code.
3. With the Supabase CLI signed in, run `supabase functions deploy strava --project-ref xicuzcaxxbrxjbsupvtn --no-verify-jwt` from the repository root. The function verifies the bearer token itself using Supabase Auth's user endpoint before serving any data. Deploy both index.ts and handler.ts together. No database changes are required.
4. Publish the updated site including strava.js and strava-callback.html. Reload all devices before importing since older clients reject the new session format.
5. Sign in and open **Progress → Session history → Connect with Strava**. Authorize in the same browser, select a recent run, walk or ride and expand the saved session. Check the cloud status and reconnect to verify it shows as already logged.

The importer checks the latest 50 activities before filtering by sport. It requests [activity:read](https://developers.strava.com/docs/authentication/), which excludes Only You activities and privacy zone data. It discards tokens after fetching the list. Reconnect for each batch. You can revoke access in Strava's connected apps settings.

GPS is off by default. If enabled before connecting, the app saves the available [summary polyline](https://developers.strava.com/docs/reference/#api-models-PolylineMap) with each selected activity. This is a simplified route. The app draws it locally. Existing imports are skipped, so choose whether to include GPS before the first import. Device storage, JSON backups and the append-only cloud history retain saved routes even after revocation or deleting the activity on Strava. CSV includes moving time and distance only for cardio metrics.

Run `node --test *.test.js` and `deno test supabase/functions/strava` for local checks with simulated activities.

## App update notifications

1. In the Supabase SQL Editor, run [update_push.sql](supabase/update_push.sql). The table stores one subscription per browser or installed app. It does not contain workout data.
2. Generate one Web Push key pair and one release secret locally.

   ```sh
   npx --yes web-push@3.6.7 generate-vapid-keys
   openssl rand -hex 32
   ```

3. In Supabase Edge Function secrets, set `PUSH_VAPID_PUBLIC_KEY`, `PUSH_VAPID_PRIVATE_KEY`, `PUSH_VAPID_SUBJECT` (a contact URL such as `mailto:you@example.com`) and `PUSH_RELEASE_SECRET` (the random hex value). Add the same `PUSH_RELEASE_SECRET` under GitHub **Settings → Secrets and variables → Actions**. Keep the private key and release secret out of source control.
4. Deploy with `supabase functions deploy update-push --project-ref xicuzcaxxbrxjbsupvtn --no-verify-jwt`. The function authenticates subscriptions through Supabase Auth and verifies the release secret before sending notifications.
5. Publish the updated app and workflow. In the app, go to **Progress → Workout backup → Enable update alerts**, then allow notifications on the device. On iPhone and iPad, open the app from the Home Screen.
6. Run **Notify users of published updates** manually under GitHub **Actions** once to test delivery after the site is published. The workflow also runs on successful deployments to the `github-pages` environment. Tap the alert, select **Sync now** in myfit and confirm it reloads after backup completes.

Each browser or installed app opts in separately. **Disable update alerts** unsubscribes that device. Future web app releases should update sw.js and its cache name so open tabs also detect the update through the service worker.
