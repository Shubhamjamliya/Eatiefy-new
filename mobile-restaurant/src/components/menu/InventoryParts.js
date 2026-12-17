// Presentational pieces of Inventory.jsx: tab buttons, the search/filter card, a category
// accordion with its item cards, the add-on form and card, the filter popup and the floating
// "Jump to category" menu.
import {
  ChevronDown,
  ChevronUp,
  Pencil,
  Search,
  SlidersHorizontal,
  ThumbsUp,
  Trash2,
  Upload,
  Utensils,
  X,
} from "lucide-react-native";
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { AppImage, inputFont, ScalePressable, Text } from "../ui";
import { useTheme } from "../../theme/ThemeContext";
import { CenterSheet, MenuSwitch } from "./common";
import { pal } from "./palette";
import { getRuleStatusLabel } from "./stockRules";

const APPROVAL_META = {
  rejected: { label: "Rejected", fg: pal.red700, border: pal.red200 },
  pending: { label: "Pending", fg: pal.amber700, border: pal.amber200 },
  approved: { label: "Approved", fg: pal.emerald700, border: pal.emerald200 },
};

const approvalMeta = (status) => {
  const s = String(status || "approved").toLowerCase();
  return APPROVAL_META[s] || APPROVAL_META.approved;
};

export function InventoryTabs({ activeTab, onChange, totalItems, addonCount }) {
  const { colors } = useTheme();
  const tab = (id, label, count) => {
    const active = activeTab === id;
    return (
      <Pressable
        key={id}
        onPress={() => onChange(id)}
        accessibilityRole="tab"
        accessibilityState={{ selected: active }}
        style={[styles.tab, active && styles.tabActive]}
      >
        <Text style={[styles.tabLabel, { color: active ? colors.primary : pal.slate500 }]} numberOfLines={1}>
          {label}
        </Text>
        <Text style={styles.tabCountText}>{count}</Text>
      </Pressable>
    );
  };
  return (
    <View style={styles.tabsWrap}>
      <View style={styles.tabsRow}>
        {tab("all-items", "All items", totalItems)}
        {tab("add-ons", "Add ons", addonCount)}
      </View>
    </View>
  );
}

// Search, filter and add in one row, with the filter chips under it.
export function SearchToolsCard({
  activeTab,
  searchQuery,
  onSearchChange,
  selectedFilter,
  onOpenFilter,
  onAddItem,
  isAddAddonOpen,
  onToggleAddon,
  filterOptions,
  filterCounts,
  onSelectFilter,
  onChipsTouch,
}) {
  const { colors } = useTheme();
  const isAddons = activeTab === "add-ons";
  return (
    <View style={styles.toolsWrap}>
      <View style={styles.toolsRow}>
        <View style={styles.searchBox}>
          <Search size={16} color={pal.slate400} style={styles.searchIcon} />
          <TextInput
            value={searchQuery}
            onChangeText={onSearchChange}
            placeholder={isAddons ? "Search add-ons" : "Search menu"}
            placeholderTextColor={pal.slate400}
            selectionColor={colors.primary}
            style={[styles.searchInput, inputFont]}
          />
          {searchQuery ? (
            <Pressable onPress={() => onSearchChange("")} style={styles.searchClear} hitSlop={6} accessibilityLabel="Clear search">
              <X size={16} color={pal.slate400} />
            </Pressable>
          ) : null}
        </View>
        <Pressable onPress={onOpenFilter} style={styles.filterBtn} accessibilityLabel="Filters">
          <SlidersHorizontal size={16} color={colors.primary} />
          {selectedFilter !== "all" ? <View style={[styles.filterDot, { backgroundColor: colors.primary }]} /> : null}
        </Pressable>
        <Pressable onPress={isAddons ? onToggleAddon : onAddItem} style={[styles.primaryBtn, { backgroundColor: colors.primary }]}>
          <Text style={styles.primaryBtnText}>{isAddons && isAddAddonOpen ? "Close" : "+ Add"}</Text>
        </Pressable>
      </View>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={styles.chipsScroll}
        onTouchStart={onChipsTouch}
        contentContainerStyle={styles.chipsRow}
        keyboardShouldPersistTaps="handled"
      >
        {filterOptions.map((option) => {
          const isActive = selectedFilter === option.value;
          return (
            <Pressable
              key={option.value}
              onPress={() => onSelectFilter(option.value)}
              style={[styles.chip, isActive && { borderColor: colors.primary, backgroundColor: colors.primary }]}
            >
              <Text style={[styles.chipText, { color: isActive ? "#ffffff" : pal.slate600 }]}>{option.label}</Text>
              <Text style={[styles.chipText, { color: isActive ? "rgba(255,255,255,0.7)" : pal.slate400 }]}>
                {filterCounts[option.value] || 0}
              </Text>
            </Pressable>
          );
        })}
      </ScrollView>
    </View>
  );
}

// Photo used by dish and add-on rows.
function Thumb({ uri }) {
  return <View style={styles.thumb}>{uri ? <AppImage src={uri} width={72} style={styles.thumbImage} placeholderType="food" /> : null}</View>;
}

function StockSwitch({ on, label, onChange }) {
  return (
    <View style={styles.stockRow}>
      <MenuSwitch value={on} onValueChange={onChange} />
      <Text numberOfLines={1} style={[styles.stockText, { color: on ? pal.green600 : pal.rose600 }]}>
        {label}
      </Text>
    </View>
  );
}

function StatusPill({ status }) {
  if (status !== "pending" && status !== "rejected") return null;
  const meta = approvalMeta(status);
  return (
    <View style={[styles.pill, { borderColor: meta.border }]}>
      <Text style={[styles.pillText, { color: meta.fg }]}>{meta.label}</Text>
    </View>
  );
}

function ItemCard({ category, item, first, onEdit, onDelete, onRecommend, onToggle }) {
  const isRejected = item.approvalStatus === "rejected";
  const vegColor = item.isVeg ? pal.green600 : pal.red600;
  return (
    <View style={[styles.itemRow, !first && styles.itemDivider]}>
      <View style={styles.rowTop}>
        <Thumb uri={item.image} />
        <View style={styles.rowInfo}>
          <View style={styles.titleRow}>
            <View style={[styles.vegBox, { borderColor: vegColor }]}>
              <View style={[styles.vegDot, { backgroundColor: vegColor }]} />
            </View>
            <Text style={styles.itemName} numberOfLines={2}>
              {item.name}
            </Text>
          </View>
          <View style={styles.priceRow}>
            {item.price !== "" && item.price != null ? <Text style={styles.price}>{"\u20B9"}{item.price}</Text> : null}
            <StatusPill status={item.approvalStatus} />
          </View>
          {isRejected && item.rejectionReason ? <Text style={styles.reason}>{item.rejectionReason}</Text> : null}
        </View>
      </View>

      {item.extras?.length ? (
        <View style={styles.extrasRow}>
          <Text style={styles.extrasLabel}>Extras:</Text>
          {item.extras.map((extra) => (
            <View key={extra.id || extra.name} style={styles.extraChip}>
              <Text style={[styles.extraText, extra.isAvailable === false && styles.extraOff]}>
                {extra.name} +{"\u20B9"}{extra.price}
              </Text>
            </View>
          ))}
        </View>
      ) : null}

      <View style={styles.actionRow}>
        <StockSwitch
          on={item.inStock}
          label={item.inStock ? "In stock" : getRuleStatusLabel(item.stockRule)}
          onChange={(checked) => onToggle("item", category.id, item.id, checked)}
        />
        <View style={styles.actions}>
          <Pressable
            onPress={() => onRecommend(category.id, item.id)}
            accessibilityLabel="Recommend"
            style={[styles.iconBtn, item.isRecommended && { backgroundColor: pal.blue600, borderColor: pal.blue600 }]}
          >
            <ThumbsUp size={16} color={item.isRecommended ? "#ffffff" : pal.slate400} />
          </Pressable>
          <Pressable onPress={() => onDelete(item.id || item._id)} accessibilityLabel="Delete item" style={styles.iconBtn}>
            <Trash2 size={16} color={pal.rose600} />
          </Pressable>
          <Pressable onPress={() => onEdit(category, item)} style={[styles.editBtn, isRejected && { backgroundColor: pal.red600 }]}>
            <Pencil size={14} color={isRejected ? "#ffffff" : pal.slate800} />
            <Text style={[styles.editText, isRejected && { color: "#ffffff" }]}>{isRejected ? "Fix" : "Edit"}</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function CategoryCard({ category, expanded, onToggleExpand, onToggle, busy, ...itemHandlers }) {
  const items = category.items || [];
  const outCount = items.filter((i) => !i.inStock).length;
  const total = items.length || category.itemCount || 0;
  return (
    <View style={[styles.catCard, busy && { opacity: 0.6 }]}>
      <Pressable onPress={() => onToggleExpand(category.id)} style={styles.catHeader}>
        {expanded ? <ChevronUp size={20} color={pal.slate400} /> : <ChevronDown size={20} color={pal.slate400} />}
        <View style={styles.rowInfo}>
          <Text style={styles.catName} numberOfLines={1}>
            {category.name}
          </Text>
          <Text style={styles.catSub}>
            {total} item{total !== 1 ? "s" : ""}
            {outCount > 0 ? <Text style={styles.catOut}> · {outCount} out of stock</Text> : null}
          </Text>
        </View>
        <MenuSwitch value={category.inStock} onValueChange={(checked) => onToggle("category", category.id, null, checked)} />
      </Pressable>
      {expanded ? (
        <View style={styles.catItems}>
          {items.map((item, index) => (
            <ItemCard key={item.id} category={category} item={item} first={index === 0} onToggle={onToggle} {...itemHandlers} />
          ))}
        </View>
      ) : null}
      {busy ? (
        <View style={styles.busyOverlay}>
          <ActivityIndicator size="small" color={pal.slate400} />
        </View>
      ) : null}
    </View>
  );
}

export function AddonCard({ addon, onEdit, onDelete, onToggle }) {
  const available = addon.isAvailable !== false;
  const image = Array.isArray(addon.images) && addon.images[0] ? addon.images[0] : null;
  return (
    <View style={styles.addonCard}>
      <View style={styles.rowTop}>
        <Thumb uri={image} />
        <View style={styles.rowInfo}>
          <Text style={styles.itemName} numberOfLines={2}>
            {addon.name}
          </Text>
          <View style={styles.priceRow}>
            <Text style={styles.price}>{"\u20B9"}{addon.price}</Text>
            <StatusPill status={addon.approvalStatus} />
          </View>
          {addon.description ? (
            <Text style={styles.addonDesc} numberOfLines={2}>
              {addon.description}
            </Text>
          ) : null}
          {addon.approvalStatus === "rejected" && addon.rejectionReason ? (
            <Text style={styles.reason}>Reason: {addon.rejectionReason}</Text>
          ) : null}
        </View>
      </View>
      <View style={styles.actionRow}>
        <StockSwitch on={available} label={available ? "In stock" : "Out of stock"} onChange={(checked) => onToggle(addon.id, checked)} />
        <View style={styles.actions}>
          <Pressable onPress={() => onDelete(addon.id)} style={styles.iconBtn} accessibilityLabel="Delete add-on">
            <Trash2 size={16} color={pal.rose600} />
          </Pressable>
          <Pressable onPress={() => onEdit(addon)} style={styles.editBtn}>
            <Pencil size={14} color={pal.slate800} />
            <Text style={styles.editText}>Edit</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

export function AddonForm({
  name,
  setName,
  description,
  setDescription,
  price,
  setPrice,
  preview,
  file,
  onPickImage,
  onCancel,
  onSave,
  saving,
}) {
  const { colors } = useTheme();
  return (
    <View style={styles.addonForm}>
      <View>
        <Text style={styles.formLabel}>Add-on Name *</Text>
        <TextInput
          value={name}
          onChangeText={setName}
          placeholder="e.g., Coke, Chips"
          placeholderTextColor={pal.gray400}
          selectionColor={colors.primary}
          style={[styles.formInput, inputFont]}
        />
      </View>
      <View>
        <Text style={styles.formLabel}>Description</Text>
        <TextInput
          value={description}
          onChangeText={setDescription}
          placeholder="Describe the add-on..."
          placeholderTextColor={pal.gray400}
          selectionColor={colors.primary}
          multiline
          numberOfLines={3}
          textAlignVertical="top"
          style={[styles.formInput, inputFont, { minHeight: 80 }]}
        />
      </View>
      <View>
        <Text style={styles.formLabel}>Price (₹) *</Text>
        <TextInput
          value={String(price ?? "")}
          onChangeText={setPrice}
          placeholder="0.00"
          placeholderTextColor={pal.gray400}
          selectionColor={colors.primary}
          keyboardType="decimal-pad"
          style={[styles.formInput, inputFont]}
        />
      </View>
      <View>
        <Text style={styles.formLabel}>Image (1 only)</Text>
        {preview ? <AppImage src={preview} width={96} style={styles.addonPreview} placeholderType="food" /> : null}
        <Pressable onPress={onPickImage} style={styles.uploadBtn}>
          <View style={styles.uploadRow}>
            <Upload size={16} color={pal.gray500} />
            <Text style={styles.uploadTitle} numberOfLines={1}>
              {file?.fileName || file?.name || "Upload image"}
            </Text>
          </View>
          <Text style={styles.uploadSub}>{file ? "Image selected successfully" : "Tap to choose 1 image from your device"}</Text>
        </Pressable>
        <Text style={styles.uploadHint}>PNG, JPG, WEBP, HEIC up to 5MB.</Text>
      </View>
      <View style={styles.formActions}>
        <Pressable onPress={onCancel} style={styles.cancelBtn}>
          <Text style={styles.cancelText}>Cancel</Text>
        </Pressable>
        <Pressable
          onPress={onSave}
          disabled={saving}
          style={[styles.submitBtn, { backgroundColor: colors.primary, opacity: saving ? 0.5 : 1 }]}
        >
          {saving ? <ActivityIndicator size="small" color="#ffffff" /> : null}
          <Text style={styles.submitText}>{saving ? "Saving..." : "Submit for approval"}</Text>
        </Pressable>
      </View>
    </View>
  );
}

export function FilterSheet({ open, onClose, activeTab, options, counts, selectedFilter, onSelect, onClear, onApply }) {
  const { colors } = useTheme();
  return (
    <CenterSheet open={open} onClose={onClose} contentStyle={styles.filterBody}>
      <View style={styles.filterHead}>
        <View style={{ flex: 1 }}>
          <Text style={styles.filterTitle}>Filters</Text>
          <Text style={styles.filterDesc}>
            {activeTab === "add-ons"
              ? "Refine the add-ons list by availability or approval status."
              : "Refine your inventory by stock state, recommendation, or food type."}
          </Text>
        </View>
        {selectedFilter !== "all" ? (
          <View style={styles.activeChip}>
            <Text style={styles.activeChipText}>Active</Text>
          </View>
        ) : null}
      </View>
      <View style={styles.filterList}>
        {options.map((option) => {
          const checked = selectedFilter === option.value;
          return (
            <Pressable key={option.value} onPress={() => onSelect(option.value)} style={styles.filterRow}>
              <View style={styles.filterRowLeft}>
                <View style={[styles.radio, { borderColor: checked ? colors.primaryStrong : pal.gray300 }]}>
                  {checked ? <View style={[styles.radioDot, { backgroundColor: colors.primaryStrong }]} /> : null}
                </View>
                <Text style={styles.filterLabel}>{option.label}</Text>
              </View>
              <View style={styles.filterCount}>
                <Text style={styles.filterCountText}>{counts[option.value] || 0}</Text>
              </View>
            </Pressable>
          );
        })}
      </View>
      <View style={styles.filterActions}>
        {selectedFilter !== "all" ? (
          <Pressable onPress={onClear} style={[styles.filterBtnAction, styles.filterClear]}>
            <Text style={styles.filterClearText}>Clear</Text>
          </Pressable>
        ) : null}
        <Pressable onPress={onApply} style={[styles.filterBtnAction, { backgroundColor: colors.primary }]}>
          <Text style={styles.filterApplyText}>Apply</Text>
        </Pressable>
      </View>
    </CenterSheet>
  );
}

export function JumpMenu({ open, onToggle, onClose, categories, onJump, bottom, popupWidth, popupHeight }) {
  const { colors } = useTheme();
  return (
    <>
      {open ? <Pressable style={styles.jumpBackdrop} onPress={onClose} /> : null}
      {open ? (
        <View style={[styles.jumpPopup, { bottom: bottom + 48, width: popupWidth, height: popupHeight }]}>
          <View style={[styles.jumpHead, { backgroundColor: colors.primaryTint6 }]}>
            <Text style={[styles.jumpTitle, { color: colors.primaryStrong }]}>Jump to category</Text>
          </View>
          <View style={styles.jumpDivider} />
          <ScrollView style={{ flex: 1 }} contentContainerStyle={styles.jumpList}>
            {categories.map((category, index) => {
              const itemCount = category.itemCount || category.items?.length || 0;
              const isLast = index === categories.length - 1;
              return (
                <Pressable key={category.id} onPress={() => onJump(category.id)} style={styles.jumpRow}>
                  <View style={styles.jumpRowInner}>
                    <Text style={styles.jumpName}>{category.name}</Text>
                    <View style={styles.jumpCount}>
                      <Text style={styles.jumpCountText}>{itemCount}</Text>
                    </View>
                  </View>
                  {!isLast ? <View style={styles.jumpDash} /> : null}
                </Pressable>
              );
            })}
          </ScrollView>
        </View>
      ) : null}
      <ScalePressable scaleTo={0.96} onPress={onToggle} style={[styles.jumpBtn, { bottom }]}>
        {open ? <X size={16} color={colors.primaryStrong} /> : <Utensils size={16} color={colors.primary} />}
        <Text style={[styles.jumpBtnText, { color: colors.primaryStrong }]}>{open ? "Close" : "Menu"}</Text>
      </ScalePressable>
    </>
  );
}

const styles = StyleSheet.create({
  tabsWrap: { paddingHorizontal: 12, paddingTop: 12, paddingBottom: 4, backgroundColor: pal.pageBg },
  tabsRow: { flexDirection: "row", gap: 4, padding: 4, borderRadius: 12, backgroundColor: pal.slate200 },
  tab: { flex: 1, height: 40, borderRadius: 8, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8 },
  tabActive: { backgroundColor: "#ffffff" },
  tabLabel: { fontSize: 14, fontWeight: "600" },
  tabCountText: { fontSize: 12, color: pal.slate400 },
  toolsWrap: { paddingHorizontal: 12, paddingVertical: 8, backgroundColor: pal.pageBg },
  toolsRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  searchBox: { flex: 1, justifyContent: "center" },
  searchIcon: { position: "absolute", left: 12, zIndex: 1 },
  searchInput: {
    height: 44, borderRadius: 12, borderWidth: 1, borderColor: pal.slate200, backgroundColor: "#ffffff",
    paddingLeft: 36, paddingRight: 36, fontSize: 15, color: pal.slate900,
  },
  searchClear: { position: "absolute", right: 10, padding: 4 },
  filterBtn: {
    width: 44, height: 44, borderRadius: 12, borderWidth: 1, borderColor: pal.slate200, backgroundColor: "#ffffff",
    alignItems: "center", justifyContent: "center",
  },
  filterDot: { position: "absolute", right: 7, top: 7, width: 8, height: 8, borderRadius: 4 },
  primaryBtn: { height: 44, borderRadius: 12, paddingHorizontal: 16, alignItems: "center", justifyContent: "center" },
  primaryBtnText: { fontSize: 14, fontWeight: "600", color: "#ffffff" },
  chipsScroll: { marginTop: 8 },
  chipsRow: { gap: 8 },
  chip: {
    height: 32, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 9999, borderWidth: 1,
    borderColor: pal.slate200, backgroundColor: "#ffffff", paddingHorizontal: 12,
  },
  chipText: { fontSize: 12, fontWeight: "600" },
  catCard: { borderRadius: 16, borderWidth: 1, borderColor: pal.slate200, backgroundColor: "#ffffff", overflow: "hidden" },
  catHeader: { flexDirection: "row", alignItems: "center", gap: 12, padding: 12 },
  catName: { fontSize: 16, fontWeight: "700", color: pal.slate900 },
  catSub: { fontSize: 12, color: pal.slate500 },
  catOut: { fontSize: 12, fontWeight: "600", color: pal.rose600 },
  catItems: { borderTopWidth: 1, borderTopColor: pal.slate100, paddingHorizontal: 12 },
  busyOverlay: { ...StyleSheet.absoluteFill, alignItems: "center", justifyContent: "center", backgroundColor: "rgba(255,255,255,0.7)" },
  itemRow: { paddingVertical: 12 },
  itemDivider: { borderTopWidth: 1, borderTopColor: pal.slate100 },
  addonCard: { borderRadius: 16, borderWidth: 1, borderColor: pal.slate200, backgroundColor: "#ffffff", padding: 12 },
  rowTop: { flexDirection: "row", gap: 12 },
  rowInfo: { flex: 1, minWidth: 0 },
  thumb: { width: 72, height: 72, borderRadius: 12, overflow: "hidden", backgroundColor: pal.slate100 },
  thumbImage: { width: "100%", height: "100%" },
  titleRow: { flexDirection: "row", alignItems: "flex-start", gap: 8 },
  vegBox: { marginTop: 3, width: 14, height: 14, borderRadius: 3, borderWidth: 1, alignItems: "center", justifyContent: "center" },
  vegDot: { width: 6, height: 6, borderRadius: 3 },
  itemName: { flexShrink: 1, fontSize: 14, fontWeight: "600", lineHeight: 19, color: pal.slate900 },
  priceRow: { marginTop: 4, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 },
  price: { fontSize: 14, fontWeight: "700", color: pal.slate900 },
  pill: { borderRadius: 9999, borderWidth: 1, paddingHorizontal: 8, paddingVertical: 2 },
  pillText: { fontSize: 12, fontWeight: "600" },
  reason: { marginTop: 4, fontSize: 12, color: pal.red600 },
  addonDesc: { marginTop: 4, fontSize: 12, color: pal.slate500 },
  extrasRow: { marginTop: 8, flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
  extrasLabel: { fontSize: 12, color: pal.slate500 },
  extraChip: { borderRadius: 9999, borderWidth: 1, borderColor: pal.slate200, backgroundColor: pal.slate50, paddingHorizontal: 8, paddingVertical: 2 },
  extraText: { fontSize: 12, fontWeight: "500", color: pal.slate700 },
  extraOff: { color: pal.slate400, textDecorationLine: "line-through" },
  actionRow: { marginTop: 8, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  stockRow: { flex: 1, minWidth: 0, flexDirection: "row", alignItems: "center", gap: 8 },
  stockText: { flexShrink: 1, fontSize: 12, fontWeight: "600" },
  actions: { flexDirection: "row", alignItems: "center", gap: 6 },
  iconBtn: { width: 36, height: 36, borderRadius: 8, borderWidth: 1, borderColor: pal.slate200, alignItems: "center", justifyContent: "center" },
  editBtn: { height: 36, flexDirection: "row", alignItems: "center", gap: 6, borderRadius: 8, backgroundColor: pal.slate100, paddingHorizontal: 12 },
  editText: { fontSize: 12, fontWeight: "600", color: pal.slate800 },
  addonForm: { backgroundColor: "#ffffff", borderWidth: 1, borderColor: pal.slate200, borderRadius: 16, padding: 16, marginBottom: 16, gap: 16 },
  formLabel: { fontSize: 14, fontWeight: "600", color: pal.slate900, marginBottom: 4 },
  formInput: { borderWidth: 1, borderColor: pal.slate200, borderRadius: 12, paddingHorizontal: 12, paddingVertical: 10, fontSize: 15, color: pal.slate900 },
  addonPreview: { width: 96, height: 96, borderRadius: 12, borderWidth: 1, borderColor: pal.slate200, marginBottom: 8 },
  uploadBtn: { borderRadius: 12, borderWidth: 1, borderStyle: "dashed", borderColor: pal.gray300, backgroundColor: pal.slate50, padding: 12 },
  uploadRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  uploadTitle: { flex: 1, fontSize: 14, fontWeight: "500", color: pal.gray900 },
  uploadSub: { marginTop: 4, fontSize: 12, color: pal.gray500 },
  uploadHint: { marginTop: 4, fontSize: 12, color: pal.gray500 },
  formActions: { flexDirection: "row", alignItems: "center", gap: 12 },
  cancelBtn: { flex: 1, height: 44, borderWidth: 1, borderColor: pal.slate200, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  cancelText: { fontSize: 14, fontWeight: "600", color: pal.slate700 },
  submitBtn: { flex: 2, height: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 12 },
  submitText: { fontSize: 14, fontWeight: "600", color: "#ffffff" },
  filterBody: { padding: 24 },
  filterHead: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 16, marginBottom: 24 },
  filterTitle: { fontSize: 18, fontWeight: "700", color: pal.gray900 },
  filterDesc: { marginTop: 4, fontSize: 14, color: pal.gray500 },
  activeChip: { borderRadius: 9999, backgroundColor: pal.gray100, paddingHorizontal: 12, paddingVertical: 4 },
  activeChipText: { fontSize: 12, fontWeight: "500", color: pal.gray700 },
  filterList: { gap: 16, marginBottom: 24 },
  filterRow: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 12,
    borderRadius: 12,
    borderWidth: 1,
    borderColor: pal.gray200,
    paddingHorizontal: 16,
    paddingVertical: 12,
  },
  filterRowLeft: { flexDirection: "row", alignItems: "center", gap: 12 },
  radio: { width: 20, height: 20, borderRadius: 10, borderWidth: 2, alignItems: "center", justifyContent: "center" },
  radioDot: { width: 10, height: 10, borderRadius: 5 },
  filterLabel: { fontSize: 16, color: pal.gray900 },
  filterCount: { minWidth: 28, height: 28, borderRadius: 14, backgroundColor: pal.gray100, alignItems: "center", justifyContent: "center", paddingHorizontal: 6 },
  filterCountText: { fontSize: 12, fontWeight: "500", color: pal.gray700 },
  filterActions: { flexDirection: "row", gap: 12 },
  filterBtnAction: { flex: 1, paddingVertical: 12, borderRadius: 12, alignItems: "center" },
  filterClear: { borderWidth: 1, borderColor: pal.gray300 },
  filterClearText: { fontSize: 14, fontWeight: "500", color: pal.gray900 },
  filterApplyText: { fontSize: 14, fontWeight: "500", color: "#ffffff" },
  jumpBackdrop: { ...StyleSheet.absoluteFill, backgroundColor: "rgba(0,0,0,0.4)" },
  jumpPopup: {
    position: "absolute",
    right: 16,
    maxWidth: 384,
    borderRadius: 28,
    borderWidth: 1,
    borderColor: pal.plumBorder,
    backgroundColor: "#ffffff",
    overflow: "hidden",
    boxShadow: "0px 24px 60px -30px rgba(126,56,102,0.45)",
  },
  jumpHead: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 },
  jumpTitle: { fontSize: 14, fontWeight: "600" },
  jumpDivider: { marginHorizontal: 16, height: 1, backgroundColor: pal.slate200 },
  jumpList: { paddingHorizontal: 16, paddingVertical: 8, gap: 4 },
  jumpRow: { paddingVertical: 12 },
  jumpRowInner: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  jumpName: { flex: 1, fontSize: 14, fontWeight: "500", color: pal.slate900 },
  jumpCount: {
    height: 28,
    minWidth: 28,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: pal.slate200,
    backgroundColor: pal.slate50,
    alignItems: "center",
    justifyContent: "center",
    paddingHorizontal: 6,
  },
  jumpCountText: { fontSize: 12, fontWeight: "600", color: pal.slate700 },
  jumpDash: { marginTop: 12, borderTopWidth: 1, borderStyle: "dashed", borderColor: pal.slate200 },
  jumpBtn: {
    position: "absolute",
    right: 16,
    flexDirection: "row",
    alignItems: "center",
    gap: 8,
    borderRadius: 9999,
    borderWidth: 1,
    borderColor: pal.plumBorder,
    backgroundColor: "rgba(255,255,255,0.95)",
    paddingHorizontal: 16,
    paddingVertical: 12,
    boxShadow: "0px 18px 36px -28px rgba(126,56,102,0.45)",
  },
  jumpBtnText: { fontSize: 14, fontWeight: "600" },
});
