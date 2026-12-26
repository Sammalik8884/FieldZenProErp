import React, { useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Share, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import { fmtErpMoney } from "../api/erpMobileApi";

export const QuotationsInvoicesScreen: React.FC = () => {
  const {
    quotations,
    invoices,
    currency,
    companyName,
    approveQuotation,
    createQuickQuotation,
    markInvoicePaid,
  } = useErpMobile();

  const [sub, setSub] = useState<"quotes" | "invoices">("quotes");
  const [showNewQuote, setShowNewQuote] = useState(false);
  const [quoteType, setQuoteType] = useState<"BOQ Commercial" | "Supply Quotation">("BOQ Commercial");
  const [clientName, setClientName] = useState("");
  const [headline, setHeadline] = useState("");
  const [quoteAmt, setQuoteAmt] = useState("");
  const [payingInvId, setPayingInvId] = useState<number | null>(null);

  const quotePipeline = quotations.reduce((s, q) => s + q.grandTotal, 0);
  const approvedQuoteSum = quotations.filter((q) => /approved|converted/i.test(q.status)).reduce((s, q) => s + q.grandTotal, 0);
  const collectedTotal = invoices.filter((i) => i.status === "Paid").reduce((s, i) => s + i.totalAmount, 0);
  const openReceivables = invoices.filter((i) => i.status !== "Paid").reduce((s, i) => s + (i.totalAmount - i.amountPaid), 0);

  const handleAddQuote = async () => {
    const amt = parseFloat(quoteAmt);
    if (!clientName.trim() || !headline.trim() || !(amt > 0)) {
      Alert.alert("Missing Details", "Enter client name, scope headline, and total value.");
      return;
    }
    await createQuickQuotation({ customerName: clientName, headline, amount: amt, quoteType });
    setClientName("");
    setHeadline("");
    setQuoteAmt("");
    setShowNewQuote(false);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      <View style={styles.subRow}>
        <TouchableOpacity style={[styles.subBtn, sub === "quotes" && styles.subBtnActive]} onPress={() => setSub("quotes")}>
          <Text style={[styles.subTxt, sub === "quotes" && { color: "#FFFFFF" }]}>Quotations ({quotations.length})</Text>
        </TouchableOpacity>
        <TouchableOpacity style={[styles.subBtn, sub === "invoices" && styles.subBtnActive]} onPress={() => setSub("invoices")}>
          <Text style={[styles.subTxt, sub === "invoices" && { color: "#FFFFFF" }]}>Sales Invoices ({invoices.length})</Text>
        </TouchableOpacity>
      </View>

      {sub === "quotes" && (
        <>
          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>TOTAL QUOTED</Text>
              <Text style={[styles.kpiVal, { color: COLORS.navy }]} numberOfLines={1}>
                {fmtErpMoney(quotePipeline, currency)}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>APPROVED VALUE</Text>
              <Text style={[styles.kpiVal, { color: COLORS.green }]} numberOfLines={1}>
                {fmtErpMoney(approvedQuoteSum, currency)}
              </Text>
            </View>
          </View>

          <View style={styles.headCard}>
            <View style={{ flex: 1 }}>
              <Text style={styles.kicker}>COMMERCIAL &amp; SUPPLY ESTIMATION</Text>
              <Text style={styles.title}>BOQ &amp; Supply Quotes</Text>
            </View>
            <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowNewQuote((v) => !v)}>
              <Text style={styles.orangeBtnTxt}>{showNewQuote ? "Close" : "+ New Quote"}</Text>
            </TouchableOpacity>
          </View>

          {showNewQuote && (
            <View style={[styles.card, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
              <Text style={styles.formTitle}>Create BOQ or Supply Quotation</Text>
              <Text style={styles.lbl}>Quotation Type</Text>
              <View style={styles.btnRow}>
                {(["BOQ Commercial", "Supply Quotation"] as const).map((tp) => (
                  <TouchableOpacity
                    key={tp}
                    style={[
                      styles.actBtn,
                      quoteType === tp && { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
                    ]}
                    onPress={() => setQuoteType(tp)}
                  >
                    <Text style={[styles.actTxt, quoteType === tp && { color: "#FFFFFF" }]}>{tp}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.lbl}>Client / Company Name</Text>
              <TextInput style={styles.input} value={clientName} onChangeText={setClientName} placeholder="e.g. Meridian Industrial Park" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Project or Material Supply Headline</Text>
              <TextInput style={styles.input} value={headline} onChangeText={setHeadline} placeholder="e.g. Fire Detection & Pump Controls" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Total Quoted Amount ({currency})</Text>
              <TextInput style={styles.input} value={quoteAmt} onChangeText={setQuoteAmt} keyboardType="decimal-pad" placeholder="e.g. 42500" placeholderTextColor={COLORS.inkMuted} />
              <TouchableOpacity style={styles.primaryBtn} onPress={handleAddQuote}>
                <Text style={styles.primaryTxt}>Save Quotation</Text>
              </TouchableOpacity>
            </View>
          )}

          {quotations.map((q) => {
            const approved = /approved|converted/i.test(q.status);
            return (
              <View key={q.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.code}>
                    {q.quoteNumber} &middot; {q.quoteType || "BOQ Commercial"}
                  </Text>
                  <Text style={[styles.badge, approved ? styles.badgeGreen : styles.badgeOrange]}>
                    {approved ? "Approved" : q.status}
                  </Text>
                </View>
                <Text style={styles.clientTxt}>{q.customerName}</Text>
                <Text style={styles.metaTxt}>{q.headline}</Text>
                <Text style={styles.amtTxt}>{fmtErpMoney(q.grandTotal, q.currency || currency)}</Text>
                <View style={styles.btnRow}>
                  {!approved && (
                    <TouchableOpacity
                      style={[styles.actBtn, { backgroundColor: COLORS.navy, borderColor: COLORS.navy }]}
                      onPress={() => approveQuotation(q.id)}
                    >
                      <Text style={[styles.actTxt, { color: "#FFFFFF" }]}>Approve Quote</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.actBtn}
                    onPress={() =>
                      Share.share({
                        message: `${companyName} — ${q.quoteType || "Quotation"} ${q.quoteNumber}\nClient: ${q.customerName}\nScope: ${q.headline}\nTotal: ${fmtErpMoney(q.grandTotal, q.currency || currency)}`,
                      }).catch(() => {})
                    }
                  >
                    <Text style={styles.actTxt}>Share Quote</Text>
                  </TouchableOpacity>
                </View>
              </View>
            );
          })}
        </>
      )}

      {sub === "invoices" && (
        <>
          <View style={styles.kpiRow}>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>COLLECTED REVENUE</Text>
              <Text style={[styles.kpiVal, { color: COLORS.green }]} numberOfLines={1}>
                {fmtErpMoney(collectedTotal, currency)}
              </Text>
            </View>
            <View style={styles.kpiCard}>
              <Text style={styles.kpiLbl}>OPEN RECEIVABLES</Text>
              <Text style={[styles.kpiVal, { color: openReceivables > 0 ? COLORS.danger : COLORS.green }]} numberOfLines={1}>
                {fmtErpMoney(openReceivables, currency)}
              </Text>
            </View>
          </View>

          {invoices.map((inv) => {
            const paid = inv.status === "Paid";
            const choosing = payingInvId === inv.id && !paid;
            return (
              <View key={inv.id} style={styles.card}>
                <View style={styles.cardTop}>
                  <Text style={styles.code}>{inv.invoiceNumber}</Text>
                  <Text style={[styles.badge, paid ? styles.badgeGreen : styles.badgeOrange]}>
                    {inv.status}{inv.paymentMethod ? ` · ${inv.paymentMethod}` : ""}
                  </Text>
                </View>
                <Text style={styles.clientTxt}>{inv.customerName}</Text>
                <Text style={styles.metaTxt}>Due {inv.dueDate}</Text>
                <Text style={styles.amtTxt}>{fmtErpMoney(inv.totalAmount, inv.currency || currency)}</Text>

                {choosing && (
                  <View style={styles.methodBox}>
                    <Text style={styles.lbl}>Select Payment Method:</Text>
                    <View style={styles.btnRow}>
                      {["ACH Bank", "Card", "Cheque", "Wire"].map((m) => (
                        <TouchableOpacity
                          key={m}
                          style={[styles.actBtn, { backgroundColor: COLORS.navy, borderColor: COLORS.navy }]}
                          onPress={() => {
                            setPayingInvId(null);
                            markInvoicePaid(inv.id, m);
                          }}
                        >
                          <Text style={[styles.actTxt, { color: "#FFFFFF" }]}>{m}</Text>
                        </TouchableOpacity>
                      ))}
                    </View>
                  </View>
                )}

                <View style={styles.btnRow}>
                  {!paid && (
                    <TouchableOpacity
                      style={[styles.actBtn, { backgroundColor: COLORS.green, borderColor: COLORS.green }]}
                      onPress={() => setPayingInvId(choosing ? null : inv.id)}
                    >
                      <Text style={[styles.actTxt, { color: "#FFFFFF" }]}>{choosing ? "Cancel" : "Record Payment"}</Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    style={styles.actBtn}
                    onPress={() =>
                      Share.share({
                        message: `${companyName} — Sales Invoice ${inv.invoiceNumber}\nClient: ${inv.customerName}\nTotal: ${fmtErpMoney(inv.totalAmount, inv.currency || currency)}\nStatus: ${inv.status}`,
                      }).catch(() => {})
                    }
                  >
                    <Text style={styles.actTxt}>Share Invoice</Text>
                  </TouchableOpacity>
                </View>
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
  subTxt: { fontSize: 13.5, fontWeight: "800", color: COLORS.ink },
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
  clientTxt: { fontSize: 17, fontWeight: "800", color: COLORS.ink, marginTop: 4 },
  metaTxt: { fontSize: 13.5, fontWeight: "600", color: COLORS.inkSecondary, marginTop: 2 },
  amtTxt: { fontSize: 21, fontWeight: "900", color: COLORS.ink, marginTop: 6 },
  btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  actBtn: { flexGrow: 1, minHeight: 44, paddingHorizontal: 12, borderRadius: 11, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.white, alignItems: "center", justifyContent: "center" },
  actTxt: { fontSize: 13.5, fontWeight: "800", color: COLORS.ink },
  methodBox: { marginTop: 8, padding: 10, borderRadius: 12, backgroundColor: COLORS.slate50, borderWidth: 1, borderColor: COLORS.border },
  formTitle: { fontSize: 17, fontWeight: "800", color: COLORS.ink, marginBottom: 6 },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 6, marginBottom: 5 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  primaryBtn: { backgroundColor: COLORS.navy, minHeight: 50, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  primaryTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
