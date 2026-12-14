# Mobile apps: bugs found during phone testing

Device: realme 6 (Android 11). Backend: local server against the production database.
Testing done on 2026-12-04 (several sessions). Live test order: FOD-1566343 (Butter Naan ₹45, Cash on Delivery).

**Live order result:** FOD-1566343 went through the whole flow on phones: placed, accepted, ready, rider offer accepted, reached pickup, pickup OTP, picked up, reached drop, drop OTP (2998, pushed to customer), cash ₹45 collected, delivered. All backend calls returned 200, and push notifications reached customer and rider at each step. At the drop the cash amount was shown correctly (₹45.00), so D4 only affects the incoming offer popup.

Status key: FIXED = changed in code and checked on the phone, OPEN = not fixed yet, CHECK = seen once, needs confirming, DATA = wrong or missing data in admin, not a code bug.

## User app (com.hungryman.user)

| # | Status | Bug | Where seen |
|---|---|---|---|
| U9 | FIXED | Login impossible: the app asked for a 6-digit OTP but the backend sends 4 digits, so Verify never worked. OTP length set to 4 in `LoginScreen.js`. | Login |
| U10 | FIXED | Category page search box: typed text was cut off at the top (Android TextInput default padding). Fixed in `components/browse/CategoryParts.js`. | Category page |
| U1 | OPEN | Restaurant menu content goes under the Android navigation bar. The ADD button of the last visible item sits on top of the system Back button, so tapping ADD can press Back. | Restaurant menu page |
| U7 | OPEN | Orders tab: "Rate restaurant & delivery" link at the bottom of the card is half hidden behind the bottom tab bar (same safe-area/padding issue as U1). | Your Orders |
| U11 | OPEN | When scrolling, content shows behind the status bar (the clock/battery strip at the top). | Restaurant page |
| U3 | OPEN | Search screen: search box text clipped at the top (input text not vertically centred). Same cause as U10, but on the main search screen. | Search screen |
| U2 | OPEN | Distance differs between screens for the same restaurant: 0.2 km in search results, 1.4 km on the restaurant page. | Search, then Corporate Kitchen |
| U12 | OPEN | Rating (4.8) is shown twice on the restaurant page. Might be intentional design; needs a decision. | Restaurant page |
| U6 | CHECK | After the order was already delivered, opening the app showed an old in-app banner "Delivery partner assigned … FOD-1566343". Old notifications seem to replay on app start. | App start |
| U4 | CHECK | Cart shows only "Total ₹45" with no bill breakdown (delivery fee / taxes). Probably a result of B1. | Cart |
| U13 | OPEN | Restaurant page first requests the restaurant by name (`the-royal-maratha`), gets 404, then loads it by ID. Works, but every visit makes one wasted request. | Backend log |
| U5 | DATA | Butter Naan uses a samosa photo. | Corporate Kitchen menu |
| U8 | DATA | Categories "Panner Kolhapuri" and "South Indian" have no image (grey placeholder), and "Panner" is misspelled (should be "Paneer"). Pizza and Paneer Kolhapuri categories have no restaurants, so they show empty. | Home, categories |
| U14 | DATA | "Under ₹250" page: top banner is an empty pink box because no banner is uploaded for this page in admin. | Under ₹250 |

## Restaurant app (com.hungryman.restaurant)

| # | Status | Bug | Where seen |
|---|---|---|---|
| R5 | FIXED | Login asked for a 6-digit OTP; backend sends 4 digits. Fixed to 4. | Login |
| R4 | FIXED | Active order card: the action buttons (NO RIDER / Resend / MARK READY) took all the width and squeezed "ETA 24 mins" and the date into a one-letter-wide column (text broke letter by letter). `OrderCard.js` bottomRow now wraps the buttons to a second line. | Orders list |
| R1 | OPEN | After sliding to accept, the order card stays "PENDING" although the database has `orderStatus: preparing`. Shows "PREPARING" only after the app reloads. "Mark Ready" updates the card immediately, so only the accept flow fails to refresh the list. | Orders list |
| R2 | OPEN | Floating bottom tab bar leaves a gap above the system navigation bar; list content shows through that gap. Cosmetic. | All tabs |
| R3 | OPEN | Feedback, Reviews tab: no "No reviews" empty state; search box and filter button do nothing (same as the web version). | Feedback tab |
| R6 | DATA | Order list shows grey boxes instead of some photos (images missing on server, see B3). "Hot Gulab Jamun" uses a crepe/strawberry photo. | Orders list |

## Delivery app (com.hungryman.delivery)

| # | Status | Bug | Where seen |
|---|---|---|---|
| D7 | FIXED | Login asked for a 6-digit OTP; backend sends 4 digits. Fixed to 4. | Login |
| D1 | FIXED | Red error after login: "expo-notifications: Custom sound 'default' not found". The "Trip updates" channel set `sound: "default"`. Removed in `src/lib/push.js`. | After login |
| D4 | FIXED (2026-12-09, needs phone check) | The new order offer for COD order FOD-1566343 (₹45) showed **₹0.00, "PAID, Pre-paid Online, Do NOT collect cash"**, restaurant "Address not available", customer "Location not available", "?? KM / ?? MINS". A real rider would not collect the cash. Cause: with the app in the foreground, the FCM handler (`DeliveryContext.js` setForegroundPushHandler, `type === "new_order"`) queues a placeholder offer that has only the order id, then relies on `recoverDeliveryState()` to fill it in, which did not happen here. `getOrderPaymentInfo()` (`lib/delivery/orderLocation.js`) treats missing payment data as PAID. Fix: never default unknown payment to PAID (show "loading payment…" and block accept until known), and fetch the order before showing the offer. **Fix:** the foreground FCM handler now keeps the push data (payment method, total, addresses, earning; `offerFromPushData` in `lib/delivery/orders.js`); unknown payment shows "CHECKING, loading payment details" and Slide to Accept stays locked (`getOrderPaymentInfo` returns `isUnknown`); offers missing payment re-read `/orders/available` without the 2.5 s cache, up to 4 times; the over-other-apps card is not shown until payment is known. | Incoming offer popup |
| D3 | FIXED (2026-12-09, needs phone check) | Going online on a low-RAM phone fails in a loop: the shift selfie opens the external camera app (`ImagePicker.launchCameraAsync` in `src/lib/shift.js`). Android kills the delivery app in the background, it restarts from scratch, and the photo is lost. The app never calls `ImagePicker.getPendingResultAsync()` to recover it. Real riders on cheap phones will hit this. Fix: recover the pending result on start, or use an in-app camera (`expo-camera`). **Fix:** a marker is saved before the camera opens; after a restart FeedScreen calls `recoverPendingShiftSelfie()` (`lib/shift.js`, `ImagePicker.getPendingResultAsync`) and reopens Verify Identity with the photo already taken. The app can still be killed by Android, but the photo is no longer lost. | Feed, Go Online, selfie |
| D5 | CHECK | Right after accepting, before reaching the restaurant or picking up, the trip screen already shows a "MARK AS DELIVERED" button next to "Slide to reach". Check whether it can skip pickup and OTP. | Trip screen |
| D6 | OPEN | Collect Payment sheet uses a dollar "$" icon for an INR cash amount. Use a rupee icon. Cosmetic. | Drop, Collect Payment |
| D2 | CHECK | Profile shows "Shift started at 04:30 pm" while the phone clock was 4:05 pm. Either an old shift with no date shown, or a timezone error. | Profile tab |
| D8 | DATA | Shift selfie in Profile is blank (image missing on server, see B3). | Profile tab |

## Website (Frontend, localhost:5173)

| # | Status | Bug | Where seen |
|---|---|---|---|
| W1 | FIXED (2026-12-05) | Website login failed with "Invalid OTP" although 1234 is correct (restaurant seen; user and delivery had the same code). The OTP pages take 4 digits, but `services/api/auth.js` rejected anything shorter than 6 digits before calling the backend, and the page shows its generic "Invalid OTP" message for any error. Changed to 4 digits (`OTP_LENGTH`). | Restaurant login (web) |
| W2 | FIXED (2026-12-05) | Restaurant OTP page: the 4 boxes sat on the left of the card with empty space on the right (grid was still 6 columns). Now 4 columns, centred. User and delivery OTP pages were already fine. | Restaurant login (web) |
| W3 | CHECK | Restaurant website: Logout is only inside the profile icon of the "Explore more" header, and that header did not show (only the red top bar), so the user could not find Logout. | Restaurant Explore (web) |
| W4 | FIXED (2026-12-05) | Socket server (port 5001) was not running, so rider offers and new orders never reached the screens in real time (order FOD-5754382 was offered in the database but not shown). Started it. | Backend |
| B4 cause | INFO | Riders with no saved GPS location ("Rider Punjab / Mumbai / Bangalore") get every order's offer from any city: `order-dispatch.service.js` lines 159-167 treat "no location" as eligible. "Corporate Delivery Express" also stayed online since 2026-12-04 with an old location. | Dispatch |

## All apps

| # | Status | Bug | Where seen |
|---|---|---|---|
| A1 | OPEN | Warning on every start: `unstable_settings.initialRouteName` is deprecated, use `unstable_settings.anchor`. Developer warning only. | Metro log |

## Backend / admin settings

| # | Status | Bug | Where seen |
|---|---|---|---|
| B7 | FIXED | Push notifications reached Android phones with no title and no text (Android notification block had no text). Affected order updates for users and all rider alerts. Fixed in `Backend/src/core/notifications/firebase.service.js`. | All push notifications |
| B8 | FIXED | Saving the push token right after login gave a 500 error (`VersionError`) because the app sends the token twice at once. Backend now re-reads and retries. Same file. | Login |
| B9 | FIXED | "SenderId mismatch": the apps and the backend used different Firebase projects. All now use `hungryman-a464c`. | Push notifications |
| B10 | FIXED (needs restart + phone check) | New orders reached the restaurant, and offers reached the rider, only after a refresh or app reopen. Cause: the API (`server.js`) does not run Socket.IO; it sends events through a Redis emitter to `socket-server.js`. With `REDIS_ENABLED=false`, `getIO()` returned a do-nothing mock, so every real-time event (new_order, order_status_update, new_order_available, OTPs) was dropped silently. The apps stayed connected to port 5001, so the restaurant app's fallback poll (runs only while the socket is down) never started. Firebase RTDB, the rider's other channel, is also off (B2). Fix: without Redis, `getIO()` now forwards emits over localhost to `POST /internal/emit` on the socket server (loopback only, key derived from the JWT secret). `src/config/socket.js`, `socket-server.js`. Tested with a test socket on port 5099. | All apps |
| B1 | OPEN | `POST /food/orders/calculate` fails with 400 "Base delivery fee is not configured by admin", but the order is still placed. FOD-1566343 was saved with `deliveryFee: 0`, total ₹45. Admin needs to set the base delivery fee, and the app should stop checkout when pricing fails instead of placing the order. | User app checkout |
| B6 | CHECK | Rider was credited ₹35 earnings for FOD-1566343, while the order's delivery fee was ₹0 (see B1). The platform pays the rider out of its own margin on a ₹45 order. Check rider commission rules and fix B1. | Delivery completion |
| B4 | OPEN | Dispatch offered the Indore order to riders named "Hungryman Rider Punjab / Mumbai / Bangalore" as well as the Indore rider (`dispatch.offeredTo`, attempt 2). Either their saved locations are near Indore (test data) or the radius filter is not applied. Check rider locations and `listNearbyOnlineDeliveryPartners`. | Backend dispatch |
| B2 | OPEN | Firebase init error on backend start: "Can't determine Firebase Database URL" (`VITE_FIREBASE_DATABASE_URL` empty in Admin, Environment). Needed for live rider tracking. | Backend log |
| B3 | OPEN | Uploaded images missing on server (404): `img_1a27adad02.webp`, `img_287a413eb5.webp`, `img_fd0635adbd.webp`, `img_a4d9b0daba.webp`, and the main logo `img_360b596cca.webp`. Re-upload from admin. | All apps |
| B5 | INFO | BullMQ/Redis not available locally, so dispatch timeouts use the `setTimeout` fallback. Fine for local testing; production needs Redis. | Backend log |
