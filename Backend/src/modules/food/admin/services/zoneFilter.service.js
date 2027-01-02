import { FoodRestaurant } from '../../restaurant/models/restaurant.model.js';
import { FoodDeliveryPartner } from '../../delivery/models/deliveryPartner.model.js';
import { toZoneId } from './zoneScopedSettings.service.js';

/*
 * The zone filter of the admin lists. Both narrow a Mongo filter in place and
 * leave it alone when no zone is chosen. The condition goes into `$and`, so a
 * restaurant or rider the list is already filtered by still applies.
 */

async function limitTo(Model, filter, zoneId, field) {
    const oid = toZoneId(zoneId);
    if (!oid) return filter;
    const ids = await Model.distinct('_id', { zoneId: oid });
    filter.$and = [...(filter.$and || []), { [field]: { $in: ids } }];
    return filter;
}

/** Only records of restaurants in the zone. */
export const limitToZoneRestaurants = (filter, zoneId, field = 'restaurantId') =>
    limitTo(FoodRestaurant, filter, zoneId, field);

/** Only records of delivery partners in the zone. */
export const limitToZonePartners = (filter, zoneId, field = 'deliveryPartnerId') =>
    limitTo(FoodDeliveryPartner, filter, zoneId, field);
