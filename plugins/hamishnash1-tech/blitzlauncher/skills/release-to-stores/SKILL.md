---
name: release-to-stores
description: Submit an iOS or Android app to the App Store, TestFlight, Google Play or Firebase App Distribution - signing, the build, the upload and the paperwork. Use when the user mentions the App Store, TestFlight, Google Play, the Play Store, an app review, an upload, a build that has to reach real users, a signed build, or a release.
---

# Release to the stores

This is the mobile half of shipping. The web half lives in `ship-app`; both
share the same state file, so run `blitzlauncher_status` first and work from what
is already recorded.

## Standing rules

1. **Signing identities and keystores are credentials.** Name the file, never
   the password. Never put a keychain password, an API key or a service
   account JSON into a chat message, a log, or a workflow file.
2. **A build that leaves the machine is public.** Uploading to TestFlight or a
   Play track makes the binary downloadable. Confirm with the user before the
   upload, not after.
3. **Apple and Google review every app.** You can get the build ready and
   submitted. You cannot get it approved. Say so plainly, in the user's words.
4. **Do not hand-roll a signing setup.** Use the documented path - `fastlane`
   for both stores, `xcrun altool` and `notarytool` for Apple. If the project's
   signing is bespoke, record it as a manual step.

## Decide the surface first

`blitzlauncher_plan` tells you which mobile surfaces exist and their flavour:

- **Native (Xcode)** - build with `xcodebuild`, sign with a development or
  distribution identity, upload with `fastlane` or `altool`.
- **Native (Gradle)** - build the AAB with the Gradle wrapper, sign with an
  upload key, upload with `fastlane supply`.
- **Expo** - `eas build` and `eas submit` if the project has an Expo account,
  otherwise the native paths still work.
- **Flutter** - `flutter build ipa` / `flutter build appbundle`, then upload
  the artefact.
- **Capacitor / Ionic** - build the web app, then the native project Capacitor
  generates around it.

## The order

### 1. Make sure the project builds

Run `blitzlauncher_run` with `stores.ios-builds` or `stores.android-builds`. Fix
what it reports before anything else. A build that does not compile cannot be
uploaded, and a failed upload tells you nothing useful.

### 2. Sorting out signing

**iOS.** The check `stores.ios-signing` reports how many codesigning
identities exist. Zero means the owner has not enrolled in the Apple Developer
Program. That is a human step - it costs $99 a year, it is a legal agreement,
and only the account holder can accept it. Relay the enrolment URL and wait.

**Android.** The check `stores.android-signing` looks for an upload keystore.
Generating one creates a credential, so ask first. Then keep it out of git and
note where it lives:

```
keytool -genkeypair -v -keystore android/app/upload-keystore.jks \
  -keyalg RSA -keysize 2048 -validity 10000 -alias upload
```

### 3. Get the app store accounts in place

These are human steps. The engine returns them with the exact URL:

- **Apple Developer Program** - https://developer.apple.com/programs/enroll/
  Then create an App Store Connect API key at
  https://appstoreconnect.apple.com/access/integrations/api
  (Admin access, "App Manager" role). The engine reads three values:
  `APP_STORE_CONNECT_API_KEY` (the .p8 file), `APP_STORE_CONNECT_API_KEY_ID`
  and `APP_STORE_CONNECT_API_ISSUER_ID`.
- **Google Play Console** - https://play.google.com/console ($25 once, plus
  the one-off registration fee per developer account). Then create a service
  account, grant it release management, download the JSON key and point
  `PLAY_STORE_SERVICE_ACCOUNT_JSON` at it.

Never ask the user to paste a .p8 file or a service account JSON into the chat.
Tell them where to put it on disk and what to call it.

### 4. Upload

- **TestFlight** - `blitzlauncher_run stores.ios-testflight`. It writes
  `fastlane/Fastfile` if there is not one, then runs `fastlane ios beta` when
  the API key is in the environment. The build lands in TestFlight and
  becomes installable by testers.
- **Google Play** - `blitzlauncher_run stores.android-play` runs `fastlane supply`
  against the internal track when the service account key is present. The
  internal track is a closed test that reaches real devices without a public
  listing.
- **Firebase App Distribution** - `blitzlauncher_run stores.firebase-distribution`
  writes `firebase.json` and a GitHub Actions workflow. It is the fastest way
  to get a build onto real phones without touching either store, and it is a
  good first target for a new app.

### 5. The paperwork

`blitzlauncher_run legal.store-compliance` writes `STORE.md` - the pre-submission
checklist for both stores, including the privacy answers, the account-deletion
requirement, In-App Purchase for digital goods on iOS, Play Billing for
digital goods on Android, and the age rating.

**iOS:** In-App Purchase is mandatory for digital goods. A Stripe checkout
link inside an iOS app will be rejected. Use StoreKit or RevenueCat for
subscriptions and consumables, and Stripe only for physical goods and
services. If the app sells digital content on iOS, wire RevenueCat.

**Android:** the same rule applies through Play Billing for digital goods.

### 6. Submit

TestFlight and the Play internal track are where a first release belongs. They
need no review and they reach real users.

The public App Store and Play Store listings are a separate, human act. The
engine returns it as a manual step: create the version, attach the build, fill
in the description, keywords, support URL and privacy URL, then submit for
review. Expect one to three days for Apple, and a few hours to a few days for
Google.

## After the release

Call `blitzlauncher_run stores.firebase-distribution` or wire the release workflow
so every tagged commit ships. Then update the dashboard so the owner can see
the build that is live.
