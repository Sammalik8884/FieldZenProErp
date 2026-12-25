import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Linking } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import { erpMobileApi, fmtErpMoney } from "../api/erpMobileApi";

export const ZenCopilotScreen: React.FC = () => {
  const {
    isDemo,
    workOrders,
    quotations,
    arfRequests,
    stockItems,
    currency,
    updateWorkOrderStatus,
  } = useErpMobile();

  const [sub, setSub] = useState<"jobs" | "ai">("jobs");
  const [prompt, setPrompt] = useState("");
  const [logs, setLogs] = useState<{ role: "user" | "ai"; text: string }[]>([
    {
      role: "ai",
      text: "Zen AI ERP Copilot ready. Ask across quotations, ARF approvals, warehouse stock, or active site work orders.",
    },
  ]);

  const runPrompt = async (customText?: string) => {
    const q = (customText ?? prompt).trim();
    if (!q) return;
    setPrompt("");
    setLogs((prev) => [...prev, { role: "user", text: q }]);

    if (!isDemo) {
      try {
        const res = await erpMobileApi.request<any>("/ai/chat", "POST", { message: q });
        const reply = res?.message?.content || res?.reply;
        if (reply) {
          setLogs((prev) => [...prev, { role: "ai", text: reply }]);
          return;
        }
      } catch {
        /* fallback to local ERP summary */
      }
    }

    const low = q.toLowerCase();
    let reply = "";
    if (low.includes("arf") || low.includes("fund")) {
      const pending = arfRequests.filter((a) => !/released/i.test(a.status));
      const sum = pending.reduce((s, a) => s + a.amount, 0);
      reply = `Pending ARF Summary: ${pending.length} request(s) totaling ${fmtErpMoney(sum, currency)} awaiting release.`;
    } else if (low.includes("quote") || low.includes("pipeline")) {
      const total = quotations.reduce((s, x) => s + x.grandTotal, 0);
      reply = `Commercial Pipeline: ${quotations.length} quotation(s) totaling ${fmtErpMoney(total, currency)}.`;
    } else if (low.includes("stock") || low.includes("warehouse")) {
      const lowItems = stockItems.filter((s) => s.quantity <= s.reorderLevel);
      reply = lowItems.length
        ? `Low-Stock Alert: ${lowItems.map((i) => `${i.name} (${i.quantity} ${i.unit} at ${i.warehouse})`).join("; ")}.`
        : `All ${stockItems.length} tracked warehouse items are above reorder thresholds.`;
    } else {
      const openJobs = workOrders.filter((w) => w.status !== "Completed").length;
      reply = `Operations Snapshot: ${openJobs} active site work order(s), ${quotations.length} quotation(s), and ${arfRequests.length} ARF voucher(s).`;
    }
    setLogs((prev) => [...prev, { role: "ai", text: reply }]);
  };

  return (
    <View style={styles.screen}>
      <View style={styles.subWrap}>
        <View style={styles.subRow}>
          <TouchableOpacity style={[styles.subBtn, sub === "jobs" && styles.subBtnActive]} onPress={() => setSub("jobs")}>
            <Text style={[styles.subTxt, sub === "jobs" && { color: "#FFFFFF" }]}>Field Work Orders ({workOrders.length})</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.subBtn, sub === "ai" && styles.subBtnActive]} onPress={() => setSub("ai")}>
            <Text style={[styles.subTxt, sub === "ai" && { color: "#FFFFFF" }]}>Zen AI Copilot</Text>
          </TouchableOpacity>
        </View>
      </View>

      {sub === "jobs" ? (
        <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 28 }}>
          {workOrders.map((wo) => {
            const done = wo.status === "Completed";
            return (
              <View key={wo.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.woCode}>WO-{wo.id}</Text>
                  <Text style={[styles.badge, done && styles.badgeGreen]}>{wo.status}</Text>
                </View>
                <Text style={styles.custTxt}>{wo.customerName}</Text>
                <Text style={styles.descTxt}>{wo.description}</Text>
                <Text style={styles.addrTxt}>{wo.siteAddress} &middot; {wo.assignedTo}</Text>
                <View style={styles.btnRow}>
                  {wo.customerPhone ? (
                    <TouchableOpacity style={styles.outlineBtn} onPress={() => Linking.openURL(`tel:${wo.customerPhone}`).catch(() => {})}>
                      <Text style={styles.outlineTxt}>Call</Text>
                    </TouchableOpacity>
                  ) : null}
                  <TouchableOpacity
                    style={styles.outlineBtn}
                    onPress={() => Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(wo.siteAddress)}`).catch(() => {})}
                  >
                    <Text style={styles.outlineTxt}>Directions</Text>
                  </TouchableOpacity>
                  {wo.status !== "InProgress" && !done ? (
                    <TouchableOpacity style={styles.navyBtn} onPress={() => updateWorkOrderStatus(wo.id, "InProgress")}>
                      <Text style={styles.whiteTxt}>Start</Text>
                    </TouchableOpacity>
                  ) : null}
                  {!done ? (
                    <TouchableOpacity style={styles.greenBtn} onPress={() => updateWorkOrderStatus(wo.id, "Completed")}>
                      <Text style={styles.whiteTxt}>Complete</Text>
                    </TouchableOpacity>
                  ) : null}
                </View>
              </View>
            );
          })}
        </ScrollView>
      ) : (
        <View style={{ flex: 1 }}>
          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }} keyboardShouldPersistTaps="handled">
            <View style={styles.card}>
              <Text style={styles.chipsTitle}>1-Tap Zen AI ERP Commands:</Text>
              {[
                "Summarize pending ARF fund requests",
                "Show commercial quotation pipeline total",
                "Check multi-warehouse low stock alerts",
              ].map((cmd) => (
                <TouchableOpacity key={cmd} style={styles.cmdChip} onPress={() => runPrompt(cmd)}>
                  <Text style={styles.cmdTxt}>&rarr; {cmd}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {logs.map((m, idx) => (
              <View key={idx} style={[styles.bubble, m.role === "user" ? styles.userBubble : styles.aiBubble]}>
                <Text style={[styles.bubbleTxt, m.role === "user" && { color: "#FFFFFF" }]}>{m.text}</Text>
              </View>
            ))}
          </ScrollView>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={prompt}
              onChangeText={setPrompt}
              placeholder="Ask Zen AI across quotes, ARFs, or stock..."
              placeholderTextColor={COLORS.inkMuted}
              onSubmitEditing={() => runPrompt()}
            />
            <TouchableOpacity style={styles.sendBtn} onPress={() => runPrompt()}>
              <Text style={styles.sendTxt}>Ask</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  subWrap: { paddingHorizontal: 12, paddingTop: 12 },
  subRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 12, padding: 3, borderWidth: 1, borderColor: COLORS.border },
  subBtn: { flex: 1, height: 44, borderRadius: 9, alignItems: "center", justifyContent: "center" },
  subBtnActive: { backgroundColor: COLORS.navy },
  subTxt: { fontSize: 13.5, fontWeight: "800", color: COLORS.ink },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  woCode: { backgroundColor: COLORS.navy, color: "#FFFFFF", fontWeight: "800", fontSize: 12.5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, overflow: "hidden" },
  badge: { fontSize: 11.5, fontWeight: "800", color: COLORS.navy, backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  custTxt: { fontSize: 18, fontWeight: "800", color: COLORS.ink },
  descTxt: { fontSize: 14.5, color: COLORS.inkSecondary, marginTop: 3, lineHeight: 20 },
  addrTxt: { fontSize: 12.5, fontWeight: "600", color: COLORS.inkMuted, marginTop: 4 },
  btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  outlineBtn: { flexGrow: 1, minHeight: 46, borderRadius: 11, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  outlineTxt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  navyBtn: { flexGrow: 1, minHeight: 46, borderRadius: 11, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  greenBtn: { flexGrow: 1, minHeight: 46, borderRadius: 11, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  whiteTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  chipsTitle: { fontSize: 13, fontWeight: "800", color: COLORS.navy, marginBottom: 8 },
  cmdChip: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.slate50, borderWidth: 1, borderColor: COLORS.border, marginBottom: 6 },
  cmdTxt: { fontSize: 13.5, fontWeight: "700", color: COLORS.ink },
  bubble: { padding: 13, borderRadius: 14, marginBottom: 10, maxWidth: "88%" },
  userBubble: { alignSelf: "flex-end", backgroundColor: COLORS.navy },
  aiBubble: { alignSelf: "flex-start", backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border },
  bubbleTxt: { fontSize: 14.5, fontWeight: "600", color: COLORS.ink, lineHeight: 20 },
  inputRow: { flexDirection: "row", padding: 12, backgroundColor: COLORS.white, borderTopWidth: 1.5, borderColor: COLORS.border, gap: 8 },
  input: { flex: 1, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14.5, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  sendBtn: { backgroundColor: COLORS.orange, borderRadius: 12, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  sendTxt: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "800" },
});
