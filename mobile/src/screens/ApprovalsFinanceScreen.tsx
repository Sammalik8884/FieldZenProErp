import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import { fmtErpMoney } from "../api/erpMobileApi";

export const ApprovalsFinanceScreen: React.FC = () => {
  const { arfRequests, currency, approveAndReleaseArf, createArfRequest } = useErpMobile();
  const [showForm, setShowForm] = useState(false);
  const [projectSite, setProjectSite] = useState("");
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");

  const handleSubmit = async () => {
    const amt = parseFloat(amount);
    if (!projectSite.trim() || !purpose.trim() || !(amt > 0)) {
      Alert.alert("Missing Details", "Enter the project site, purpose, and amount.");
      return;
    }
    await createArfRequest({ projectSite, purpose, amount: amt });
    setProjectSite("");
    setPurpose("");
    setAmount("");
    setShowForm(false);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.headCard}>
        <View style={{ flex: 1, minWidth: 0 }}>
          <Text style={styles.kicker}>ARF &amp; EXPENSE GOVERNANCE</Text>
          <Text style={styles.title} numberOfLines={1}>Fund Requests ({arfRequests.length})</Text>
        </View>
        <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowForm((v) => !v)}>
          <Text style={styles.orangeBtnTxt}>{showForm ? "Close" : "+ New ARF"}</Text>
        </TouchableOpacity>
      </View>

      {showForm && (
        <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
          <Text style={styles.formTitle}>Request Project / Office Funds (ARF)</Text>
          <Text style={styles.lbl}>Project Site or Office</Text>
          <TextInput style={styles.input} value={projectSite} onChangeText={setProjectSite} placeholder="e.g. Harbor MEP Site" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.lbl}>Purpose of Funds</Text>
          <TextInput style={styles.input} value={purpose} onChangeText={setPurpose} placeholder="e.g. Crane rental & rigging advance" placeholderTextColor={COLORS.inkMuted} />
          <Text style={styles.lbl}>Amount ({currency})</Text>
          <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="e.g. 1250" placeholderTextColor={COLORS.inkMuted} />
          <TouchableOpacity style={styles.primaryBtn} onPress={handleSubmit}>
            <Text style={styles.primaryTxt}>Submit ARF Request</Text>
          </TouchableOpacity>
        </View>
      )}

      {arfRequests.map((arf) => {
        const released = /released/i.test(arf.status);
        return (
          <View key={arf.id} style={styles.card}>
            <View style={styles.cardTop}>
              <Text style={styles.code}>{arf.arfNumber} &middot; {arf.projectSite}</Text>
              <Text style={[styles.badge, released ? styles.badgeGreen : styles.badgeOrange]}>{arf.status}</Text>
            </View>
            <Text style={styles.purposeTxt}>{arf.purpose}</Text>
            <Text style={styles.metaTxt}>Requested by {arf.requestedBy}</Text>
            <Text style={styles.amtTxt}>{fmtErpMoney(arf.amount, arf.currency || currency)}</Text>

            {!released && (
              <TouchableOpacity
                style={styles.approveBtn}
                onPress={async () => {
                  await approveAndReleaseArf(arf.id);
                  Alert.alert("ARF Released", `${arf.arfNumber} approved and released for disbursement.`);
                }}
              >
                <Text style={styles.approveTxt}>Approve &amp; Release Funds</Text>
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
  headCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  kicker: { fontSize: 10, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 20, fontWeight: "800", color: COLORS.ink },
  orangeBtn: { backgroundColor: COLORS.orange, paddingHorizontal: 14, height: 44, borderRadius: 12, alignItems: "center", justifyContent: "center" },
  orangeBtnTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  cardTop: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  code: { flex: 1, fontSize: 14, fontWeight: "800", color: COLORS.navy },
  badge: { fontSize: 11, fontWeight: "800", paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, borderWidth: 1, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  badgeOrange: { color: COLORS.orangeText, backgroundColor: COLORS.orangeSoft, borderColor: COLORS.orangeBorder },
  purposeTxt: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginTop: 5 },
  metaTxt: { fontSize: 13, fontWeight: "600", color: COLORS.inkMuted, marginTop: 2 },
  amtTxt: { fontSize: 21, fontWeight: "900", color: COLORS.ink, marginTop: 6 },
  approveBtn: { marginTop: 10, minHeight: 48, borderRadius: 12, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center" },
  approveTxt: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "800" },
  formTitle: { fontSize: 17, fontWeight: "800", color: COLORS.ink, marginBottom: 6 },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 8, marginBottom: 5 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  primaryBtn: { backgroundColor: COLORS.navy, minHeight: 50, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  primaryTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
