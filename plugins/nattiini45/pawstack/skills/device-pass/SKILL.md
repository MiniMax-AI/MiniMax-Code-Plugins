---
name: device-pass
description: Load before testing on a phone, tablet or emulator. Get the window, touch only the test package, compare A/B, leave the device clean.
---
<!-- AUTO-GENERATED from skills/device-pass/SKILL.md — do not edit directly -->
# Device pass
1. Get the go and the window ("the phone is yours until ..."). A connected device is for what the latest message said, not for the last handoff's next step.
2. Name the one test package you may touch. Never the production app or the owner's data. Match the owner's form factor; a tablet emulator is not a phone.
3. Record the artifact: source SHA, version, package id, ABI, signature, hash, debug or release. Prove the installed build is that artifact; a dev launcher is not the app.
4. Route every input through the stored guard helper (screen unlocked, no call, your package in front). On a lock, a call or the owner using the device, stop; never unlock it. Before each input, name the screen change it should cause, then check that one change; a silent no-op otherwise looks like success.
5. Record the owner's data baseline, install over the existing build, and read back version and install time. Test fresh install, upgrade, restore, offline and the primary flow. Keep logcat and native crash dumps; reproduce a native crash before changing code.
6. Capture only your app's own view. Delete at once any capture that shows the owner's content.
7. State the conditions before measuring. Compare numbers only A/B on the same device and build in the same session.
8. If the device drops off, wait a bounded time, then stop device work and report what was and was not checked.
9. Remove test data, return to the home screen, shut down emulators and read `adb devices` back. Say "device free". A device verdict expires when the artifact changes.

**Reply:** build and package, what ran and what it showed, crash evidence, A/B numbers, what you left on the device, device free.
