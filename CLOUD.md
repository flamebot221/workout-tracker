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

Finished workouts sync on login, workout completion, reconnection and manual sync. Each changed version is saved separately. The tracker displays the latest completion per date and workout day. Drafts, body metrics, diet, checklists and exercise increments stay local to the account. Theme is shared by the browser. The training plan and default weight targets remain common to all users.

The mobile OTP interface has been removed. No SMS provider is needed. Run `node cloud.test.js` and `node progression.test.js` for local regression checks. Live OAuth requires the provider setup above.
