import React, { useState, useMemo } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Share, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import { fmtErpMoney } from "../api/erpMobileApi";

export const QuotationsInvoicesScreen: React.FC = () => {
  const {
    clients,
    quotations,
    invoices,
    currency,
    companyName,
    createClientRecord,
    approveQuotation,
    createQuickQuotation,
    markInvoicePaid,
    setActiveTab,
  } = useErpMobile();

  const [sub, setSub] = useState<"quotes" | "invoices">("quotes");
  const [showNewQuote, setShowNewQuote] = useState(false);
  const [quoteType, setQuoteType] = useState<"BOQ Commercial" | "Supply Quotation">("BOQ Commercial");

  // Searchable Client Picker + Quick-Create Client state
  const [selectedClientId, setSelectedClientId] = useState<number | null>(clients[0]?.id ?? null);
  const [clientName, setClientName] = useState(clients[0]?.name ?? "");
  const [clientSearch, setClientSearch] = useState("");
  const [showClientPicker, setShowClientPicker] = useState(false);
  const [showCreateClient, setShowCreateClient] = useState(false);
  const [newClientName, setNewClientName] = useState("");
  const [newClientPhone, setNewClientPhone] = useState("");
  const [newClientCity, setNewClientCity] = useState("");

  const [headline, setHeadline] = useState("");
  const [quoteAmt, setQuoteAmt] = useState("");
  const [payingInvId, setPayingInvId] = useState<number | null>(null);

  const filteredClients = useMemo(() => {
    const q = clientSearch.trim().toLowerCase();
    if (!q) return clients.slice(0, 8);
    return clients
      .filter(
        (c) =>
          c.name.toLowerCase().includes(q) ||
          c.city.toLowerCase().includes(q) ||
          c.phone.toLowerCase().includes(q)
      )
      .slice(0, 8);
  }, [clients, clientSearch]);

  const quotePipeline = quotations.reduce((s, q) => s + q.grandTotal, 0);
  const approvedQuoteSum = quotations.filter((q) => /approved|converted/i.test(q.status)).reduce((s, q) => s + q.grandTotal, 0);
  const collectedTotal = invoices.filter((i) => i.status === "Paid").reduce((s, i) => s + i.totalAmount, 0);
  const openReceivables = invoices.filter((i) => i.status !== "Paid").reduce((s, i) => s + (i.totalAmount - i.amountPaid), 0);

  const handleQuickCreateClient = async () => {
    if (!newClientName.trim()) {
      Alert.alert("Company Name Needed", "Enter the new client or company name.");
      return;
    }
    const created = await createClientRecord({
      name: newClientName,
      phone: newClientPhone,
      city: newClientCity,
    });
    setSelectedClientId(created.id);
    setClientName(created.name);
    setNewClientName("");
    setNewClientPhone("");
    setNewClientCity("");
    setShowCreateClient(false);
    setShowClientPicker(false);
  };

  const handleAddQuote = async () => {
    const amt = parseFloat(quoteAmt);
    const resolvedName = clientName.trim();
    if (!resolvedName || !headline.trim() || !(amt > 0)) {
      Alert.alert("Missing Details", "Select or create a client, enter a scope headline, and enter the total value.");
      return;
    }
    let cid = selectedClientId ?? undefined;
    if (!cid) {
      const created = await createClientRecord({ name: resolvedName });
      cid = created.id;
    }
    await createQuickQuotation({ customerId: cid, customerName: resolvedName, headline, amount: amt, quoteType });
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
            <View style={{ flexDirection: "row", gap: 6 }}>
              <TouchableOpacity
                style={styles.boqAiBtn}
                onPress={() => setActiveTab("copilot")}
              >
                <Text style={styles.boqAiBtnTxt}>Zen BOQ AI</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowNewQuote((v) => !v)}>
                <Text style={styles.orangeBtnTxt}>{showNewQuote ? "Close" : "+ New Quote"}</Text>
              </TouchableOpacity>
            </View>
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

              <View style={styles.clientHeaderRow}>
                <Text style={styles.lbl}>1. Client / Company</Text>
                <View style={{ flexDirection: "row", gap: 10 }}>
                  <TouchableOpacity
                    onPress={() => {
                      setShowClientPicker((v) => !v);
                      setShowCreateClient(false);
                    }}
                  >
                    <Text style={styles.linkTxt}>{showClientPicker ? "Hide Search" : "Search Clients"}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity
                    onPress={() => {
                      setShowCreateClient((v) => !v);
                      setShowClientPicker(false);
                    }}
                  >
                    <Text style={[styles.linkTxt, { color: COLORS.orangeText }]}>
                      {showCreateClient ? "Cancel New" : "+ New Company"}
                    </Text>
                  </TouchableOpacity>
                </View>
              </View>

              {clientName ? (
                <TouchableOpacity
                  style={styles.selectedClientPill}
                  onPress={() => setShowClientPicker((v) => !v)}
                >
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.selectedClientTag}>SELECTED CLIENT</Text>
                    <Text style={styles.selectedClientName} numberOfLines={1}>{clientName}</Text>
                  </View>
                  <Text style={styles.linkTxt}>Change</Text>
                </TouchableOpacity>
              ) : (
                <TextInput
                  style={styles.input}
                  value={clientName}
                  onChangeText={(txt) => {
                    setClientName(txt);
                    setSelectedClientId(null);
                  }}
                  placeholder="Tap Search Clients or type company name..."
                  placeholderTextColor={COLORS.inkMuted}
                />
              )}

              {showClientPicker && (
                <View style={styles.pickerBox}>
                  <TextInput
                    style={[styles.input, { backgroundColor: COLORS.white, marginBottom: 8 }]}
                    value={clientSearch}
                    onChangeText={setClientSearch}
                    placeholder="Search company by name, city, or phone..."
                    placeholderTextColor={COLORS.inkMuted}
                  />
                  {filteredClients.length === 0 ? (
                    <Text style={styles.metaTxt}>
                      No matching client found. Tap + New Company above to create "{clientSearch || "new client"}" right here.
                    </Text>
                  ) : (
                    filteredClients.map((c) => {
                      const active = c.id === selectedClientId;
                      return (
                        <TouchableOpacity
                          key={c.id}
                          style={[styles.clientRow, active && styles.clientRowActive]}
                          onPress={() => {
                            setSelectedClientId(c.id);
                            setClientName(c.name);
                            setShowClientPicker(false);
                          }}
                        >
                          <Text style={styles.clientRowName}>{c.name}</Text>
                          {(c.city || c.phone) ? (
                            <Text style={styles.clientRowSub}>
                              {[c.city, c.phone].filter(Boolean).join(" · ")}
                            </Text>
                          ) : null}
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              )}

              {showCreateClient && (
                <View style={styles.pickerBox}>
                  <Text style={styles.subFormTitle}>Quick-Create Client Company</Text>
                  <TextInput
                    style={[styles.input, { backgroundColor: COLORS.white, marginBottom: 7 }]}
                    value={newClientName}
                    onChangeText={setNewClientName}
                    placeholder="Company name (e.g. Indus MEP Contractors)"
                    placeholderTextColor={COLORS.inkMuted}
                  />
                  <View style={{ flexDirection: "row", gap: 8 }}>
                    <TextInput
                      style={[styles.input, { flex: 1, backgroundColor: COLORS.white }]}
                      value={newClientPhone}
                      onChangeText={setNewClientPhone}
                      placeholder="Phone (optional)"
                      placeholderTextColor={COLORS.inkMuted}
                    />
                    <TextInput
                      style={[styles.input, { flex: 1, backgroundColor: COLORS.white }]}
                      value={newClientCity}
                      onChangeText={setNewClientCity}
                      placeholder="City (optional)"
                      placeholderTextColor={COLORS.inkMuted}
                    />
                  </View>
                  <TouchableOpacity style={styles.createClientBtn} onPress={handleQuickCreateClient}>
                    <Text style={styles.createClientBtnTxt}>Save &amp; Select Company</Text>
                  </TouchableOpacity>
                </View>
              )}

              <Text style={styles.lbl}>2. Project or Material Supply Headline</Text>
              <TextInput
                style={styles.input}
                value={headline}
                onChangeText={setHeadline}
                placeholder="e.g. Fire Detection & Pump Controls"
                placeholderTextColor={COLORS.inkMuted}
              />
              <Text style={styles.lbl}>3. Total Quoted Amount ({currency})</Text>
              <TextInput
                style={styles.input}
                value={quoteAmt}
                onChangeText={setQuoteAmt}
                keyboardType="decimal-pad"
                placeholder="e.g. 42500"
                placeholderTextColor={COLORS.inkMuted}
              />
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
  boqAiBtn: { backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, paddingHorizontal: 11, height: 42, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  boqAiBtnTxt: { color: COLORS.navy, fontSize: 12.5, fontWeight: "800" },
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
  subFormTitle: { fontSize: 14, fontWeight: "800", color: COLORS.navy, marginBottom: 7 },
  clientHeaderRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: 8, marginBottom: 4 },
  linkTxt: { fontSize: 12.5, fontWeight: "800", color: COLORS.navy },
  selectedClientPill: {
    flexDirection: "row",
    alignItems: "center",
    gap: 10,
    padding: 11,
    borderRadius: 12,
    backgroundColor: COLORS.greenSoft,
    borderWidth: 1.5,
    borderColor: COLORS.greenBorder,
    marginBottom: 6,
  },
  selectedClientTag: { fontSize: 10, fontWeight: "900", color: COLORS.green, letterSpacing: 0.4 },
  selectedClientName: { fontSize: 15, fontWeight: "800", color: COLORS.ink, marginTop: 1 },
  pickerBox: {
    marginTop: 4,
    marginBottom: 8,
    padding: 11,
    borderRadius: 12,
    backgroundColor: COLORS.slate50,
    borderWidth: 1.5,
    borderColor: COLORS.navyBorder,
  },
  clientRow: {
    paddingVertical: 9,
    paddingHorizontal: 10,
    borderRadius: 10,
    backgroundColor: COLORS.white,
    borderWidth: 1,
    borderColor: COLORS.border,
    marginBottom: 6,
  },
  clientRowActive: { backgroundColor: COLORS.navySoft, borderColor: COLORS.navyBorder },
  clientRowName: { fontSize: 14.5, fontWeight: "800", color: COLORS.ink },
  clientRowSub: { fontSize: 12, fontWeight: "600", color: COLORS.inkMuted, marginTop: 2 },
  createClientBtn: {
    marginTop: 8,
    minHeight: 42,
    borderRadius: 10,
    backgroundColor: COLORS.green,
    alignItems: "center",
    justifyContent: "center",
  },
  createClientBtnTxt: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 6, marginBottom: 5 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 15, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  primaryBtn: { backgroundColor: COLORS.navy, minHeight: 50, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 14 },
  primaryTxt: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
});
