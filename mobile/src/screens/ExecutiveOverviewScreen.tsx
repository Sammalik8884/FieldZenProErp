import React from "react";
import { View, Text, TouchableOpacity, StyleSheet, ScrollView } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import { fmtErpMoney } from "../api/erpMobileApi";

export const ExecutiveOverviewScreen: React.FC = () => {
  const {
    quotations,
    arfRequests,
    invoices,
    stockItems,
    workOrders,
    currency,
    setActiveTab,
  } = useErpMobile();

  const pipelineTotal = quotations.reduce((s, q) => s + q.grandTotal, 0);
  const pendingArfs = arfRequests.filter((a) => !/released/i.test(a.status));
  const pendingArfSum = pendingArfs.reduce((s, a) => s + a.amount, 0);
  const unpaidInvoices = invoices.filter((i) => i.status !== "Paid");
  const unpaidTotal = unpaidInvoices.reduce((s, i) => s + (i.totalAmount - i.amountPaid), 0);
  const lowStockCount = stockItems.filter((s) => s.quantity <= s.reorderLevel).length;

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content}>
      <View style={styles.heroCard}>
        <Text style={styles.kicker}>1-SCREEN EXECUTIVE OVERVIEW</Text>
        <Text style={styles.title}>Company Operations Overview</Text>
        <Text style={styles.sub}>
          Real-time quotations, ARF fund approvals, receivables, warehouse stock, and field execution on one clean screen.
        </Text>
      </View>

      <View style={styles.kpiGrid}>
        <TouchableOpacity style={styles.kpiCard} onPress={() => setActiveTab("sales")}>
          <Text style={styles.kpiLbl}>QUOTE PIPELINE</Text>
          <Text style={[styles.kpiVal, { color: COLORS.navy }]} numberOfLines={1}>
            {fmtErpMoney(pipelineTotal, currency)}
          </Text>
          <Text style={styles.kpiSub}>{quotations.length} active quotation(s)</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.kpiCard} onPress={() => setActiveTab("approvals")}>
          <Text style={styles.kpiLbl}>PENDING ARF FUNDS</Text>
          <Text style={[styles.kpiVal, { color: COLORS.orangeText }]} numberOfLines={1}>
            {fmtErpMoney(pendingArfSum, currency)}
          </Text>
          <Text style={styles.kpiSub}>{pendingArfs.length} awaiting release</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.kpiCard} onPress={() => setActiveTab("sales")}>
          <Text style={styles.kpiLbl}>RECEIVABLES DUE</Text>
          <Text style={[styles.kpiVal, { color: unpaidTotal > 0 ? COLORS.danger : COLORS.green }]} numberOfLines={1}>
            {fmtErpMoney(unpaidTotal, currency)}
          </Text>
          <Text style={styles.kpiSub}>{unpaidInvoices.length} open invoice(s)</Text>
        </TouchableOpacity>

        <TouchableOpacity style={styles.kpiCard} onPress={() => setActiveTab("inventory")}>
          <Text style={styles.kpiLbl}>WAREHOUSE STOCK</Text>
          <Text style={[styles.kpiVal, { color: lowStockCount > 0 ? COLORS.amber : COLORS.green }]} numberOfLines={1}>
            {stockItems.length} SKUs
          </Text>
          <Text style={styles.kpiSub}>{lowStockCount > 0 ? `${lowStockCount} low-stock alert(s)` : "All stock healthy"}</Text>
        </TouchableOpacity>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.secTitle}>1-Tap Quick Launch</Text>
        <View style={styles.quickRow}>
          <TouchableOpacity style={[styles.quickBtn, { backgroundColor: COLORS.navy }]} onPress={() => setActiveTab("approvals")}>
            <Text style={styles.quickBtnTxtWhite}>Review ARFs ({pendingArfs.length})</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.quickBtn, { backgroundColor: COLORS.orange }]} onPress={() => setActiveTab("sales")}>
            <Text style={styles.quickBtnTxtWhite}>Quotes &amp; Billing</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtnOutline} onPress={() => setActiveTab("inventory")}>
            <Text style={styles.quickBtnTxtNavy}>Warehouses &amp; POs</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.quickBtnOutline} onPress={() => setActiveTab("copilot")}>
            <Text style={styles.quickBtnTxtNavy}>Work Orders &amp; Zen AI</Text>
          </TouchableOpacity>
        </View>
      </View>

      <View style={styles.sectionCard}>
        <Text style={styles.secTitle}>Active Site &amp; Field Work Orders ({workOrders.length})</Text>
        {workOrders.slice(0, 4).map((wo) => (
          <TouchableOpacity key={wo.id} style={styles.rowItem} onPress={() => setActiveTab("copilot")}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.rowTitle} numberOfLines={1}>WO-{wo.id} &middot; {wo.customerName}</Text>
              <Text style={styles.rowSub} numberOfLines={1}>{wo.description}</Text>
            </View>
            <Text style={[styles.badge, wo.status === "Completed" && styles.badgeGreen]}>{wo.status}</Text>
          </TouchableOpacity>
        ))}
      </View>
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 30, width: "100%", maxWidth: 760, alignSelf: "center" },
  heroCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 12 },
  kicker: { fontSize: 10.5, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 22, fontWeight: "800", color: COLORS.ink, marginTop: 2 },
  sub: { fontSize: 13.5, color: COLORS.inkSecondary, lineHeight: 19, marginTop: 4 },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 12 },
  kpiCard: { flexBasis: "47%", flexGrow: 1, backgroundColor: COLORS.white, borderRadius: 15, padding: 13, borderWidth: 1.5, borderColor: COLORS.border },
  kpiLbl: { fontSize: 10.5, fontWeight: "800", color: COLORS.inkMuted, letterSpacing: 0.4 },
  kpiVal: { fontSize: 20, fontWeight: "900", marginTop: 4 },
  kpiSub: { fontSize: 12, fontWeight: "600", color: COLORS.inkMuted, marginTop: 2 },
  sectionCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 12 },
  secTitle: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginBottom: 10 },
  quickRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quickBtn: { flexBasis: "47%", flexGrow: 1, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  quickBtnOutline: { flexBasis: "47%", flexGrow: 1, minHeight: 48, borderRadius: 12, backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  quickBtnTxtWhite: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
  quickBtnTxtNavy: { color: COLORS.navy, fontSize: 13.5, fontWeight: "800" },
  rowItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, borderTopWidth: 1, borderColor: COLORS.borderSubtle },
  rowTitle: { fontSize: 14.5, fontWeight: "800", color: COLORS.ink },
  rowSub: { fontSize: 12.5, fontWeight: "600", color: COLORS.inkMuted, marginTop: 2 },
  badge: { fontSize: 11, fontWeight: "800", color: COLORS.navy, backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
});
