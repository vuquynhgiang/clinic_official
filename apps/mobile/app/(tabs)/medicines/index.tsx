import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, requestMediaLibraryPermissionsAsync, UIImagePickerPreferredAssetRepresentationMode, type ImagePickerAsset } from "expo-image-picker";
import { ApiRequestError } from "../../../lib/api";
import { toUploadPhoto } from "../../../lib/photo";
import { useTheme } from "../../../lib/theme";
import { Camera, Image as ImageIcon, Pencil, Plus, ScanBarcode, X } from "lucide-react-native";
import { FilterChip, FlatScreen, FlatSearch, GroupTitle, useFlatColors } from "../../../components/flat/flat-ui";
import { FlatTabHeader } from "../../../components/flat/flat-tab-header";
import { AuthImage } from "../../../components/ui/auth-image";
import {
  activateMedicine,
  createMedicine,
  deactivateMedicine,
  getMedicineImagePath,
  listMedicines,
  lookupMedicineByBarcode,
  updateMedicine,
  uploadMedicineImage,
  type MedicineInput,
  type MedicineRecord,
  type MedicineType,
  MEDICINE_UNIT_BASES,
  type MedicineUnitBase,
} from "../../../lib/medicines-api";

const MEDICINE_TYPES: MedicineType[] = ["Thuốc uống", "Thuốc tiêm", "Dụng cụ y tế"];
const UNIT_BASES: readonly MedicineUnitBase[] = MEDICINE_UNIT_BASES;

type StagedPhoto = { uri: string; name: string; type: string };

export default function MedicinesScreen() {
  const { tokens } = useTheme();
  const [items, setItems] = useState<MedicineRecord[]>([]);
  const [search, setSearch] = useState("");
  const [submittedSearch, setSubmittedSearch] = useState("");
  const [page, setPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState("");
  const requestId = useRef(0);
  const [formVisible, setFormVisible] = useState(false);
  const [editingMedicine, setEditingMedicine] = useState<MedicineRecord | null>(null);
  const [previewImage, setPreviewImage] = useState<MedicineRecord | null>(null);

  const load = useCallback(async (targetPage: number, replace: boolean, query = submittedSearch) => {
    const currentRequest = ++requestId.current;
    if (replace) setLoading(true); else setLoadingMore(true);
    setError("");
    try {
      const result = await listMedicines({ search: query, page: targetPage, pageSize: 20 });
      if (currentRequest !== requestId.current) return;
      setItems((previous) => (replace ? result.items : [...previous, ...result.items]));
      setPage(result.page); setTotalPages(result.totalPages); setTotal(result.total);
    } catch (cause) {
      if (currentRequest !== requestId.current) return;
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tải danh sách thuốc.");
    } finally {
      if (currentRequest === requestId.current) { setLoading(false); setLoadingMore(false); setRefreshing(false); }
    }
  }, [submittedSearch]);

  useEffect(() => { void load(1, true); }, [load]);

  const params = useLocalSearchParams<{ openCreate?: string }>();
  useEffect(() => {
    if (params.openCreate === "1") {
      setEditingMedicine(null);
      setFormVisible(true);
      router.setParams({ openCreate: undefined });
    }
  }, [params.openCreate]);

  function submitSearch() { setSubmittedSearch(search.trim()); setPage(1); }
  // Tìm kiếm trực tiếp (trễ 350ms) như các màn danh sách khác.
  useEffect(() => {
    const timer = setTimeout(() => { setSubmittedSearch(search.trim()); setPage(1); }, 350);
    return () => clearTimeout(timer);
  }, [search]);
  function refresh() { setRefreshing(true); void load(1, true); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }
  function openCreate() { setEditingMedicine(null); setFormVisible(true); }

  function openEdit(item: MedicineRecord) { setEditingMedicine(item); setFormVisible(true); }
  function closeForm() { setFormVisible(false); }

  function handleSaved(item: MedicineRecord) {
    setItems((previous) => {
      const index = previous.findIndex((medicine) => medicine.id === item.id);
      if (index === -1) return [item, ...previous];
      const next = [...previous];
      next[index] = item;
      return next;
    });
  }

  function handleDeactivated(id: string) {
    setItems((previous) => previous.filter((medicine) => medicine.id !== id));
  }

  const flat = useFlatColors();

  return (
    <FlatScreen>
      <FlatTabHeader
        title="Danh mục thuốc" subtitle={`${total} loại thuốc`} onBack={() => router.back()}
        actions={[{ key: "add", Icon: Plus, label: "Thêm thuốc mới", onPress: openCreate }]}
      />
      <View style={styles.searchWrap}>
        <FlatSearch value={search} onChangeText={setSearch} onSubmitEditing={submitSearch} placeholder="Tìm theo tên hoặc mã thuốc..." />
      </View>
      {error ? (
        <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface, marginHorizontal: 20 }]}>
          <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
          <Pressable onPress={() => void load(1, true)}><Text style={[styles.retry, { color: tokens.danger }]}>Thử lại</Text></Pressable>
        </View>
      ) : null}
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        style={styles.flex}
        contentContainerStyle={styles.list}
        showsVerticalScrollIndicator={false}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={flat.accent} />}
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={flat.accent} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: flat.label }]}>Chưa có thuốc nào.</Text>
          : null
        }
        renderItem={({ item }) => (
          <Pressable onPress={() => openEdit(item)} style={({ pressed }) => [styles.row, { borderBottomColor: flat.line }, pressed && styles.pressed]}>
            {item.imageKey ? (
              <Pressable onPress={() => setPreviewImage(item)} accessibilityRole="button" accessibilityLabel="Xem ảnh thuốc">
                <AuthImage path={getMedicineImagePath(item.id)} style={styles.thumb} />
              </Pressable>
            ) : null}
            <View style={styles.rowBody}>
              <View style={styles.rowTop}>
                <Text style={[styles.name, { color: flat.text }]} numberOfLines={2}>{item.name}</Text>
                <Text style={[styles.status, { color: item.active ? "#16A34A" : flat.label }]}>{item.active ? "Đang dùng" : "Ngừng dùng"}</Text>
              </View>
              <Text style={[styles.code, { color: flat.label }]}>{item.barcode || "Chưa có mã thuốc"} · {item.medicineType}</Text>
              <Text style={[styles.detail, { color: flat.label }]}>
                {item.unitBase} · <Text style={[styles.price, { color: flat.text }]}>{item.price.toLocaleString("vi-VN")} đ</Text>
              </Text>
            </View>
          </Pressable>
        )}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={flat.accent} style={styles.footer} /> : null}
      />
      <MedicineFormModal visible={formVisible} initial={editingMedicine} onClose={closeForm} onSaved={handleSaved} onDeactivated={handleDeactivated} />
      <Modal visible={previewImage !== null} transparent animationType="fade" onRequestClose={() => setPreviewImage(null)}>
        <Pressable style={imagePreviewStyles.backdrop} onPress={() => setPreviewImage(null)}>
          {previewImage ? (
            <AuthImage path={getMedicineImagePath(previewImage.id)} style={imagePreviewStyles.image} resizeMode="contain" />
          ) : null}
        </Pressable>
      </Modal>
    </FlatScreen>
  );
}

function MedicineFormModal({ visible, initial, onClose, onSaved, onDeactivated }: {
  visible: boolean;
  initial: MedicineRecord | null;
  onClose: () => void;
  onSaved: (item: MedicineRecord) => void;
  onDeactivated: (id: string) => void;
}) {
  const { tokens } = useTheme();
  const [id, setId] = useState<string | null>(null);
  const [barcode, setBarcode] = useState("");
  const [name, setName] = useState("");
  const [medicineType, setMedicineType] = useState<MedicineType>("Thuốc uống");
  const [unitBase, setUnitBase] = useState<MedicineUnitBase>("Hộp");
  const [conversionUnit, setConversionUnit] = useState("1");
  const [purchasePrice, setPurchasePrice] = useState("");
  const [price, setPrice] = useState("");
  const [priceTouched, setPriceTouched] = useState(false);
  const [reorderThreshold, setReorderThreshold] = useState("0");
  const [description, setDescription] = useState("");
  const [stagedPhoto, setStagedPhoto] = useState<StagedPhoto | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [scanNotice, setScanNotice] = useState("");
  const [scannerOpen, setScannerOpen] = useState(false);

  function applyMedicineToForm(medicine: MedicineRecord) {
    setBarcode(medicine.barcode ?? "");
    setName(medicine.name);
    setMedicineType(medicine.medicineType);
    setUnitBase(medicine.unitBase);
    setConversionUnit(String(medicine.conversionUnit));
    setPurchasePrice(String(medicine.purchasePrice));
    setPrice(String(medicine.price));
    setPriceTouched(true);
    setReorderThreshold(String(medicine.reorderThreshold));
    setDescription(medicine.description ?? "");
  }

  useEffect(() => {
    if (!visible) return;
    if (initial) {
      applyMedicineToForm(initial);
      setId(initial.id);
    } else {
      setId(null);
      setBarcode(""); setName(""); setMedicineType("Thuốc uống"); setUnitBase("Hộp");
      setConversionUnit("1"); setPurchasePrice(""); setPrice(""); setPriceTouched(false);
      setReorderThreshold("0"); setDescription("");
    }
    setError(""); setScanNotice(""); setStagedPhoto(null); setScannerOpen(false); setSaving(false);
  }, [visible, initial]);

  function selectUnitBase(option: MedicineUnitBase) {
    setUnitBase(option);
    if (option === "Cái") setConversionUnit("1");
  }

  function onChangePurchasePrice(text: string) {
    setPurchasePrice(text);
    if (!priceTouched) {
      const parsed = Number(text);
      if (Number.isFinite(parsed) && parsed >= 0) setPrice(String(Math.round(parsed * 1.2)));
    }
  }

  function onChangePrice(text: string) {
    setPriceTouched(true);
    setPrice(text);
  }

  async function handleScanned(data: string) {
    setBarcode(data);
    try {
      const found = await lookupMedicineByBarcode(data);
      if (found) {
        applyMedicineToForm(found.medicine);
        setId(found.medicine.id);
        setScanNotice(`Đã tìm thấy thuốc "${found.medicine.name}" — chuyển sang chỉnh sửa.`);
      } else {
        setScanNotice("");
      }
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể tra cứu mã vạch.");
    }
  }

  function stageAsset(asset: ImagePickerAsset) {
    setStagedPhoto(toUploadPhoto(asset));
  }

  async function pickFromLibrary() {
    const permission = await requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setError("Cần quyền truy cập thư viện ảnh."); return; }
    const result = await launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7, preferredAssetRepresentationMode: UIImagePickerPreferredAssetRepresentationMode.Compatible });
    if (!result.canceled && result.assets[0]) stageAsset(result.assets[0]);
  }

  async function takePhoto() {
    const permission = await requestCameraPermissionsAsync();
    if (!permission.granted) { setError("Cần quyền camera."); return; }
    const result = await launchCameraAsync({ mediaTypes: ["images"], quality: 0.7 });
    if (!result.canceled && result.assets[0]) stageAsset(result.assets[0]);
  }

  function confirmDeactivate() {
    if (!id) return;
    Alert.alert("Ngừng kinh doanh thuốc?", `Thuốc "${name}" sẽ ngừng hiển thị trong danh sách đang bán.`, [
      { text: "Hủy", style: "cancel" },
      { text: "Ngừng kinh doanh", style: "destructive", onPress: () => void doDeactivate() },
    ]);
  }

  async function doDeactivate() {
    if (!id) return;
    setSaving(true);
    try {
      await deactivateMedicine(id);
      onDeactivated(id);
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể ngừng kinh doanh thuốc.");
    } finally {
      setSaving(false);
    }
  }

  async function doActivate() {
    if (!id) return;
    setSaving(true);
    try {
      const result = await activateMedicine(id);
      onSaved(result.item);
      onClose();
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể kích hoạt lại thuốc.");
    } finally {
      setSaving(false);
    }
  }

  async function handleSave() {
    setError("");
    if (!name.trim()) { setError("Nhập tên thuốc."); return; }
    const purchase = Number(purchasePrice);
    const salePrice = Number(price);
    const conversion = Number(conversionUnit);
    const reorder = Number(reorderThreshold);
    if (![purchase, salePrice, conversion, reorder].every((value) => Number.isFinite(value) && value >= 0)) {
      setError("Vui lòng nhập số hợp lệ cho giá và số lượng.");
      return;
    }
    if (unitBase === "Cái" && conversion !== 1) { setError("Đơn vị quy đổi phải bằng 1 khi đơn vị cơ sở là Cái."); return; }
    if (salePrice < purchase / conversion) { setError("Giá bán không được thấp hơn giá mua."); return; }

    const input: MedicineInput = {
      barcode: barcode.trim() ? barcode.trim() : null,
      name: name.trim(),
      medicineType,
      unitBase,
      description: description.trim() ? description.trim() : null,
      price: salePrice,
      purchasePrice: purchase,
      conversionUnit: conversion,
      reorderThreshold: reorder,
    };

    setSaving(true);
    try {
      const result = id ? await updateMedicine(id, input) : await createMedicine(input);
      const savedItem = result.item;
      let photoFailed = false;
      if (stagedPhoto) {
        try { await uploadMedicineImage(savedItem.id, stagedPhoto); }
        catch (uploadError) { photoFailed = true; console.error("medicine_image_upload_failed", uploadError); }
      }
      onSaved(savedItem);
      onClose();
      if (photoFailed) Alert.alert("Đã lưu thuốc", "Đã lưu thuốc nhưng tải ảnh lên thất bại, bạn có thể thử lại sau.");
    } catch (cause) {
      setError(cause instanceof ApiRequestError ? cause.message : "Không thể lưu thuốc.");
    } finally {
      setSaving(false);
    }
  }

  const flat = useFlatColors();
  const field = [formStyles.input, { borderColor: tokens.inputBorder, color: tokens.text }];
  const hasExisting = Boolean(id && initial);

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[formStyles.safe, { backgroundColor: tokens.background }]}>
        <View style={formStyles.header}>
          <View style={[formStyles.titleBadge, { backgroundColor: `${flat.accent}22` }]}>
            {id ? <Pencil size={16} color={flat.accent} /> : <Plus size={18} color={flat.accent} />}
          </View>
          <Text style={[formStyles.title, { color: tokens.text }]}>{id ? "Sửa thuốc" : "Thêm thuốc mới"}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng" hitSlop={8}>
            <X size={22} color={tokens.muted} />
          </Pressable>
        </View>
        <ScrollView style={formStyles.flex1} contentContainerStyle={formStyles.body} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
          {scanNotice ? <View style={[formStyles.notice, { backgroundColor: tokens.successSurface }]}><Text style={{ color: tokens.success }}>{scanNotice}</Text></View> : null}
          {error ? <View style={[formStyles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

          <GroupTitle title="Thông tin thuốc" first />
          <Text style={[formStyles.label, { color: tokens.muted }]}>Mã vạch</Text>
          <View style={formStyles.rowCenter}>
            <TextInput value={barcode} onChangeText={setBarcode} placeholder="Quét hoặc nhập tay" placeholderTextColor={tokens.placeholder} style={[...field, formStyles.flex1]} />
            <Pressable onPress={() => setScannerOpen(true)} accessibilityRole="button" accessibilityLabel="Quét mã vạch" style={[formStyles.scanButton, { backgroundColor: flat.accent }]}>
              <ScanBarcode size={20} color={flat.onAccent} />
            </Pressable>
          </View>

          <Text style={[formStyles.label, { color: tokens.muted }]}>Tên thuốc <Text style={{ color: tokens.danger }}>*</Text></Text>
          <TextInput value={name} onChangeText={setName} maxLength={200} placeholder="Nhập tên thuốc" placeholderTextColor={tokens.placeholder} style={field} />

          <Text style={[formStyles.label, { color: tokens.muted }]}>Loại</Text>
          <View style={formStyles.optionRow}>
            {MEDICINE_TYPES.map((option) => <FilterChip key={option} label={option} selected={medicineType === option} onPress={() => setMedicineType(option)} />)}
          </View>

          <GroupTitle title="Đơn vị & giá" />
          <View style={formStyles.twoCol}>
            <View style={formStyles.flex1}>
              <Text style={[formStyles.label, { color: tokens.muted }]}>Đơn vị cơ sở <Text style={{ color: tokens.danger }}>*</Text></Text>
              <View style={formStyles.optionRow}>
                {UNIT_BASES.map((option) => <FilterChip key={option} label={option} selected={unitBase === option} onPress={() => selectUnitBase(option)} />)}
              </View>
            </View>
            <View style={formStyles.flex1}>
              <Text style={[formStyles.label, { color: tokens.muted }]}>Đơn vị quy đổi <Text style={{ color: tokens.danger }}>*</Text></Text>
              <TextInput
                value={conversionUnit} onChangeText={setConversionUnit} editable={unitBase !== "Cái"} keyboardType="numeric"
                style={[...field, unitBase === "Cái" && { opacity: 0.5 }]}
              />
            </View>
          </View>
          <View style={formStyles.twoCol}>
            <View style={formStyles.flex1}>
              <Text style={[formStyles.label, { color: tokens.muted }]}>Giá mua <Text style={{ color: tokens.danger }}>*</Text></Text>
              <TextInput value={purchasePrice} onChangeText={onChangePurchasePrice} keyboardType="numeric" placeholder="0" placeholderTextColor={tokens.placeholder} style={field} />
            </View>
            <View style={formStyles.flex1}>
              <Text style={[formStyles.label, { color: tokens.muted }]}>Giá bán <Text style={{ color: tokens.danger }}>*</Text></Text>
              <TextInput value={price} onChangeText={onChangePrice} keyboardType="numeric" placeholder="0" placeholderTextColor={tokens.placeholder} style={field} />
            </View>
          </View>
          <Text style={[formStyles.label, { color: tokens.muted }]}>Ngưỡng cảnh báo tồn <Text style={{ color: tokens.danger }}>*</Text></Text>
          <TextInput value={reorderThreshold} onChangeText={setReorderThreshold} keyboardType="numeric" style={field} />

          <GroupTitle
            title="Mô tả & hình ảnh"
            right={(
              <View style={formStyles.iconRow}>
                <Pressable onPress={() => void takePhoto()} accessibilityRole="button" accessibilityLabel="Chụp ảnh" style={[formStyles.iconPill, { backgroundColor: `${flat.accent}22` }]}>
                  <Camera size={18} color={flat.accent} />
                </Pressable>
                <Pressable onPress={() => void pickFromLibrary()} accessibilityRole="button" accessibilityLabel="Chọn ảnh" style={[formStyles.iconPill, { backgroundColor: `${flat.accent}22` }]}>
                  <ImageIcon size={18} color={flat.accent} />
                </Pressable>
              </View>
            )}
          />
          <Text style={[formStyles.label, { color: tokens.muted }]}>Mô tả</Text>
          <TextInput
            value={description} onChangeText={setDescription} multiline numberOfLines={3} maxLength={2000} placeholder="Thêm mô tả (không bắt buộc)" placeholderTextColor={tokens.placeholder}
            style={[...field, formStyles.textArea]}
          />

          {id && !stagedPhoto ? <Text style={[formStyles.hint, { color: tokens.muted }]}>Ảnh hiện tại đã lưu trên hệ thống (nếu có). Chọn/chụp ảnh mới để thay.</Text> : null}
          {stagedPhoto ? <Image source={{ uri: stagedPhoto.uri }} style={formStyles.preview} /> : null}
        </ScrollView>

        <View style={[formStyles.footer, { borderTopColor: tokens.border, backgroundColor: tokens.background }]}>
          {hasExisting && initial?.active ? (
            <Pressable disabled={saving} onPress={confirmDeactivate} accessibilityRole="button" style={({ pressed }) => [formStyles.pill, { backgroundColor: tokens.dangerSurface }, saving && formStyles.disabled, pressed && formStyles.pressed]}>
              <Text style={[formStyles.pillText, { color: tokens.danger }]}>Ngừng KD</Text>
            </Pressable>
          ) : null}
          {hasExisting && initial?.active === false ? (
            <Pressable disabled={saving} onPress={() => void doActivate()} accessibilityRole="button" style={({ pressed }) => [formStyles.pill, { backgroundColor: `${flat.accent}22` }, saving && formStyles.disabled, pressed && formStyles.pressed]}>
              <Text style={[formStyles.pillText, { color: flat.accent }]}>Kích hoạt lại</Text>
            </Pressable>
          ) : null}
          <Pressable disabled={saving} onPress={() => void handleSave()} accessibilityRole="button" style={({ pressed }) => [formStyles.pill, { backgroundColor: flat.accent }, saving && formStyles.disabled, pressed && !saving && formStyles.pressed]}>
            {saving ? <ActivityIndicator color={flat.onAccent} /> : <Text style={[formStyles.pillText, { color: flat.onAccent }]}>Lưu</Text>}
          </Pressable>
        </View>
      </SafeAreaView>
      <BarcodeScannerModal
        visible={scannerOpen}
        onClose={() => setScannerOpen(false)}
        onScanned={(data) => { setScannerOpen(false); void handleScanned(data); }}
      />
    </Modal>
  );
}

function BarcodeScannerModal({ visible, onScanned, onClose }: { visible: boolean; onScanned: (data: string) => void; onClose: () => void }) {
  const [permission, requestPermission] = useCameraPermissions();
  const scannedRef = useRef(false);

  useEffect(() => { if (visible) scannedRef.current = false; }, [visible]);
  useEffect(() => {
    if (visible && permission && !permission.granted && permission.canAskAgain) void requestPermission();
  }, [visible, permission, requestPermission]);

  if (!visible) return null;

  return (
    <Modal visible animationType="slide" onRequestClose={onClose}>
      <SafeAreaView style={scannerStyles.safe}>
        <View style={scannerStyles.header}>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng quét mã vạch">
            <Ionicons name="close" size={28} color="#fff" />
          </Pressable>
          <Text style={scannerStyles.title}>Quét mã vạch</Text>
          <View style={scannerStyles.spacer} />
        </View>
        {permission?.granted ? (
          <CameraView
            style={scannerStyles.camera}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ["ean13", "ean8", "code128", "code39", "upc_a"] }}
            onBarcodeScanned={(result) => {
              if (scannedRef.current) return;
              scannedRef.current = true;
              onScanned(result.data);
            }}
          />
        ) : (
          <View style={scannerStyles.center}>
            <Text style={scannerStyles.permissionText}>Cần quyền camera để quét mã vạch.</Text>
          </View>
        )}
      </SafeAreaView>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  searchWrap: { paddingTop: 4, paddingBottom: 4 },
  list: { paddingHorizontal: 20, paddingBottom: 140 },
  row: { flexDirection: "row", alignItems: "center", gap: 12, paddingVertical: 12, borderBottomWidth: 1 },
  pressed: { opacity: 0.85 },
  thumb: { width: 48, height: 48, borderRadius: 12 },
  rowBody: { flex: 1 },
  rowTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  name: { flex: 1, fontSize: 14, fontWeight: "700" },
  status: { fontSize: 12, fontWeight: "700" },
  code: { fontSize: 12, marginTop: 2 },
  detail: { fontSize: 12, marginTop: 2 },
  price: { fontWeight: "700", fontVariant: ["tabular-nums"] },
  errorBox: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: {}, retry: { fontWeight: "700" },
  empty: { textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 }, footer: { paddingVertical: 14 },
});

const formStyles = StyleSheet.create({
  safe: { flex: 1 },
  header: { flexDirection: "row", alignItems: "center", gap: 10, paddingHorizontal: 20, paddingVertical: 16 },
  titleBadge: { width: 32, height: 32, borderRadius: 16, alignItems: "center", justifyContent: "center" },
  title: { flex: 1, fontSize: 20, fontWeight: "800" },
  body: { paddingHorizontal: 20, paddingBottom: 24, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 },
  label: { fontSize: 12, marginTop: 14, marginBottom: 4 },
  input: { minHeight: 40, borderBottomWidth: 1, fontSize: 16, paddingVertical: 6 },
  textArea: { minHeight: 60, textAlignVertical: "top" },
  rowCenter: { flexDirection: "row", gap: 12, alignItems: "center" },
  twoCol: { flexDirection: "row", gap: 16 },
  flex1: { flex: 1 },
  scanButton: { width: 40, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  optionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap", paddingTop: 4 },
  hint: { fontSize: 12, marginBottom: 8 },
  preview: { width: 96, height: 96, borderRadius: 12, marginBottom: 8 },
  iconRow: { flexDirection: "row", gap: 8 },
  iconPill: { width: 36, height: 36, borderRadius: 18, alignItems: "center", justifyContent: "center" },
  footer: { flexDirection: "row", gap: 10, padding: 12, paddingBottom: 12, borderTopWidth: 1 },
  pill: { flexGrow: 1, flexShrink: 1, flexBasis: 0, minWidth: 0, height: 40, borderRadius: 20, alignItems: "center", justifyContent: "center" },
  pillText: { fontSize: 14, fontWeight: "800" },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.9 },
});

const imagePreviewStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.85)", alignItems: "center", justifyContent: "center" },
  image: { width: "100%", height: "70%" },
});

const scannerStyles = StyleSheet.create({
  safe: { flex: 1, backgroundColor: "#000" },
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { color: "#fff", fontSize: 16, fontWeight: "700" }, spacer: { width: 28 },
  camera: { flex: 1 }, center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24 },
  permissionText: { color: "#fff", textAlign: "center" },
});
