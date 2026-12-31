/**
 * Copies the five markup rules of the previous Eatiefy, unchanged, into this database.
 *
 *   node scripts/copy-markup-rules.js           shows what would be copied; writes nothing
 *   node scripts/copy-markup-rules.js --apply   writes them. Active rules change customer prices at once
 *                                               (cached menus follow within 10 minutes).
 *
 * The data below was read from the old database on 2026-12-31. Running it twice adds nothing.
 */
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import mongoose from 'mongoose';

const INDORE = '6abb4a26e4a43c6ddce8db99';
const RATLAM = '6ab8d3d8dd39064be19cc5f2';
const ADMIN = '6a61aa767c3e25d046cb46bd';

// [_id, zoneId, scope, restaurantId, menuItemId, type, value, createdAt, updatedAt]
export const OLD_RULES = [
    ['6ac347b230ddcaecef6c9993', INDORE, 'MENU_ITEM', '6abb69a6e4a43c6ddce8ff92', '6abb6d14e4a43c6ddce90648', 'FIXED', 5, '2026-10-05T06:46:10.419Z', '2026-10-05T06:46:10.419Z'],
    ['6ac36fa29d79ded0f626b8ed', INDORE, 'MENU_ITEM', '6abfee5d211901a3da0bb03e', '6abfef46211901a3da0bb37a', 'FIXED', 10, '2026-10-05T09:36:34.538Z', '2026-10-05T09:36:34.538Z'],
    ['6ad098a7516262ed44aa18a3', RATLAM, 'GLOBAL', null, null, 'PERCENTAGE', 12, '2026-10-15T09:11:03.184Z', '2026-10-27T18:10:43.698Z'],
    ['6ad09d6c516262ed44aa2df1', INDORE, 'GLOBAL', null, null, 'PERCENTAGE', 15, '2026-10-15T09:31:24.127Z', '2026-10-25T03:57:15.571Z'],
    ['6afe952097f974e783a1c390', INDORE, 'RESTAURANT', '6afd9c6c97f974e783a103ff', null, 'PERCENTAGE', 10, '2026-11-19T06:20:16.892Z', '2026-11-19T06:20:16.892Z']
];

const oid = (value) => (value ? new mongoose.Types.ObjectId(value) : null);

const toDocument = ([id, zoneId, scope, restaurantId, menuItemId, type, value, createdAt, updatedAt]) => {
    const by = (at) => ({ userId: oid(ADMIN), name: '', email: '', phone: '', role: 'ADMIN', roleName: '', actionAt: new Date(at) });
    return {
        _id: oid(id), zoneId: oid(zoneId), scope, restaurantId: oid(restaurantId), menuItemId: oid(menuItemId),
        type, value, status: 'active', priority: 0, isDeleted: false,
        createdBy: by(createdAt), updatedBy: by(updatedAt),
        createdAt: new Date(createdAt), updatedAt: new Date(updatedAt), __v: 0
    };
};

/** @param db a connected MongoDB database handle */
export async function copyMarkupRules(db, { apply = false, log = console.log } = {}) {
    const rules = db.collection('food_pricing_rules');
    let added = 0;

    for (const doc of OLD_RULES.map(toDocument)) {
        const [zone, restaurant, dish] = await Promise.all([
            db.collection('food_zones').findOne({ _id: doc.zoneId }),
            doc.restaurantId ? db.collection('food_restaurants').findOne({ _id: doc.restaurantId }) : null,
            doc.menuItemId ? db.collection('food_items').findOne({ _id: doc.menuItemId }) : null
        ]);
        const missing = !zone || (doc.restaurantId && !restaurant) || (doc.menuItemId && !dish);
        const target = [zone?.name, restaurant?.restaurantName, dish?.name].filter(Boolean).join(' / ') || 'unknown target';
        const label = `${doc.scope} ${doc.type} ${doc.value} (${target})`;

        const key = doc.scope === 'GLOBAL' ? { zoneId: doc.zoneId } : doc.scope === 'RESTAURANT' ? { restaurantId: doc.restaurantId } : { menuItemId: doc.menuItemId };
        const present = await rules.findOne({ $or: [{ _id: doc._id }, { scope: doc.scope, status: 'active', isDeleted: false, ...key }] });

        if (present) {
            log(`skip   ${label}: a rule is already there`);
            continue;
        }
        if (apply) await rules.insertOne(doc);
        added += 1;
        log(`${apply ? 'added ' : 'would add'} ${label}${missing ? '  [restaurant or dish no longer exists: this rule does nothing]' : ''}`);
    }
    return added;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    const { default: dotenv } = await import('dotenv');
    dotenv.config();
    const uri = String(process.env.MONGODB_URI || process.env.MONGO_URI || '').trim();
    if (!uri) throw new Error('MONGODB_URI is missing');
    const apply = process.argv.includes('--apply');
    await mongoose.connect(uri, { autoIndex: false, autoCreate: false });
    const count = await copyMarkupRules(mongoose.connection.db, { apply });
    console.log(apply ? `${count} rule(s) added.` : `${count} rule(s) to add. Nothing was written; use --apply.`);
    await mongoose.disconnect();
}
