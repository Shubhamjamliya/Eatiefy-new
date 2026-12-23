import crypto from 'crypto';

let Razorpay;
try {
    const mod = await import('razorpay');
    Razorpay = mod.default;
} catch {
    Razorpay = null;
}

import { config } from '../../../../config/env.js';

// Read on every call: the keys come from the database, which loads after this file is imported.
const keyId = () => config.razorpayKeyId || '';
const keySecret = () => config.razorpayKeySecret || '';

export function isRazorpayConfigured() {
    return Boolean(keyId() && keySecret() && Razorpay);
}

export function getRazorpayKeyId() {
    return keyId();
}

export function getRazorpayInstance() {
    if (!isRazorpayConfigured()) return null;
    return new Razorpay({ key_id: keyId(), key_secret: keySecret() });
}

export function createRazorpayOrder(amountPaise, currency = 'INR', receipt = '') {
    const instance = getRazorpayInstance();
    if (!instance) return Promise.reject(new Error('Razorpay not configured'));
    return instance.orders.create({
        amount: Math.round(amountPaise),
        currency,
        receipt: receipt || undefined
    });
}

export function createPaymentLink({ amountPaise, currency = 'INR', description, orderId, customerName, customerEmail, customerPhone }) {
    const instance = getRazorpayInstance();
    if (!instance) return Promise.reject(new Error('Razorpay not configured'));
    return instance.paymentLink.create({
        amount: Math.round(amountPaise),
        currency,
        description: description || `Order ${orderId}`,
        customer: {
            name: customerName || 'Customer',
            email: customerEmail || 'customer@example.com',
            contact: customerPhone ? String(customerPhone).replace(/\D/g, '').slice(-10) : '9999999999'
        }
    });
}

/** Create a fixed-amount, single-use UPI QR owned by Razorpay. */
export async function createRazorpayQrCode({ amountPaise, closeBy, description, notes }) {
    const instance = getRazorpayInstance();
    if (!instance) throw new Error('Razorpay not configured');
    try {
        return await instance.qrCode.create({
            type: 'upi_qr',
            usage: 'single_use',
            fixed_amount: true,
            payment_amount: Math.round(amountPaise),
            close_by: Math.floor(closeBy),
            description,
            notes
        });
    } catch (err) {
        const errorMsg = err?.error?.description || err?.description || err?.message || 'Razorpay QR creation failed';
        const error = new Error(errorMsg);
        error.statusCode = err?.statusCode || 400;
        error.error = err?.error || err;
        throw error;
    }
}

/** Fetch payments associated with one Razorpay QR code. */
export function fetchAllRazorpayQrPayments(qrId) {
    const instance = getRazorpayInstance();
    if (!instance) return Promise.reject(new Error('Razorpay not configured'));
    if (!qrId) return Promise.reject(new Error('qrId is required'));
    return instance.qrCode.fetchAllPayments(String(qrId));
}

export function fetchRazorpayQrCode(qrId) {
    const instance = getRazorpayInstance();
    if (!instance) return Promise.reject(new Error('Razorpay not configured'));
    if (!qrId) return Promise.reject(new Error('qrId is required'));
    return instance.qrCode.fetch(String(qrId));
}

export function verifyPaymentSignature(orderId, paymentId, signature) {
    if (!keySecret()) return false;
    const body = `${orderId}|${paymentId}`;
    const expected = crypto.createHmac('sha256', keySecret()).update(body).digest('hex');
    return expected === signature;
}

/**
 * Fetch Razorpay payment (server-side) for additional validation (amount/status/order match).
 * @param {string} paymentId
 */
export async function fetchRazorpayPayment(paymentId) {
    const instance = getRazorpayInstance();
    if (!instance) throw new Error('Razorpay not configured');
    if (!paymentId) throw new Error('paymentId is required');
    return instance.payments.fetch(String(paymentId));
}

/**
 * Fetch Razorpay payment-link to check status (used for Razorpay QR auto verification).
 * @param {string} paymentLinkId
 */
export async function fetchRazorpayPaymentLink(paymentLinkId) {
    const instance = getRazorpayInstance();
    if (!instance) throw new Error('Razorpay not configured');
    if (!paymentLinkId) throw new Error('paymentLinkId is required');
    return instance.paymentLink.fetch(String(paymentLinkId));
}

/**
 * ✅ NEW: Initiate a refund for a successful payment.
 * NON-BREAKING Extension for automated cancellation refunds.
 * @param {string} paymentId - Original Razorpay payment_id (captured)
 * @param {number} amount - Amount to refund (in major unit, e.g., INR 123.45)
 */
export async function initiateRazorpayRefund(paymentId, amount, { receipt = '', reason = 'Order cancelled by system flow' } = {}) {
    if (!isRazorpayConfigured()) {
        throw new Error('Razorpay is not configured on this server');
    }
    const instance = getRazorpayInstance();
    try {
        const refund = await instance.payments.refund(paymentId, {
            amount: Math.round(Number(amount) * 100), // convert to paise
            ...(receipt ? { receipt: String(receipt).slice(0, 40) } : {}),
            notes: {
                reason,
                at: new Date().toISOString()
            }
        });
        return {
            success: true,
            refundId: refund.id,
            status: refund.status || 'processed',
            raw: refund
        };
    } catch (err) {
        // Log locally but pass the error to the service to handle status update
        console.error(`Razorpay Refund API Failure [PaymentId: ${paymentId}]:`, err?.message || err);
        return {
            success: false,
            error: err?.message || 'Razorpay refund API error',
            status: 'failed'
        };
    }
}

export function assertRazorpayPaymentMatches(payment, { orderId, amountPaise }) {
    if (!payment?.id) throw new Error('Payment not found on Razorpay');
    const status = String(payment.status || '').toLowerCase();
    if (!['captured', 'authorized'].includes(status)) {
        throw new Error(`Payment not successful (status=${status || 'unknown'})`);
    }
    if (orderId && payment.order_id && String(payment.order_id) !== String(orderId)) {
        throw new Error('Payment does not match Razorpay order');
    }
    if (Number.isFinite(amountPaise) && amountPaise > 0) {
        const paid = Number(payment.amount);
        if (!Number.isFinite(paid) || Math.abs(paid - Math.round(amountPaise)) > 1) {
            throw new Error('Payment amount mismatch');
        }
    }
    return true;
}

export async function fetchRazorpayOrderPayments(orderId) {
    const instance = getRazorpayInstance();
    if (!instance) throw new Error('Razorpay not configured');
    if (!orderId) throw new Error('orderId is required');
    const result = await instance.orders.fetchPayments(String(orderId));
    return Array.isArray(result?.items) ? result.items : [];
}

export async function findSuccessfulPaymentForOrder(orderId) {
    const payments = await fetchRazorpayOrderPayments(orderId);
    return (
        payments.find((p) => ['captured', 'authorized'].includes(String(p?.status || '').toLowerCase())) ||
        null
    );
}
