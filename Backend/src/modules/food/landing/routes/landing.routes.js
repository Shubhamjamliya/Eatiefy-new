import express from 'express';
import { upload } from '../../../../middleware/upload.js';
import {
    listHeroBannersController,
    uploadHeroBannersController,
    deleteHeroBannerController,
    updateHeroBannerOrderController,
    toggleHeroBannerStatusController,
    linkRestaurantsToBannerController
} from '../controllers/heroBanner.controller.js';

import {
    listUnder250BannersController,
    uploadUnder250BannersController,
    deleteUnder250BannerController,
    updateUnder250BannerOrderController,
    toggleUnder250BannerStatusController
} from '../controllers/under250Banner.controller.js';
import {
    listDiningBannersController,
    uploadDiningBannersController,
    deleteDiningBannerController,
    updateDiningBannerOrderController,
    toggleDiningBannerStatusController
} from '../controllers/diningBanner.controller.js';
import {
    getAdminLandingSettingsController,
    updateAdminLandingSettingsController
} from '../controllers/landingSettings.controller.js';
import {
    listExploreMoreController,
    createExploreMoreController,
    updateExploreMoreController,
    deleteExploreMoreController,
    toggleExploreMoreStatusController,
    updateExploreMoreOrderController
} from '../controllers/exploreIcon.controller.js';
import {
    getPublicHeroBannersController,
    getPublicUnder250BannersController,
    getPublicDiningBannersController,
    getPublicExploreIconsController,
    getPublicGourmetController,
    getPublicLandingSettingsController
} from '../controllers/publicLanding.controller.js';
import { detectZonePublicController, listZonesPublicController, listZonesNearbyPublicController } from '../controllers/zonePublic.controller.js';
import { getPublicEnvController } from '../controllers/publicEnv.controller.js';
import {
    listGourmetAdmin,
    createGourmetAdmin,
    deleteGourmetAdmin,
    updateGourmetOrderAdmin,
    toggleGourmetStatusAdmin
} from '../controllers/top10GourmetAdmin.controller.js';
import { getPublicPageController } from '../../admin/controllers/pageContent.controller.js';
import { getPublicReferralSettingsController } from '../controllers/publicReferralSettings.controller.js';
import { getPublicActiveAds } from '../../admin/controllers/appIntroAd.controller.js';
import { reverseGeocodePublicController, computeDistancePublicController } from '../controllers/locationPublic.controller.js';
import { authMiddleware } from '../../../../core/auth/auth.middleware.js';

const optionalAuth = async (req, res, next) => {
    const authHeader = req.headers.authorization;
    if (authHeader && authHeader.startsWith('Bearer ')) {
        return authMiddleware(req, res, next);
    }
    next();
};

const router = express.Router();

// Public CMS pages (About + legal). No auth required.
router.get('/pages/:key', getPublicPageController);
// Public referral settings (no auth required).
router.get('/referral-settings', getPublicReferralSettingsController);

// Admin hero banner management
router.get('/hero-banners', optionalAuth, listHeroBannersController);
router.post(
    '/hero-banners/multiple',
    optionalAuth,
    upload.array('files'),
    uploadHeroBannersController
);
router.delete('/hero-banners/:id', optionalAuth, deleteHeroBannerController);
router.patch('/hero-banners/:id/order', optionalAuth, updateHeroBannerOrderController);
router.patch('/hero-banners/:id/status', optionalAuth, toggleHeroBannerStatusController);
router.patch('/hero-banners/:id/link-restaurants', optionalAuth, linkRestaurantsToBannerController);


// Admin under 250 banners
router.get('/hero-banners/under-250', optionalAuth, listUnder250BannersController);
router.post(
    '/hero-banners/under-250/multiple',
    optionalAuth,
    upload.array('files'),
    uploadUnder250BannersController
);
router.delete('/hero-banners/under-250/:id', optionalAuth, deleteUnder250BannerController);
router.patch('/hero-banners/under-250/:id/order', optionalAuth, updateUnder250BannerOrderController);
router.patch('/hero-banners/under-250/:id/status', optionalAuth, toggleUnder250BannerStatusController);

// Admin ads banners
router.get('/hero-banners/ads', optionalAuth, listDiningBannersController);
router.post(
    '/hero-banners/ads/multiple',
    optionalAuth,
    upload.array('files'),
    uploadDiningBannersController
);
router.delete('/hero-banners/ads/:id', optionalAuth, deleteDiningBannerController);
router.patch('/hero-banners/ads/:id/order', optionalAuth, updateDiningBannerOrderController);
router.patch('/hero-banners/ads/:id/status', optionalAuth, toggleDiningBannerStatusController);

// Admin Explore More (icons)
router.get('/hero-banners/landing/explore-more', optionalAuth, listExploreMoreController);
router.post(
    '/hero-banners/landing/explore-more',
    optionalAuth,
    upload.single('image'),
    createExploreMoreController
);
router.delete('/hero-banners/landing/explore-more/:id', optionalAuth, deleteExploreMoreController);
router.patch('/hero-banners/landing/explore-more/:id/status', optionalAuth, toggleExploreMoreStatusController);
router.patch('/hero-banners/landing/explore-more/:id/order', optionalAuth, updateExploreMoreOrderController);
router.patch(
    '/hero-banners/landing/explore-more/:id',
    optionalAuth,
    upload.single('image'),
    updateExploreMoreController
);

// Admin Gourmet (hero-banners)
router.get('/hero-banners/gourmet', optionalAuth, listGourmetAdmin);
router.post('/hero-banners/gourmet', optionalAuth, createGourmetAdmin);
router.delete('/hero-banners/gourmet/:id', optionalAuth, deleteGourmetAdmin);
router.patch('/hero-banners/gourmet/:id/order', optionalAuth, updateGourmetOrderAdmin);
router.patch('/hero-banners/gourmet/:id/status', optionalAuth, toggleGourmetStatusAdmin);

// Public landing endpoints (Food user app)
router.get('/hero-banners/public', getPublicHeroBannersController);
router.get('/hero-banners/under-250/public', getPublicUnder250BannersController);
router.get('/hero-banners/ads/public', getPublicDiningBannersController);
router.get('/explore-icons/public', getPublicExploreIconsController);
router.get('/hero-banners/gourmet/public', getPublicGourmetController);
router.get('/landing/settings/public', getPublicLandingSettingsController);
router.get('/location/reverse-geocode', reverseGeocodePublicController);
router.post('/location/distance', computeDistancePublicController);
router.get('/zones/detect', detectZonePublicController);
router.get('/zones/nearby', listZonesNearbyPublicController);
router.get('/zones/public', listZonesPublicController);
router.get('/public/env', getPublicEnvController);
router.get('/app-intro-ads/public', getPublicActiveAds);

// Admin landing settings (old paths used by admin UI)
router.get('/hero-banners/landing/settings', optionalAuth, getAdminLandingSettingsController);
router.patch('/hero-banners/landing/settings', optionalAuth, updateAdminLandingSettingsController);

export default router;

