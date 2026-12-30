import crypto from 'crypto';
import ms from 'ms';
import { FoodOtp } from './otp.model.js';
import { config } from '../../config/env.js';
import { logger } from '../../utils/logger.js';
import { ValidationError } from '../auth/errors.js';

// Test phones set in the admin panel (USE_DEFAULT_TEST_PHONE on + DEFAULT_TEST_PHONE / DEFAULT_TEST_PHONES) always get the default OTP.
const isTestPhone = (phone) =>
    Boolean(config.useDefaultTestPhone) &&
    (config.defaultTestPhones || []).includes(String(phone).replace(/\D/g, '').slice(-10));

const generateOtpCode = () => {
    const code = crypto.randomInt(1000, 10000);
    return String(code);
};

const maskPhone = (phone) => {
    const digits = String(phone || '').replace(/\D/g, '');
    return digits.length >= 4 ? `******${digits.slice(-4)}` : 'unknown';
};

/**
 * Sends a DLT-approved OTP message through SMSWala India.
 * Form-encoded POST keeps the API key out of request URLs and application logs.
 */
const sendSmsViaSmsWala = async (phone, otp) => {
    const requiredConfig = {
        SMSWALA_API_KEY: config.smsWalaApiKey,
        SMSWALA_SENDER_ID: config.smsWalaSenderId,
        SMSWALA_TEMPLATE_ID: config.smsWalaTemplateId,
        SMSWALA_PE_ID: config.smsWalaPeId,
    };
    const missing = Object.entries(requiredConfig)
        .filter(([, value]) => !String(value || '').trim())
        .map(([key]) => key);
    if (missing.length > 0) {
        throw new Error(`SMSWala configuration missing: ${missing.join(', ')}`);
    }

    const digits = String(phone || '').replace(/\D/g, '');
    const mobile = digits.slice(-10);
    if (!/^[6-9]\d{9}$/.test(mobile)) {
        throw new ValidationError('A valid Indian mobile number is required');
    }

    const form = new URLSearchParams({
        key: config.smsWalaApiKey,
        campaign: String(config.smsWalaCampaignId || '16541'),
        routeid: String(config.smsWalaRouteId || '30'),
        type: 'text',
        contacts: mobile,
        senderid: config.smsWalaSenderId,
        msg: `Welcome to TUGGO IT Services, Your OTP is ${otp} for Verification.`,
        template_id: config.smsWalaTemplateId,
        pe_id: config.smsWalaPeId,
    });

    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 10000);
    try {
        logger.info(`[SMS] Sending OTP to ${maskPhone(mobile)} via SMSWala...`);
        const response = await fetch(config.smsWalaApiUrl, {
            method: 'POST',
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            body: form.toString(),
            signal: controller.signal,
        });
        const resultText = (await response.text()).trim();
        const indicatesFailure = /\b(error|invalid|failed|failure|insufficient|unauthori[sz]ed)\b/i.test(resultText);

        if (!response.ok || !resultText || indicatesFailure) {
            logger.error(`[SMS] SMSWala rejected OTP for ${maskPhone(mobile)} (HTTP ${response.status})`);
            throw new Error('SMS provider rejected the OTP request');
        }

        logger.info(`[SMS] OTP accepted by SMSWala for ${maskPhone(mobile)}`);
    } catch (error) {
        const message = error?.name === 'AbortError'
            ? 'SMS provider request timed out'
            : error.message;
        logger.error(`[SMS] SMSWala OTP delivery failed for ${maskPhone(mobile)}: ${message}`);
        throw new Error(message);
    } finally {
        clearTimeout(timeoutId);
    }
};

// The app gets a plain message; the log gets only the reason and last 4 digits, never the request URL (it holds the API key and OTP).
const smsSendError = (mobile, reason) => {
    logger.error(`[SMS] SMS India Hub OTP failed for ${maskPhone(mobile)}: ${reason}`);
    const error = new Error('We could not send the OTP. Please try again.');
    error.statusCode = 503;
    return error;
};

/**
 * Sends the OTP through SMS India Hub. The message must match the DLT-approved template word for word,
 * so it comes from SMS_INDIA_HUB_OTP_TEMPLATE ({otp} or ##var## marks where the code goes).
 * A server that cannot reach SMS India Hub sets SMS_INDIA_HUB_URL (.env) to its Cloudflare Worker relay.
 */
const sendSmsViaIndiaHub = async (phone, otp) => {
    const requiredConfig = {
        SMS_INDIA_HUB_API_KEY: config.smsApiKey,
        SMS_INDIA_HUB_SENDER_ID: config.smsSenderId,
        SMS_INDIA_HUB_OTP_TEMPLATE: config.smsIndiaHubOtpTemplate,
    };
    const missing = Object.entries(requiredConfig)
        .filter(([, value]) => !String(value || '').trim())
        .map(([key]) => key);
    if (missing.length > 0) {
        throw new Error(`SMS India Hub configuration missing: ${missing.join(', ')}`);
    }

    const mobile = String(phone || '').replace(/\D/g, '').slice(-10);
    if (!/^[6-9]\d{9}$/.test(mobile)) {
        throw new ValidationError('A valid Indian mobile number is required');
    }

    const params = new URLSearchParams({
        APIKey: config.smsApiKey,
        msisdn: `91${mobile}`,
        sid: config.smsSenderId,
        msg: config.smsIndiaHubOtpTemplate.replace(/\{otp\}|##var##/i, otp),
        fl: '0',
        gwid: '2',
        DLT_TE_ID: config.smsDltTemplateId,
    });

    const baseUrl = String(process.env.SMS_INDIA_HUB_URL || '').trim() || 'https://cloud.smsindiahub.in';

    logger.info(`[SMS] Sending OTP to ${maskPhone(mobile)} via SMS India Hub...`);
    let response;
    let resultText;
    try {
        const url = new URL('/vendorsms/pushsms.aspx', baseUrl);
        url.search = params.toString();
        // Longer than the relay's own 12s limit. No retry: the customer could get two messages.
        response = await fetch(url, { signal: AbortSignal.timeout(15000) });
        resultText = (await response.text()).trim();
    } catch (error) {
        throw smsSendError(mobile, error.cause?.code || error.name);
    }

    let result = null;
    try {
        result = JSON.parse(resultText);
    } catch {
        // Non-JSON replies are treated as failures below
    }

    if (!response.ok || result?.ErrorCode !== '000') {
        throw smsSendError(mobile, `HTTP ${response.status}, code ${result?.ErrorCode || 'none'}`);
    }

    logger.info(`[SMS] OTP accepted by SMS India Hub for ${maskPhone(mobile)}`);
};

const sendOtpSms = (phone, otp) => {
    if (config.smsProvider === 'smsindiahub') return sendSmsViaIndiaHub(phone, otp);
    if (config.smsProvider === 'smswala') return sendSmsViaSmsWala(phone, otp);
    throw new Error(`No SMS sender available for provider '${config.smsProvider}'`);
};

export const createOrUpdateOtp = async (phone) => {
    const existing = await FoodOtp.findOne({ phone });
    const now = new Date();

    // Rate Limiting Logic
    if (existing) {
        const windowMs = (config.otpRateWindow || 600) * 1000;
        const isInWindow = now - existing.lastRequestAt < windowMs;

        if (isInWindow) {
            if (existing.requestCount >= (config.otpRateLimit || 3)) {
                logger.warn(`Rate limit exceeded for phone ${phone}`);
                throw new ValidationError(`Too many OTP requests. Please try again after ${Math.ceil(windowMs / 60000)} minutes.`);
            }
            existing.requestCount += 1;
        } else {
            // Reset count if window has passed
            existing.requestCount = 1;
        }
    }

    let otp;
    if (config.useDefaultOtp || isTestPhone(phone)) {
        otp = '1234';
        logger.info(`Default OTP mode enabled – OTP is ${otp} for phone ${phone}`);
    } else {
        otp = generateOtpCode();
    }

    // Expiry calculation: prioritize seconds, then minutes, then fallback to MS string
    let ttlMs;
    if (config.otpExpirySeconds) {
        ttlMs = config.otpExpirySeconds * 1000;
    } else if (config.otpExpiryMinutes) {
        ttlMs = config.otpExpiryMinutes * 60 * 1000;
    } else {
        ttlMs = ms(config.otpExpiry || '5m');
    }
    const expiresAt = new Date(now.getTime() + ttlMs);

    if (existing) {
        existing.otp = otp;
        existing.expiresAt = expiresAt;
        existing.attempts = 0;
        existing.lastRequestAt = now;
        await existing.save();
    } else {
        await FoodOtp.create({
            phone,
            otp,
            expiresAt,
            requestCount: 1,
            lastRequestAt: now
        });
    }

    // Only send SMS if not in default OTP mode
    if (!config.useDefaultOtp && !isTestPhone(phone)) {
        await sendOtpSms(phone, otp);
    }

    return otp;
};

export const verifyOtp = async (phone, otp, options = { consume: true }) => {
    const record = await FoodOtp.findOne({ phone });
    if (!record) {
        return { valid: false, reason: 'OTP not found' };
    }

    if (record.expiresAt < new Date()) {
        return { valid: false, reason: 'OTP expired' };
    }

    if (record.attempts >= config.otpMaxAttempts) {
        return { valid: false, reason: 'Max attempts exceeded' };
    }

    record.attempts += 1;

    if (record.otp !== otp) {
        await record.save();
        return { valid: false, reason: 'Invalid OTP' };
    }

    if (options.consume !== false) {
        await record.deleteOne();
    }
    return { valid: true };
};

