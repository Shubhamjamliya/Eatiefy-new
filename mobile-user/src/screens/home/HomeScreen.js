// Port of Frontend/src/modules/Food/pages/user/Home.jsx (the Home tab).
// The page is one virtualized list: RestaurantGrid (a FlatList) with every section above
// the restaurant cards as its ListHeaderComponent. The web's `position: sticky` search row
// and category bar are reproduced with an always-mounted overlay. Which copy is visible is decided
// by opacity driven natively from the scroll position, so the hand-over happens in the same frame
// (no jerk) and scrolling never re-renders this screen.
import { useIsFocused } from "expo-router";
import { StatusBar } from "expo-status-bar";
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { Animated, FlatList, StyleSheet, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import CategoriesSection from "../../components/home/CategoriesSection";
import { BookmarkToast, ManageCollectionsSheet } from "../../components/home/CollectionsSheet";
import ExploreMoreSection from "../../components/home/ExploreMoreSection";
import FilterChipsBar from "../../components/home/FilterChipsBar";
import FestBanner from "../../components/home/FestBanner";
import FilterSheet from "../../components/home/FilterSheet";
import GourmetSection from "../../components/home/GourmetSection";
import HeroBanner from "../../components/home/HeroBanner";
import MealsUnderSection from "../../components/home/MealsUnderSection";
import RecommendedSection from "../../components/home/RecommendedSection";
import { OutOfRadiusState, RestaurantsHeading } from "../../components/home/RestaurantsSectionHeader";
import {
  ApplyingVegOverlay,
  SwitchOffVegPopup,
  SwitchingOffOverlay,
  VegModePopup,
} from "../../components/home/VegModeDialogs";
import { RestaurantGrid } from "../../components/restaurant-cards";
import { useFloatingBottom } from "../../components/shell/floating";
import { HOME_SEARCH_PLACEHOLDERS, HomeHeaderLocationRow, HomeHeaderSearchRow } from "../../components/shell/HomeHeader";
import HomeHeroBackground from "../../components/shell/HomeHeroBackground";
import { OutOfZoneScreen } from "../../components/shell/LocationGuard";
import OrderTrackingCard from "../../components/shell/OrderTrackingCard";
import StickyCartCard from "../../components/shell/StickyCartCard";
import { Text } from "../../components/ui";
import { useAppSettings } from "../../context/AppSettingsContext";
import { useAppLocation } from "../../context/LocationContext";
import { useProfile } from "../../context/ProfileContext";
import { useTheme } from "../../theme/ThemeContext";
import { buildExploreItems, buildGourmet, buildRecommended } from "./homeUtils";
import {
  useHeroBanners,
  useHomeCategories,
  useHomeRestaurants,
  useLandingConfig,
  useMenuCategories,
} from "./useHomeData";

// Sticky phases: 0 none, 1 search row pinned (web top-2), 2 search row + category bar pinned.
const SEARCH_STICKY_TOP = 8;
// Distance from the in-page category section's top to its slider (padding 10 + heading 23 + gap 12),
// and from the stuck bar's top to its slider (paddingTop 8).
const SECTION_SLIDER_OFFSET = 45;
const STUCK_SLIDER_OFFSET = 8;
const NEVER = 1e7;

const AnimatedFlatList = Animated.createAnimatedComponent(FlatList);

// The phase is only needed for touch handling and the status bar, so it lives outside React state:
// only the small components that subscribe to it re-render when it changes.
function createPhaseStore() {
  let phase = 0;
  let y = 0;
  let searchAt = NEVER;
  let categoryAt = NEVER;
  const listeners = new Set();
  const update = () => {
    const next = y >= categoryAt ? 2 : y >= searchAt ? 1 : 0;
    if (next === phase) return;
    phase = next;
    listeners.forEach((l) => l());
  };
  return {
    get: () => phase,
    onScroll: (e) => {
      y = e.nativeEvent.contentOffset.y;
      update();
    },
    setThresholds: (search, category) => {
      searchAt = search;
      categoryAt = category;
      update();
    },
    subscribe: (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
  };
}
const usePhase = (store) => useSyncExternalStore(store.subscribe, store.get);

// 0 before `at`, 1 from `at` on (or the other way round), evaluated natively on every frame.
const stepAt = (scrollY, at, from, to) =>
  scrollY.interpolate({ inputRange: [at - 1, at], outputRange: [from, to], extrapolate: "clamp" });

function HomeStatusBar({ store, isDark }) {
  return <StatusBar style={usePhase(store) === 2 ? (isDark ? "light" : "dark") : "light"} />;
}

function InPageBanner({ store, isVegMode }) {
  return <FestBanner isVegMode={isVegMode} paused={usePhase(store) === 2} />;
}

function InPageCategories({ store, ...props }) {
  return <CategoriesSection {...props} syncKey={usePhase(store) === 2 ? "hidden" : "shown"} />;
}

function StickyHeader({ store, scrollY, searchAt, categoryAt, topInset, background, searchRowProps, categoryProps, onSearchHeight, searchHeight }) {
  const phase = usePhase(store);
  return (
    <Animated.View style={[styles.sticky, { opacity: stepAt(scrollY, searchAt, 0, 1) }]} pointerEvents="box-none">
      <Animated.View
        pointerEvents="none"
        style={[styles.stickyBack, { height: topInset + searchHeight, backgroundColor: background, opacity: stepAt(scrollY, categoryAt, 0, 1) }]}
      />
      <View style={{ paddingTop: topInset }} pointerEvents={phase >= 1 ? "box-none" : "none"}>
        <View onLayout={onSearchHeight} pointerEvents="box-none">
          <SearchRow {...searchRowProps} />
        </View>
      </View>
      <Animated.View style={{ opacity: stepAt(scrollY, categoryAt, 0, 1) }} pointerEvents={phase === 2 ? "auto" : "none"}>
        <CategoriesSection {...categoryProps} stuck syncKey={phase === 2 ? "shown" : "hidden"} />
      </Animated.View>
    </Animated.View>
  );
}

// Home.jsx's placeholder cycle (every 2 s), shared by the in-page and sticky search rows
// so they always show the same text, and kept out of HomeScreen's render.
const placeholderTicker = { index: 0, listeners: new Set(), timer: null };
function subscribePlaceholder(listener) {
  placeholderTicker.listeners.add(listener);
  if (!placeholderTicker.timer) {
    placeholderTicker.timer = setInterval(() => {
      placeholderTicker.index = (placeholderTicker.index + 1) % HOME_SEARCH_PLACEHOLDERS.length;
      placeholderTicker.listeners.forEach((l) => l());
    }, 2000);
  }
  return () => {
    placeholderTicker.listeners.delete(listener);
    if (placeholderTicker.listeners.size === 0) {
      clearInterval(placeholderTicker.timer);
      placeholderTicker.timer = null;
    }
  };
}
const getPlaceholderIndex = () => placeholderTicker.index;

function SearchRow(props) {
  const placeholderIndex = useSyncExternalStore(subscribePlaceholder, getPlaceholderIndex);
  return <HomeHeaderSearchRow {...props} placeholderIndex={placeholderIndex} placeholders={HOME_SEARCH_PLACEHOLDERS} />;
}

export default function HomeScreen() {
  const insets = useSafeAreaInsets();
  const isFocused = useIsFocused();
  const { isDark } = useTheme();
  const { settings, refresh: refreshSettings } = useAppSettings();
  // Maintenance mode can be switched on while the app is open: re-read it whenever Home is shown.
  useEffect(() => {
    if (isFocused) refreshSettings();
  }, [isFocused, refreshSettings]);
  const {
    vegMode,
    setVegMode,
    vegModeOption,
    setVegModeOption,
    addFavorite,
    removeFavorite,
    isFavorite,
    getFavorites,
  } = useProfile();
  const {
    location,
    loading: zoneLoading,
    zoneId,
    isOutOfService,
    isOutOfZone,
    isOutOfRadius,
    serviceUnavailableMessage,
  } = useAppLocation();

  const { realCategories } = useHomeCategories({ zoneId, zoneLoading });
  const landing = useLandingConfig({ zoneId, zoneLoading });
  const { heroBannerImages, heroBannersData, loadingBanners } = useHeroBanners({ zoneId, zoneLoading });
  const { restaurantsData, loadingRestaurants, isLoadingFilterResults, applyFiltersAndRefetch } = useHomeRestaurants({
    location,
    zoneId,
    zoneLoading,
  });
  const { menuCategories } = useMenuCategories({ restaurantsData, realCategoriesCount: realCategories.length });
  const displayCategories = realCategories.length > 0 ? realCategories : menuCategories;

  // ---- Veg mode (the web keeps prevVegMode and only commits after the popups) ----
  const [prevVegMode, setPrevVegMode] = useState(vegMode);
  const [seenVegMode, setSeenVegMode] = useState(vegMode);
  const [handlingSwitchOff, setHandlingSwitchOff] = useState(false);
  const [showVegModePopup, setShowVegModePopup] = useState(false);
  const [showSwitchOffPopup, setShowSwitchOffPopup] = useState(false);
  const [isApplyingVegMode, setIsApplyingVegMode] = useState(false);
  const [isSwitchingOffVegMode, setIsSwitchingOffVegMode] = useState(false);
  if (seenVegMode !== vegMode) {
    setSeenVegMode(vegMode);
    if (!handlingSwitchOff) setPrevVegMode(vegMode);
  }

  const timersRef = useRef([]);
  const later = useCallback((fn, ms) => {
    const t = setTimeout(fn, ms);
    timersRef.current.push(t);
  }, []);
  useEffect(() => () => timersRef.current.forEach(clearTimeout), []);

  const handleVegModeChange = useCallback(
    (newValue) => {
      if (handlingSwitchOff) return;
      if (newValue && !prevVegMode) {
        setShowVegModePopup(true);
      } else if (!newValue && prevVegMode) {
        setHandlingSwitchOff(true);
        setShowSwitchOffPopup(true);
      } else {
        setVegMode(newValue);
        setPrevVegMode(newValue);
      }
    },
    [handlingSwitchOff, prevVegMode, setVegMode],
  );

  const dismissVegPopup = () => {
    setShowVegModePopup(false);
    setVegMode(false);
    setPrevVegMode(false);
  };
  const applyVegMode = () => {
    setShowVegModePopup(false);
    setIsApplyingVegMode(true);
    setVegMode(true);
    setPrevVegMode(true);
    later(() => setIsApplyingVegMode(false), 2000);
  };
  const keepVegMode = () => {
    setShowSwitchOffPopup(false);
    setHandlingSwitchOff(false);
    setVegMode(true);
  };
  const switchOffVegMode = () => {
    setShowSwitchOffPopup(false);
    setIsSwitchingOffVegMode(true);
    later(() => {
      setIsSwitchingOffVegMode(false);
      setHandlingSwitchOff(false);
      setVegMode(false);
      setPrevVegMode(false);
    }, 2000);
  };

  // ---- Filters ----
  const [activeFilters, setActiveFilters] = useState(() => new Set());
  const [sortBy, setSortBy] = useState(null);
  const [selectedCuisine, setSelectedCuisine] = useState(null);
  const [selectedCategory, setSelectedCategory] = useState("All");
  const [isFilterOpen, setIsFilterOpen] = useState(false);

  const toggleFilter = useCallback((filterId) => {
    setActiveFilters((prev) => {
      const next = new Set(prev);
      if (next.has(filterId)) next.delete(filterId);
      else next.add(filterId);
      return next;
    });
  }, []);

  const onToggleQuickFilter = useCallback(
    (filterId) => {
      const next = new Set(activeFilters);
      if (next.has(filterId)) next.delete(filterId);
      else next.add(filterId);
      setActiveFilters(next);
      applyFiltersAndRefetch(next, sortBy, selectedCuisine);
    },
    [activeFilters, sortBy, selectedCuisine, applyFiltersAndRefetch],
  );

  const openFilters = useCallback(() => setIsFilterOpen(true), []);

  // ---- Derived lists ----
  const matchesVegMode = useCallback(
    (restaurant) => {
      if (!vegMode) return true;
      if (vegModeOption === "pure-veg") return restaurant?.pureVegRestaurant === true;
      return true;
    },
    [vegMode, vegModeOption],
  );

  const matchesCategory = useCallback(
    (restaurant) => {
      if (selectedCategory === "All") return true;
      const wanted = selectedCategory.toLowerCase();
      if ((restaurant.cuisines || []).some((c) => c.toLowerCase() === wanted)) return true;
      const allItems = [
        ...(restaurant.menuItems || []),
        ...(restaurant.popularItems || []),
        ...(restaurant.itemDiscounts || []),
      ];
      return allItems.some((item) => item.category && item.category.toLowerCase() === wanted);
    },
    [selectedCategory],
  );

  const filteredRestaurants = useMemo(
    () => (restaurantsData || []).filter(matchesVegMode).filter(matchesCategory),
    [restaurantsData, matchesVegMode, matchesCategory],
  );

  const showRestaurantSkeleton = isLoadingFilterResults || loadingRestaurants;
  const shouldShowOutOfRadiusHome =
    !zoneLoading && isOutOfRadius && !showRestaurantSkeleton && filteredRestaurants.length === 0;

  const recommended = useMemo(
    () =>
      buildRecommended({
        zoneId,
        recommendedIds: landing.recommendedRestaurantIds,
        fromSettings: landing.recommendedRestaurantsFromSettings,
        restaurantsData,
        matchesVegMode,
      }),
    [zoneId, landing.recommendedRestaurantIds, landing.recommendedRestaurantsFromSettings, restaurantsData, matchesVegMode],
  );

  const gourmet = useMemo(
    () =>
      buildGourmet({
        show: landing.showGourmetSection,
        gourmetRestaurants: landing.gourmetRestaurants,
        restaurantsData,
        matchesVegMode,
      }),
    [landing.showGourmetSection, landing.gourmetRestaurants, restaurantsData, matchesVegMode],
  );

  const exploreItems = useMemo(() => buildExploreItems(landing.landingExploreMore), [landing.landingExploreMore]);

  // ---- Bookmarks ----
  const [showToast, setShowToast] = useState(false);
  const [showManageCollections, setShowManageCollections] = useState(false);
  const [selectedRestaurantSlug, setSelectedRestaurantSlug] = useState(null);

  const handleFavoriteToggle = useCallback(
    (restaurant, restaurantSlug, favorite) => {
      if (favorite) {
        setSelectedRestaurantSlug(restaurantSlug);
        setShowManageCollections(true);
      } else {
        addFavorite({
          slug: restaurantSlug,
          name: restaurant.name,
          cuisine: restaurant.cuisine,
          rating: restaurant.rating,
          deliveryTime: restaurant.deliveryTime,
          distance: restaurant.distance,
          priceRange: restaurant.priceRange,
          image: restaurant.image,
        });
        setShowToast(true);
        later(() => setShowToast(false), 3000);
      }
    },
    [addFavorite, later],
  );

  // ---- Sticky search row / category bar ----
  const festVideoActive = Array.isArray(landing.festBannerImages) && landing.festBannerImages.length > 0;
  const [headerBgHeight, setHeaderBgHeight] = useState(0);
  const [layout, setLayout] = useState({ searchRowY: null, anchorY: null, searchHeight: 72 });
  const setMeasure = useCallback((key, value) => {
    setLayout((prev) => (prev[key] !== null && Math.abs(prev[key] - value) < 0.5 ? prev : { ...prev, [key]: value }));
  }, []);
  const [scrollY] = useState(() => new Animated.Value(0));
  const [phaseStore] = useState(createPhaseStore);
  const categoryOffsetRef = useRef(0);

  // Scroll offsets at which the pinned copies take over from the in-page ones.
  const searchMargin = festVideoActive ? 252 : 8;
  const searchAt = layout.searchRowY === null ? NEVER : layout.searchRowY + searchMargin - insets.top - SEARCH_STICKY_TOP;
  const categoryAt =
    layout.anchorY === null
      ? NEVER
      : layout.anchorY + SECTION_SLIDER_OFFSET - insets.top - layout.searchHeight - STUCK_SLIDER_OFFSET;

  useEffect(() => phaseStore.setThresholds(searchAt, categoryAt), [phaseStore, searchAt, categoryAt]);

  const onScroll = useMemo(
    () =>
      Animated.event([{ nativeEvent: { contentOffset: { y: scrollY } } }], {
        useNativeDriver: true,
        listener: phaseStore.onScroll,
      }),
    [scrollY, phaseStore],
  );

  const onSearchRowLayout = useCallback((e) => setMeasure("searchRowY", e.nativeEvent.layout.y), [setMeasure]);
  const onAnchorLayout = useCallback((e) => setMeasure("anchorY", e.nativeEvent.layout.y), [setMeasure]);
  const onSearchHeight = useCallback((e) => setMeasure("searchHeight", e.nativeEvent.layout.height), [setMeasure]);

  const toastBottom = useFloatingBottom(80, true);

  if (!zoneLoading && isOutOfZone) {
    return (
      <View style={styles.root}>
        <OutOfZoneScreen />
      </View>
    );
  }

  const stuckBg = isDark ? "rgba(10,10,10,0.95)" : "rgba(255,255,255,0.95)";
  const pageBg = isDark ? "#0a0a0a" : "#ffffff";
  const hasItems = !shouldShowOutOfRadiusHome && filteredRestaurants.length > 0;

  const searchRowProps = { vegMode, handleVegModeChange };
  const categoryProps = {
    categories: displayCategories,
    selectedCategory,
    onSelectCategory: setSelectedCategory,
    offsetRef: categoryOffsetRef,
  };

  const header = (
    <View style={styles.header}>
      <HomeHeroBackground
        images={landing.festBannerImages}
        style={{ height: festVideoActive ? 360 + insets.top : headerBgHeight || 300 + insets.top }}
      />
      <View
        style={{ paddingTop: insets.top }}
        onLayout={(e) => setHeaderBgHeight(e.nativeEvent.layout.height)}
      >
        <HomeHeaderLocationRow location={location} vegMode={vegMode} />
        {settings?.maintenanceMode ? (
          <View style={styles.maintenance} accessibilityRole="alert">
            <Text style={styles.maintenanceTitle}>Under maintenance</Text>
            <Text style={styles.maintenanceText}>Ordering may be temporarily unavailable. Please try again later.</Text>
          </View>
        ) : null}
        <Animated.View onLayout={onSearchRowLayout} style={{ opacity: stepAt(scrollY, searchAt, 1, 0) }}>
          <SearchRow {...searchRowProps} pushSearchDown={festVideoActive} />
        </Animated.View>
        {festVideoActive ? (
          <View style={styles.festSpacer} />
        ) : (
          <View style={styles.festWrap}>
            <InPageBanner store={phaseStore} isVegMode={vegMode} />
          </View>
        )}
      </View>
      <View style={styles.spacer12} />

      <View onLayout={onAnchorLayout} />
      <Animated.View style={{ opacity: stepAt(scrollY, categoryAt, 1, 0) }}>
        <InPageCategories store={phaseStore} {...categoryProps} />
      </Animated.View>

      <HeroBanner images={heroBannerImages} bannersData={heroBannersData} loading={loadingBanners} />

      <FilterChipsBar activeFilters={activeFilters} onOpenFilters={openFilters} onToggleQuickFilter={onToggleQuickFilter} />

      <RecommendedSection restaurants={recommended} />

      <ExploreMoreSection
        heading={landing.exploreMoreHeading}
        items={exploreItems}
        showSkeleton={landing.loadingLandingConfig}
      />

      <MealsUnderSection config={landing.mealsUnderConfig} zoneId={zoneId} />

      <View style={styles.restaurantsTop}>
        <GourmetSection restaurants={gourmet} />
        <RestaurantsHeading count={filteredRestaurants.length} />
      </View>
      {shouldShowOutOfRadiusHome ? <OutOfRadiusState message={serviceUnavailableMessage} /> : null}
      {hasItems ? <View style={styles.gridTop} /> : null}
    </View>
  );

  return (
    <View style={[styles.root, { backgroundColor: pageBg }]}>
      {isFocused ? <HomeStatusBar store={phaseStore} isDark={isDark} /> : null}

      <RestaurantGrid
        ListComponent={AnimatedFlatList}
        restaurants={shouldShowOutOfRadiusHome ? [] : filteredRestaurants}
        isOutOfService={isOutOfService}
        isLoading={showRestaurantSkeleton}
        isFavorite={isFavorite}
        onToggleFavorite={handleFavoriteToggle}
        ListHeaderComponent={header}
        contentContainerStyle={styles.listContent}
        onScroll={onScroll}
        scrollEventThrottle={16}
        removeClippedSubviews={false}
        style={{ backgroundColor: pageBg }}
      />

      <StickyHeader
        store={phaseStore}
        scrollY={scrollY}
        searchAt={searchAt}
        categoryAt={categoryAt}
        topInset={insets.top}
        background={stuckBg}
        searchRowProps={searchRowProps}
        categoryProps={categoryProps}
        searchHeight={layout.searchHeight}
        onSearchHeight={onSearchHeight}
      />

      <FilterSheet
        visible={isFilterOpen}
        onClose={() => setIsFilterOpen(false)}
        activeFilters={activeFilters}
        sortBy={sortBy}
        hasSelection={activeFilters.size > 0 || Boolean(sortBy) || Boolean(selectedCuisine)}
        isLoading={isLoadingFilterResults}
        onToggleFilter={toggleFilter}
        onSetSortBy={setSortBy}
        onClearAll={() => {
          setActiveFilters(new Set());
          setSortBy(null);
          setSelectedCuisine(null);
        }}
        onApply={() => {
          setIsFilterOpen(false);
          applyFiltersAndRefetch(activeFilters, sortBy, selectedCuisine);
        }}
      />

      <VegModePopup
        visible={showVegModePopup}
        option={vegModeOption}
        onSelectOption={setVegModeOption}
        onApply={applyVegMode}
        onDismiss={dismissVegPopup}
      />
      <SwitchOffVegPopup visible={showSwitchOffPopup} onSwitchOff={switchOffVegMode} onKeep={keepVegMode} />
      <ApplyingVegOverlay visible={isApplyingVegMode} />
      <SwitchingOffOverlay visible={isSwitchingOffVegMode} />

      <ManageCollectionsSheet
        visible={showManageCollections}
        slug={selectedRestaurantSlug}
        isFavorite={isFavorite}
        favoritesCount={getFavorites().length}
        onUncheck={(slug) => {
          removeFavorite(slug);
          setSelectedRestaurantSlug(null);
          setShowManageCollections(false);
        }}
        onClose={() => setShowManageCollections(false)}
        onDone={() => {
          setSelectedRestaurantSlug(null);
          setShowManageCollections(false);
        }}
      />

      <BookmarkToast visible={showToast} bottom={toastBottom} />
      <StickyCartCard hasBottomNav />
      <OrderTrackingCard hasBottomNav />
    </View>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  header: { position: "relative" },
  festSpacer: { height: 12 },
  maintenance: {
    marginHorizontal: 16,
    marginVertical: 8,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: "#fcd34d",
    backgroundColor: "#fffbeb",
  },
  maintenanceTitle: { fontSize: 14, fontWeight: "700", color: "#92400e" },
  maintenanceText: { fontSize: 12, color: "#92400e" },
  festWrap: { paddingBottom: 16 },
  spacer12: { height: 12 },
  restaurantsTop: { paddingTop: 12 },
  gridTop: { height: 4 },
  listContent: { paddingTop: 0 },
  sticky: { position: "absolute", top: 0, left: 0, right: 0, zIndex: 20 },
  stickyBack: { position: "absolute", top: 0, left: 0, right: 0 },
});
