/**
 * Seeds the Privacy Policy pages for User, Restaurant and Delivery into food_page_contents
 * (keys: privacy, privacy_restaurant, privacy_delivery) - the same records the admin panel edits
 * under Pages & Social Media -> Privacy Policy.
 *
 * Contact details (company name, support email/phone, address) are read from Business Setup.
 *
 *   node scripts/seed-privacy-policies.js            -> dry run: shows what exists, writes nothing
 *   node scripts/seed-privacy-policies.js --write    -> writes only keys that are empty
 *   node scripts/seed-privacy-policies.js --write --force -> overwrites existing content too
 */
import { runLegalSeed } from './legal-seed-utils.js';

const UPDATED = '9 December 2026';

const contactBlock = (c) => `## Contact Us / Grievance Officer
For any questions, requests or complaints about your privacy, contact our Grievance Officer:
- **Company:** ${c.company}
- **Email:** ${c.email}
- **Phone:** ${c.phone}${c.address ? `\n- **Address:** ${c.address}` : ''}

We will try to respond within 30 days.`;

const userPolicy = (c) => `**Last updated: ${UPDATED}**

${c.company} ("we", "us", "our") runs the ${c.company} food ordering app and website. This policy explains what personal data we collect when you use ${c.company} as a customer, why we collect it, and the choices you have.

## 1. Information We Collect
### a) Information you give us
- Name, mobile number and email address
- Delivery addresses you save
- Profile photo (optional)
- Order details, special instructions, ratings, reviews and support messages
- Table booking details (for dining)

### b) Information collected automatically
- **Location:** Your precise location while you use the app. We use it to show nearby restaurants, set your delivery address and track deliveries. We do not collect location in the background.
- **Device information:** Device model, operating system, app version and a device ID.
- **Usage information:** Pages you visit, searches, and the features you use.
- **Notification token:** Lets us send you order updates and offers through Firebase Cloud Messaging.

### c) Permissions the app asks for
- **Location:** To find restaurants near you and deliver to you.
- **Camera / Photos:** Only if you choose to upload a profile photo.
- **Microphone:** Only if you use voice search.
- **Notifications:** For order status updates and offers.

You can turn off any permission at any time in your phone settings. Some features may stop working if you do.

### d) Payment information
Online payments are handled by our payment partner, **Razorpay**. We do not store your full card number, CVV, UPI PIN or net-banking password. We keep only the transaction details, such as the payment ID, amount and status.

## 2. How We Use Your Information
- To process, deliver and track your orders
- To share the details needed to fulfil your order with restaurants and delivery partners
- To verify your account through OTP
- To process payments, refunds and wallet transactions
- To send order updates, service messages and, if you agree, offers and promotions
- To provide customer support and resolve complaints
- To improve our app, prevent fraud and keep the platform safe
- To meet our legal obligations

## 3. Who We Share Your Information With
We do not sell your personal data. We share it only as follows:
- **Restaurants:** your name, order details and any instructions.
- **Delivery partners:** your name, phone number (which may be masked), delivery address and location, so they can deliver your order.
- **Service providers:** payment processing (Razorpay), notifications (Firebase/Google), maps (Google Maps), SMS/OTP providers and cloud hosting.
- **Legal authorities:** when the law requires it, or when we need to protect the rights and safety of users or the public.

## 4. Data Retention
We keep your data while your account is active, and afterwards only as long as we need it for legal, tax, accounting or dispute purposes.

## 5. Data Security
We use reasonable technical and organisational measures to protect your data, including encrypted connections (HTTPS) and access controls. No method of transmission or storage is 100% secure.

## 6. Your Rights
Under applicable law, including India's Digital Personal Data Protection Act, 2023, you can:
- See and update your profile information in the app
- Ask for a copy of your personal data
- Ask us to correct or delete your data
- Withdraw your consent for marketing messages
- **Delete your account:** through the app or by emailing us at the address below

## 7. Children's Privacy
${c.company} is not meant for children under 18. We do not knowingly collect personal data from children. If you believe a child has given us data, please contact us and we will delete it.

## 8. Third-Party Links
The app may contain links to third-party services. Those services have their own privacy policies, and we are not responsible for how they handle your data.

## 9. Changes to This Policy
We may update this policy from time to time. We will post the updated version in the app and change the "Last updated" date. If you keep using ${c.company} after a change, you accept the updated policy.

${contactBlock(c)}`;

const restaurantPolicy = (c) => `**Last updated: ${UPDATED}**

This policy explains how ${c.company} ("we", "us", "our") collects and uses information from restaurant partners, and their owners and staff, who use the ${c.company} Restaurant app and partner panel.

## 1. Information We Collect
### a) Business and owner details
- Restaurant name, address, location (latitude/longitude), cuisine, opening hours and contact numbers
- Owner and manager name, mobile number and email address
- **KYC and legal documents:** FSSAI licence, GSTIN, PAN, and any other documents you upload during onboarding
- **Bank details:** account holder name, account number, IFSC and UPI ID, used for settlements and payouts

### b) Menu and store content
- Menu items, prices, descriptions, photos, offers and add-ons
- Restaurant logo, cover images and outlet timings

### c) Operational data
- Orders received, accepted, prepared and cancelled, and their timings
- Earnings, commissions, settlements, withdrawals and invoices
- Ratings and reviews given by customers
- Support tickets and messages

### d) Device and app data
- Device model, operating system, app version and the notification token (Firebase), so we can alert you to new orders
- **Camera / Photos:** Only when you upload menu photos, a logo or documents
- **Location:** Only when you set or update your restaurant's location

## 2. How We Use Your Information
- To verify your restaurant and onboard you onto the platform
- To list your restaurant and menu so customers can see them
- To send you orders and real-time order alerts
- To calculate commissions, and to process settlements and payouts to your bank account
- To produce invoices, tax reports and statements
- To provide support, resolve disputes and handle customer complaints
- To monitor quality, prevent fraud and enforce our policies
- To meet our legal and tax obligations

## 3. Who We Share Your Information With
- **Customers:** your restaurant name, address, menu, photos, ratings and timings are shown publicly in the app.
- **Delivery partners:** your restaurant name, address, location and order details, so they can pick up orders.
- **Payment and banking partners (such as Razorpay):** to process payments and payouts.
- **Service providers:** cloud hosting, notifications (Firebase/Google), maps (Google Maps) and SMS/OTP providers.
- **Government and legal authorities:** when the law requires it, for example for GST or tax compliance.

We do not sell your data.

## 4. Customer Data You Receive
While handling orders, you will see customer information such as names, order details and instructions. Use it only to prepare and hand over orders. Do not store it, share it, or use it for marketing.

## 5. Data Retention
We keep your business, financial and KYC records while your restaurant is active on ${c.company}, and afterwards as long as tax, accounting and other laws require.

## 6. Data Security
We use encrypted connections (HTTPS), access controls and secure storage to protect your data. Keep your login credentials and OTPs private.

## 7. Your Rights
- See and update your restaurant profile, menu and bank details from the app or partner panel
- Ask for a copy of your data, or ask us to correct it
- Ask us to close your account. We will still keep any records the law requires us to keep.

## 8. Changes to This Policy
We may update this policy from time to time. We will post the updated version in the app and change the "Last updated" date. If you keep using the platform after a change, you accept the updated policy.

${contactBlock(c)}`;

const deliveryPolicy = (c) => `**Last updated: ${UPDATED}**

This policy explains how ${c.company} ("we", "us", "our") collects and uses information from delivery partners who use the ${c.company} Delivery app.

## 1. Information We Collect
### a) Profile and verification details
- Name, mobile number, email address, date of birth and profile photo
- Address and city or zone
- **Identity and vehicle documents:** Aadhaar, PAN, driving licence, vehicle RC and vehicle number, plus any other documents you upload
- **Bank details:** account holder name, account number, IFSC and UPI ID, used for payouts

### b) Location data
- **Precise location (GPS):** We collect your location while you are **online/on duty**. We use it to assign nearby orders, guide you to the restaurant and the customer, show live tracking to customers, and calculate distance-based earnings.
- When you are offline, we do not track your location for deliveries.

### c) Delivery and earnings data
- Orders accepted, picked up, delivered and cancelled, with their timings and routes
- Earnings, incentives, bonuses, tips, cash collected (COD), deposits and withdrawals
- Ratings and feedback from customers and restaurants

### d) Device and app data
- Device model, operating system, app version and the notification token (Firebase), so we can send you new order alerts
- **Camera / Photos:** For your profile photo, documents and proof of delivery
- **Notifications:** For new orders and important updates

## 2. How We Use Your Information
- To verify your identity and documents before onboarding
- To assign orders and help you navigate
- To share your live location with the customer and restaurant during an active order
- To calculate and pay your earnings, incentives and bonuses, and to reconcile cash collected
- To support you, resolve disputes and handle complaints
- To ensure safety, prevent fraud and enforce our partner policies
- To meet our legal and tax obligations

## 3. Who We Share Your Information With
- **Customers:** your name, photo, vehicle number, phone number (which may be masked) and live location during an active delivery.
- **Restaurants:** your name and arrival status, for order pickup.
- **Payment and banking partners (such as Razorpay):** to process your payouts.
- **Service providers:** maps (Google Maps), notifications (Firebase/Google), cloud hosting and SMS/OTP providers.
- **Legal and law-enforcement authorities:** when the law requires it, or to protect someone's safety.

We do not sell your data.

## 4. Customer Data You Receive
During a delivery, you will see the customer's name, phone number and address. Use them only to complete that delivery. Do not save, share or misuse them.

## 5. Data Retention
We keep your documents, delivery history and payment records while your account is active, and afterwards as long as tax, accounting and other laws require.

## 6. Data Security
We use encrypted connections (HTTPS), access controls and secure storage to protect your data. Keep your login OTP private, and do not let anyone else use your account.

## 7. Your Rights
- See and update your profile and bank details in the app
- Ask for a copy of your data, or ask us to correct it
- Turn off location by going offline. You will not receive orders while you are offline.
- Ask us to close your account. We will still keep any records the law requires us to keep.

## 8. Changes to This Policy
We may update this policy from time to time. We will post the updated version in the app and change the "Last updated" date. If you keep using the app after a change, you accept the updated policy.

${contactBlock(c)}`;

runLegalSeed((c) => [
    { key: 'privacy', title: 'Privacy Policy', body: userPolicy(c) },
    { key: 'privacy_restaurant', title: 'Privacy Policy - Restaurant', body: restaurantPolicy(c) },
    { key: 'privacy_delivery', title: 'Privacy Policy - Delivery', body: deliveryPolicy(c) }
]);
