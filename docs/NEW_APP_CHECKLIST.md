# Checklist: submitting an app to the App Store without a Mac

From the owner's first App Store submission, Bench of Rivals (December 2026).

It adds to `APP_STORE_STEPS.md`, which has LastCall's own setup. Where the two differ on submitting or replying to Apple, follow this one.

## LastCall specifics
- **Two purchases:** the free 7-day trial and LastCall Plus. Each needs adding for review, so the draft should list three items with the app.
- **Video:** show the location prompt, planning a journey, Remind me, the Live Activity and the widget, then the trial and the purchase. A reviewer is unlikely to be in London, so Notes must explain how to try a journey from elsewhere.
- **External services (answer 4):** the TfL Unified API for travel data, the Cloudflare Worker for the TfL proxy and alerts, Apple push, and StoreKit. Check the code before submitting.
- **Regional differences (answer 5):** journeys cover London only.
- **Protected material (answer 6):** TfL open data under its transport data terms, with the attribution it requires.

**For Claude:** guide the owner one page at a time, on iPad Safari, with short exact steps. Ask for a screenshot before each irreversible tap. Check every claim about the app against its code. Never ask for the Apple login, the `.p8` key or certificate files.

## 1. Before building
- Decide what is free and what is paid.
- Create the repository, app ID, signing profile, App Store Connect record and any in-app purchase.
- Check in App Store Connect > Business that the Paid Apps Agreement is Active, and what trader status says.
- Publish support and privacy pages. They must stay online during review.

## 2. Build and test
- Run the **iOS build** workflow in GitHub Actions, then add the new build to the TestFlight group by hand if it does not appear.
- Test on a real iPhone: sound, vibration, purchase, restore.
- **Record the review video before buying anything in TestFlight.** Afterwards the pack is owned, and no reliable reset was found for a normal Apple Account.

## 3. Review video (2-3 minutes)
Real iPhone, latest iOS, the exact build being submitted, Do Not Disturb on. Start on the Home Screen and show:
1. Launching the app and normal use.
2. Each main feature, briefly.
3. The locked content, the offer, the purchase, then the unlocked content.
4. Restore purchases.
5. If the app has them: sign-up, login, account deletion, and reporting and blocking of user content.

## 4. App Store Connect pages
| Page | What to do |
|---|---|
| Version page | Screenshots, description, keywords, support URL, copyright. The version and the build number are separate. Header image is optional. |
| Build | Add Build, choose the newest, Save. |
| App Review Information | Sign-in required off if there are no accounts. Paste the seven answers below into Notes. Attach the video. |
| Version release | Manual, to choose the launch day. The default was automatic. |
| App Information | Subtitle, category, content rights, age rating. |
| App Privacy | Privacy URL, data answers, then **Publish**. |
| Pricing and Availability | Price, countries, untick Mac and Vision Pro if untested. |
| In-app purchase | Price, description, review screenshot. |

## 5. The seven answers (put these in Notes before the first submission)
Apple asked for these under guideline 2.1, "Information Needed - New App Submission". Fill in every blank before pasting: sent messages cannot be edited.

```
1. SCREEN RECORDING
Attached. Recorded on a physical iPhone ___ running iOS ___. It starts with launching the app and shows ___.
2. PURPOSE AND AUDIENCE
What the app does, who it is for, the problem it solves and the value it gives.
3. SETUP AND ACCESS
Steps to each main feature and to the purchase. Demo login if there are accounts.
4. EXTERNAL SERVICES
Every service used: payments, login, data, analytics, AI. Say so if there are none.
5. REGIONAL DIFFERENCES
What changes by country, or that nothing does except price and currency.
6. REGULATED INDUSTRY OR PROTECTED MATERIAL
Not applicable, or the licences and evidence.
7. IN-APP PURCHASE
Name, type, price, exactly what it unlocks and what stays free.
```

## 6. Submit
1. Version page: **Add for Review**.
2. In-app purchase page: **Add for Review**. It is not included automatically.
3. Check the draft lists both items, then **Submit for Review**. Both should say Waiting for Review.

## 7. If Apple rejects it or asks a question
1. Distribution > App Review > the submission > **Reply to App Review**. Answer every point and attach files there.
2. Open the reply and check the text is complete, has no blanks and shows its attachments.
3. Put the same information in Notes on the version page, then **Save** and **Update Review**.
4. **Resubmit to App Review**, which stays grey until step 3 is done.
5. Do not cancel the submission: it goes to the back of the queue.

## 8. Launch
Install from the App Store itself, check the purchase price, add the store link to the website, then announce it.
