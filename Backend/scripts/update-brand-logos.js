// Points the stored business-setting logos + favicon at the bundled Eatiefy brand files
// (served from the web build: Frontend/public). Run: node scripts/update-brand-logos.js
import mongoose from 'mongoose';
import { config } from '../src/config/env.js';

const NEXT = {
    logo: '/logo.png',
    userLogo: '/images/eatiefy_user.png',
    restaurantLogo: '/images/eatiefy_partner.png',
    deliveryLogo: '/images/eatiefy_delivery.png',
    favicon: '/logo.png',
};

await mongoose.connect(config.mongodbUri);
const col = mongoose.connection.db.collection('foodbusinesssettings');
const before = await col.findOne({});
console.log('before:', JSON.stringify(Object.fromEntries(Object.keys(NEXT).map((k) => [k, before?.[k]?.url]))));
const $set = Object.fromEntries(Object.entries(NEXT).map(([k, url]) => [k, { url, publicId: null }]));
const res = await col.updateMany({}, { $set });
console.log('updated documents:', res.modifiedCount);
await mongoose.disconnect();
