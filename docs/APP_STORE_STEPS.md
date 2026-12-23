# LastCall on the iOS App Store: step-by-step checklist

> Before submitting, also read [`NEW_APP_CHECKLIST.md`](NEW_APP_CHECKLIST.md): the review video, Apple's seven questions and what to do if it is rejected.

Work top to bottom. Each step says **who** does it:
- **You**: needs your Apple account, money, signature or a Mac.
- **Claude**: code or files I prepare in this repo.

Never paste keys, passwords or certificates into a chat. Where a secret is needed, you put it straight into Cloudflare or GitHub yourself.

Typical timeline: Apple enrolment takes 1–2 days, building takes 2–3 days, TestFlight testing a few days, and review 1–3 days.

---

## Phase 0: Decide three things (You, 5 min)

- [x] **Mac or no Mac?** → **No Mac: Path B (GitHub cloud build).** Ignore every "Path A" step.
- (original choice) Building for iOS needs Xcode, which only runs on macOS.
  - **Path A:** you have a Mac (macOS 14.5 or later) → you build in Xcode.
  - **Path B:** no Mac → GitHub builds it for you in the cloud.
- [ ] **Individual or organisation account?**
  - **Individual:** quickest. Your **legal name** shows as the seller on the App Store.
  - **Organisation:** shows a company name. Needs a registered company and a free D-U-N-S number (that alone can take up to 2 weeks).
- [ ] **Free or paid?** Recommendation: free. Paid needs extra tax and bank forms (Phase 3).

---

## Phase 1: Apple Developer account (You, about 30 min plus 1–2 days waiting)

1. [ ] **Turn on two-factor authentication for your Apple Account.**
   - On iPhone: Settings → your name → Sign-In & Security → Two-Factor Authentication.
   - Or online at https://account.apple.com.
2. [ ] **Enrol in the Apple Developer Program.** It costs US$99 a year (£79 in the UK).
   - **Easiest:** install the **Apple Developer** app (https://apps.apple.com/app/apple-developer/id640199958), tap **Account → Enroll Now**, then follow the identity check and pay in the app.
   - **Or on the web:** https://developer.apple.com/programs/enroll/ → Start your enrollment.
   - **Organisation only:** look up or get your D-U-N-S number first at https://developer.apple.com/enroll/duns-lookup/.
3. [ ] Wait for the "Welcome to the Apple Developer Program" email.
4. [ ] Check you can sign in to:
   - https://developer.apple.com/account
   - https://appstoreconnect.apple.com

---

## Phase 2: Build machine (You)

### Path A: you have a Mac
1. [ ] Install **Xcode** from the Mac App Store: https://apps.apple.com/app/xcode/id497799835 (about 10 GB).
2. [ ] Open Xcode once and accept the licence. When it asks, install the **iOS** platform.
3. [ ] Xcode → Settings → **Accounts** → **+** → Apple Account → sign in with your developer account.
4. [ ] Install Node.js LTS from https://nodejs.org (needed for Capacitor).
5. [ ] Install Git if asked. Typing `git` in Terminal prompts for it.

### Path B: no Mac (GitHub Actions cloud build)
Do Phase 4 step 4 (the App Store Connect API key) first, then:
1. [ ] Open https://github.com/brijeshgor-cpu/lastcall/settings/secrets/actions → **New repository secret**.
2. [ ] Add these four secrets. The names must match exactly:

   | Secret name | Value |
   |---|---|
   | `ASC_KEY_ID` | the API key's **Key ID** (10 characters) |
   | `ASC_ISSUER_ID` | the **Issuer ID** shown above the keys list (a long ID with dashes) |
   | `ASC_KEY_P8` | the whole contents of the downloaded `AuthKey_XXXX.p8` file, including the `-----BEGIN PRIVATE KEY-----` and `-----END PRIVATE KEY-----` lines |
   | `APPLE_TEAM_ID` | your **Team ID** (10 characters, from https://developer.apple.com/account → Membership details) |

   On iPhone, open the .p8 file in the **Files** app (it opens as text), then Select All → Copy. Or open it with a text editor app.
3. [ ] Signing certificates are created automatically by the build using that API key, so there's nothing else to upload.

> Alternative to GitHub: **Codemagic** (https://codemagic.io) has a free tier and a guided setup for Capacitor apps.

---

## Phase 3: App Store Connect setup (You, about 20 min)

1. [ ] Go to https://appstoreconnect.apple.com → **Business**, then accept the latest **Apple Developer Program License Agreement** if prompted.
   - **Free app:** nothing else needed here.
   - **Paid app:** also complete the **Paid Apps Agreement**, the **tax forms** (UK residents: W-8BEN), and **bank account** details.
2. [ ] **EU trader status (Digital Services Act).** Your user name (top right) → **Business** → **Trader status**.
   - **"Trader"** (you make money from it) → your address, phone and email are **shown publicly** on EU store pages.
   - **"Not a trader"** (a free hobby app with no income) → nothing is shown.
   - If you aren't sure, you can leave the EU out of the countries you sell in (Phase 9).

---

## Phase 4: Identifiers and keys (You, about 15 min, after Claude gives you the Bundle ID)

1. [ ] **Register the App ID:** https://developer.apple.com/account/resources/identifiers/list → **+** → **App IDs** → **App**.
   - **Description:** `LastCall`
   - **Bundle ID (Explicit):** `io.github.brijeshgorcpu.lastcall`. It can never be changed later.
   - **Capabilities to tick:** **Push Notifications** and **App Groups**. App Groups lets the widget and Live Activity share data with the app.
2. [ ] **Create the App Group:** same page → switch the top-right filter to **App Groups** → **+** → ID `group.<your bundle id>`. Then edit the App ID from step 1 and assign this group to it.
3. [ ] **Push notification key (APNs)**, for line-suspension alerts sent by the Worker:
   - https://developer.apple.com/account/resources/authkeys/list → **+** → name it `LastCall push` → tick **Apple Push Notifications service (APNs)** → Continue → Register.
   - **Download the .p8 file. Apple only lets you download it once.** Keep it somewhere safe, such as a password manager.
   - Note the **Key ID** and your **Team ID** (top right of the developer site).
   - Later, when I say so, open the Cloudflare dashboard → your Worker → Settings → Variables and Secrets. Add the secrets `APNS_KEY` (the .p8 contents), `APNS_KEY_ID` and `APNS_TEAM_ID`. Never paste these into chat.
4. [ ] **App Store Connect API key** (only for Path B, the cloud build):
   - https://appstoreconnect.apple.com/access/integrations/api → **Team Keys** → **+**
   - Name `LastCall CI`, access **Admin** → Generate. Admin is needed so the build can create the signing certificate for you.
   - If you see **Request Access** instead of keys, tap it and accept. Only the Account Holder can do this.
   - Download the .p8 (once only), and note the **Issuer ID** and **Key ID** → put them into GitHub secrets (Phase 2, Path B).
5. [ ] **Create the app record:** https://appstoreconnect.apple.com/apps → **+** → **New App**.
   - **Platform:** iOS
   - **Name:** `LastCall`. If it's taken, try `LastCall: Last Train Home`.
   - **Primary language:** English (U.K.)
   - **Bundle ID:** pick the one from step 1.
   - **SKU:** `lastcall-ios-1` (any unique text; customers never see it).
   - **User access:** Full Access.

---

## Phase 5: Privacy policy and support page (Claude writes, You check, 10 min)

- [ ] **Claude:** add `privacy.html` and `support.html` to the GitHub Pages site. They cover what's stored on the phone, that your location never leaves the device except as a journey search to TfL, what the alerts server receives, and that there's no tracking and no ads.
- [ ] **You:** read both and confirm they're accurate. Their URLs go in the store listing.

---

## Phase 6: TfL (You, 10 min)

1. [ ] Sign in at https://api-portal.tfl.gov.uk and register LastCall as a product or app if it isn't already. Your existing key keeps working.
2. [ ] Read the transport data terms: https://tfl.gov.uk/corporate/terms-and-conditions/transport-data-service. In short: say "Powered by TfL Open Data", don't use TfL logos or roundels, and don't suggest TfL endorses the app.

---

## Phase 7: Build the iOS app (mostly Claude)

**Claude does, in this repo:**
- [ ] Add Capacitor and an `ios/` project that wraps the existing app, so the website and the app share one codebase.
- [ ] **Native reminders:** on-device scheduled notifications that work with no signal and no server, replacing web push in the app.
- [ ] **Line-suspension alerts** through Apple push (the Worker sends via APNs using your Phase 4 key).
- [ ] **Keep screen on** (native) and the **location permission wording**.
- [ ] **Live Activity:** a leave-by countdown on the Lock Screen and in the Dynamic Island.
- [ ] **Home Screen widget:** favourite lines plus the countdown.
- [ ] App icon (all sizes) and a launch screen.
- [ ] Encryption setting `ITSAppUsesNonExemptEncryption = NO` (the app only uses standard HTTPS), so you aren't asked about export compliance on every upload.
- [ ] Path B only: a GitHub Actions workflow that builds and uploads to TestFlight.

**You do:**
- [ ] **Path A:** on the Mac:
  1. `git clone https://github.com/brijeshgor-cpu/lastcall`
  2. `cd lastcall && npm install && npx cap sync ios`
  3. `npx cap open ios`
  4. In Xcode: select the **App** target → **Signing & Capabilities** → tick **Automatically manage signing** → choose your **Team**.
  5. Choose **Any iOS Device** → **Product → Archive** → **Distribute App** → **App Store Connect** → Upload.
- [ ] **Path B:** open https://github.com/brijeshgor-cpu/lastcall/actions/workflows/ios.yml → **Run workflow** → keep "Upload to TestFlight" ticked → **Run workflow**.
  - A green tick after about 10–20 min means the build was uploaded.
  - A red cross means it failed: tell me and I'll read the log.

---

## No Mac: what's different

- Every build runs on GitHub's Macs. You never need Xcode.
- **There's no simulator.** You test on your iPhone and iPad through TestFlight. Each test round takes about 20–40 min: build → Apple processing → install.
- Claude can read the build logs and fix compile errors directly, so most iterations need nothing from you except testing.
- GitHub's macOS build minutes are free for public repositories, and this repo is public.
- Swift Playgrounds on iPad can publish apps, but it can't build widgets or Live Activities, so it isn't used here.

## Phase 7b: LastCall Plus in-app purchases (You, about 30 min)

The model: a **free** app with a **7-day free trial**, then **LastCall Plus for £1.99, paid once**.
- **Plus unlocks:** Remind me, up to 3 home stations, and quicker-route warnings.
- **Always free:** the last-train time, the journey, line status and "I'm leaving now".
- The website stays fully free for now.

1. [ ] **Paid Apps Agreement.** Go to https://appstoreconnect.apple.com → your name → **Business** → **Paid Apps** → Set up.
   - **Tax:** add the **U.S. Form W-8BEN** (UK individual: no US tax ID needed; claim the UK–US treaty, article 12, 0%).
   - **Bank account:** add your UK bank details.
   - **Status:** wait until it shows **Active**. This can take a day. In-app purchases can't be tested until then.
2. [ ] **Small Business Program** (Apple's commission drops from 30% to 15%): https://developer.apple.com/app-store/small-business-program/ → Enroll.
3. [ ] **Trader status:** if you'll sell in the EU, choose **Trader**; your contact details then show on EU store pages. Otherwise release in the UK only (Phase 9 → Availability).
4. [ ] **Create the free trial purchase:** App Store Connect → your app → **Monetization → In-App Purchases** → **+**
   - **Type:** **Non-Consumable**
   - **Reference Name:** `Free 7-day trial`
   - **Product ID:** `io.github.brijeshgorcpu.lastcall.trial7` (exactly this)
   - **Price:** **Free** (the £0.00 / Free price point)
   - **Localization (English U.K.):**
     - **Display Name:** `7-Day Free Trial`
     - **Description:** `Try LastCall Plus free for 7 days. Nothing to pay.`
   - **Review screenshot:** use `docs/mockups/plus-sheet.png` (a screenshot of the Plus screen).
   - **Review notes:** `Starts a 7-day free trial of LastCall Plus (App Review Guideline 3.1.1, free non-consumable trial). After 7 days the user can buy LastCall Plus once.`
5. [ ] **Create LastCall Plus:** **+** again
   - **Type:** **Non-Consumable**
   - **Reference Name:** `LastCall Plus`
   - **Product ID:** `io.github.brijeshgorcpu.lastcall.plus` (exactly this)
   - **Price:** **£1.99** (choose United Kingdom as the base country; Apple sets other countries' prices)
   - **Family Sharing:** On (optional, and people like it)
   - **Display Name:** `LastCall Plus`
   - **Description:** `Reminders, up to 3 home stations and quicker-route warnings. Pay once.`
   - **Review screenshot:** the same `docs/mockups/plus-sheet.png`.
6. [ ] Both purchases show **Ready to Submit**. They're submitted together with the first app version (Phase 10: tick them on the version page under **In-App Purchases and Subscriptions**).
7. [ ] **Sandbox tester, to try purchases on TestFlight without paying:** Users and Access → **Sandbox** → **Test Accounts** → **+**. Use an email you don't use for an Apple Account; a +tag address such as `you+sandbox@...` works.
   - Note: in TestFlight builds, purchases are always free test purchases anyway.

## Phase 8: TestFlight (You, a few days)

1. [ ] Install **TestFlight** on your iPhone: https://apps.apple.com/app/testflight/id899247664
2. [ ] In App Store Connect → your app → **TestFlight**, wait for the build to finish "Processing" (10–30 min).
3. [ ] Under **Internal Testing**, create a group, add yourself, and select the build. The invite arrives in TestFlight.
4. [ ] Test properly:
   - plan a journey
   - Remind me (lock the phone and wait for the alert)
   - I'm leaving now
   - the Live Activity on the Lock Screen
   - the widget
   - flight mode (does the saved plan still work?)
   - night-time journeys
5. [ ] Report anything wrong to me, and I'll fix it and you upload a new build.
6. [ ] Optional: friends can test via **External Testing**. That needs a short Apple check (about a day) and the privacy policy URL.

---

## Phase 9: Store listing (You fill in, Claude drafts the text, about 1 hour)

In App Store Connect → your app → the **iOS App** version page (1.0 Prepare for Submission):

- [ ] **Screenshots:** iPhone 6.9" (1320 × 2868 px), 3–10 images. **Claude** generates these. Spec: https://developer.apple.com/help/app-store-connect/reference/screenshot-specifications
- [ ] **Promotional text, Description, Keywords** (100 characters, comma-separated). **Claude** drafts them.
- [ ] **Support URL:** `https://brijeshgor-cpu.github.io/lastcall/support.html`
- [ ] **Copyright:** `<year> <your name>`
- [ ] **Build:** pick the TestFlight build you tested.
- [ ] **App Review Information:**
  - your contact details (only Apple sees these)
  - "Sign-in required": **No**
  - Notes for the reviewer (**Claude** drafts them), e.g. "Plan from any London station to Harrow-on-the-Hill. Tap Remind me to see native notifications; the Live Activity appears on the Lock Screen."
- [ ] On the app's **App Information** page:
  - **Category:** Navigation (secondary: Travel)
  - **Subtitle**, e.g. "Know when to leave"
  - **Age Rating:** answer the questionnaire. The app has no mature content; the result should be 4+.
- [ ] **App Privacy** page → Get Started:
  - "Data used to track you": **No**
  - Data collected: **Coarse/Precise Location**? **No**. It's sent to TfL only to plan the journey, not collected by you.
  - If background alerts are on, choose **Identifiers → Device ID**, "App Functionality", **not linked** to identity.
  - Guide: https://developer.apple.com/app-store/app-privacy-details/
- [ ] **Pricing and Availability:**
  - **Price:** Free.
  - **Availability:** all countries, or only the United Kingdom. It's a London app, and UK-only avoids the EU trader question.

---

## Phase 10: Submit for review (You, 5 min, then 1–3 days)

1. [ ] On the version page → **Add for Review** → **Submit to App Review**.
2. [ ] Watch for email. If it's **rejected**:
   - Read the message in App Store Connect → **App Review**.
   - Paste me the text. It's not secret.
   - The most likely one is **4.2 Minimum Functionality** ("feels like a website"). The answer is to point to the native notifications, Live Activity and widget. I'll draft the reply, or the fix.
3. [ ] When it's approved: if you chose "Manually release", tap **Release This Version**.

Guidelines, worth a skim: https://developer.apple.com/app-store/review/guidelines/

---

## Phase 11: After launch

- [ ] **Updates:** I change the code → you Archive/Upload (Path A) or run the workflow (Path B) → new version in App Store Connect → submit. Small updates usually pass review within a day.
- [ ] **Renew the developer membership yearly.** If it lapses, the app is removed from the store.
- [ ] **Usage and crashes:** App Store Connect → **Analytics**, and Xcode → **Organizer → Crashes**.
