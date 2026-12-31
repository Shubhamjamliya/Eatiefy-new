/**
 * Is the restaurant inside its opening hours? Same rule as the customer app
 * (restaurantAvailability.js), on India time. No hours set = not enforced.
 */
import { FoodRestaurantOutletTimings } from '../../restaurant/models/outletTimings.model.js';

const sameDay = (a, b) => String(a || '').trim().slice(0, 3).toLowerCase() === String(b || '').trim().slice(0, 3).toLowerCase();

/** "HH:mm" or "h:mm am/pm" -> minutes after midnight, else null. */
function minutes(value) {
    const m = String(value || '').trim().toLowerCase().match(/^(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap]m)?$/);
    if (!m) return null;
    let hour = Number(m[1]);
    if (m[3] === 'pm' && hour < 12) hour += 12;
    if (m[3] === 'am' && hour === 12) hour = 0;
    return hour <= 23 && Number(m[2]) <= 59 ? hour * 60 + Number(m[2]) : null;
}

export function isWithinOpeningHours(restaurant, timings, now = new Date()) {
    const parts = Object.fromEntries(
        new Intl.DateTimeFormat('en-US', {
            timeZone: 'Asia/Kolkata', weekday: 'long', hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
        }).formatToParts(now).map((p) => [p.type, p.value]),
    );
    const today = (timings || []).find((t) => sameDay(t.day, parts.weekday));
    if (today?.isOpen === false) return false;
    const openDays = restaurant?.openDays || [];
    if (!today && openDays.length && !openDays.some((d) => sameDay(d, parts.weekday))) return false;

    const open = minutes(today?.openingTime || restaurant?.openingTime);
    const close = minutes(today?.closingTime || restaurant?.closingTime);
    if (open === null || close === null || open === close) return true;
    const at = Number(parts.hour) * 60 + Number(parts.minute);
    return close > open ? at >= open && at <= close : at >= open || at <= close;
}

export async function isRestaurantOpenNow(restaurant, now = new Date()) {
    const doc = await FoodRestaurantOutletTimings.findOne({ restaurantId: restaurant._id }).select('timings').lean();
    return isWithinOpeningHours(restaurant, doc?.timings, now);
}
