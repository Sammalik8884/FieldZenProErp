import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import { fmtErpMoney } from "../api/erpMobileApi";

const WAREHOUSES = ["Central Store HQ", "North Industrial Site", "Harbor MEP Project"];

export const InventoryProcurementScreen: React.FC = () => {
  const {
    stockItems,
    procurements,
    currency,
    createPurchaseRequisition,
    approveProcurementRequest,
  } = useErpMobile();

  const [sub, setSub] = useState<"stock" | "approvals">("stock");
  const [showPoForm, setShowPoForm] = useState(false);
  const [itemName, setItemName] = useState("");
  const [qty, setQty] = useState("25");
  const [estCost, setEstCost] = useState("2450");
  const [vendorName, setVendorName] = useState("Global MEP Supply Co.");
  const [warehouse, setWarehouse] = useState(WAREHOUSES[0]);

  const pendingApprovals = procurements.filter((p) => p.status === "Pending Approval");

  const handleRaisePo = async () => {
    const n = parseInt(qty, 10);
    const cost = parseFloat(estCost);
    if (!itemName.trim() || !(n > 0)) {
      Alert.alert("Missing Details", "Enter the material name and quantity.");
      return;
    }
    await createPurchaseRequisition({
      itemName,
      warehouse,
      quantity: n,
      estimatedAmount: cost > 0 ? cost : undefined,
      vendorName,
    });
    setItemName("");
    setShowPoForm(false);
    setSub("approvals");
    Alert.alert("Procurement Request Submitted", `Submitted ${n} units for ${warehouse} approval.`);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.subRow}>
        <TouchableOpacity style={[styles.subBtn, sub === "stock" && styles.subBtnActive]} onPress={() => setSub("stock")}>
          <Text style={[styles.subTxt, sub === "stock" && { color: "#FFFFFF" }]}>Warehouse Stock ({stockItems.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.subBtn, sub === "approvals" && styles.subBtnActive]} onPress={() => setSub("approvals")}>
          <Text style={[styles.subTxt, sub === "approvals" && { color: "#FFFFFF" }]}>
            PO Approvals ({pendingApprovals.length})
          </Text>
        </TouchableOpacity>
      </View>

      <View style={styles.headCard}>
        <View style={{ flex: 1 }}>
          <Text style={styles.kicker}>
            {sub === "stock" ? "MULTI-WAREHOUSE & STORES" : "PROCUREMENT GOVERNANCE"}
          </Text>
          <Text style={styles.title}>
            {sub === "stock" ? "Stock & Warehouses" : "Pending Approvals & POs"}
          </Text>
        </View>
        <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowPoForm((v) => !v)}>
          <Text style={styles.orangeBtnTxt}>{showPoForm ? "Close" : "+ Raise PO"}</Text>
        </TouchableOpacity>
      </View>

      {showPoForm && (
        <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
          <Text style={styles.formTitle}>Create Procurement Requisition / PO</Text>
          <Text style={styles.lbl}>Material or Equipment Name</Text>
          <TextInput style={styles.input} value={itemName} onChangeText={setItemName} placeholder="e.g. Optical Smoke Detector" placeholderTextColor={COLORS.inkMuted} />
          <View style={{ flexDirection: "row", gap: 8 }}>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>Quantity</Text>
              <TextInput style={styles.input} value={qty} onChangeText={setQty} keyboardType="number-pad" placeholder="25" placeholderTextColor={COLORS.inkMuted} />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={styles.lbl}>Est. Cost ({currency})</Text>
              <TextInput style={styles.input} value={estCost} onChangeText={setEstCost} keyboardType="decimal-pad" placeholder="2450" placeholderTextColor={COLORS.inkMuted} />
            </View>
          </View>
          <Text style={styles.lbl}>Preferred Supplier / Vendor</Text>
          <TextInput style={styles.input} value={vendorName} onChangeText={setVendorName} placeholder="e.g. Global MEP Supply Co." placeholderTextColor={COLORS.inkMuted} />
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
            <Text style={styles.primaryTxt}>Submit Procurement Request</Text>
          </TouchableOpacity>
        </View>
      )}

      {sub === "stock" &&
        stockItems.map((it) => {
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
              <View style={styles.stockBottomRow}>
                <Text style={styles.qtyTxt}>
                  {it.quantity} {it.unit}
                </Text>
                {it.unitPrice > 0 ? (
                  <Text style={styles.metaTxt}>Unit {fmtErpMoney(it.unitPrice, currency)}</Text>
                ) : null}
              </View>
            </View>
          );
        })}

      {sub === "approvals" &&
        procurements.map((pr) => {
          const approved = pr.status !== "Pending Approval";
          return (
            <View key={pr.id} style={styles.card}>
              <View style={styles.cardTop}>
                <Text style={styles.code}>{pr.requestNumber} &middot; {pr.projectSite}</Text>
                <Text style={[styles.badge, approved ? styles.badgeGreen : styles.badgeOrange]}>
                  {pr.status}
                </Text>
              </View>
              <Text style={styles.itemTxt}>{pr.title}</Text>
              <Text style={styles.metaTxt}>
                Vendor: {pr.vendorName} &middot; By {pr.requestedBy}
              </Text>
              <Text style={styles.qtyTxt}>{fmtErpMoney(pr.estimatedAmount, currency)}</Text>

              {!approved && (
                <TouchableOpacity
                  style={styles.approveBtn}
                  onPress={async () => {
                    await approveProcurementRequest(pr.id);
                    Alert.alert("Procurement Approved", `${pr.requestNumber} approved for vendor purchase order issuance.`);
                  }}
                >
                  <Text style={styles.approveTxt}>Approve Procurement Request</Text>
                </TouchableOpacity>
              )}
            </View>
          );
        })}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 30, width: "100%", maxWidth: 760, alignSelf: "center" },
  subRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 999, padding: 3, borderWidth: 1, borderColor: COLORS.border, marginBottom: 12 },
  subBtn: { flex: 1, height: 42, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  subBtnActive: { backgroundColor: COLORS.navy },
  subTxt: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  headCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  kicker: { fontSize: 10, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 20, fontWeight: "800", color: COLORS.ink },
  orangeBtn: { backgroundColor: COLORS.orange, paddingHorizontal: 14, height: 42, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  orangeBtnTxt: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  code: { flex: 1, fontSize: 13.5, fontWeight: "800", color: COLORS.navy },
  badge: { fontSize: 11, fontWeight: "800", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, borderWidth: 1, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  badgeOrange: { color: COLORS.orangeText, backgroundColor: COLORS.orangeSoft, borderColor: COLORS.orangeBorder },
  itemTxt: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginTop: 5 },
  stockBottomRow: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between", marginTop: 4 },
  qtyTxt: { fontSize: 20, fontWeight: "900", color: COLORS.ink, marginTop: 4 },
  metaTxt: { fontSize: 12.5, fontWeight: "600", color: COLORS.inkMuted, marginTop: 3 },
  approveBtn: { marginTop: 10, minHeight: 46, borderRadius: 12, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center" },
  approveTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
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
