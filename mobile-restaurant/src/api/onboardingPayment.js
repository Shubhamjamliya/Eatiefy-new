// One-time onboarding fee. An unapproved restaurant has no access token, so these send the
// short-lived onboarding token returned by register / verify-otp.
import { api } from "./client";

const BASE = "/food/restaurant/onboarding/payment";
const options = (token) => ({ headers: { "X-Onboarding-Token": token }, skipAuthRefresh: true });

export const getOnboardingPaymentQuote = (token) => api.get(`${BASE}/quote`, options(token));
export const createOnboardingPaymentOrder = (token) => api.post(`${BASE}/order`, {}, options(token));
export const verifyOnboardingPayment = (token, body) => api.post(`${BASE}/verify`, body, options(token));
export const cancelOnboardingPayment = (token, body) => api.post(`${BASE}/cancel`, body, options(token));
