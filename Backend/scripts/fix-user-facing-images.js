// Fixes broken (404) and wrong (image does not match the name) pictures that customers see:
// restaurants, categories, food items, combos, legacy menus, order history and app logos.
// Every replacement image was checked by eye to match the dish / place.
// Old values are written to scripts/_image-fix-backup-<timestamp>.json before anything changes.
//
//   node scripts/fix-user-facing-images.js           -> dry run
//   node scripts/fix-user-facing-images.js --apply   -> write to the database in .env

import fs from 'fs';
import path from 'path';
import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/config/db.js';

const APPLY = process.argv.includes('--apply');
const u = (id, w = 600) => `https://images.unsplash.com/photo-${id}?w=${w}&q=80`;
const oid = (s) => new mongoose.Types.ObjectId(s);
const LOGO = 'https://app.eatiefy.com/logo.png';

const IMG = {
    masalaDosaThali: '1668236543090-82eba5ee5976',
    dosaLeaf: '1694849789325-914b71ab4075',
    dosaTray: '1743517894265-c86ab035adef',
    southSpread: '1787024231387-edccb8c44700',
    idliVada: '1630383249896-424e482df921',
    gulabJamun: '1593701461250-d7b22dfd3a77',
    jalebi: '1778448806221-d203c81c0b69',
    poha: '1789991184412-c29c9dfa2b39',
    butterNaan: '1756821752957-00bfcadc3748',
    dalMakhani: '1788601988466-9f361c34c6cb',
    icedCoffee: '1517701604599-bb29b565090c',
    manchurian: '1525755662778-989d0524087e',
    northThali: '1567337710282-00832b415979',
    butterChickenPot: '1606471191009-63994c53433b',
    curries: '1585937421612-70a008356fbe',
    prawns: '1559742811-822873691df8',
    fineDining: '1414235077428-338989a2e8c0',
    seasideCafe: '1559339352-11d035aa65de',
    tableSpread: '1424847651672-bf20a4b0982b',
    samosaPlatter: '1601050690117-94f5f6fa8bd7',
    kadhaiPaneer: '1588166524941-3bf61a9c41db',
    paneerTikka: '1567188040759-fb8a883dc6d8',
    paneerButter: '1631452180519-c014fe946bc7',
    vegThali: '1546833999-b9f581a1996d',
    burger: '1568901346375-23c9450c58cd',
};

// [collection, _id, { field: newValue }, why]
const PLAN = [
    // Restaurants
    ['food_restaurants', '6b07d3b998f8726d8c0ce3c9', { profileImage: u(IMG.northThali, 400) }, 'Amritsari Tadka profile showed a vegetable market'],
    ['food_restaurants', '6b07d3b998f8726d8c0ce3bc', { coverImages: [u(IMG.samosaPlatter, 800)] }, 'Sarafa (veg street food) cover showed non-veg BBQ'],
    ['food_restaurants', '6b07d3b998f8726d8c0ce3e3', { profileImage: u(IMG.prawns, 400), coverImages: [u(IMG.fineDining, 800)] }, 'Bombay Brasserie (seafood) showed pizza / burger'],
    ['food_restaurants', '6b07d3b998f8726d8c0ce3f0', { coverImages: [u(IMG.seasideCafe, 800)] }, 'Marine Drive Cafe cover was 404'],
    ['food_restaurants', '6b07d3ba98f8726d8c0ce40a', { profileImage: u(IMG.masalaDosaThali, 400), coverImages: [u(IMG.dosaLeaf, 800)] }, 'Dosa House profile showed butter chicken, cover was 404'],
    ['food_restaurants', '6b07d3d27dd7402d0f43991e', { profileImage: u(IMG.curries, 400), coverImages: [u(IMG.northThali, 800)] }, 'Ranchi Franchise had no images'],
    ['food_restaurants', '6b07d3d27dd7402d0f43991f', { profileImage: u(IMG.butterChickenPot, 400), coverImages: [u(IMG.burger, 800)] }, 'Jamshedpur Franchise had no images'],
    ['food_restaurants', '6b165249521495ea3dfb7eee', { profileImage: u(IMG.tableSpread, 400), coverImages: [u(IMG.curries, 800)] }, 'Food Zone profile was 404, no cover'],

    // Categories
    ['food_categories', '6b07d3b898f8726d8c0ce39c', { image: u(IMG.southSpread, 400) }, 'South Indian category image was 404'],
    ['food_categories', '6b07d3b898f8726d8c0ce39a', { image: u(IMG.manchurian, 400) }, 'Chinese category showed a chef, not food'],
    ['food_categories', '6b07d3b898f8726d8c0ce39e', { image: u(IMG.jalebi, 400) }, 'Sweets category showed strawberry crepes'],
    ['food_categories', '6b0d6c74a1fca41ee0429ff0', { image: u(IMG.kadhaiPaneer, 400) }, 'Panner Kolhapuri category image was 404'],
    ['food_categories', '6b1656a3521495ea3dfb84a7', { image: u(IMG.paneerTikka, 400) }, 'Food Zone "starters" category image was 404'],
    ['food_categories', '6b0d562fa1fca41ee0429275', { image: u(IMG.paneerButter, 400) }, 'Paneer Butter Masala category (inactive) had no image'],

    // Food items
    ['food_items', '6b07d3ba98f8726d8c0ce411', { image: u(IMG.dosaTray, 400) }, 'Mysore Masala Dosa image was 404'],
    ['food_items', '6b07d3ba98f8726d8c0ce415', { image: u(IMG.idliVada, 400) }, 'Idli Sambar image was 404'],
    ['food_items', '6b07d3ba98f8726d8c0ce413', { image: u(IMG.southSpread, 400) }, 'Mini South Thali showed a North Indian thali'],
    ['food_items', '6b165955521495ea3dfb8767', { image: u(IMG.vegThali, 400) }, 'Food Zone Thali image was 404'],
    ['food_items', '6b07d3beb6fa81f318c99dcf', { image: u(IMG.butterNaan, 500) }, 'Butter Naan showed samosas'],
    ['food_items', '6b07d3beb6fa81f318c99dcc', { image: u(IMG.dalMakhani, 500) }, 'Dal Makhani showed a thali'],
    ['food_items', '6b07d3beb6fa81f318c99dd8', { image: u(IMG.icedCoffee, 500) }, 'Chilled Cold Coffee showed a hot cappuccino'],
    ['food_items', '6b07d3beb6fa81f318c99ddb', { image: u(IMG.gulabJamun, 500) }, 'Hot Gulab Jamun showed strawberry crepes'],
    ['food_items', '6b07d3b998f8726d8c0ce3ba', { image: u(IMG.gulabJamun, 400) }, 'Gulab Jamun showed strawberry crepes'],
    ['food_items', '6b07d3b998f8726d8c0ce3c3', { image: u(IMG.poha, 400) }, 'Indori Poha Jalebi showed strawberry crepes'],
    ['food_items', '6b07d3b998f8726d8c0ce3e1', { image: u(IMG.manchurian, 400) }, 'Veg Manchurian showed a chef'],
    ['food_items', '6b07d3b998f8726d8c0ce3d2', { image: u(IMG.northThali, 400) }, 'Amritsari Kulcha Thali: thali with kulcha/naan'],

    // App logos (broken /uploads files)
    ...['6b07d6297dd7402d0f439c53', '6b07d6297dd7402d0f439c54', '6b07d6297dd7402d0f439c55', '6b07d6297dd7402d0f439c56']
        .map((id) => ['appconfigs', id, { logoUrl: LOGO }, 'App logo file was 404']),
];

async function run() {
    await connectDB();
    const db = mongoose.connection.db;
    console.log(APPLY ? '\n*** APPLY MODE ***\n' : '\n--- DRY RUN (pass --apply to write) ---\n');

    const backup = [];
    const itemNewImage = {}; // foodId -> { oldUrl, newUrl, name }

    for (const [coll, id, set, why] of PLAN) {
        const fields = Object.keys(set);
        const doc = await db.collection(coll).findOne({ _id: oid(id) }, { projection: Object.fromEntries([...fields, 'name', 'restaurantName'].map((f) => [f, 1])) });
        if (!doc) { console.log(`MISSING ${coll} ${id} - skipped`); continue; }
        const label = doc.restaurantName || doc.name || id;
        backup.push({ coll, id, old: Object.fromEntries(fields.map((f) => [f, doc[f] ?? null])) });
        if (coll === 'food_items') itemNewImage[id] = { oldUrl: doc.image, newUrl: set.image, name: doc.name };
        console.log(`${coll.padEnd(17)} ${String(label).padEnd(32)} ${fields.join(',')}  <- ${why}`);
        if (APPLY) await db.collection(coll).updateOne({ _id: oid(id) }, { $set: { ...set, updatedAt: new Date() } });
    }

    // Combos: item thumbnails and combo pictures that reused a changed item's image.
    let comboChanges = 0;
    for (const combo of await db.collection('food_combos').find({}).toArray()) {
        let changed = false;
        for (const side of ['draft', 'published']) {
            const c = combo[side];
            if (!c) continue;
            const swaps = {};
            for (const it of c.items || []) {
                const fix = itemNewImage[String(it.foodId)];
                if (fix && it.image !== fix.newUrl) { swaps[it.image] = fix.newUrl; it.image = fix.newUrl; changed = true; }
            }
            if (swaps[c.image]) { c.image = swaps[c.image]; changed = true; }
            if (Array.isArray(c.images)) c.images = c.images.map((x) => (swaps[x] ? ((changed = true), swaps[x]) : x));
        }
        if (changed) {
            comboChanges++;
            backup.push({ coll: 'food_combos', id: String(combo._id), note: 'items[].image / image / images updated for changed food items' });
            console.log(`food_combos       ${String(combo.published?.name || combo.draft?.name).slice(0, 60)}`);
            if (APPLY) await db.collection('food_combos').updateOne({ _id: combo._id }, { $set: { draft: combo.draft, published: combo.published } });
        }
    }

    // Legacy menus and past orders: swap the dead South Indian picture by item name.
    const DEAD = 'https://images.unsplash.com/photo-1589301760014-d929f39ce9b1?w=400&q=80';
    const byName = { 'Mysore Masala Dosa': u(IMG.dosaTray, 400), 'Idli Sambar': u(IMG.idliVada, 400) };
    for (const coll of ['food_restaurant_menus', 'food_orders']) {
        const docs = await db.collection(coll).find({ $or: [{ 'sections.items.image': DEAD }, { 'items.image': DEAD }] }).toArray();
        for (const d of docs) {
            const fixList = (arr) => (arr || []).forEach((it) => { if (it.image === DEAD) it.image = byName[it.name] || u(IMG.southSpread, 400); });
            if (d.sections) d.sections.forEach((s) => fixList(s.items));
            fixList(d.items);
            backup.push({ coll, id: String(d._id), note: `dead South Indian image replaced (was ${DEAD})` });
            console.log(`${coll.padEnd(17)} ${d._id}  dead South Indian image`);
            if (APPLY) await db.collection(coll).updateOne({ _id: d._id }, { $set: d.sections ? { sections: d.sections } : { items: d.items } });
        }
    }

    if (APPLY) {
        const file = path.resolve('scripts', `_image-fix-backup-${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
        fs.writeFileSync(file, JSON.stringify(backup, null, 2));
        console.log(`\nBackup of old values: ${file}`);
    }
    console.log(`\n${PLAN.length} direct changes, ${comboChanges} combos ${APPLY ? 'updated' : 'would change'}.`);
    await disconnectDB();
}

run().then(() => process.exit(0)).catch(async (e) => { console.error(e); await disconnectDB().catch(() => {}); process.exit(1); });
