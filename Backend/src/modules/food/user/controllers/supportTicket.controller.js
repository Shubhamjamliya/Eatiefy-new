import mongoose from 'mongoose';
import { FoodSupportTicket } from '../models/supportTicket.model.js';
import { sendResponse, sendError } from '../../../../utils/response.js';
import { notifyRestaurantSafely } from '../../../../core/notifications/notification.service.js';

export async function createSupportTicketController(req, res, next) {
    try {
        const userId = req.user?.userId;
        const body = req.body || {};
        const type = String(body.type || '').trim();
        const issueType = String(body.issueType || '').trim();
        const description = String(body.description || '').trim();
        if (!['order', 'restaurant', 'other'].includes(type)) {
            return sendError(res, 400, 'Invalid ticket type');
        }
        if (!issueType) return sendError(res, 400, 'issueType required');
        const doc = {
            userId: new mongoose.Types.ObjectId(userId),
            type,
            issueType,
            description
        };
        let order = null;
        if (type === 'order') {
            if (!body.orderId || !mongoose.Types.ObjectId.isValid(body.orderId)) {
                return sendError(res, 400, 'orderId required');
            }
            const orderMongoId = new mongoose.Types.ObjectId(body.orderId);
            doc.orderId = orderMongoId;
            // Also try to link restaurantId automatically if possible
            const { FoodOrder } = await import('../../../food/orders/models/order.model.js');
            order = await FoodOrder.findById(orderMongoId).select('restaurantId userId order_id').lean();
            // A customer can only complain about their own order.
            if (!order || String(order.userId) !== String(userId)) {
                return sendError(res, 404, 'Order not found');
            }
            if (order.restaurantId) {
                doc.restaurantId = order.restaurantId;
            }
        }
        if (type === 'restaurant') {
            if (!body.restaurantId || !mongoose.Types.ObjectId.isValid(body.restaurantId)) {
                return sendError(res, 400, 'restaurantId required');
            }
            doc.restaurantId = new mongoose.Types.ObjectId(body.restaurantId);
        }
        const created = await FoodSupportTicket.create(doc);
        // Tell the restaurant about complaints on its orders (the ones its Feedback screen lists).
        if (order) {
            await notifyRestaurantSafely(order.restaurantId, {
                type: 'restaurant_complaint',
                title: 'New customer complaint',
                message: `A customer reported "${issueType.slice(0, 80)}" on order #${order.order_id || order._id}.`,
                link: '/restaurant/feedback?tab=complaints',
                data: { ticketId: String(created._id), orderId: String(order._id) }
            });
        }
        return sendResponse(res, 201, 'Ticket created', { ticket: created.toObject() });
    } catch (e) {
        next(e);
    }
}

export async function listMySupportTicketsController(req, res, next) {
    try {
        const userId = req.user?.userId;
        const limit = Math.min(Math.max(parseInt(req.query?.limit, 10) || 20, 1), 50);
        const page = Math.max(parseInt(req.query?.page, 10) || 1, 1);
        const skip = (page - 1) * limit;
        const [tickets, total] = await Promise.all([
            FoodSupportTicket.find({ userId: new mongoose.Types.ObjectId(userId) })
                .sort({ createdAt: -1 })
                .skip(skip)
                .limit(limit)
                .lean(),
            FoodSupportTicket.countDocuments({ userId: new mongoose.Types.ObjectId(userId) })
        ]);
        return sendResponse(res, 200, 'Tickets fetched', { tickets, total, page, limit });
    } catch (e) {
        next(e);
    }
}
