import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import { fmtErpMoney } from "../api/erpMobileApi";

export const ApprovalsFinanceScreen: React.FC = () => {
  const {
    arfRequests,
    cheques,
    currency,
    approveAndReleaseArf,
    createArfRequest,
    createCheque,
    releaseFromCheque,
  } = useErpMobile();

  const [sub, setSub] = useState<"arfs" | "cheques">("arfs");

  // ARF form
  const [showArfForm, setShowArfForm] = useState(false);
  const [projectSite, setProjectSite] = useState("");
  const [purpose, setPurpose] = useState("");
  const [amount, setAmount] = useState("");

  // Cheque form
  const [showChequeForm, setShowChequeForm] = useState(false);
  const [chequeNo, setChequeNo] = useState("");
  const [bankName, setBankName] = useState("First Commercial Bank");
  const [accountName, setAccountName] = useState("Operations Treasury");
  const [chequeAmt, setChequeAmt] = useState("");

  const pendingArfSum = arfRequests.filter((a) => !/released/i.test(a.status)).reduce((s, a) => s + a.amount, 0);
  const releasedArfSum = arfRequests.filter((a) => /released/i.test(a.status)).reduce((s, a) => s + a.amount, 0);
  const totalChequeRemaining = cheques.reduce((s, c) => s + c.remainingBalance, 0);
  const totalChequeReleased = cheques.reduce((s, c) => s + c.releasedAmount, 0);

  const handleSubmitArf = async () => {
    const amt = parseFloat(amount);
    if (!projectSite.trim() || !purpose.trim() || !(amt > 0)) {
      Alert.alert("Missing Details", "Enter the project site, purpose, and amount.");
      return;
    }
    await createArfRequest({ projectSite, purpose, amount: amt });
    setProjectSite("");
    setPurpose("");
    setAmount("");
    setShowArfForm(false);
  };

  const handleSubmitCheque = async () => {
    const amt = parseFloat(chequeAmt);
    if (!chequeNo.trim() || !bankName.trim() || !(amt > 0)) {
      Alert.alert("Missing Details", "Enter the cheque number, bank name, and initial value.");
      return;
    }
    await createCheque({
      chequeNumber: chequeNo,
      bankName,
      accountName: accountName.trim() || "Operations Treasury",
      initialAmount: amt,
    });
    setChequeNo("");
    setChequeAmt("");
    setShowChequeForm(false);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.subRow}>
        <TouchableOpacity style={[styles.subBtn, sub === "arfs" && styles.subBtnActive]} onPress={() => setSub("arfs")}>
          <Text style={[styles.subTxt, sub === "arfs" && { color: "#FFFFFF" }]}>ARF Requests ({arfRequests.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.subBtn, sub === "cheques" && styles.subBtnActive]} onPress={() => setSub("cheques")}>
          <Text style={[styles.subTxt, sub === "cheques" && { color: "#FFFFFF" }]}>Manage Cheques ({cheques.length})</Text>
        </TouchableOpacity>
      </View>

      {sub === "arfs" && (
        <>
          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>AWAITING RELEASE</Text>
              <Text style={[styles.kpiVal, { color: COLORS.orangeText }]} numberOfLines={1}>
                {fmtErpMoney(pendingArfSum, currency)}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>RELEASED TO SITES</Text>
              <Text style={[styles.kpiVal, { color: COLORS.green }]} numberOfLines={1}>
                {fmtErpMoney(releasedArfSum, currency)}
              </Text>
            </View>
          </View>

          <View style={styles.headCard}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.kicker}>ARF &amp; EXPENSE GOVERNANCE</Text>
              <Text style={styles.title} numberOfLines={1}>Fund Requests ({arfRequests.length})</Text>
            </View>
            <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowArfForm((v) => !v)}>
              <Text style={styles.orangeBtnTxt}>{showArfForm ? "Close" : "+ New ARF"}</Text>
            </TouchableOpacity>
          </View>

          {showArfForm && (
            <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
              <Text style={styles.formTitle}>Request Project / Office Funds (ARF)</Text>
              <Text style={styles.lbl}>Project Site or Office</Text>
              <TextInput style={styles.input} value={projectSite} onChangeText={setProjectSite} placeholder="e.g. Harbor MEP Site" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Purpose of Funds</Text>
              <TextInput style={styles.input} value={purpose} onChangeText={setPurpose} placeholder="e.g. Crane rental & rigging advance" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Amount ({currency})</Text>
              <TextInput style={styles.input} value={amount} onChangeText={setAmount} keyboardType="decimal-pad" placeholder="e.g. 1250" placeholderTextColor={COLORS.inkMuted} />
              <TouchableOpacity style={styles.primaryBtn} onPress={handleSubmitArf}>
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
        </>
      )}

      {sub === "cheques" && (
        <>
          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>AVAILABLE CHEQUE VAULT</Text>
              <Text style={[styles.kpiVal, { color: COLORS.navy }]} numberOfLines={1}>
                {fmtErpMoney(totalChequeRemaining, currency)}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>DISBURSED AGAINST ARFS</Text>
              <Text style={[styles.kpiVal, { color: COLORS.green }]} numberOfLines={1}>
                {fmtErpMoney(totalChequeReleased, currency)}
              </Text>
            </View>
          </View>

          <View style={styles.headCard}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.kicker}>TREASURY CHEQUE LEDGER</Text>
              <Text style={styles.title} numberOfLines={1}>Manage Cheques ({cheques.length})</Text>
            </View>
            <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowChequeForm((v) => !v)}>
              <Text style={styles.orangeBtnTxt}>{showChequeForm ? "Close" : "+ Cheque"}</Text>
            </TouchableOpacity>
          </View>

          {showChequeForm && (
            <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
              <Text style={styles.formTitle}>Register Treasury Cheque</Text>
              <Text style={styles.lbl}>Cheque Number</Text>
              <TextInput style={styles.input} value={chequeNo} onChangeText={setChequeNo} placeholder="e.g. CHQ-884130" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Bank Name</Text>
              <TextInput style={styles.input} value={bankName} onChangeText={setBankName} placeholder="e.g. First Commercial Bank" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Account Title</Text>
              <TextInput style={styles.input} value={accountName} onChangeText={setAccountName} placeholder="e.g. Operations Treasury" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Initial Cheque Amount ({currency})</Text>
              <TextInput style={styles.input} value={chequeAmt} onChangeText={setChequeAmt} keyboardType="decimal-pad" placeholder="e.g. 15000" placeholderTextColor={COLORS.inkMuted} />
              <TouchableOpacity style={styles.primaryBtn} onPress={handleSubmitCheque}>
                <Text style={styles.primaryTxt}>Save Cheque to Ledger</Text>
              </TouchableOpacity>
            </View>
          )}

          {cheques.map((chq) => {
            const pctUsed = chq.initialAmount > 0 ? Math.min(100, Math.round((chq.releasedAmount / chq.initialAmount) * 100)) : 0;
            return (
              <View key={chq.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.code}>{chq.chequeNumber} &middot; {chq.bankName}</Text>
                  <Text style={[styles.badge, chq.remainingBalance > 0 ? styles.badgeGreen : styles.badgeOrange]}>
                    {chq.remainingBalance > 0 ? "Active Balance" : "Fully Allocated"}
                  </Text>
                </View>
                <Text style={styles.purposeTxt}>{chq.accountName}</Text>
                <Text style={styles.amtTxt}>{fmtErpMoney(chq.remainingBalance, currency)} <Text style={styles.remSub}>remaining</Text></Text>
                <Text style={styles.metaTxt}>
                  Initial {fmtErpMoney(chq.initialAmount, currency)} &middot; Disbursed {fmtErpMoney(chq.releasedAmount, currency)} ({pctUsed}%)
                </Text>

                {chq.remainingBalance >= 500 && (
                  <TouchableOpacity
                    style={[styles.approveBtn, { backgroundColor: COLORS.navy }]}
                    onPress={async () => {
                      await releaseFromCheque(chq.id, 500);
                      Alert.alert("Disbursement Recorded", `Released ${fmtErpMoney(500, currency)} from ${chq.chequeNumber}.`);
                    }}
                  >
                    <Text style={styles.approveTxt}>Allocate {fmtErpMoney(500, currency)} Site Imprest</Text>
                  </TouchableOpacity>
                )}
              </View>
            );
          })}
        </>
      )}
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
  kpiRow: { flexDirection: "row", gap: 10, marginBottom: 10 },
  kpiCard: { flex: 1, backgroundColor: COLORS.white, borderRadius: 15, padding: 12, borderWidth: 1.5, borderColor: COLORS.border },
  kpiLbl: { fontSize: 10, fontWeight: "800", color: COLORS.inkMuted, letterSpacing: 0.4 },
  kpiVal: { fontSize: 19, fontWeight: "900", marginTop: 3 },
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
  purposeTxt: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginTop: 5 },
  metaTxt: { fontSize: 12.5, fontWeight: "600", color: COLORS.inkMuted, marginTop: 3 },
  amtTxt: { fontSize: 21, fontWeight: "900", color: COLORS.ink, marginTop: 6 },
  remSub: { fontSize: 13, fontWeight: "700", color: COLORS.inkMuted },
  approveBtn: { marginTop: 10, minHeight: 46, borderRadius: 12, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center" },
  approveTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  formTitle: { fontSize: 17, fontWeight: "800", color: COLORS.ink, marginBottom: 6 },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 8, marginBottom: 5 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  primaryBtn: { backgroundColor: COLORS.navy, minHeight: 50, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  primaryTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
