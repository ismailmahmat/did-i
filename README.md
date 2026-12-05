# Did I? — setup guide

One tap to remember you did it. Home screen widget (iPhone + Android) and family sharing.

## 1. Make the project
```
npx create-expo-app@latest did-i --template blank
cd did-i
```
Copy every file from this folder into it (replace App.js and app.json).

## 2. Install packages
```
npx expo install @react-native-async-storage/async-storage expo-haptics expo-widgets @expo/ui expo-dev-client expo-splash-screen @supabase/supabase-js react-native-url-polyfill react-native-purchases expo-notifications
```

## 3. Set up Supabase (free) — for family sharing
1. Go to supabase.com → New project.
2. **SQL Editor** → New query → paste everything from `supabase/schema.sql` → **Run**.
3. **Authentication → Sign In / Providers** → turn on **Allow anonymous sign-ins**.
4. **Project Settings → API**: copy the Project URL and the anon (or publishable) key.
5. Copy `.env.example` to `.env` and paste them in.

Without step 3 the app still works, but family sharing will show an error.
Without a `.env` the app works on its own; the 👨‍👩‍👧 button says sharing isn't connected.

## 3b. Set up Pro (in-app purchases)
Free = 3 buttons. **Pro** = unlimited buttons + daily reminders + creating a family (joining a family is always free).
Prices: **$2.99/month** or **$14.99 lifetime**.

**App Store Connect** (appstoreconnect.apple.com)
1. Business → sign the **Paid Apps Agreement** and add bank + tax info (purchases don't work without it).
2. Your app → Subscriptions → create a group "Did I? Pro" → add an auto-renewable subscription
   Product ID `didi_pro_monthly`, 1 month, $2.99.
3. Your app → In-App Purchases → add a **Non-Consumable**, Product ID `didi_pro_lifetime`, $14.99.

**Google Play Console** (later, for Android): same two products with the same IDs
(a subscription `didi_pro_monthly` and an in-app product `didi_pro_lifetime`).

**RevenueCat** (free to start; check revenuecat.com/pricing)
1. revenuecat.com → new project → add an **Apple App Store** app with bundle ID `com.mahamatism.didi`
   (follow its steps to connect App Store Connect).
2. Product catalog → **Entitlements** → create one called exactly `pro`, attach both products.
3. **Offerings** → the `default` offering → add a **Monthly** package (`didi_pro_monthly`)
   and a **Lifetime** package (`didi_pro_lifetime`).
4. API keys → copy the Apple public key (starts with `appl_`) into `.env` as `EXPO_PUBLIC_RC_IOS_KEY`.

Testing: in development builds, Pro is unlocked until the RevenueCat keys are in `.env`.
Once they are, test real purchases with a **Sandbox** tester (App Store Connect → Users and Access → Sandbox).

## 4. Build and run on your phone
Widgets don't work in Expo Go, so make a development build:
```
npm install -g eas-cli
eas login
eas build:configure
eas device:create                                   # iPhone only: register your phone
eas build --profile development --platform ios      # or --platform android
```
Install the build, then run `npx expo start` and open it.

Add the widget:
- **iPhone (iOS 17+)**: long-press the home screen → ＋ → search "Did I?".
- **Android**: long-press the home screen → Widgets → "Did I?".

The widget shows your first 4 buttons.

## 5. Publish
```
eas build --profile production --platform ios
eas submit --platform ios
eas build --profile production --platform android
eas submit --platform android
```
Store text, keywords, privacy answers and the screenshot plan are in `store/STORE_LISTING.md`.
Host `store/PRIVACY.md` somewhere public (GitHub Pages is free) and put its link in both stores.
The privacy page is live at https://ismailmahmat.github.io/did-i/privacy (from docs/). It is already linked in
`components/Paywall.js` (`PRIVACY_URL`) — Apple checks that the Pro screen links to it.
In App Store Connect, attach both Pro products to the app version before you submit it for review.

## Files
- `App.js` — the app
- `components/FamilySheet.js` — family screen (create / join / invite / leave)
- `components/Paywall.js` — the Pro screen
- `lib/pro.js` — Pro purchases (RevenueCat)
- `lib/supabase.js` — online connection
- `lib/widget.js` — talks to the home screen widget
- `widgets/DidIWidget.ios.js` / `.android.js` — the widgets
- `supabase/schema.sql` — the database
- `assets/` — icon, Android icon, splash
- `store/` — listing text and privacy policy
