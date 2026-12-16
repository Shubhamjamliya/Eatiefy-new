// Home.jsx's data effects: category rail, landing config (explore icons, settings,
// gourmet), hero banners and the filtered restaurant list. The last result of each is kept in memory
// and on the phone: Home shows it at once and refreshes it quietly in the background.
import { startTransition, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";
import { useFocusEffect } from "expo-router";
import useLatest from "../../hooks/useLatest";
import { readCached, writeCached } from "../../storage/cached";
import {
  getHeroBanners,
  getMenuByRestaurantId,
  getPublicCategories,
  getPublicExploreIcons,
  getPublicGourmetRestaurants,
  getPublicLandingSettings,
  getRestaurants,
} from "../../api";
import {
  FOOD_FALLBACK_IMAGES,
  buildRestaurantParams,
  categoriesFromMenus,
  isDefaultFilterState,
  normalizeImageUrl,
  recalcDistances,
  sortRestaurantsForDisplay,
  transformRestaurant,
} from "./homeUtils";

const homePageCache = {
  categories: null,
  categoriesZone: null,
  landingZone: null,
  heroZone: null,
  restaurantsZone: null,
  lat: null,
  lng: null,
  landingExploreMore: null,
  landingExploreFetched: false,
  exploreMoreHeading: null,
  recommendedRestaurantIds: null,
  under250PriceLimit: null,
  mealsUnder: null,
  recommendedRestaurantsFromSettings: null,
  festBannerImages: null,
  heroBannerImages: null,
  heroBannersData: null,
  heroBannersFetched: false,
  gourmetRestaurants: null,
  showGourmet: true,
  restaurantsData: null,
};

const STORE_KEY = "homeCache:v1";
const STORE_TTL_MS = 24 * 60 * 60 * 1000;
// Zone already refreshed from the server since the app started, per section.
const refreshed = {};
let saveTimer = null;

function saveHomeCache() {
  clearTimeout(saveTimer);
  saveTimer = setTimeout(() => {
    const { fetchedAt, ...data } = homePageCache;
    writeCached(STORE_KEY, data, STORE_TTL_MS);
  }, 800);
}

/** Load the last Home data from the phone. Call once, before Home is first shown. */
export async function hydrateHomeCache() {
  const saved = await readCached(STORE_KEY).catch(() => null);
  if (saved) Object.assign(homePageCache, saved);
}

// About 100 m: small GPS drift must not count as a new location.
const areaKey = (value) => (Number.isFinite(Number(value)) ? Number(value).toFixed(3) : null);

export const EMPTY_FILTERS = { activeFilters: new Set(), sortBy: null, selectedCuisine: null };

export function useHomeCategories({ zoneId, zoneLoading }) {
  const [realCategories, setRealCategories] = useState(() => homePageCache.categories || []);
  const [loadingRealCategories, setLoadingRealCategories] = useState(() => !homePageCache.categories);

  useEffect(() => {
    if (zoneLoading) return undefined;
    const zone = zoneId || null;
    const cached = homePageCache.categories && homePageCache.categoriesZone === zone ? homePageCache.categories : null;
    if (cached) setRealCategories(cached);
    if (cached && refreshed.categories === zone) return undefined;
    let cancelled = false;
    setLoadingRealCategories(!cached);
    getPublicCategories(zoneId || null)
      .then((data) => {
        if (cancelled) return;
        const list = data?.categories || (Array.isArray(data) ? data : []);
        const categories = Array.isArray(list)
          ? list.map((cat, idx) => ({
              id: String(cat?.id || cat?._id || cat?.slug || idx),
              name: cat?.name || "",
              slug:
                cat?.slug ||
                String(cat?.name || "")
                  .toLowerCase()
                  .replace(/\s+/g, "-"),
              image:
                normalizeImageUrl(cat?.image || cat?.imageUrl) ||
                FOOD_FALLBACK_IMAGES[idx % FOOD_FALLBACK_IMAGES.length],
              type: cat?.type || "",
            }))
          : [];
        setRealCategories(categories);
        refreshed.categories = zone;
        Object.assign(homePageCache, { categories, categoriesZone: zone });
        saveHomeCache();
      })
      .catch(() => {
        if (!cancelled && !cached) setRealCategories([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingRealCategories(false);
      });
    return () => {
      cancelled = true;
    };
  }, [zoneId, zoneLoading]);

  return { realCategories, loadingRealCategories };
}

export function useLandingConfig({ zoneId, zoneLoading }) {
  const [state, setState] = useState(() => ({
    landingExploreMore: homePageCache.landingExploreMore || [],
    exploreMoreHeading: homePageCache.exploreMoreHeading || "Explore More",
    recommendedRestaurantIds: homePageCache.recommendedRestaurantIds || [],
    under250PriceLimit: homePageCache.under250PriceLimit || 250,
    mealsUnderConfig: homePageCache.mealsUnder || null,
    recommendedRestaurantsFromSettings: homePageCache.recommendedRestaurantsFromSettings || [],
    festBannerImages: homePageCache.festBannerImages ?? [],
    gourmetRestaurants: homePageCache.gourmetRestaurants || [],
    showGourmetSection: homePageCache.showGourmet ?? true,
  }));
  const [loadingLandingConfig, setLoadingLandingConfig] = useState(() => !homePageCache.landingExploreFetched);

  useEffect(() => {
    if (zoneLoading) return undefined;
    const cached = homePageCache.landingExploreFetched && homePageCache.landingZone === zoneId;
    if (cached) setLoadingLandingConfig(false);
    if (cached && refreshed.landing === zoneId) return undefined;
    let cancelled = false;
    setLoadingLandingConfig(!cached);
    Promise.all([
      getPublicExploreIcons(zoneId).catch(() => null),
      getPublicLandingSettings(zoneId).catch(() => null),
      getPublicGourmetRestaurants(zoneId).catch(() => []),
    ])
      .then(([exploreData, settings, gourmetData]) => {
        if (cancelled) return;
        // Offline or a failed refresh: keep what is already on screen.
        if (cached && (!exploreData || !settings)) return;
        const items = Array.isArray(exploreData?.items) ? exploreData.items : Array.isArray(exploreData) ? exploreData : [];
        const exploreMoreData = items.map((it) => ({ ...it, imageUrl: it.imageUrl || it.iconUrl, label: it.label || it.name }));
        const settingsData = settings || {};
        const next = {
          landingExploreMore: exploreMoreData,
          exploreMoreHeading: settingsData.exploreMoreHeading || "Explore More",
          recommendedRestaurantIds: settingsData.recommendedRestaurantIds || [],
          under250PriceLimit: Number(settingsData.under250PriceLimit) || 250,
          mealsUnderConfig: settingsData.mealsUnder || null,
          recommendedRestaurantsFromSettings: settingsData.recommendedRestaurants || [],
          festBannerImages: Array.isArray(settingsData.festBannerImages) ? settingsData.festBannerImages : [],
          gourmetRestaurants: Array.isArray(gourmetData) ? gourmetData : [],
          showGourmetSection: settingsData.showGourmet ?? true,
        };
        setState(next);
        Object.assign(homePageCache, {
          landingExploreMore: next.landingExploreMore,
          exploreMoreHeading: next.exploreMoreHeading,
          recommendedRestaurantIds: next.recommendedRestaurantIds,
          under250PriceLimit: next.under250PriceLimit,
          mealsUnder: next.mealsUnderConfig,
          recommendedRestaurantsFromSettings: next.recommendedRestaurantsFromSettings,
          festBannerImages: next.festBannerImages,
          gourmetRestaurants: next.gourmetRestaurants,
          showGourmet: next.showGourmetSection,
          landingExploreFetched: true,
          landingZone: zoneId,
        });
        refreshed.landing = zoneId;
        saveHomeCache();
      })
      .catch(() => {
        if (!cancelled) {
          setState((prev) => ({
            ...prev,
            landingExploreMore: [],
            exploreMoreHeading: "Explore More",
            recommendedRestaurantsFromSettings: [],
            festBannerImages: [],
            gourmetRestaurants: [],
            showGourmetSection: true,
          }));
        }
      })
      .finally(() => {
        if (!cancelled) setLoadingLandingConfig(false);
      });
    return () => {
      cancelled = true;
    };
  }, [zoneId, zoneLoading]);

  return { ...state, loadingLandingConfig };
}

export function useHeroBanners({ zoneId, zoneLoading }) {
  const [heroBannerImages, setHeroBannerImages] = useState(() => homePageCache.heroBannerImages ?? []);
  const [heroBannersData, setHeroBannersData] = useState(() => homePageCache.heroBannersData ?? []);
  const [loadingBanners, setLoadingBanners] = useState(() => !homePageCache.heroBannersFetched);

  useEffect(() => {
    if (zoneLoading) return undefined;
    const cached = homePageCache.heroBannersFetched && homePageCache.heroZone === zoneId;
    if (cached) setLoadingBanners(false);
    if (cached && refreshed.hero === zoneId) return undefined;
    let cancelled = false;
    setLoadingBanners(!cached);
    getHeroBanners(zoneId)
      .then((response) => {
        if (cancelled) return;
        const data = response?.data;
        const list = Array.isArray(data?.banners) ? data.banners : Array.isArray(data) ? data : [];
        const images = list.map((b) => (b && typeof b.imageUrl === "string" ? b.imageUrl : "")).filter(Boolean);
        setHeroBannerImages(images);
        setHeroBannersData(list);
        Object.assign(homePageCache, {
          heroBannerImages: images,
          heroBannersData: list,
          heroBannersFetched: true,
          heroZone: zoneId,
        });
        refreshed.hero = zoneId;
        saveHomeCache();
      })
      .catch(() => {
        if (cancelled || cached) return;
        setHeroBannerImages([]);
        setHeroBannersData([]);
      })
      .finally(() => {
        if (!cancelled) setLoadingBanners(false);
      });
    return () => {
      cancelled = true;
    };
  }, [zoneId, zoneLoading]);

  return { heroBannerImages, heroBannersData, loadingBanners };
}

const REFRESH_AFTER_MS = 20000;

export function useHomeRestaurants({ location, zoneId, zoneLoading }) {
  const [restaurantsData, setRestaurantsData] = useState(() => homePageCache.restaurantsData || []);
  const [loadingRestaurants, setLoadingRestaurants] = useState(() => !homePageCache.restaurantsData);
  const [appliedFilters, setAppliedFilters] = useState(EMPTY_FILTERS);
  const [isLoadingFilterResults, setIsLoadingFilterResults] = useState(false);
  const requestSeqRef = useRef(0);

  const lat = location?.latitude !== undefined ? location.latitude : location?.lat;
  const lng = location?.longitude !== undefined ? location.longitude : location?.lng;
  const city = location?.city;

  const fetchRestaurants = useCallback(
    // silent: refresh behind the current list (no skeleton, keep the list if it fails).
    async (filters = {}, options = {}) => {
      let { silent = false } = options;
      const isDefaultFetch = isDefaultFilterState(filters);
      if (isDefaultFetch && zoneLoading) return;
      const cached =
        isDefaultFetch && homePageCache.restaurantsData?.length > 0 && homePageCache.restaurantsZone === zoneId;
      if (!zoneId && !city) {
        setLoadingRestaurants(false);
        if (!cached) setRestaurantsData([]);
        return;
      }
      if (cached) {
        // Show the saved list at once; anything newer replaces it quietly.
        setLoadingRestaurants(false);
        const sameArea = homePageCache.lat === areaKey(lat) && homePageCache.lng === areaKey(lng);
        const recent = Date.now() - (homePageCache.fetchedAt || 0) < REFRESH_AFTER_MS;
        if (!silent && sameArea && recent && refreshed.restaurants === zoneId) return;
        if (!silent) setRestaurantsData(homePageCache.restaurantsData);
        silent = true;
      }

      const requestSeq = ++requestSeqRef.current;
      homePageCache.fetchedAt = Date.now();
      try {
        if (!silent) setLoadingRestaurants(true);
        const params = buildRestaurantParams(filters, { lat, lng, zoneId });
        const response = await getRestaurants(params, { noCache: true });
        if (requestSeq !== requestSeqRef.current) return;
        const restaurantsArray = response?.success ? response?.data?.restaurants : null;
        if (!restaurantsArray) {
          if (!silent) setRestaurantsData([]);
          return;
        }
        if (restaurantsArray.length === 0) {
          setRestaurantsData([]);
          return;
        }
        const transformed = restaurantsArray.map((r) => transformRestaurant(r, lat, lng));
        startTransition(() => {
          const finalSorted = sortRestaurantsForDisplay(transformed, filters.sortBy, Boolean(lat && lng));
          setRestaurantsData(finalSorted);
          if (isDefaultFetch) {
            Object.assign(homePageCache, {
              restaurantsData: finalSorted,
              restaurantsZone: zoneId,
              lat: areaKey(lat),
              lng: areaKey(lng),
            });
            refreshed.restaurants = zoneId;
            saveHomeCache();
          }
        });
      } catch {
        if (!silent) setRestaurantsData([]);
      } finally {
        if (requestSeq === requestSeqRef.current) setLoadingRestaurants(false);
      }
    },
    [lat, lng, city, zoneId, zoneLoading],
  );

  const applyFiltersAndRefetch = useCallback(
    async (nextActiveFilters, nextSortBy, nextSelectedCuisine) => {
      const next = {
        activeFilters: new Set(nextActiveFilters),
        sortBy: nextSortBy,
        selectedCuisine: nextSelectedCuisine,
      };
      setAppliedFilters(next);
      setIsLoadingFilterResults(true);
      try {
        await fetchRestaurants(next);
      } finally {
        setIsLoadingFilterResults(false);
      }
    },
    [fetchRestaurants],
  );

  useEffect(() => {
    fetchRestaurants(appliedFilters);
  }, [appliedFilters, fetchRestaurants]);

  // Timings and open/closed state change while the app stays open: refresh the list when the user
  // comes back to Home or to the app.
  const filtersRef = useLatest(appliedFilters);
  const refreshIfStale = useCallback(() => {
    if (Date.now() - (homePageCache.fetchedAt || 0) < REFRESH_AFTER_MS) return;
    fetchRestaurants(filtersRef.current, { silent: true });
  }, [fetchRestaurants, filtersRef]);
  useFocusEffect(refreshIfStale);
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") refreshIfStale();
    });
    return () => sub.remove();
  }, [refreshIfStale]);

  const sortByRef = useLatest(appliedFilters.sortBy);
  useEffect(() => {
    if (!location?.latitude || !location?.longitude) return;
    setRestaurantsData((prev) => recalcDistances(prev, location.latitude, location.longitude, sortByRef.current));
  }, [location?.latitude, location?.longitude, sortByRef]);

  return { restaurantsData, loadingRestaurants, isLoadingFilterResults, applyFiltersAndRefetch };
}

// Category rail fallback: the union of menu sections, fetched only when admin categories are empty.
export function useMenuCategories({ restaurantsData, realCategoriesCount }) {
  const [menuCategories, setMenuCategories] = useState([]);
  const [loadingMenuCategories, setLoadingMenuCategories] = useState(false);
  const seqRef = useRef(0);
  const cacheRef = useRef(new Map());

  const idsKey = useMemo(() => {
    if (!Array.isArray(restaurantsData) || restaurantsData.length === 0) return "";
    return restaurantsData
      .map((r) => String(r?.restaurantId || r?.id || "").trim())
      .filter(Boolean)
      .sort()
      .join(",");
  }, [restaurantsData]);

  useEffect(() => {
    const ids = idsKey ? idsKey.split(",").filter(Boolean) : [];
    const requestSeq = ++seqRef.current;
    if (!idsKey || realCategoriesCount !== 0) {
      setMenuCategories([]);
      setLoadingMenuCategories(false);
      return;
    }
    setLoadingMenuCategories(true);
    (async () => {
      try {
        const cache = cacheRef.current;
        const menus = [];
        for (let index = 0; index < ids.length; index += 4) {
          const batch = await Promise.all(
            ids.slice(index, index + 4).map(async (id) => {
              if (cache.has(id)) return cache.get(id);
              try {
                const res = await getMenuByRestaurantId(id);
                const menu = res?.data?.menu || null;
                cache.set(id, menu);
                return menu;
              } catch {
                cache.set(id, null);
                return null;
              }
            }),
          );
          if (requestSeq !== seqRef.current) return;
          menus.push(...batch);
        }
        if (requestSeq !== seqRef.current) return;
        setMenuCategories(categoriesFromMenus(menus));
      } finally {
        if (requestSeq === seqRef.current) setLoadingMenuCategories(false);
      }
    })();
  }, [idsKey, realCategoriesCount]);

  return { menuCategories, loadingMenuCategories };
}
