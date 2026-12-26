import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";

const WAREHOUSES = ["Central Store HQ", "North Industrial Site", "Harbor MEP Project"];

export const InventoryProcurementScreen: React.FC = () => {
  const { stockItems, createPurchaseRequisition } = useErpMobile();
  const [showPoForm, setShowPoForm] = useState(false);
  const [itemName, setItemName] = useState("");
  const [qty, setQty] = useState("25");
  const [warehouse, setWarehouse] = useState(WAREHOUSES[0]);

  const handleRaisePo = async () => {
    const n = parseInt(qty, 10);
    if (!itemName.trim() || !(n > 0)) {
      Alert.alert("Missing Details", "Enter the material name and quantity.");
      return;
    }
    await createPurchaseRequisition({ itemName, warehouse, quantity: n });
    setItemName("");
    setShowPoForm(false);
    Alert.alert("Purchase Requisition Created", `Added ${n} units for ${warehouse}.`);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.headCard}>
        <View style={{ flex: 1 }}>
          <Text style={styles.kicker}>MULTI-WAREHOUSE &amp; STORES</Text>
          <Text style={styles.title}>Stock &amp; Purchase Orders</Text>
        </View>
        <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowPoForm((v) => !v)}>
          <Text style={styles.orangeBtnTxt}>{showPoForm ? "Close" : "+ Raise PO"}</Text>
        </TouchableOpacity>
      </View>

      {showPoForm && (
        <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
          <Text style={styles.formTitle}>Create Purchase Requisition / PO</Text>
          <Text style={styles.lbl}>Material or Equipment Name</Text>
          <TextInput style={styles.input} value={itemName} onChangeText={setItemName} placeholder="e.g. Optical Smoke Detector" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.lbl}>Quantity</Text>
          <TextInput style={styles.input} value={qty} onChangeText={setQty} keyboardType="number-pad" placeholder="25" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.lbl}>Destination Warehouse</Text>
          <View style={styles.chipRow}>
            {WAREHOUSES.map((wh) => {
              const sel = wh === warehouse;
              return (
                <TouchableOpacity key={wh} style={[styles.chip, sel && styles.chipActive]} onPress={() => setWarehouse(wh)}>
                  <Text style={[styles.chipTxt, sel && { color: "#FFFFFF" }]}>{wh}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          <TouchableOpacity style={styles.primaryBtn} onPress={handleRaisePo}>
            <Text style={styles.primaryTxt}>Issue Purchase Order</Text>
          </TouchableOpacity>
        </View>
      )}

      {stockItems.map((it) => {
        const low = it.quantity <= it.reorderLevel;
        return (
          <View key={it.id} style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.code}>{it.itemCode} &middot; {it.warehouse}</Text>
              <Text style={[styles.badge, low ? styles.badgeOrange : styles.badgeGreen]}>
                {low ? "Reorder Soon" : "In Stock"}
              </Text>
            </View>
            <Text style={styles.itemTxt}>{it.name}</Text>
            <Text style={styles.qtyTxt}>
              {it.quantity} {it.unit}
            </Text>
          </View>
        );
      })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 30, width: "100%", maxWidth: 760, alignSelf: "center" },
  headCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  kicker: { fontSize: 10, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 20, fontWeight: "800", color: COLORS.ink },
  orangeBtn: { backgroundColor: COLORS.orange, paddingHorizontal: 14, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  orangeBtnTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  code: { flex: 1, fontSize: 13.5, fontWeight: "800", color: COLORS.navy },
  badge: { fontSize: 11, fontWeight: "800", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, borderWidth: 1, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  badgeOrange: { color: COLORS.orangeText, backgroundColor: COLORS.orangeSoft, borderColor: COLORS.orangeBorder },
  itemTxt: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginTop: 5 },
  qtyTxt: { fontSize: 20, fontWeight: "900", color: COLORS.ink, marginTop: 4 },
  formTitle: { fontSize: 17, fontWeight: "800", color: COLORS.ink, marginBottom: 6 },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 8, marginBottom: 5 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  chipRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 2 },
  chip: { paddingHorizontal: 12, minHeight: 40, borderRadius: 10, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center" },
  chipActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  chipTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  primaryBtn: { backgroundColor: COLORS.navy, minHeight: 50, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  primaryTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
