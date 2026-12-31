import * as markups from '../services/pricingRule.service.js';

const handler = (fn, message) => async (req, res, next) => {
    try {
        const data = await fn(req);
        res.status(200).json({ success: true, message, data });
    } catch (error) {
        next(error);
    }
};

export const listPriceMarkups = handler(() => markups.listPriceMarkups(), 'Price markups fetched successfully');
export const listPriceMarkupDishes = handler((req) => markups.listPriceMarkupDishes(req.query?.restaurantId), 'Dishes fetched successfully');
export const savePriceMarkup = handler((req) => markups.savePriceMarkup(req.body || {}, req.user), 'Price markup saved');
export const setPriceMarkupStatus = handler((req) => markups.setPriceMarkupStatus(req.params.id, req.body?.status, req.user), 'Price markup updated');
export const deletePriceMarkup = handler((req) => markups.deletePriceMarkup(req.params.id, req.user), 'Price markup deleted');
