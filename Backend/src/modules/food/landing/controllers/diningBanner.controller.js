import mongoose from 'mongoose';
import {
    listDiningBanners,
    createDiningBannersFromFiles,
    deleteDiningBanner,
    updateDiningBannerOrder,
    toggleDiningBannerStatus
} from '../services/diningBanner.service.js';
import { FoodDiningBanner } from '../models/diningBanner.model.js';
import { sendResponse, sendError } from '../../../../utils/response.js';
import { ValidationError } from '../../../../core/auth/errors.js';

export const listDiningBannersController = async (req, res, next) => {
    try {
        const filter = {};
        const zoneId = req.zoneId || req.query.zoneId;
        if (zoneId && zoneId !== 'all') {
            if (zoneId === 'global') {
                filter.$or = [{ zoneId: null }, { zoneId: { $exists: false } }];
            } else if (mongoose.Types.ObjectId.isValid(zoneId)) {
                filter.zoneId = new mongoose.Types.ObjectId(zoneId);
            }
        }
        const data = await listDiningBanners(filter);
        return sendResponse(res, 200, 'Dining banners fetched successfully', { banners: data });
    } catch (error) {
        next(error);
    }
};

export const uploadDiningBannersController = async (req, res, next) => {
    try {
        if (!req.files || !req.files.length) {
            throw new ValidationError('No files uploaded');
        }

        let resolvedZoneId = null;
        const rawZoneId = (req.body.zoneId && req.body.zoneId !== "null" && req.body.zoneId !== "undefined" && req.body.zoneId !== "global")
            ? req.body.zoneId
            : (req.zoneId || null);
        resolvedZoneId = (rawZoneId && mongoose.Types.ObjectId.isValid(rawZoneId))
            ? new mongoose.Types.ObjectId(rawZoneId)
            : null;

        const meta = {
            title: req.body.title,
            ctaText: req.body.ctaText,
            ctaLink: req.body.ctaLink,
            diningType: req.body.diningType,
            zoneId: resolvedZoneId
        };

        const results = await createDiningBannersFromFiles(req.files, meta);
        const banners = (results || []).filter(r => r.success && r.banner).map(r => r.banner);
        const errors = (results || []).filter(r => !r.success).map(r => r.error);
        return sendResponse(res, 201, 'Dining banners uploaded', { banners, results, errors });
    } catch (error) {
        next(error);
    }
};

export const deleteDiningBannerController = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!id) {
            throw new ValidationError('Banner id is required');
        }


        const result = await deleteDiningBanner(id);
        return sendResponse(res, 200, result.deleted ? 'Dining banner deleted' : 'Dining banner not found', result);
    } catch (error) {
        next(error);
    }
};

export const updateDiningBannerOrderController = async (req, res, next) => {
    try {
        const { id } = req.params;
        const { order } = req.body;
        const sortOrder = Number(order);
        if (!id || Number.isNaN(sortOrder)) {
            throw new ValidationError('id and numeric order are required');
        }


        const updated = await updateDiningBannerOrder(id, sortOrder);
        return sendResponse(res, 200, 'Dining banner order updated', updated);
    } catch (error) {
        next(error);
    }
};

export const toggleDiningBannerStatusController = async (req, res, next) => {
    try {
        const { id } = req.params;
        if (!id) {
            throw new ValidationError('Banner id is required');
        }


        const banner = await FoodDiningBanner.findById(id).select('isActive').lean();
        if (!banner) {
            throw new ValidationError('Dining banner not found');
        }
        const updated = await toggleDiningBannerStatus(id, !banner.isActive);
        return sendResponse(res, 200, 'Dining banner status updated', updated);
    } catch (error) {
        next(error);
    }
};
