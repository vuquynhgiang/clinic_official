import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Image, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, TextInput, View } from "react-native";
import { SafeAreaView } from "react-native-safe-area-context";
import { Ionicons } from "@expo/vector-icons";
import { router, useLocalSearchParams, useNavigation } from "expo-router";
import { CameraView, useCameraPermissions } from "expo-camera";
import { launchCameraAsync, launchImageLibraryAsync, requestCameraPermissionsAsync, requestMediaLibraryPermissionsAsync, type ImagePickerAsset } from "expo-image-picker";
import { ApiRequestError } from "../../../lib/api";
import { useTheme } from "../../../lib/theme";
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
  type MedicineUnitBase,
} from "../../../lib/medicines-api";

const MEDICINE_TYPES: MedicineType[] = ["Thuốc uống", "Thuốc tiêm", "Dụng cụ y tế"];
const UNIT_BASES: MedicineUnitBase[] = ["Hộp", "Cái"];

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
  function refresh() { setRefreshing(true); void load(1, true); }
  function loadMore() { if (!loading && !loadingMore && page < totalPages) void load(page + 1, false); }
  function openCreate() { setEditingMedicine(null); setFormVisible(true); }

  const navigation = useNavigation();
  useEffect(() => {
    navigation.setOptions({
      headerRight: () => (
        <Pressable onPress={openCreate} accessibilityRole="button" accessibilityLabel="Thêm thuốc mới" hitSlop={8}>
          <Ionicons name="add-circle-outline" size={26} color={tokens.primary} />
        </Pressable>
      ),
    });
  }, [navigation, tokens.primary]);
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

  // edges=bottom: màn hình này nằm trong Stack (medicines/_layout.tsx) đã có header riêng
  // xử lý safe-area-top; thêm top ở đây gây khoảng trống kép phía trên.
  return (
    <SafeAreaView edges={["bottom"]} style={[styles.safe, { backgroundColor: tokens.background }]}>
      <FlatList
        data={items}
        keyExtractor={(item) => item.id}
        contentContainerStyle={styles.list}
        refreshControl={<RefreshControl refreshing={refreshing} onRefresh={refresh} tintColor={tokens.primary} />}
        ListHeaderComponent={
          <View style={styles.header}>
            <View style={styles.titleRow}>
              <Text style={[styles.badge, { color: tokens.primary, backgroundColor: `${tokens.primary}1A` }]}>{total}</Text>
              <View style={styles.spacer} />
            </View>
            <View style={styles.searchRow}>
              <TextInput
                value={search}
                onChangeText={setSearch}
                onSubmitEditing={submitSearch}
                placeholder="Tên hoặc mã thuốc"
                placeholderTextColor={tokens.muted}
                returnKeyType="search"
                style={[styles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
              />
              <Pressable
                accessibilityRole="button" accessibilityLabel="Tìm kiếm" onPress={submitSearch}
                style={({ pressed }) => [styles.searchButton, { backgroundColor: tokens.primary }, pressed && styles.pressed]}
              >
                <Text style={[styles.searchButtonText, { color: tokens.buttonText }]}>Tìm</Text>
              </Pressable>
            </View>
            {error ? (
              <View style={[styles.errorBox, { backgroundColor: tokens.dangerSurface }]}>
                <Text style={[styles.errorText, { color: tokens.danger }]}>{error}</Text>
                <Pressable onPress={() => void load(1, true)}><Text style={[styles.retry, { color: tokens.danger }]}>Thử lại</Text></Pressable>
              </View>
            ) : null}
          </View>
        }
        ListEmptyComponent={
          loading ? <ActivityIndicator size="large" color={tokens.primary} style={styles.loader} />
          : !error ? <Text style={[styles.empty, { color: tokens.muted }]}>Chưa có thuốc nào.</Text>
          : null
        }
        renderItem={({ item }) => (
          <Pressable
            onPress={() => openEdit(item)}
            style={({ pressed }) => [styles.card, { backgroundColor: tokens.surface, borderColor: tokens.border, shadowColor: tokens.primary }, pressed && styles.cardPressed]}
          >
            <View style={styles.cardRow}>
              {item.imageKey ? (
                <Pressable onPress={() => setPreviewImage(item)} accessibilityRole="button" accessibilityLabel="Xem ảnh thuốc">
                  <AuthImage path={getMedicineImagePath(item.id)} style={styles.thumb} />
                </Pressable>
              ) : (
                <View style={[styles.thumb, styles.thumbPlaceholder, { backgroundColor: tokens.border }]}>
                  <Ionicons name="image-outline" size={20} color={tokens.muted} />
                </View>
              )}
              <View style={styles.cardBody}>
                <View style={styles.cardTop}>
                  <Text style={[styles.name, { color: tokens.text }]} numberOfLines={1}>{item.name}</Text>
                  <View accessible accessibilityLabel={item.active ? "Đang bán" : "Ngừng kinh doanh"} style={[styles.statusDot, { backgroundColor: item.active ? tokens.success : tokens.danger }]} />
                </View>
                <Text style={[styles.code, { color: tokens.code }]}>{item.barcode || "Chưa có mã thuốc"}</Text>
                <View style={styles.details}>
                  <Text style={[styles.detail, { color: tokens.muted }]}>{item.unitBase}</Text>
                  <Text style={[styles.detail, styles.tabularNums, { color: tokens.muted }]}>{item.price.toLocaleString("vi-VN")} đ</Text>
                </View>
                <Text style={[styles.subtitle, { color: tokens.muted }]}>{item.medicineType}</Text>
              </View>
            </View>
          </Pressable>
        )}
        onEndReached={loadMore}
        onEndReachedThreshold={0.4}
        ListFooterComponent={loadingMore ? <ActivityIndicator color={tokens.primary} style={styles.footer} /> : null}
      />
      <MedicineFormModal visible={formVisible} initial={editingMedicine} onClose={closeForm} onSaved={handleSaved} onDeactivated={handleDeactivated} />
      <Modal visible={previewImage !== null} transparent animationType="fade" onRequestClose={() => setPreviewImage(null)}>
        <Pressable style={imagePreviewStyles.backdrop} onPress={() => setPreviewImage(null)}>
          {previewImage ? (
            <AuthImage
              path={getMedicineImagePath(previewImage.id)}
              style={imagePreviewStyles.image}
              resizeMode="contain"
            />
          ) : null}
        </Pressable>
      </Modal>
    </SafeAreaView>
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
    setStagedPhoto({ uri: asset.uri, name: asset.fileName ?? `photo-${Date.now()}.jpg`, type: asset.mimeType ?? "image/jpeg" });
  }

  async function pickFromLibrary() {
    const permission = await requestMediaLibraryPermissionsAsync();
    if (!permission.granted) { setError("Cần quyền truy cập thư viện ảnh."); return; }
    const result = await launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.7 });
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

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      <SafeAreaView style={[formStyles.safe, { backgroundColor: tokens.background }]}>
        <View style={formStyles.header}>
          <Text style={[formStyles.title, { color: tokens.text }]}>{id ? "Sửa thuốc" : "Thêm thuốc mới"}</Text>
          <Pressable onPress={onClose} accessibilityRole="button" accessibilityLabel="Đóng">
            <Ionicons name="close" size={24} color={tokens.muted} />
          </Pressable>
        </View>
        <ScrollView contentContainerStyle={formStyles.body} keyboardShouldPersistTaps="handled">
          {scanNotice ? <View style={[formStyles.notice, { backgroundColor: tokens.successSurface }]}><Text style={{ color: tokens.success }}>{scanNotice}</Text></View> : null}
          {error ? <View style={[formStyles.notice, { backgroundColor: tokens.dangerSurface }]}><Text style={{ color: tokens.danger }}>{error}</Text></View> : null}

          <Text style={[formStyles.label, { color: tokens.text }]}>Mã vạch</Text>
          <View style={formStyles.row}>
            <TextInput
              value={barcode} onChangeText={setBarcode} placeholder="Quét hoặc nhập tay" placeholderTextColor={tokens.muted}
              style={[formStyles.input, formStyles.flex1, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
            />
            <Pressable onPress={() => setScannerOpen(true)} accessibilityRole="button" accessibilityLabel="Quét mã vạch" style={[formStyles.iconButton, { backgroundColor: tokens.primary }]}>
              <Ionicons name="barcode-outline" size={20} color={tokens.buttonText} />
            </Pressable>
          </View>

          <Text style={[formStyles.label, { color: tokens.text }]}>Tên thuốc <Text style={{ color: tokens.danger }}>*</Text></Text>
          <TextInput value={name} onChangeText={setName} maxLength={200} style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]} />

          <Text style={[formStyles.label, { color: tokens.text }]}>Loại</Text>
          <View style={formStyles.optionRow}>
            {MEDICINE_TYPES.map((option) => (
              <Pressable key={option} onPress={() => setMedicineType(option)} style={[formStyles.option, { borderColor: tokens.inputBorder }, medicineType === option && { backgroundColor: tokens.primary, borderColor: tokens.primary }]}>
                <Text style={[formStyles.optionText, { color: medicineType === option ? tokens.buttonText : tokens.text }]}>{option}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={[formStyles.label, { color: tokens.text }]}>Đơn vị cơ sở <Text style={{ color: tokens.danger }}>*</Text></Text>
          <View style={formStyles.optionRow}>
            {UNIT_BASES.map((option) => (
              <Pressable key={option} onPress={() => selectUnitBase(option)} style={[formStyles.option, { borderColor: tokens.inputBorder }, unitBase === option && { backgroundColor: tokens.primary, borderColor: tokens.primary }]}>
                <Text style={[formStyles.optionText, { color: unitBase === option ? tokens.buttonText : tokens.text }]}>{option}</Text>
              </Pressable>
            ))}
          </View>

          <Text style={[formStyles.label, { color: tokens.text }]}>Đơn vị quy đổi <Text style={{ color: tokens.danger }}>*</Text></Text>
          <TextInput
            value={conversionUnit} onChangeText={setConversionUnit} editable={unitBase !== "Cái"} keyboardType="numeric"
            style={[formStyles.input, { backgroundColor: unitBase === "Cái" ? tokens.border : tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <View style={formStyles.row}>
            <View style={formStyles.flex1}>
              <Text style={[formStyles.label, { color: tokens.text }]}>Giá mua <Text style={{ color: tokens.danger }}>*</Text></Text>
              <TextInput value={purchasePrice} onChangeText={onChangePurchasePrice} keyboardType="numeric" style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]} />
            </View>
            <View style={formStyles.flex1}>
              <Text style={[formStyles.label, { color: tokens.text }]}>Giá bán <Text style={{ color: tokens.danger }}>*</Text></Text>
              <TextInput value={price} onChangeText={onChangePrice} keyboardType="numeric" style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]} />
            </View>
          </View>

          <Text style={[formStyles.label, { color: tokens.text }]}>Ngưỡng cảnh báo tồn <Text style={{ color: tokens.danger }}>*</Text></Text>
          <TextInput value={reorderThreshold} onChangeText={setReorderThreshold} keyboardType="numeric" style={[formStyles.input, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]} />

          <Text style={[formStyles.label, { color: tokens.text }]}>Mô tả</Text>
          <TextInput
            value={description} onChangeText={setDescription} multiline numberOfLines={3} maxLength={2000}
            style={[formStyles.input, formStyles.textArea, { backgroundColor: tokens.surface, borderColor: tokens.inputBorder, color: tokens.text }]}
          />

          <Text style={[formStyles.label, { color: tokens.text }]}>Ảnh thuốc</Text>
          {id && !stagedPhoto ? <Text style={[formStyles.hint, { color: tokens.muted }]}>Ảnh hiện tại đã lưu trên hệ thống (nếu có). Chọn/chụp ảnh mới bên dưới để thay.</Text> : null}
          {stagedPhoto ? <Image source={{ uri: stagedPhoto.uri }} style={formStyles.preview} /> : null}
          <View style={formStyles.row}>
            <Pressable onPress={() => void takePhoto()} style={[formStyles.secondaryButton, { borderColor: tokens.inputBorder }]}>
              <Ionicons name="camera-outline" size={18} color={tokens.text} />
              <Text style={[formStyles.secondaryButtonText, { color: tokens.text }]}>Chụp ảnh</Text>
            </Pressable>
            <Pressable onPress={() => void pickFromLibrary()} style={[formStyles.secondaryButton, { borderColor: tokens.inputBorder }]}>
              <Ionicons name="image-outline" size={18} color={tokens.text} />
              <Text style={[formStyles.secondaryButtonText, { color: tokens.text }]}>Chọn ảnh</Text>
            </Pressable>
          </View>

          <Pressable
            disabled={saving} onPress={() => void handleSave()}
            style={({ pressed }) => [formStyles.saveButton, { backgroundColor: tokens.primary }, saving && formStyles.disabled, pressed && !saving && formStyles.pressed]}
          >
            {saving ? <ActivityIndicator color={tokens.buttonText} /> : <Text style={[formStyles.saveButtonText, { color: tokens.buttonText }]}>Lưu</Text>}
          </Pressable>

          {id && initial?.active ? (
            <Pressable disabled={saving} onPress={confirmDeactivate} style={[formStyles.dangerButton, { borderColor: tokens.danger }]}>
              <Text style={{ color: tokens.danger, fontWeight: "700" }}>Ngừng kinh doanh</Text>
            </Pressable>
          ) : null}
          {id && initial?.active === false ? (
            <Pressable disabled={saving} onPress={() => void doActivate()} style={[formStyles.dangerButton, { borderColor: tokens.success }]}>
              <Text style={{ color: tokens.success, fontWeight: "700" }}>Kích hoạt lại</Text>
            </Pressable>
          ) : null}
        </ScrollView>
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
  safe: { flex: 1 }, list: { padding: 16, paddingTop: 28, paddingBottom: 32 }, header: { gap: 6, marginBottom: 10 },
  titleRow: { flexDirection: "row", alignItems: "center", gap: 8 },
  badge: { borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, fontSize: 12, fontWeight: "700", overflow: "hidden" },
  spacer: { flex: 1 }, searchRow: { flexDirection: "row", gap: 8, marginTop: 8 },
  input: { flex: 1, minHeight: 44, borderWidth: 1, borderRadius: 10, paddingHorizontal: 12 },
  searchButton: { minWidth: 58, alignItems: "center", justifyContent: "center", borderRadius: 10 }, searchButtonText: { fontWeight: "700" },
  pressed: { transform: [{ scale: 0.97 }], opacity: 0.9 },
  cardPressed: { transform: [{ scale: 0.99 }], opacity: 0.85 },
  tabularNums: { fontVariant: ["tabular-nums"] },
  card: { borderRadius: 14, padding: 14, marginBottom: 10, borderWidth: 1, shadowOffset: { width: 0, height: 2 }, shadowOpacity: 0.06, shadowRadius: 8, elevation: 1 },
  cardRow: { flexDirection: "row", gap: 12 },
  cardBody: { flex: 1 },
  thumb: { width: 56, height: 56, borderRadius: 8 },
  thumbPlaceholder: { alignItems: "center", justifyContent: "center" },
  cardTop: { flexDirection: "row", alignItems: "flex-start", justifyContent: "space-between", gap: 8 },
  name: { flex: 1, fontSize: 16, fontWeight: "700" }, code: { fontSize: 13, fontWeight: "600", marginTop: 3 },
  statusDot: { width: 10, height: 10, borderRadius: 5, marginTop: 5 },
  details: { flexDirection: "row", gap: 16, marginTop: 10 }, detail: { fontSize: 13 }, subtitle: { fontSize: 12, marginTop: 6 },
  errorBox: { borderRadius: 8, padding: 10, marginTop: 8, gap: 6 }, errorText: {}, retry: { fontWeight: "700" },
  empty: { textAlign: "center", paddingVertical: 40 }, loader: { paddingVertical: 40 }, footer: { paddingVertical: 14 },
});

const formStyles = StyleSheet.create({
  safe: { flex: 1 }, header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", padding: 16 },
  title: { fontSize: 20, fontWeight: "700" }, body: { paddingHorizontal: 16, paddingBottom: 32, gap: 4 },
  notice: { borderRadius: 8, padding: 10, marginBottom: 10 },
  label: { fontSize: 13, fontWeight: "600", marginTop: 12, marginBottom: 6 },
  input: { minHeight: 44, borderWidth: 1, borderRadius: 8, paddingHorizontal: 12 },
  textArea: { minHeight: 72, paddingTop: 10, textAlignVertical: "top" },
  row: { flexDirection: "row", gap: 8, alignItems: "flex-start" }, flex1: { flex: 1 },
  iconButton: { width: 44, height: 44, borderRadius: 8, alignItems: "center", justifyContent: "center" },
  optionRow: { flexDirection: "row", gap: 8, flexWrap: "wrap" },
  option: { borderWidth: 1, borderRadius: 8, paddingHorizontal: 12, paddingVertical: 8 }, optionText: { fontSize: 13, fontWeight: "600" },
  hint: { fontSize: 12, marginBottom: 8 }, preview: { width: 96, height: 96, borderRadius: 8, marginBottom: 8 },
  secondaryButton: { flex: 1, flexDirection: "row", gap: 6, alignItems: "center", justifyContent: "center", borderWidth: 1, borderRadius: 8, paddingVertical: 10 },
  secondaryButtonText: { fontSize: 13, fontWeight: "600" },
  saveButton: { marginTop: 20, borderRadius: 10, paddingVertical: 14, alignItems: "center" }, saveButtonText: { fontSize: 16, fontWeight: "700" },
  dangerButton: { marginTop: 12, borderWidth: 1, borderRadius: 10, paddingVertical: 12, alignItems: "center" }, disabled: { opacity: 0.6 },
  pressed: { transform: [{ scale: 0.98 }], opacity: 0.92 },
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
