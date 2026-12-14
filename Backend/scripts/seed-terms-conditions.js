/**
 * Seeds the Terms & Conditions pages for User, Restaurant and Delivery into food_page_contents
 * (keys: terms, terms_restaurant, terms_delivery) - the same records the admin panel edits
 * under Pages & Social Media -> Terms & Conditions.
 *
 * Contact details (company name, support email/phone, address, state) are read from Business Setup.
 *
 *   node scripts/seed-terms-conditions.js            -> dry run: shows what exists, writes nothing
 *   node scripts/seed-terms-conditions.js --write    -> writes only keys that are empty
 *   node scripts/seed-terms-conditions.js --write --force -> overwrites existing content too
 */
import { contactBlock, runLegalSeed } from './legal-seed-utils.js';

const UPDATED = '9 December 2026';
const courts = (c) => (c.state ? `the courts of ${c.state}, India` : 'the courts of India');

const commonEnd = (c, who) => `## Limitation of Liability
To the extent the law allows, ${c.company} is not liable for any indirect, incidental or consequential loss that arises from your use of the platform. Our total liability for any claim is limited to the amount ${who} in connection with the transaction that gave rise to the claim.

## Changes to These Terms
We may update these Terms from time to time. We will post the updated version in the app and change the "Last updated" date. If you keep using ${c.company} after a change, you accept the updated Terms.

## Governing Law
These Terms are governed by the laws of India. Any dispute is subject to the exclusive jurisdiction of ${courts(c)}.

${contactBlock(c)}`;

const userTerms = (c) => `**Last updated: ${UPDATED}**

Welcome to ${c.company}. These Terms & Conditions ("Terms") apply to your use of the ${c.company} app and website as a customer. By creating an account or placing an order, you agree to these Terms. If you do not agree, please do not use ${c.company}.

## 1. About ${c.company}
${c.company} is a technology platform that connects you with independent restaurants and delivery partners. The restaurants prepare the food, and they are responsible for its quality, quantity, hygiene, taste and allergen information. Delivery partners are independent and are not our employees.

## 2. Your Account
- You must be at least 18 years old to use ${c.company}.
- You log in with your mobile number and an OTP. Keep your OTP private. You are responsible for all activity on your account.
- Your name, phone number and delivery address must be accurate.
- We may suspend or close your account if you misuse the platform, commit fraud, abuse staff or delivery partners, or break these Terms.

## 3. Orders
- When you place an order, you make an offer to buy food from the restaurant. The order is confirmed only when the restaurant accepts it.
- Menu items, prices and availability are set by the restaurant and can change at any time.
- Photos are for reference only. The actual dish may look different.
- Delivery times are estimates. Traffic, weather, restaurant preparation time or other factors may cause delays.
- If the restaurant does not accept your order, or cannot fulfil it, the order may be cancelled automatically. Any amount you paid will be refunded.

## 4. Prices, Fees and Payment
- The order total can include the item price, taxes, packaging charges, a delivery fee and a platform fee. You will see the full amount before you pay.
- You can pay online (UPI, cards, net banking or wallets, through Razorpay), from your ${c.company} wallet, or by Cash on Delivery (COD) where it is available.
- For COD orders, please pay the exact amount to the delivery partner.
- Tips for delivery partners are optional. The delivery partner receives the full tip.

## 5. Cancellations and Refunds
- You can cancel an order free of charge only before the restaurant accepts it. After that, the restaurant may already be preparing the food, so cancellation may not be possible or a cancellation charge may apply.
- If an order is cancelled by the restaurant or by ${c.company}, we will give you a full refund.
- If you receive a wrong, missing, damaged or poor-quality item, report it through Help & Support within 24 hours, with photos where possible. We will review it and may give a full or partial refund.
- Refunds go back to the original payment method or to your ${c.company} wallet. Bank refunds usually take 5 to 7 working days.
- No refund is given if the delivery fails because of you, for example a wrong address, an unreachable phone or refusing the order.

See our Refund Policy and Cancellation Policy for details.

## 6. Wallet, Coupons, Offers and Referrals
- Coupons and offers have their own terms, such as a minimum order value, expiry date or usage limit. They cannot be exchanged for cash.
- Wallet balance and referral rewards cannot be transferred or withdrawn as cash, unless we say otherwise.
- We may cancel offers, cashback or rewards that we find were obtained through fraud or misuse.

## 7. Dining and Table Booking
- A table booking is subject to the restaurant's confirmation and availability.
- Please arrive on time. The restaurant may release your table if you are late.
- The restaurant's own rules, and our Table Cancellation Policy, apply to booking cancellations.

## 8. Your Responsibilities
You agree that you will not:
- Give false information or impersonate anyone
- Abuse, threaten or harass restaurant staff, delivery partners or our support team
- Post false, offensive or illegal reviews or content
- Misuse offers, refunds or referrals, or create multiple accounts for this purpose
- Try to hack, copy or disrupt the app

## 9. Reviews and Content
When you post a review, rating or photo, you give ${c.company} permission to display and use it on the platform. We may remove content that breaks these Terms.

## 10. Intellectual Property
The ${c.company} name, logo, app design and content belong to ${c.company} or its licensors. You may not use them without our written permission.

${commonEnd(c, 'you paid')}`;

const restaurantTerms = (c) => `**Last updated: ${UPDATED}**

These Terms & Conditions ("Terms") apply to restaurants ("Restaurant Partner", "you") that list on ${c.company} and use the ${c.company} Restaurant app or partner panel. By registering or using the platform, you agree to these Terms.

## 1. Eligibility and Onboarding
- You must run a legally registered food business and hold a valid **FSSAI licence**. You must also hold any other licences the law requires, such as GST registration.
- During onboarding, you must provide true and complete details: restaurant details, owner details, KYC documents and bank details.
- ${c.company} may approve, reject, suspend or delist any restaurant after verification, or if these Terms are broken.

## 2. Menu, Prices and Listing
- You are responsible for your menu, prices, descriptions, photos, food type (veg or non-veg), allergen details and availability.
- Prices on ${c.company} must be accurate and must include all applicable taxes, unless the platform shows taxes separately.
- Keep your menu, item stock and opening hours up to date. Switch off items or go offline when you cannot take orders.
- You must have the rights to all photos and content you upload.

## 3. Order Handling
- Accept or reject new orders quickly. Orders not accepted in time may be cancelled automatically.
- Prepare orders on time, pack them properly and securely, and hand them to the assigned delivery partner.
- You are fully responsible for the quality, quantity, hygiene, safety and packaging of the food.
- Do not cancel accepted orders without a valid reason. Frequent cancellations, delays or complaints may lead to penalties, lower visibility or suspension.

## 4. Commission, Fees and Settlements
- ${c.company} charges a commission on each order, at the rate agreed with you or shown in your partner panel. Other charges, such as fees for advertising or promotions you choose, may also apply.
- Your payout is the order value, minus the commission, applicable taxes (including GST/TCS/TDS where required), refunds caused by you, and any penalties.
- Settlements are paid to your registered bank account according to the settlement cycle on the platform. You can view earnings, statements and withdrawals in the app.
- If you dispute a settlement, raise it within 7 days of the settlement date.

## 5. Refunds and Customer Complaints
- If a customer gets a refund because of something you caused, such as a missing, wrong or poor-quality item or bad packaging, the refund amount may be deducted from your payout.
- You agree to cooperate with ${c.company} in resolving customer complaints.

## 6. Offers and Discounts
- Discounts or offers that you choose to run are funded by you, unless we agree otherwise in writing.
- Offers funded by ${c.company} do not reduce your payout.

## 7. Customer Data
Use customer information only to prepare and hand over orders. Do not contact customers for marketing, and do not store, share or sell their data.

## 8. Conduct
- Treat customers, delivery partners and ${c.company} staff with respect.
- Do not ask customers to order directly from you in order to bypass ${c.company}.
- Do not post fake reviews or manipulate ratings.

## 9. Compliance and Indemnity
You must comply with all food safety, tax and other applicable laws. You agree to indemnify ${c.company} against any claims, losses or penalties caused by your food, your services, or your breach of these Terms or of the law.

## 10. Suspension and Termination
- Either party may end this arrangement with written notice. ${c.company} may suspend or delist your restaurant immediately for fraud, food safety issues, repeated complaints or breach of these Terms.
- Amounts due to you up to the date of termination will be settled, after any deductions.

${commonEnd(c, `${c.company} earned as commission`)}`;

const deliveryTerms = (c) => `**Last updated: ${UPDATED}**

These Terms & Conditions ("Terms") apply to delivery partners ("Delivery Partner", "you") who use the ${c.company} Delivery app. By registering or using the app, you agree to these Terms.

## 1. Nature of Relationship
You are an **independent contractor**, not an employee of ${c.company}. You are free to choose when to go online and which orders to accept. Nothing in these Terms creates an employment, partnership or agency relationship.

## 2. Eligibility and Documents
- You must be at least 18 years old.
- You must hold a valid driving licence for your vehicle (if it is motorised), a valid vehicle RC and insurance, and valid identity documents such as Aadhaar and PAN.
- All documents and bank details you give must be true. We may verify them, including through a background check.
- ${c.company} may approve, reject or deactivate any account after verification.

## 3. Using the App and Location
- When you are **online**, the app uses your GPS location to assign orders and to show live tracking to customers and restaurants.
- Keep your phone charged and connected to the internet, with location turned on, while you are online.
- Do not share your account, or let anyone else deliver using your account.

## 4. Deliveries
- Once you accept an order, pick it up from the restaurant and deliver it to the customer safely and on time.
- Do not open, tamper with or eat from any order.
- Update the order status correctly in the app (reached restaurant, picked up, delivered). Do not mark an order as delivered before you hand it over.
- If you cannot complete a delivery, inform support immediately through the app.

## 5. Earnings, Incentives and Payouts
- You earn per delivery, based on the pay structure shown in the app. It may include base pay, distance pay, incentives, bonuses and customer tips.
- ${c.company} may change pay structures and incentives from time to time. Changes apply only to future orders.
- Earnings are paid to your registered bank account according to the payout cycle in the app. You are responsible for your own taxes on your earnings.

## 6. Cash on Delivery (COD)
- For COD orders, collect the exact amount shown in the app from the customer.
- Cash you collect belongs to ${c.company} and the restaurant. You must deposit it within the time and limit set in the app.
- If your cash in hand goes over the allowed limit, you may stop receiving COD orders, or any orders, until you deposit the cash.
- Not depositing collected cash is a serious breach. It may lead to deduction from your earnings, deactivation and legal action.

## 7. Safety and Conduct
- Follow all traffic laws. Wear a helmet and carry valid documents while riding. Never ride under the influence of alcohol or drugs.
- Be polite to customers, restaurant staff and our support team. Do not harass, threaten or abuse anyone.
- Do not ask customers for extra money beyond the amount shown in the app.
- You are responsible for any traffic fines, and for any damage caused by your own negligence.

## 8. Customer Data
Use customer names, phone numbers and addresses only to complete the delivery. Do not save, share or misuse them, or contact customers after the delivery.

## 9. Deactivation
${c.company} may suspend or deactivate your account for fraud, document mismatch, repeated customer complaints, misconduct, not depositing cash, or breaking these Terms. Earnings due to you will be paid after any deductions.

## 10. Indemnity
You agree to indemnify ${c.company} against claims, losses or penalties caused by your negligence, misconduct, or breach of these Terms or of the law.

${commonEnd(c, `${c.company} paid you`)}`;

runLegalSeed((c) => [
    { key: 'terms', title: 'Terms and Conditions', body: userTerms(c) },
    { key: 'terms_restaurant', title: 'Terms and Conditions - Restaurant', body: restaurantTerms(c) },
    { key: 'terms_delivery', title: 'Terms and Conditions - Delivery', body: deliveryTerms(c) }
]);
