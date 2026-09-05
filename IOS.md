# ActiveApps CRM — iOS

The CRM ships on iPhone two ways. Both are the live web app 1:1 — same login,
same Supabase data, every feature, light and dark theme.

## 1. Install today — Home Screen app (PWA, no build)

1. On the iPhone, open **https://crm.activeapps.io** in **Safari**.
2. Tap **Share → Add to Home Screen → Add**.

The CRM installs with the ActiveApps icon and launches full-screen. Updates
are automatic: every production deploy is live on the next launch.

## 2. Native app — Capacitor Xcode project

`ios/` is a complete Capacitor 8 Xcode project (`appId com.activeapps.crm`,
Swift Package Manager, no CocoaPods) that wraps the built web app in a
WKWebView shell, with what a web page cannot do on its own:

- **Brand assets** — 1024×1024 icon and navy splash screens in
  `ios/App/App/Assets.xcassets` (regenerate from `public/aa-logo.png` if the
  brand changes); native splash auto-hides after 1.5 s.
- **Status bar follows the theme** (`src/lib/theme.ts`).
- **Exports open the share sheet** — Export PDF / CSV and attachment
  downloads write the file to the app's cache and hand it to iOS
  (`src/lib/download.ts`): Save to Files, AirDrop, Mail, Quick Look. In a
  browser the same code downloads as before.
- **External links open the in-app browser** with a Done button rather than
  bouncing to Safari (`src/lib/native.ts`).
- **Store compliance pre-answered** — photo-library and camera purpose
  strings, `ITSAppUsesNonExemptEncryption = false`, arm64 only.

The web build is **bundled** (`capacitor.config.ts` → `webDir: dist`), which is
what App Review expects. Every change to the web app reaches the iOS app
through a new build — and the build is automatic (section 3).

### Build & run on a Mac (Xcode 15+)

```bash
node -v                      # v20+ — install from nodejs.org or `brew install node`
git clone https://github.com/tal-ui/ActiveApps-CRM-3.0.git
cd ActiveApps-CRM-3.0
npm ci
npm run ios:sync             # builds the web app and syncs it into ios/
npm run ios:open             # opens ios/App/App.xcodeproj in Xcode
```

In Xcode: App target → *Signing & Capabilities* → choose your team → pick a
simulator or a plugged-in iPhone → **Run**.

**`npm error could not determine executable to run`** — run from the cloned
folder (`ls package.json` must work), after `npm ci`, on Node 20+.

## 3. Ship — Xcode Cloud builds every push to `main` into TestFlight

Apple builds the app on its own Macs from this GitHub repo, signs it with a
certificate it manages, and uploads to TestFlight. Nothing to install, no
certificates to export. The repo already carries what Xcode Cloud needs:

| Piece | Where | Does |
|---|---|---|
| Shared scheme `App` | `ios/App/App.xcodeproj/xcshareddata/xcschemes/App.xcscheme` | Xcode Cloud can only build shared schemes |
| `ci_post_clone.sh` | `ios/App/ci_scripts/` | Installs Node 22, `npm ci`, `npm run build`, `npx cap sync ios` — the web build and the generated native files git does not carry; resolves Swift packages if no `Package.resolved` is committed |
| `ci_pre_xcodebuild.sh` | `ios/App/ci_scripts/` | Stamps the marketing version from `package.json` and the build number from Xcode Cloud's `CI_BUILD_NUMBER`; injects the team if the project has none |

### One-time setup — a Mac session of about an hour

Apple requires the first Xcode Cloud workflow to be created in Xcode. After
this, everything is done on the web in App Store Connect.

**Prerequisites:** [Apple Developer Program](https://developer.apple.com/programs/)
membership ($99/year); Admin or App Manager role in App Store Connect; admin
rights on the GitHub organisation `tal-ui`.

1. **App record.** [App Store Connect](https://appstoreconnect.apple.com) →
   My Apps → **+** → New App: platform iOS, name *ActiveApps CRM*, bundle ID
   `com.activeapps.crm` (if it is not offered, register it first at
   developer.apple.com → Certificates, Identifiers & Profiles → Identifiers),
   SKU `aa-crm`, full access.
2. **Open the project.** On the Mac, from the cloned repo:
   `npm ci && npm run build && npx cap sync ios && npx cap open ios`. Let Xcode
   finish resolving packages (bottom bar).
3. **Team.** App target → *Signing & Capabilities* → *Automatically manage
   signing* on → choose the team. (This writes `DEVELOPMENT_TEAM` into the
   project file.) Product → Scheme → Manage Schemes: confirm *App* is
   **Shared**.
4. **Workflow.** Product → **Xcode Cloud** → **Create Workflow…** → select
   the *App* product → **Edit Workflow**:
   - Name: *TestFlight from main*.
   - Start Conditions: **Branch Changes** → `main`.
   - Environment: *Xcode — latest release*, *macOS — latest*.
   - Actions: **Archive** → platform *iOS* → Deployment Preparation
     **TestFlight and App Store** (not "Internal Testing Only", so the same
     build can later be submitted).
   - Post-Actions: **TestFlight Internal Testing** → create the group
     *ActiveApps team*.
   - Save.
5. **Grant access to the source.** Xcode asks to connect GitHub: sign in,
   install Apple's *Xcode Cloud* GitHub App on `tal-ui/ActiveApps-CRM-3.0`
   (only that repository), then **Next** — Xcode Cloud finds the app record
   from step 1 → **Complete** → **Start Build**.
6. **Commit what Xcode generated**, so future builds are fully unattended:
   ```bash
   git add ios/App/App.xcodeproj/project.pbxproj \
           ios/App/App.xcodeproj/project.xcworkspace/xcshareddata/swiftpm/Package.resolved
   git commit -m "iOS: team and resolved packages from the first Xcode Cloud setup"
   git push
   ```
   (If the first cloud build ran before this commit, its log ends with the
   generated `Package.resolved` — the same file.)

### Everything after that is web

App Store Connect → the app → **Xcode Cloud** tab: builds and their logs,
**Start Build** for a manual run, **Manage Workflows** to change the trigger
or the Xcode version.

**TestFlight.** TestFlight tab → Internal Testing → *ActiveApps team* → add
testers by Apple ID email (they must be users in *Users and Access*; up to
100, no review needed). Testers install the **TestFlight** app, accept the
email, install the CRM. Every new build notifies them.

**On-device checklist for the first build:**
- Sign in; dashboard loads.
- Start and stop the timer.
- Attachments → Add: the photo-library / camera prompt shows the purpose text.
- Toggle light/dark: the status bar text flips.
- Rotate to landscape: content respects the safe areas. If the top inset looks
  doubled (a status-bar-height gap above the header), remove
  `ios.contentInset: "always"` from `capacitor.config.ts` — the CSS safe-area
  padding in `Layout.tsx` already covers it.
- Monthly Summary → Export PDF, and a list → Export CSV: the share sheet
  opens with the file.
- Invoice → Preview (Green Invoice): the document opens in-app; an external
  link opens the in-app browser with a Done button.

**Updating.** Push to `main` → Xcode Cloud builds → TestFlight, automatically.
For a feature release, bump `"version"` in `package.json` (the build number is
automatic and always increases). Xcode Cloud includes 25 compute hours a
month; a build takes 10–15 minutes. If a build per push is too much, change
the start condition to **Tag Changes** matching `ios-*` and tag releases.

### App Store submission

1. Request **Unlisted App Distribution** if the app is for one company's staff
   (see `docs/app-store/metadata.md`) — same review, not searchable.
2. App Store Connect → the app → App Information: privacy policy URL
   **https://crm.activeapps.io/privacy**, category Business.
3. Pricing: Free.
4. App Privacy: the data-type answers in `docs/app-store/metadata.md`.
5. The version page: description, keywords, support URL, screenshots from
   `docs/app-store/screenshots/` (generated by `npm run screenshots:appstore`
   with a member's login; review them before uploading), App Review
   Information with the demo login from `docs/app-store/review-notes.md`.
6. Select the Xcode Cloud build → **Add for Review** → **Submit**. First
   reviews usually take 1–3 days.

### Troubleshooting a cloud build

Logs: App Store Connect → Xcode Cloud → the build → **Logs**.

| Log says | Cause → fix |
|---|---|
| `node: command not found` / `npm: command not found` | `ci_post_clone.sh` did not run: it must be executable (`git ls-files -s ios/App/ci_scripts` shows `100755`) and start with `#!/bin/sh` |
| `path '…/node_modules/@capacitor/…' does not exist` | `npm ci` failed earlier in the same log — read up |
| `Build input file cannot be found: …/App/public` (or `config.xml`, `capacitor.config.json`) | `npx cap sync ios` did not run or failed |
| No scheme named `App` / no product found | The scheme is not shared — `App.xcscheme` must be under `xcshareddata` |
| `a resolved file is required when automatic dependency resolution is disabled` / out-of-date resolved file | Commit `Package.resolved` from the Mac session, or delete the stale one and push: `ci_post_clone.sh` regenerates it and prints it — commit that |
| `requires a development team` | `DEVELOPMENT_TEAM` is not in the project and `CI_TEAM_ID` was empty: do step 3 of the setup and commit `project.pbxproj` |
| Cannot access the repository | The Xcode Cloud GitHub App is not installed on `tal-ui/ActiveApps-CRM-3.0` |
| TypeScript errors | `npm run build` type-checks; fix on `main` like any web deploy |

## 4. Live-content mode (optional, not for the store)

To have the native shell always show the latest deploy without a new build,
add `server: { url: "https://crm.activeapps.io" }` to `capacitor.config.ts`.
App Review expects bundled assets; keep this for internal TestFlight use.
