import React, { useState, useMemo, useEffect } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Linking, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import {
  erpMobileApi,
  fmtErpMoney,
  ERP_INTERNATIONAL_PLANS,
  ERP_HRM_PORTAL_URL,
  ErpEmployee,
} from "../api/erpMobileApi";

type OverviewSub = "cockpit" | "team" | "audit" | "plans";

export const ExecutiveOverviewScreen: React.FC = () => {
  const {
    isDemo,
    quotations,
    arfRequests,
    cheques,
    invoices,
    stockItems,
    procurements,
    employees,
    auditLogs,
    workOrders,
    currency,
    setActiveTab,
    addEmployeeRecord,
  } = useErpMobile();

  const [sub, setSub] = useState<OverviewSub>("cockpit");

  // CEO Zen AI Governance & Role Limits state
  const [aiGovVisible, setAiGovVisible] = useState(true);
  const [aiEnabled, setAiEnabled] = useState(true);
  const [aiUsedThisMonth, setAiUsedThisMonth] = useState(14);
  const [aiCompanyLimit, setAiCompanyLimit] = useState("500");
  const [aiSalesmanLimit, setAiSalesmanLimit] = useState("100");
  const [aiEstimatorLimit, setAiEstimatorLimit] = useState("200");
  const [aiOtherStaffLimit, setAiOtherStaffLimit] = useState("75");
  const [aiSaving, setAiSaving] = useState(false);

  useEffect(() => {
    if (isDemo) {
      setAiGovVisible(true);
      return;
    }
    let mounted = true;
    erpMobileApi
      .request<any>("/ai/governance", "GET")
      .then((res) => {
        if (!mounted || !res) return;
        setAiGovVisible(true);
        setAiEnabled(Boolean(res.aiEnabled));
        setAiUsedThisMonth(Number(res.companyMonthlyUsed) || 0);
        setAiCompanyLimit(String(res.companyMonthlyQuota ?? 500));
        setAiSalesmanLimit(String(res.salesmanMonthlyLimit ?? 100));
        setAiEstimatorLimit(String(res.estimationMonthlyLimit ?? 200));
        setAiOtherStaffLimit(String(res.otherStaffMonthlyLimit ?? 75));
      })
      .catch(() => {
        if (mounted) setAiGovVisible(false);
      });
    return () => {
      mounted = false;
    };
  }, [isDemo]);

  const handleSaveMobileAiLimits = async () => {
    if (aiSaving) return;
    const nextCompany = Math.max(0, parseInt(aiCompanyLimit, 10) || 0);
    const nextSales = Math.max(0, parseInt(aiSalesmanLimit, 10) || 0);
    const nextEst = Math.max(0, parseInt(aiEstimatorLimit, 10) || 0);
    const nextOther = Math.max(0, parseInt(aiOtherStaffLimit, 10) || 0);
    setAiSaving(true);
    try {
      if (!isDemo) {
        const res = await erpMobileApi.request<any>("/ai/governance", "PUT", {
          aiEnabled,
          companyMonthlyQuota: nextCompany,
          salesmanMonthlyLimit: nextSales,
          estimationMonthlyLimit: nextEst,
          otherStaffMonthlyLimit: nextOther,
        });
        if (res) {
          setAiEnabled(Boolean(res.aiEnabled));
          setAiUsedThisMonth(Number(res.companyMonthlyUsed) || 0);
          setAiCompanyLimit(String(res.companyMonthlyQuota ?? nextCompany));
          setAiSalesmanLimit(String(res.salesmanMonthlyLimit ?? nextSales));
          setAiEstimatorLimit(String(res.estimationMonthlyLimit ?? nextEst));
          setAiOtherStaffLimit(String(res.otherStaffMonthlyLimit ?? nextOther));
        }
      }
      Alert.alert("Zen AI Limits Saved", `Company limit: ${nextCompany}/mo · Salesman: ${nextSales}/mo · Estimator: ${nextEst}/mo.`);
    } catch {
      Alert.alert("Update Failed", "Only CEO accounts can modify Zen AI monthly limits.");
    } finally {
      setAiSaving(false);
    }
  };

  // Team & HRM state
  const [empFilter, setEmpFilter] = useState<"All" | "Permanent Employee" | "Temporary Employee">("All");
  const [empSearch, setEmpSearch] = useState("");
  const [showAddEmp, setShowAddEmp] = useState(false);
  const [empName, setEmpName] = useState("");
  const [empDesignation, setEmpDesignation] = useState("");
  const [empDept, setEmpDept] = useState("Operations");
  const [empType, setEmpType] = useState<ErpEmployee["employmentType"]>("Permanent Employee");
  const [empPhone, setEmpPhone] = useState("");
  const [empEmail, setEmpEmail] = useState("");

  // Paginated User Activity Audit state
  const [auditFilter, setAuditFilter] = useState<"All" | "Created" | "Approved" | "Updated">("All");
  const [auditPage, setAuditPage] = useState(1);
  const AUDIT_PAGE_SIZE = 5;

  // International Plans state
  const [annualBilling, setAnnualBilling] = useState(true);

  const pipelineTotal = quotations.reduce((s, q) => s + q.grandTotal, 0);
  const pendingArfs = arfRequests.filter((a) => !/released/i.test(a.status));
  const pendingArfSum = pendingArfs.reduce((s, a) => s + a.amount, 0);
  const chequeVaultRemaining = cheques.reduce((s, c) => s + c.remainingBalance, 0);
  const unpaidInvoices = invoices.filter((i) => i.status !== "Paid");
  const unpaidTotal = unpaidInvoices.reduce((s, i) => s + (i.totalAmount - i.amountPaid), 0);
  const lowStockCount = stockItems.filter((s) => s.quantity <= s.reorderLevel).length;
  const pendingProcCount = procurements.filter((p) => p.status === "Pending Approval").length;

  const filteredEmployees = useMemo(() => {
    const q = empSearch.trim().toLowerCase();
    return employees.filter((e) => {
      if (empFilter !== "All" && e.employmentType !== empFilter) return false;
      if (!q) return true;
      return (
        e.employeeName.toLowerCase().includes(q) ||
        e.employeeNumber.toLowerCase().includes(q) ||
        e.designation.toLowerCase().includes(q) ||
        e.department.toLowerCase().includes(q)
      );
    });
  }, [employees, empFilter, empSearch]);

  const filteredAudit = useMemo(() => {
    return auditLogs.filter((a) => (auditFilter === "All" ? true : a.action === auditFilter));
  }, [auditLogs, auditFilter]);

  const totalAuditPages = Math.max(1, Math.ceil(filteredAudit.length / AUDIT_PAGE_SIZE));
  const safeAuditPage = Math.min(auditPage, totalAuditPages);
  const pagedAuditLogs = filteredAudit.slice((safeAuditPage - 1) * AUDIT_PAGE_SIZE, safeAuditPage * AUDIT_PAGE_SIZE);

  const handleSaveEmployee = async () => {
    if (!empName.trim()) {
      Alert.alert("Name Required", "Enter the employee full name.");
      return;
    }
    await addEmployeeRecord({
      employeeName: empName,
      designation: empDesignation || "Field Engineer",
      department: empDept || "Operations",
      employmentType: empType,
      mobileNumber: empPhone,
      emailAddress: empEmail,
    });
    setEmpName("");
    setEmpDesignation("");
    setEmpPhone("");
    setEmpEmail("");
    setShowAddEmp(false);
  };

  return (
    <ScrollView style={styles.screen} contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
      {/* Sub-navigation pills */}
      <View style={styles.subRow}>
        {[
          { key: "cockpit" as const, label: "Overview" },
          { key: "team" as const, label: `Team (${employees.length})` },
          { key: "audit" as const, label: "Audit Log" },
          { key: "plans" as const, label: "Plans" },
        ].map((t) => (
          <TouchableOpacity
            key={t.key}
            style={[styles.subBtn, sub === t.key && styles.subBtnActive]}
            onPress={() => setSub(t.key)}
          >
            <Text style={[styles.subTxt, sub === t.key && { color: "#FFFFFF" }]} numberOfLines={1}>
              {t.label}
            </Text>
          </TouchableOpacity>
        ))}
      </View>

      {sub === "cockpit" && (
        <>
          <View style={styles.heroCard}>
            <Text style={styles.kicker}>1-SCREEN EXECUTIVE OVERVIEW</Text>
            <Text style={styles.title}>Company Operations Overview</Text>
            <Text style={styles.sub}>
              Real-time quotations, ARF &amp; cheque treasury, receivables, procurement approvals, and field execution on one screen.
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
              <Text style={styles.kpiLbl}>TREASURY &amp; ARFS</Text>
              <Text style={[styles.kpiVal, { color: COLORS.orangeText }]} numberOfLines={1}>
                {fmtErpMoney(pendingArfSum, currency)}
              </Text>
              <Text style={styles.kpiSub}>
                {pendingArfs.length} ARF(s) · {fmtErpMoney(chequeVaultRemaining, currency)} cheque bal.
              </Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.kpiCard} onPress={() => setActiveTab("sales")}>
              <Text style={styles.kpiLbl}>RECEIVABLES DUE</Text>
              <Text style={[styles.kpiVal, { color: unpaidTotal > 0 ? COLORS.danger : COLORS.green }]} numberOfLines={1}>
                {fmtErpMoney(unpaidTotal, currency)}
              </Text>
              <Text style={styles.kpiSub}>{unpaidInvoices.length} open invoice(s)</Text>
            </TouchableOpacity>

            <TouchableOpacity style={styles.kpiCard} onPress={() => setActiveTab("inventory")}>
              <Text style={styles.kpiLbl}>STOCK &amp; PROCUREMENT</Text>
              <Text style={[styles.kpiVal, { color: lowStockCount > 0 || pendingProcCount > 0 ? COLORS.amber : COLORS.green }]} numberOfLines={1}>
                {stockItems.length} SKUs
              </Text>
              <Text style={styles.kpiSub}>
                {pendingProcCount} PO approval(s) · {lowStockCount} low-stock
              </Text>
            </TouchableOpacity>
          </View>

          <View style={styles.sectionCard}>
            <Text style={styles.secTitle}>1-Tap Quick Launch</Text>
            <View style={styles.quickRow}>
              <TouchableOpacity style={[styles.quickBtn, { backgroundColor: COLORS.navy }]} onPress={() => setActiveTab("approvals")}>
                <Text style={styles.quickBtnTxtWhite}>ARFs &amp; Cheques ({pendingArfs.length})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={[styles.quickBtn, { backgroundColor: COLORS.orange }]} onPress={() => setActiveTab("sales")}>
                <Text style={styles.quickBtnTxtWhite}>Quotes &amp; Invoices</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.quickBtnOutline} onPress={() => setActiveTab("inventory")}>
                <Text style={styles.quickBtnTxtNavy}>Procurement ({pendingProcCount})</Text>
              </TouchableOpacity>
              <TouchableOpacity style={styles.quickBtnOutline} onPress={() => setSub("audit")}>
                <Text style={styles.quickBtnTxtNavy}>User Audit Trail</Text>
              </TouchableOpacity>
            </View>
          </View>

          {aiGovVisible && (
            <View style={styles.sectionCard}>
              <View style={styles.cardTopRow}>
                <Text style={styles.secTitle}>CEO Zen AI Limits &amp; Role Caps</Text>
                <TouchableOpacity
                  style={[styles.badge, aiEnabled && styles.badgeGreen]}
                  onPress={() => setAiEnabled((v) => !v)}
                >
                  <Text style={{ fontSize: 11.5, fontWeight: "800", color: aiEnabled ? COLORS.green : COLORS.navy }}>
                    {aiEnabled ? "AI Live · Tap to Pause" : "AI Paused · Tap to Resume"}
                  </Text>
                </TouchableOpacity>
              </View>
              <Text style={[styles.rowSub, { marginBottom: 8 }]}>
                Used {aiUsedThisMonth} / {aiCompanyLimit} company turns this month · Dual-Model (gemini-3.5-flash-lite + gemini-4-helium) · Strict RBAC active.
              </Text>
              <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <View style={{ flex: 1, minWidth: "46%" }}>
                  <Text style={styles.lbl}>Company Limit / Mo</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={aiCompanyLimit}
                    onChangeText={setAiCompanyLimit}
                  />
                </View>
                <View style={{ flex: 1, minWidth: "46%" }}>
                  <Text style={styles.lbl}>Salesman Cap / Mo</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={aiSalesmanLimit}
                    onChangeText={setAiSalesmanLimit}
                  />
                </View>
                <View style={{ flex: 1, minWidth: "46%" }}>
                  <Text style={styles.lbl}>Estimator Cap / Mo</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={aiEstimatorLimit}
                    onChangeText={setAiEstimatorLimit}
                  />
                </View>
                <View style={{ flex: 1, minWidth: "46%" }}>
                  <Text style={styles.lbl}>Other Staff Cap / Mo</Text>
                  <TextInput
                    style={styles.input}
                    keyboardType="numeric"
                    value={aiOtherStaffLimit}
                    onChangeText={setAiOtherStaffLimit}
                  />
                </View>
              </View>
              <TouchableOpacity style={[styles.primaryBtn, { marginTop: 10 }]} onPress={handleSaveMobileAiLimits}>
                <Text style={styles.primaryBtnTxt}>{aiSaving ? "Saving..." : "Save Zen AI Limits"}</Text>
              </TouchableOpacity>
            </View>
          )}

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
        </>
      )}

      {sub === "team" && (
        <>
          <View style={styles.headCard}>
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.kicker}>EMPLOYEE DIRECTORY &amp; HRM BRIDGE</Text>
              <Text style={styles.title} numberOfLines={1}>Active Roster ({employees.length})</Text>
            </View>
            <TouchableOpacity style={styles.orangeBtn} onPress={() => setShowAddEmp((v) => !v)}>
              <Text style={styles.orangeBtnTxt}>{showAddEmp ? "Close" : "+ Employee"}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity
            style={styles.hrmBridgeCard}
            onPress={() => Linking.openURL(ERP_HRM_PORTAL_URL).catch(() => {})}
          >
            <View style={{ flex: 1, minWidth: 0 }}>
              <Text style={styles.hrmKicker}>CONNECTED SUITE · STANDALONE OR LINKED</Text>
              <Text style={styles.hrmTitle}>Enterprise HRM &amp; 13-Step Payroll Portal</Text>
              <Text style={styles.hrmSub}>Sync attendance, loans, settlements &amp; balanced payroll vouchers at hrm.fieldzenpro.com</Text>
            </View>
            <Text style={styles.hrmLinkPill}>Open HRM &rarr;</Text>
          </TouchableOpacity>

          {showAddEmp && (
            <View style={[styles.sectionCard, { borderColor: COLORS.navyBorder, borderWidth: 2 }]}>
              <Text style={styles.secTitle}>Add Employee to Directory</Text>
              <Text style={styles.lbl}>Full Name</Text>
              <TextInput style={styles.input} value={empName} onChangeText={setEmpName} placeholder="e.g. Tariq Mahmood" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Designation / Role</Text>
              <TextInput style={styles.input} value={empDesignation} onChangeText={setEmpDesignation} placeholder="e.g. Senior Site Engineer" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Department</Text>
              <TextInput style={styles.input} value={empDept} onChangeText={setEmpDept} placeholder="e.g. Project Execution" placeholderTextColor={COLORS.inkMuted} />
              <Text style={styles.lbl}>Employment Type</Text>
              <View style={styles.filterPillsRow}>
                {(["Permanent Employee", "Temporary Employee"] as const).map((tp) => (
                  <TouchableOpacity
                    key={tp}
                    style={[styles.filterPill, empType === tp && styles.filterPillActive]}
                    onPress={() => setEmpType(tp)}
                  >
                    <Text style={[styles.filterPillTxt, empType === tp && { color: "#FFFFFF" }]}>
                      {tp === "Permanent Employee" ? "Permanent" : "Temporary"}
                    </Text>
                  </TouchableOpacity>
                ))}
              </View>
              <Text style={styles.lbl}>Phone &amp; Work Email</Text>
              <TextInput style={styles.input} value={empPhone} onChangeText={setEmpPhone} placeholder="+1 (214) 555-0190" placeholderTextColor={COLORS.inkMuted} />
              <TextInput style={[styles.input, { marginTop: 8 }]} value={empEmail} onChangeText={setEmpEmail} autoCapitalize="none" placeholder="engineer@company.com" placeholderTextColor={COLORS.inkMuted} />
              <TouchableOpacity style={styles.primaryBtn} onPress={handleSaveEmployee}>
                <Text style={styles.primaryBtnTxt}>Save Employee Record</Text>
              </TouchableOpacity>
            </View>
          )}

          <TextInput
            style={[styles.input, { backgroundColor: COLORS.white, marginBottom: 8 }]}
            value={empSearch}
            onChangeText={setEmpSearch}
            placeholder="Search employee by name, ID, role, or department..."
            placeholderTextColor={COLORS.inkMuted}
          />

          <View style={styles.filterPillsRow}>
            {([
              { key: "All", label: `All (${employees.length})` },
              { key: "Permanent Employee", label: "Permanent" },
              { key: "Temporary Employee", label: "Temporary" },
            ] as const).map((f) => (
              <TouchableOpacity
                key={f.key}
                style={[styles.filterPill, empFilter === f.key && styles.filterPillActive]}
                onPress={() => setEmpFilter(f.key)}
              >
                <Text style={[styles.filterPillTxt, empFilter === f.key && { color: "#FFFFFF" }]}>{f.label}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {filteredEmployees.map((emp) => (
            <View key={emp.id} style={styles.sectionCard}>
              <View style={styles.cardTopRow}>
                <Text style={styles.codeTxt}>{emp.employeeNumber} &middot; {emp.department}</Text>
                <Text style={[styles.badge, emp.employmentType === "Permanent Employee" && styles.badgeGreen]}>
                  {emp.employmentType === "Permanent Employee" ? "Permanent" : "Temporary"}
                </Text>
              </View>
              <Text style={styles.empNameTxt}>{emp.employeeName}</Text>
              <Text style={styles.rowSub}>{emp.designation}</Text>
              {(emp.mobileNumber || emp.emailAddress) ? (
                <Text style={styles.metaSmall}>{[emp.mobileNumber, emp.emailAddress].filter(Boolean).join(" · ")}</Text>
              ) : null}
            </View>
          ))}
        </>
      )}

      {sub === "audit" && (
        <>
          <View style={styles.heroCard}>
            <Text style={styles.kicker}>PAGINATED USER ACTIVITY TRAIL</Text>
            <Text style={styles.title}>User Actions &amp; Approvals ({filteredAudit.length})</Text>
            <Text style={styles.sub}>
              Precise record of team creations, approvals, and edits across quotations, treasury, procurement, and billing — zero background system noise.
            </Text>
          </View>

          <View style={styles.filterPillsRow}>
            {(["All", "Created", "Approved", "Updated"] as const).map((act) => (
              <TouchableOpacity
                key={act}
                style={[styles.filterPill, auditFilter === act && styles.filterPillActive]}
                onPress={() => {
                  setAuditFilter(act);
                  setAuditPage(1);
                }}
              >
                <Text style={[styles.filterPillTxt, auditFilter === act && { color: "#FFFFFF" }]}>{act}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {pagedAuditLogs.map((log) => (
            <View key={log.id} style={styles.sectionCard}>
              <View style={styles.cardTopRow}>
                <Text style={styles.codeTxt}>{log.moduleName}</Text>
                <Text style={[styles.badge, log.action === "Approved" && styles.badgeGreen]}>
                  {log.action}
                </Text>
              </View>
              <Text style={styles.auditSummary}>{log.summary}</Text>
              <Text style={styles.metaSmall}>
                By {log.actorName} ({log.actorRole}) &middot; {String(log.timestamp).replace("T", " ").slice(0, 16)}
              </Text>
            </View>
          ))}

          {/* Pagination Controls */}
          <View style={styles.paginationBar}>
            <TouchableOpacity
              style={[styles.pageBtn, safeAuditPage <= 1 && styles.pageBtnDisabled]}
              disabled={safeAuditPage <= 1}
              onPress={() => setAuditPage((p) => Math.max(1, p - 1))}
            >
              <Text style={[styles.pageBtnTxt, safeAuditPage <= 1 && { color: COLORS.inkMuted }]}>&larr; Prev</Text>
            </TouchableOpacity>
            <Text style={styles.pageIndicator}>
              Page {safeAuditPage} of {totalAuditPages}
            </Text>
            <TouchableOpacity
              style={[styles.pageBtn, safeAuditPage >= totalAuditPages && styles.pageBtnDisabled]}
              disabled={safeAuditPage >= totalAuditPages}
              onPress={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}
            >
              <Text style={[styles.pageBtnTxt, safeAuditPage >= totalAuditPages && { color: COLORS.inkMuted }]}>Next &rarr;</Text>
            </TouchableOpacity>
          </View>
        </>
      )}

      {sub === "plans" && (
        <>
          <View style={styles.heroCard}>
            <Text style={styles.kicker}>TRANSPARENT INTERNATIONAL ERP PRICING</Text>
            <Text style={styles.title}>FzpERP Subscription Tiers</Text>
            <Text style={styles.sub}>
              Private per-company commercial &amp; industrial ERP. No per-quote fees and zero surprise add-on charges.
            </Text>
            <View style={[styles.subRow, { marginTop: 12, marginBottom: 0 }]}>
              <TouchableOpacity
                style={[styles.subBtn, annualBilling && styles.subBtnActive]}
                onPress={() => setAnnualBilling(true)}
              >
                <Text style={[styles.subTxt, annualBilling && { color: "#FFFFFF" }]}>Annual (Save ~17%)</Text>
              </TouchableOpacity>
              <TouchableOpacity
                style={[styles.subBtn, !annualBilling && styles.subBtnActive]}
                onPress={() => setAnnualBilling(false)}
              >
                <Text style={[styles.subTxt, !annualBilling && { color: "#FFFFFF" }]}>Monthly Billing</Text>
              </TouchableOpacity>
            </View>
          </View>

          {ERP_INTERNATIONAL_PLANS.map((plan) => {
            const price = annualBilling ? plan.annualMonthlyUsd : plan.monthlyUsd;
            return (
              <View
                key={plan.key}
                style={[styles.sectionCard, plan.popular && { borderColor: COLORS.navy, borderWidth: 2 }]}
              >
                <View style={styles.cardTopRow}>
                  <Text style={styles.planName}>{plan.name}</Text>
                  {plan.popular ? <Text style={[styles.badge, styles.badgeGreen]}>Most Popular</Text> : null}
                </View>
                <Text style={styles.planPrice}>
                  ${price.toLocaleString("en-US")}
                  <Text style={styles.planPer}> /mo {annualBilling ? "(billed annually)" : "(month-to-month)"}</Text>
                </Text>
                <Text style={styles.metaSmall}>{plan.usersLabel}</Text>
                <View style={{ marginTop: 8 }}>
                  {plan.highlights.map((h) => (
                    <Text key={h} style={styles.planBullet}>{"\u2713"} {h}</Text>
                  ))}
                </View>
                <TouchableOpacity
                  style={[styles.primaryBtn, plan.popular && { backgroundColor: COLORS.orange }]}
                  onPress={() =>
                    Linking.openURL(`mailto:support@fieldzenpro.com?subject=${encodeURIComponent(`FzpERP ${plan.name} Plan Activation`)}`).catch(() => {
                      Alert.alert("Plan Activation", `Contact support@fieldzenpro.com to activate ${plan.name} ($${price}/mo).`);
                    })
                  }
                >
                  <Text style={styles.primaryBtnTxt}>Activate {plan.name} &rarr;</Text>
                </TouchableOpacity>
              </View>
            );
          })}

          <View style={[styles.hrmBridgeCard, { marginTop: 2 }]}>
            <View style={{ flex: 1 }}>
              <Text style={styles.hrmKicker}>CONNECTED EXECUTIVE BUNDLE</Text>
              <Text style={styles.hrmTitle}>FzpERP + Enterprise HRM Full Suite — $799/mo (Annual)</Text>
              <Text style={styles.hrmSub}>
                Combine Operations &amp; Treasury Pro ERP + 13-Step Statutory Payroll HRM with 1-click double-entry GL posting.
              </Text>
            </View>
          </View>
        </>
      )}
    </ScrollView>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  content: { padding: 12, paddingBottom: 30, width: "100%", maxWidth: 760, alignSelf: "center" },
  subRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 999, padding: 3, borderWidth: 1, borderColor: COLORS.border, marginBottom: 12 },
  subBtn: { flex: 1, height: 40, borderRadius: 999, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  subBtnActive: { backgroundColor: COLORS.navy },
  subTxt: { fontSize: 12.5, fontWeight: "800", color: COLORS.ink },
  heroCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 16, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 12 },
  headCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  kicker: { fontSize: 10.5, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.6 },
  title: { fontSize: 21, fontWeight: "800", color: COLORS.ink, marginTop: 2 },
  sub: { fontSize: 13.5, color: COLORS.inkSecondary, lineHeight: 19, marginTop: 4 },
  orangeBtn: { backgroundColor: COLORS.orange, paddingHorizontal: 14, height: 42, borderRadius: 999, alignItems: "center", justifyContent: "center" },
  orangeBtnTxt: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
  kpiGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10, marginBottom: 12 },
  kpiCard: { flexBasis: "47%", flexGrow: 1, backgroundColor: COLORS.white, borderRadius: 15, padding: 13, borderWidth: 1.5, borderColor: COLORS.border },
  kpiLbl: { fontSize: 10.5, fontWeight: "800", color: COLORS.inkMuted, letterSpacing: 0.4 },
  kpiVal: { fontSize: 20, fontWeight: "900", marginTop: 4 },
  kpiSub: { fontSize: 12, fontWeight: "600", color: COLORS.inkMuted, marginTop: 2 },
  sectionCard: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  secTitle: { fontSize: 16, fontWeight: "800", color: COLORS.ink, marginBottom: 10 },
  quickRow: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
  quickBtn: { flexBasis: "47%", flexGrow: 1, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  quickBtnOutline: { flexBasis: "47%", flexGrow: 1, minHeight: 48, borderRadius: 12, backgroundColor: COLORS.navySoft, borderWidth: 1.5, borderColor: COLORS.navyBorder, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  quickBtnTxtWhite: { color: "#FFFFFF", fontSize: 13.5, fontWeight: "800" },
  quickBtnTxtNavy: { color: COLORS.navy, fontSize: 13.5, fontWeight: "800" },
  rowItem: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 10, borderTopWidth: 1, borderColor: COLORS.borderSubtle },
  rowTitle: { fontSize: 14.5, fontWeight: "800", color: COLORS.ink },
  rowSub: { fontSize: 13, fontWeight: "600", color: COLORS.inkSecondary, marginTop: 2 },
  badge: { fontSize: 11, fontWeight: "800", color: COLORS.navy, backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  hrmBridgeCard: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: COLORS.greenSoft, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.greenBorder, marginBottom: 10 },
  hrmKicker: { fontSize: 10, fontWeight: "900", color: COLORS.green, letterSpacing: 0.5 },
  hrmTitle: { fontSize: 15.5, fontWeight: "800", color: COLORS.ink, marginTop: 2 },
  hrmSub: { fontSize: 12.5, fontWeight: "600", color: COLORS.inkSecondary, marginTop: 2, lineHeight: 18 },
  hrmLinkPill: { backgroundColor: COLORS.green, color: "#FFFFFF", fontSize: 12, fontWeight: "800", paddingHorizontal: 12, paddingVertical: 8, borderRadius: 999, overflow: "hidden", flexShrink: 0 },
  filterPillsRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginBottom: 10 },
  filterPill: { paddingHorizontal: 13, minHeight: 38, borderRadius: 999, backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border, alignItems: "center", justifyContent: "center" },
  filterPillActive: { backgroundColor: COLORS.navy, borderColor: COLORS.navy },
  filterPillTxt: { fontSize: 12.5, fontWeight: "800", color: COLORS.ink },
  cardTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 8 },
  codeTxt: { flex: 1, fontSize: 13, fontWeight: "800", color: COLORS.navy },
  empNameTxt: { fontSize: 17, fontWeight: "800", color: COLORS.ink, marginTop: 4 },
  auditSummary: { fontSize: 14.5, fontWeight: "800", color: COLORS.ink, marginTop: 5, lineHeight: 20 },
  metaSmall: { fontSize: 12, fontWeight: "600", color: COLORS.inkMuted, marginTop: 4 },
  paginationBar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: COLORS.white, borderRadius: 14, padding: 10, borderWidth: 1.5, borderColor: COLORS.border, marginTop: 4 },
  pageBtn: { paddingHorizontal: 14, height: 40, borderRadius: 999, backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, alignItems: "center", justifyContent: "center" },
  pageBtnDisabled: { backgroundColor: COLORS.slate100, borderColor: COLORS.border },
  pageBtnTxt: { fontSize: 13, fontWeight: "800", color: COLORS.navy },
  pageIndicator: { fontSize: 13, fontWeight: "800", color: COLORS.ink },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted, marginTop: 8, marginBottom: 5 },
  input: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14.5, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  primaryBtn: { backgroundColor: COLORS.navy, minHeight: 48, borderRadius: 12, alignItems: "center", justifyContent: "center", marginTop: 12 },
  primaryBtnTxt: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "800" },
  planName: { fontSize: 18, fontWeight: "800", color: COLORS.ink },
  planPrice: { fontSize: 28, fontWeight: "900", color: COLORS.navy, marginTop: 4 },
  planPer: { fontSize: 13, fontWeight: "700", color: COLORS.inkMuted },
  planBullet: { fontSize: 13.5, fontWeight: "600", color: COLORS.inkSecondary, marginTop: 4, lineHeight: 19 },
});
