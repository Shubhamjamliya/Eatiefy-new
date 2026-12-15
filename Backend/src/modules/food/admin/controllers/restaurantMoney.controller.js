import * as moneyService from '../services/restaurantMoney.service.js';

const handler = (fn, message) => async (req, res, next) => {
    try {
        const data = await fn(req);
        res.status(200).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

export const getRestaurantWallets = handler((req) => moneyService.getRestaurantWallets(req.query || {}), 'Restaurant wallets fetched successfully');
export const getRestaurantEarnings = handler((req) => moneyService.getRestaurantEarnings(req.query || {}), 'Restaurant earnings fetched successfully');
export const getAdminEarnings = handler((req) => moneyService.getAdminEarnings(req.query || {}), 'Admin earnings fetched successfully');
export const getTopRestaurants = handler((req) => moneyService.getTopRestaurantsForAdmin(req.query || {}), 'Top restaurants fetched successfully');
export const saveTopRestaurants = handler(
    (req) => moneyService.saveTopRestaurantsForAdmin(req.body || {}, req.user?.userId || req.user?.id || null),
    'Top restaurants updated successfully'
);
