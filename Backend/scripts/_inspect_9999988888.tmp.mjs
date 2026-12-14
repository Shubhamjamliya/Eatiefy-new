import mongoose from 'mongoose';
import { connectDB, disconnectDB } from '../src/config/db.js';
import { FoodExploreIcon } from '../src/modules/food/landing/models/exploreIcon.model.js';
await connectDB();
const ICONS = [
  { label: 'Offers', iconUrl: 'https://hungrymen.in/assets/offers-CkPy4_Gh.png', linkType: 'offers', targetPath: '/food/user/offers', sortOrder: 0 },
  { label: 'Gourmet', iconUrl: 'https://hungrymen.in/assets/gourmet-DJp3B6uk.png', linkType: 'gourmet', targetPath: '/food/user/gourmet', sortOrder: 1 },
  { label: 'Collections', iconUrl: 'https://hungrymen.in/assets/collection-BCCwsi5j.png', linkType: 'collections', targetPath: '/food/user/profile/favorites', sortOrder: 2 },
];
for (const ic of ICONS) {
  const ex = await FoodExploreIcon.findOne({ label: new RegExp(`^${ic.label}$`, 'i'), zoneId: null });
  if (ex) { Object.assign(ex, ic, { isActive: true }); await ex.save(); console.log('updated', ic.label); }
  else { await FoodExploreIcon.create({ ...ic, zoneId: null, isActive: true, publicId: null }); console.log('created', ic.label); }
}
await disconnectDB(); process.exit(0);
