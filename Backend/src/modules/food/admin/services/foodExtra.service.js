/**
 * Per-dish extras ("Extra pav"): optional add-ons ticked on top of one dish.
 * Unlike variants (a choice of the dish itself), an extra's price is added to the dish price.
 */
import mongoose from 'mongoose';
import { ValidationError } from '../../../../core/auth/errors.js';

const MAX_EXTRAS = 10;
const trimmed = (value) => (value == null ? '' : String(value).trim());

export const normalizeFoodExtrasInput = (value = []) => {
    if (value == null || value === '') return [];
    if (!Array.isArray(value)) throw new ValidationError('Extras must be an array');
    if (value.length > MAX_EXTRAS) throw new ValidationError(`A dish can have at most ${MAX_EXTRAS} extras`);

    const seen = new Set();
    return value.map((entry = {}) => {
        const name = trimmed(entry?.name);
        if (!name) throw new ValidationError('Each extra must have a name');
        if (seen.has(name.toLowerCase())) throw new ValidationError(`Extra "${name}" is added twice`);
        seen.add(name.toLowerCase());

        const price = Number(entry?.price);
        if (!Number.isFinite(price) || price <= 0) throw new ValidationError('Extra price must be greater than 0');

        const extra = { name, price, isAvailable: entry?.isAvailable !== false };
        const id = entry?._id || entry?.id;
        if (id && mongoose.Types.ObjectId.isValid(String(id))) extra._id = new mongoose.Types.ObjectId(String(id));
        return extra;
    });
};

export const serializeFoodExtras = (value = []) =>
    (Array.isArray(value) ? value : [])
        .map((entry = {}) => {
            const name = trimmed(entry?.name);
            const price = Number(entry?.price);
            if (!name || !Number.isFinite(price) || price <= 0) return null;
            const id = String(entry?._id || entry?.id || '');
            return { id, _id: id, name, price, isAvailable: entry?.isAvailable !== false };
        })
        .filter(Boolean);

/** True when what customers would be charged or shown changed (stock toggles don't count). */
export const extrasNeedApproval = (before = [], after = []) => {
    const key = (list) => JSON.stringify(serializeFoodExtras(list).map((e) => [e.name, e.price]));
    return key(before) !== key(after);
};
