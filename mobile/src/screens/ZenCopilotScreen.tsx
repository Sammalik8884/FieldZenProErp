import React, { useEffect, useMemo, useState } from "react";
import { View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView, Linking, ActivityIndicator, Alert } from "react-native";
import { COLORS } from "../theme/colors";
import { useErpMobile } from "../context/ErpMobileContext";
import {
  erpMobileApi,
  fmtErpMoney,
  ErpZenToolTrace,
  ErpZenProposal,
  ErpBoqQuoteResult,
} from "../api/erpMobileApi";

interface ZenChatMessage {
  id: string;
  role: "user" | "ai";
  text: string;
  toolCalls?: ErpZenToolTrace[];
  proposal?: ErpZenProposal | null;
}

const SAMPLE_BOQ_TEXT = [
  "Optical Smoke Detector w/ Isolator Base | Qty: 20",
  "2.5mm Fire-Resistant Shielded Cable (100m Roll) | Qty: 6",
  "15kW HVAC Variable Frequency Drive Panel | Qty: 2",
  "Custom Explosion-Proof Flame Sensor Module | Qty: 4",
].join("\n");

function cleanZenReply(raw?: string): string {
  if (!raw) return "";
  let s = raw.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
  s = s.replace(
    /\*{2,3}([^*\n]+(?:\n(?!\s*(?:[*#•\-]|\d+[.)]|$))[^*\n]+)?)\*{2,3}/g,
    (_, inner: string) => inner.replace(/\s*\n\s*/g, " ").trim()
  );
  const out: string[] = [];
  for (const rawLine of s.split("\n")) {
    const t = rawLine.trim();
    if (!t) {
      if (out.length > 0 && out[out.length - 1] !== "") out.push("");
      continue;
    }
    if (/^([-*_]\s*){3,}$/.test(t)) continue;
    const line = t
      .replace(/^#{1,6}\s*/, "")
      .replace(/^[\*\-]\s+/, "\u2022 ")
      .replace(/`([^`]+)`/g, "$1")
      .replace(/\*{1,3}/g, "")
      .replace(/(^|\s)#{1,6}(?=\s|$)/g, " ")
      .replace(/ {2,}/g, " ")
      .trim();
    out.push(line);
  }
  return out.join("\n").trim();
}

export const ZenCopilotScreen: React.FC = () => {
  const {
    isDemo,
    clients,
    workOrders,
    quotations,
    arfRequests,
    stockItems,
    employees,
    currency,
    refreshData,
    createClientRecord,
    createQuickQuotation,
    updateWorkOrderStatus,
    setActiveTab,
  } = useErpMobile();

  const [sub, setSub] = useState<"ai" | "boq" | "jobs">("ai");

  // Zen AI Chat state
  const [prompt, setPrompt] = useState("");
  const [busy, setBusy] = useState(false);
  const [actionBusyId, setActionBusyId] = useState<number | null>(null);
  const [conversationId, setConversationId] = useState<number | null>(null);
  const [aiStatus, setAiStatus] = useState<{
    isCeo?: boolean;
    roleScope?: string;
    assignedModules?: string[];
    remaining?: number;
    monthlyQuota?: number;
  } | null>(null);

  const [logs, setLogs] = useState<ZenChatMessage[]>([
    {
      id: "welcome",
      role: "ai",
      text: "Zen AI Live-SQL ERP Copilot ready. Ask across your permitted company modules — quotations, sales engineer & worker performance, ARF approvals, cheques, procurement POs, warehouse stock, or work orders.",
    },
  ]);

  // BOQ -> Quote Price Estimator state
  const [boqClientName, setBoqClientName] = useState(clients[0]?.name ?? "");
  const [boqClientId, setBoqClientId] = useState<number | null>(clients[0]?.id ?? null);
  const [boqClientSearch, setBoqClientSearch] = useState("");
  const [showBoqClients, setShowBoqClients] = useState(false);
  const [boqHeadline, setBoqHeadline] = useState("Commercial MEP BOQ Supply & Commissioning");
  const [boqText, setBoqText] = useState("");
  const [boqBusy, setBoqBusy] = useState(false);
  const [boqResult, setBoqResult] = useState<ErpBoqQuoteResult | null>(null);

  const filteredBoqClients = useMemo(() => {
    const q = boqClientSearch.trim().toLowerCase();
    if (!q) return clients.slice(0, 6);
    return clients.filter((c) => c.name.toLowerCase().includes(q) || c.city.toLowerCase().includes(q)).slice(0, 6);
  }, [clients, boqClientSearch]);

  const loadAiStatus = async () => {
    if (isDemo) {
      setAiStatus({
        isCeo: true,
        roleScope: "CEO Full Access (All Modules, Finance, Procurement, Quotations & Team Performance)",
        remaining: 486,
        monthlyQuota: 500,
      });
      return;
    }
    try {
      const st = await erpMobileApi.getZenAiStatus();
      setAiStatus({
        isCeo: Boolean(st?.isCeo),
        roleScope:
          st?.roleScope ||
          (st?.isCeo
            ? "CEO Full Access (All Modules, Finance, Procurement & Quotations)"
            : Array.isArray(st?.assignedModules) && st.assignedModules.length > 0
            ? `Role Scope: ${st.assignedModules.join(", ")}`
            : "Role-Scoped ERP Access"),
        assignedModules: st?.assignedModules,
        remaining: Number(st?.effectiveRemainingThisMonth ?? st?.remainingThisMonth ?? 0),
        monthlyQuota: Number(st?.userMonthlyLimit ?? st?.monthlyQuota ?? 0),
      });
    } catch {
      /* offline fallback */
    }
  };

  useEffect(() => {
    loadAiStatus();
  }, [isDemo]);

  const starterCommands = useMemo(() => {
    if (aiStatus?.isCeo === false) {
      return [
        "Show my assigned modules, recent quotations, and client pipeline",
        "Check local & imported catalog product prices for a new quote",
        "Summarize my open tasks, meetings, and pending approvals",
      ];
    }
    return [
      "Summarize pending ARFs, cheques, and procurement approvals",
      "Which worker or sales engineer performed best in the last 6 months?",
      "Show our latest quotations and top quoted items",
      "Check multi-warehouse low stock alerts & open work orders",
    ];
  }, [aiStatus?.isCeo]);

  const handleProposalDecision = async (msgId: string, proposalId: number, confirm: boolean) => {
    if (actionBusyId !== null) return;
    setActionBusyId(proposalId);
    try {
      if (!isDemo) {
        if (confirm) {
          const updated = await erpMobileApi.confirmZenAiAction(proposalId);
          setLogs((prev) =>
            prev.map((m) => (m.id === msgId ? { ...m, proposal: updated } : m))
          );
          await refreshData();
        } else {
          await erpMobileApi.cancelZenAiAction(proposalId);
          setLogs((prev) =>
            prev.map((m) =>
              m.id === msgId && m.proposal ? { ...m, proposal: { ...m.proposal, status: "Cancelled" } } : m
            )
          );
        }
      } else {
        setLogs((prev) =>
          prev.map((m) =>
            m.id === msgId && m.proposal
              ? { ...m, proposal: { ...m.proposal, status: confirm ? "Confirmed" : "Cancelled" } }
              : m
          )
        );
      }
    } catch (e: any) {
      Alert.alert("Action Note", e?.message || "Could not update proposed action.");
    } finally {
      setActionBusyId(null);
    }
  };

  const runPrompt = async (customText?: string) => {
    const q = (customText ?? prompt).trim();
    if (!q || busy) return;
    setPrompt("");
    setLogs((prev) => [...prev, { id: `u-${Date.now()}`, role: "user", text: q }]);
    setBusy(true);

    try {
      if (!isDemo) {
        const res = await erpMobileApi.zenAiChat({
          conversationId,
          message: q,
          currentPath: "/mobile/copilot",
        });
        if (typeof res?.conversationId === "number") {
          setConversationId(res.conversationId);
        }
        if (typeof res?.remainingThisMonth === "number") {
          setAiStatus((prev) => (prev ? { ...prev, remaining: res.remainingThisMonth } : prev));
        }
        const msg = res?.message;
        const reply = cleanZenReply(msg?.content || res?.reply || "Checked your live FzpERP database.");
        setLogs((prev) => [
          ...prev,
          {
            id: `a-${Date.now()}`,
            role: "ai",
            text: reply,
            toolCalls: Array.isArray(msg?.toolCalls) ? msg.toolCalls : [],
            proposal: msg?.proposal || null,
          },
        ]);
        return;
      }

      // Demo mode intelligent summary across all modules
      const low = q.toLowerCase();
      let reply = "";
      if (low.includes("worker") || low.includes("perform") || low.includes("6 month") || low.includes("sales")) {
        reply = `6-Month Team & Worker Performance Summary:\n\u2022 Top Commercial Estimator: Nadia Malik — generated ${quotations.length} quotations totaling ${fmtErpMoney(
          quotations.reduce((s, x) => s + x.grandTotal, 0),
          currency
        )}.\n\u2022 Top Field Execution Lead: Salman Khan — leading active MEP commissioning work orders across ${employees.length} tracked staff.`;
      } else if (low.includes("arf") || low.includes("fund") || low.includes("cheque")) {
        const pending = arfRequests.filter((a) => !/released/i.test(a.status));
        const sum = pending.reduce((s, a) => s + a.amount, 0);
        reply = `Pending Treasury Summary: ${pending.length} ARF request(s) totaling ${fmtErpMoney(sum, currency)} awaiting release.`;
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
        reply = `Operations Snapshot: ${openJobs} active site work order(s), ${quotations.length} quotation(s), ${arfRequests.length} ARF voucher(s), and ${employees.length} active staff.`;
      }
      setLogs((prev) => [...prev, { id: `a-${Date.now()}`, role: "ai", text: reply }]);
    } catch (err: any) {
      setLogs((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: "ai",
          text: err?.message || "Could not reach Zen AI or your monthly role limit has been reached.",
        },
      ]);
    } finally {
      setBusy(false);
    }
  };

  const handleGenerateBoqQuote = async () => {
    const raw = boqText.trim();
    if (!raw) {
      Alert.alert("BOQ Lines Needed", "Paste one or more BOQ items (or tap Load Sample BOQ) to generate a priced draft quotation.");
      return;
    }
    setBoqBusy(true);
    try {
      let resolvedClientId = boqClientId;
      const cleanClient = boqClientName.trim() || "Commercial Client";
      if (!resolvedClientId && cleanClient) {
        const created = await createClientRecord({ name: cleanClient });
        resolvedClientId = created.id;
        setBoqClientId(created.id);
      }

      if (!isDemo) {
        const res = await erpMobileApi.boqTextToQuote({
          boqText: raw,
          customerId: resolvedClientId,
          customerName: cleanClient,
          quoteHeadline: boqHeadline.trim() || "Zen AI BOQ Draft Quotation",
        });
        setBoqResult(res);
        await refreshData();
        return;
      }

      // Demo simulation matching against catalog stockItems & highlighting missing items
      const lines = raw
        .split("\n")
        .map((l) => l.trim())
        .filter(Boolean);
      const unmatchedItems: string[] = [];
      let catalogMatchedCount = 0;
      const items = lines.map((line, idx) => {
        const parts = line.split("|");
        const desc = parts[0].trim();
        const qtyMatch = line.match(/qty\s*[:=]?\s*(\d+(?:\.\d+)?)/i);
        const qty = qtyMatch ? Math.max(1, parseFloat(qtyMatch[1])) : 1;
        const found = stockItems.find(
          (s) =>
            desc.toLowerCase().includes(s.name.toLowerCase().slice(0, 14)) ||
            s.name.toLowerCase().includes(desc.toLowerCase().slice(0, 14))
        );
        if (found) {
          catalogMatchedCount++;
          return {
            lineNumber: idx + 1,
            boqDescription: desc,
            matchedDescription: found.name,
            unit: found.unit,
            quantity: qty,
            unitPrice: found.unitPrice,
            lineTotal: qty * found.unitPrice,
            matchSource: "ProductCatalog",
            isMissingFromCatalog: false,
          };
        }
        unmatchedItems.push(desc);
        return {
          lineNumber: idx + 1,
          boqDescription: `[REVIEW NEEDED] ${desc}`,
          matchedDescription: null,
          unit: "Nos",
          quantity: qty,
          unitPrice: 0,
          lineTotal: 0,
          matchSource: "UnmatchedReviewRequired",
          isMissingFromCatalog: true,
        };
      });
      const subTotal = items.reduce((s, it) => s + it.lineTotal, 0);
      const headlineTag =
        unmatchedItems.length > 0
          ? `${boqHeadline.trim() || "BOQ Draft"} [${unmatchedItems.length} Unmatched Item(s) Need Rate]`
          : boqHeadline.trim() || "BOQ Draft Quotation";

      await createQuickQuotation({
        customerId: resolvedClientId ?? undefined,
        customerName: cleanClient,
        headline: headlineTag,
        amount: Math.max(1, subTotal),
        quoteType: "BOQ Commercial",
      });

      setBoqResult({
        quotationId: Date.now(),
        quoteNumber: `QT-2026-BOQ`,
        customerName: cleanClient,
        totalLines: items.length,
        historicalMatchedCount: 0,
        catalogMatchedCount,
        unmatchedCount: unmatchedItems.length,
        unmatchedItems,
        subTotal,
        gstAmount: 0,
        grandTotal: subTotal,
        currency,
        items,
      });
    } catch (e: any) {
      Alert.alert("BOQ Estimator Error", e?.message || "Could not generate draft quotation from BOQ.");
    } finally {
      setBoqBusy(false);
    }
  };

  return (
    <View style={styles.screen}>
      <View style={styles.subWrap}>
        <View style={styles.subRow}>
          <TouchableOpacity style={[styles.subBtn, sub === "ai" && styles.subBtnActive]} onPress={() => setSub("ai")}>
            <Text style={[styles.subTxt, sub === "ai" && { color: "#FFFFFF" }]} numberOfLines={1}>Zen AI Chat</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.subBtn, sub === "boq" && styles.subBtnActive]} onPress={() => setSub("boq")}>
            <Text style={[styles.subTxt, sub === "boq" && { color: "#FFFFFF" }]} numberOfLines={1}>BOQ {"\u2192"} Quote</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.subBtn, sub === "jobs" && styles.subBtnActive]} onPress={() => setSub("jobs")}>
            <Text style={[styles.subTxt, sub === "jobs" && { color: "#FFFFFF" }]} numberOfLines={1}>Field WOs ({workOrders.length})</Text>
          </TouchableOpacity>
        </View>
      </View>

      {sub === "ai" && (
        <View style={{ flex: 1 }}>
          {aiStatus && (
            <View style={styles.scopeBar}>
              <Text style={styles.scopeTxt} numberOfLines={1}>
                {aiStatus.roleScope || "Role-Scoped Live SQL"}
                {typeof aiStatus.remaining === "number" && aiStatus.monthlyQuota
                  ? ` · ${aiStatus.remaining}/${aiStatus.monthlyQuota} left`
                  : ""}
              </Text>
              <TouchableOpacity
                style={styles.newChatBtn}
                onPress={() => {
                  setConversationId(null);
                  setLogs([
                    {
                      id: `w-${Date.now()}`,
                      role: "ai",
                      text: "Started a fresh Zen AI session. Ask any question across your permitted ERP modules.",
                    },
                  ]);
                }}
              >
                <Text style={styles.newChatTxt}>+ New</Text>
              </TouchableOpacity>
            </View>
          )}

          <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12 }} keyboardShouldPersistTaps="handled">
            <View style={styles.card}>
              <Text style={styles.chipsTitle}>1-Tap Role-Scoped Live SQL Commands:</Text>
              {starterCommands.map((cmd) => (
                <TouchableOpacity key={cmd} style={styles.cmdChip} disabled={busy} onPress={() => runPrompt(cmd)}>
                  <Text style={styles.cmdTxt}>{"\u2192"} {cmd}</Text>
                </TouchableOpacity>
              ))}
            </View>

            {logs.map((m) => (
              <View key={m.id} style={[styles.bubble, m.role === "user" ? styles.userBubble : styles.aiBubble]}>
                {m.toolCalls && m.toolCalls.length > 0 && (
                  <View style={styles.toolsWrap}>
                    {m.toolCalls.map((tc, i) => (
                      <Text key={`${tc.name}-${i}`} style={styles.toolBadge}>
                        {"\u2713"} {tc.summary || tc.name}
                      </Text>
                    ))}
                  </View>
                )}

                <Text style={[styles.bubbleTxt, m.role === "user" && { color: "#FFFFFF" }]}>{m.text}</Text>

                {m.proposal && (
                  <View style={styles.proposalBox}>
                    <View style={styles.cardTop}>
                      <Text style={styles.proposalTitle}>{m.proposal.actionType.replace(/_/g, " ").toUpperCase()}</Text>
                      <Text style={[styles.badge, m.proposal.status === "Confirmed" && styles.badgeGreen]}>
                        {m.proposal.status}
                      </Text>
                    </View>
                    <Text style={styles.proposalSummary}>{cleanZenReply(m.proposal.summary)}</Text>
                    {m.proposal.status === "Pending" && (
                      <View style={styles.btnRow}>
                        <TouchableOpacity
                          style={styles.greenBtn}
                          disabled={actionBusyId === m.proposal.id}
                          onPress={() => handleProposalDecision(m.id, m.proposal!.id, true)}
                        >
                          <Text style={styles.whiteTxt}>Confirm &amp; Apply</Text>
                        </TouchableOpacity>
                        <TouchableOpacity
                          style={styles.outlineBtn}
                          disabled={actionBusyId === m.proposal.id}
                          onPress={() => handleProposalDecision(m.id, m.proposal!.id, false)}
                        >
                          <Text style={styles.outlineTxt}>Cancel</Text>
                        </TouchableOpacity>
                      </View>
                    )}
                  </View>
                )}
              </View>
            ))}

            {busy && (
              <View style={[styles.bubble, styles.aiBubble, { flexDirection: "row", alignItems: "center", gap: 8 }]}>
                <ActivityIndicator size="small" color={COLORS.navy} />
                <Text style={styles.bubbleTxt}>Zen AI is querying live ERP records...</Text>
              </View>
            )}
          </ScrollView>

          <View style={styles.inputRow}>
            <TextInput
              style={styles.input}
              value={prompt}
              editable={!busy}
              onChangeText={setPrompt}
              placeholder="Ask Zen AI across quotes, ARFs, staff performance, or stock..."
              placeholderTextColor={COLORS.inkMuted}
              onSubmitEditing={() => runPrompt()}
            />
            <TouchableOpacity style={[styles.sendBtn, busy && { opacity: 0.55 }]} disabled={busy} onPress={() => runPrompt()}>
              <Text style={styles.sendTxt}>Ask</Text>
            </TouchableOpacity>
          </View>
        </View>
      )}

      {sub === "boq" && (
        <ScrollView contentContainerStyle={{ padding: 12, paddingBottom: 30 }} keyboardShouldPersistTaps="handled">
          <View style={styles.card}>
            <Text style={styles.kicker}>ZEN QUOTE GENERATOR · CATALOG &amp; HISTORY PRICING</Text>
            <Text style={styles.boqTitle}>BOQ {"\u2192"} Draft Quotation Estimator</Text>
            <Text style={styles.descTxt}>
              Prices BOQ items automatically using customer history, company history, and local/imported catalog items — and highlights any missing items that need manual pricing.
            </Text>

            <View style={[styles.cardTop, { marginTop: 10, marginBottom: 4 }]}>
              <Text style={styles.lbl}>1. Client Company (Optional)</Text>
              <TouchableOpacity onPress={() => setShowBoqClients((v) => !v)}>
                <Text style={styles.linkTxt}>{showBoqClients ? "Hide Client List" : "Search Existing Clients"}</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={styles.boqInput}
              value={boqClientName}
              onChangeText={(txt) => {
                setBoqClientName(txt);
                setBoqClientId(null);
              }}
              placeholder="Search or type client company name..."
              placeholderTextColor={COLORS.inkMuted}
            />

            {showBoqClients && (
              <View style={styles.clientPicker}>
                <TextInput
                  style={[styles.boqInput, { backgroundColor: COLORS.white, marginBottom: 6 }]}
                  value={boqClientSearch}
                  onChangeText={setBoqClientSearch}
                  placeholder="Filter clients..."
                  placeholderTextColor={COLORS.inkMuted}
                />
                {filteredBoqClients.map((c) => (
                  <TouchableOpacity
                    key={c.id}
                    style={styles.clientOpt}
                    onPress={() => {
                      setBoqClientId(c.id);
                      setBoqClientName(c.name);
                      setShowBoqClients(false);
                    }}
                  >
                    <Text style={styles.clientOptTxt}>{c.name}</Text>
                  </TouchableOpacity>
                ))}
              </View>
            )}

            <Text style={styles.lbl}>2. Quotation Subject / Headline</Text>
            <TextInput
              style={styles.boqInput}
              value={boqHeadline}
              onChangeText={setBoqHeadline}
              placeholder="e.g. Fire Detection & HVAC VFD Controls BOQ"
              placeholderTextColor={COLORS.inkMuted}
            />

            <View style={[styles.cardTop, { marginTop: 10, marginBottom: 4 }]}>
              <Text style={styles.lbl}>3. Paste BOQ Lines (1 item per line)</Text>
              <TouchableOpacity onPress={() => setBoqText(SAMPLE_BOQ_TEXT)}>
                <Text style={[styles.linkTxt, { color: COLORS.orangeText }]}>Load Sample BOQ</Text>
              </TouchableOpacity>
            </View>
            <TextInput
              style={[styles.boqInput, { minHeight: 110, textAlignVertical: "top" }]}
              value={boqText}
              onChangeText={setBoqText}
              multiline
              placeholder={"Optical Smoke Detector | Qty: 20\n2.5mm Fire Cable Roll | Qty: 6"}
              placeholderTextColor={COLORS.inkMuted}
            />

            <TouchableOpacity
              style={[styles.navyBtn, { marginTop: 12 }, boqBusy && { opacity: 0.6 }]}
              disabled={boqBusy}
              onPress={handleGenerateBoqQuote}
            >
              {boqBusy ? (
                <ActivityIndicator color="#FFFFFF" />
              ) : (
                <Text style={styles.whiteTxt}>Generate Priced Draft Quotation</Text>
              )}
            </TouchableOpacity>
          </View>

          {boqResult && (
            <View style={[styles.card, { borderColor: COLORS.greenBorder, borderWidth: 2 }]}>
              <View style={styles.cardTop}>
                <Text style={styles.woCode}>{boqResult.quoteNumber}</Text>
                <Text style={[styles.badge, styles.badgeGreen]}>
                  {boqResult.historicalMatchedCount + boqResult.catalogMatchedCount}/{boqResult.totalLines} Priced
                </Text>
              </View>
              <Text style={styles.custTxt}>{boqResult.customerName}</Text>
              <Text style={styles.boqTotalTxt}>
                Draft Total: {fmtErpMoney(boqResult.grandTotal, boqResult.currency || currency)}
              </Text>

              {boqResult.unmatchedCount > 0 && (
                <View style={styles.unmatchedWarn}>
                  <Text style={styles.unmatchedTitle}>
                    {boqResult.unmatchedCount} Item(s) Not Found in Database — Highlighted in Draft Quote:
                  </Text>
                  {(boqResult.unmatchedItems || []).map((u, idx) => (
                    <Text key={idx} style={styles.unmatchedItem}>
                      {"\u2022"} {u} (Needs rate review)
                    </Text>
                  ))}
                </View>
              )}

              {boqResult.items.slice(0, 12).map((it) => (
                <View key={it.lineNumber} style={styles.boqLineRow}>
                  <View style={{ flex: 1, minWidth: 0 }}>
                    <Text style={styles.boqLineDesc} numberOfLines={1}>{it.boqDescription}</Text>
                    <Text
                      style={[
                        styles.boqLineMeta,
                        it.isMissingFromCatalog || it.matchSource === "UnmatchedReviewRequired"
                          ? { color: COLORS.orangeText }
                          : { color: COLORS.green },
                      ]}
                    >
                      Qty {it.quantity} ·{" "}
                      {it.isMissingFromCatalog || it.matchSource === "UnmatchedReviewRequired"
                        ? "Missing in Catalog (Review Rate)"
                        : it.matchSource === "ProductCatalog"
                        ? "Matched Catalog Price"
                        : "Matched Historical Quote"}
                    </Text>
                  </View>
                  <Text style={styles.boqLineAmt}>{fmtErpMoney(it.lineTotal, boqResult.currency || currency)}</Text>
                </View>
              ))}

              <TouchableOpacity
                style={[styles.greenBtn, { marginTop: 12 }]}
                onPress={() => setActiveTab("sales")}
              >
                <Text style={styles.whiteTxt}>Open in Quotations Tab {"\u2192"}</Text>
              </TouchableOpacity>
            </View>
          )}
        </ScrollView>
      )}

      {sub === "jobs" && (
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
      )}
    </View>
  );
};

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: COLORS.slate50 },
  subWrap: { paddingHorizontal: 12, paddingTop: 10 },
  subRow: { flexDirection: "row", backgroundColor: COLORS.slate100, borderRadius: 12, padding: 3, borderWidth: 1, borderColor: COLORS.border },
  subBtn: { flex: 1, height: 42, borderRadius: 9, alignItems: "center", justifyContent: "center", paddingHorizontal: 4 },
  subBtnActive: { backgroundColor: COLORS.navy },
  subTxt: { fontSize: 12.5, fontWeight: "800", color: COLORS.ink },
  scopeBar: {
    flexDirection: "row",
    alignItems: "center",
    justifyContent: "space-between",
    gap: 8,
    marginHorizontal: 12,
    marginTop: 8,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 10,
    backgroundColor: COLORS.navySoft,
    borderWidth: 1,
    borderColor: COLORS.navyBorder,
  },
  scopeTxt: { flex: 1, fontSize: 11.5, fontWeight: "800", color: COLORS.navy },
  newChatBtn: { paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.navyBorder },
  newChatTxt: { fontSize: 11.5, fontWeight: "800", color: COLORS.navy },
  card: { backgroundColor: COLORS.white, borderRadius: 16, padding: 14, borderWidth: 1.5, borderColor: COLORS.border, marginBottom: 10 },
  cardTop: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", marginBottom: 6 },
  kicker: { fontSize: 10, fontWeight: "900", color: COLORS.orangeText, letterSpacing: 0.5 },
  boqTitle: { fontSize: 18, fontWeight: "800", color: COLORS.ink, marginTop: 2 },
  woCode: { backgroundColor: COLORS.navy, color: "#FFFFFF", fontWeight: "800", fontSize: 12.5, paddingHorizontal: 10, paddingVertical: 4, borderRadius: 8, overflow: "hidden" },
  badge: { fontSize: 11.5, fontWeight: "800", color: COLORS.navy, backgroundColor: COLORS.navySoft, borderWidth: 1, borderColor: COLORS.navyBorder, paddingHorizontal: 9, paddingVertical: 3, borderRadius: 99, overflow: "hidden" },
  badgeGreen: { color: COLORS.green, backgroundColor: COLORS.greenSoft, borderColor: COLORS.greenBorder },
  custTxt: { fontSize: 17, fontWeight: "800", color: COLORS.ink },
  descTxt: { fontSize: 13.5, color: COLORS.inkSecondary, marginTop: 3, lineHeight: 19 },
  addrTxt: { fontSize: 12.5, fontWeight: "600", color: COLORS.inkMuted, marginTop: 4 },
  btnRow: { flexDirection: "row", flexWrap: "wrap", gap: 8, marginTop: 10 },
  outlineBtn: { flexGrow: 1, minHeight: 44, borderRadius: 11, borderWidth: 1.5, borderColor: COLORS.border, backgroundColor: COLORS.slate50, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  outlineTxt: { fontSize: 13.5, fontWeight: "800", color: COLORS.ink },
  navyBtn: { flexGrow: 1, minHeight: 46, borderRadius: 11, backgroundColor: COLORS.navy, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  greenBtn: { flexGrow: 1, minHeight: 44, borderRadius: 11, backgroundColor: COLORS.green, alignItems: "center", justifyContent: "center", paddingHorizontal: 10 },
  whiteTxt: { color: "#FFFFFF", fontSize: 14, fontWeight: "800" },
  chipsTitle: { fontSize: 13, fontWeight: "800", color: COLORS.navy, marginBottom: 8 },
  cmdChip: { paddingVertical: 10, paddingHorizontal: 12, borderRadius: 10, backgroundColor: COLORS.slate50, borderWidth: 1, borderColor: COLORS.border, marginBottom: 6 },
  cmdTxt: { fontSize: 13.5, fontWeight: "700", color: COLORS.ink },
  bubble: { padding: 13, borderRadius: 14, marginBottom: 10, maxWidth: "92%" },
  userBubble: { alignSelf: "flex-end", backgroundColor: COLORS.navy },
  aiBubble: { alignSelf: "flex-start", backgroundColor: COLORS.white, borderWidth: 1.5, borderColor: COLORS.border },
  bubbleTxt: { fontSize: 14.5, fontWeight: "600", color: COLORS.ink, lineHeight: 20 },
  toolsWrap: { flexDirection: "row", flexWrap: "wrap", gap: 5, marginBottom: 7 },
  toolBadge: { fontSize: 11, fontWeight: "800", color: COLORS.green, backgroundColor: COLORS.greenSoft, borderWidth: 1, borderColor: COLORS.greenBorder, paddingHorizontal: 8, paddingVertical: 3, borderRadius: 999, overflow: "hidden" },
  proposalBox: { marginTop: 10, padding: 11, borderRadius: 12, backgroundColor: COLORS.slate50, borderWidth: 1.5, borderColor: COLORS.navyBorder },
  proposalTitle: { fontSize: 11, fontWeight: "900", color: COLORS.navy },
  proposalSummary: { fontSize: 13.5, fontWeight: "700", color: COLORS.ink, lineHeight: 19 },
  lbl: { fontSize: 12, fontWeight: "800", color: COLORS.inkMuted },
  linkTxt: { fontSize: 12, fontWeight: "800", color: COLORS.navy },
  boqInput: { borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 10, fontSize: 14.5, color: COLORS.ink, backgroundColor: COLORS.slate50, marginTop: 4 },
  clientPicker: { marginTop: 6, padding: 10, borderRadius: 12, backgroundColor: COLORS.slate50, borderWidth: 1.5, borderColor: COLORS.navyBorder },
  clientOpt: { paddingVertical: 8, paddingHorizontal: 10, borderRadius: 9, backgroundColor: COLORS.white, borderWidth: 1, borderColor: COLORS.border, marginBottom: 5 },
  clientOptTxt: { fontSize: 13.5, fontWeight: "800", color: COLORS.ink },
  boqTotalTxt: { fontSize: 19, fontWeight: "900", color: COLORS.navy, marginTop: 4, marginBottom: 8 },
  unmatchedWarn: { backgroundColor: COLORS.orangeSoft, borderColor: COLORS.orangeBorder, borderWidth: 1.5, borderRadius: 12, padding: 10, marginBottom: 8 },
  unmatchedTitle: { fontSize: 12.5, fontWeight: "800", color: COLORS.orangeText, marginBottom: 4 },
  unmatchedItem: { fontSize: 12.5, fontWeight: "700", color: COLORS.ink, marginBottom: 2 },
  boqLineRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingVertical: 7, borderTopWidth: 1, borderColor: COLORS.borderSubtle },
  boqLineDesc: { fontSize: 13.5, fontWeight: "700", color: COLORS.ink },
  boqLineMeta: { fontSize: 11.5, fontWeight: "800", marginTop: 2 },
  boqLineAmt: { fontSize: 14, fontWeight: "800", color: COLORS.ink },
  inputRow: { flexDirection: "row", padding: 12, backgroundColor: COLORS.white, borderTopWidth: 1.5, borderColor: COLORS.border, gap: 8 },
  input: { flex: 1, borderWidth: 1.5, borderColor: COLORS.border, borderRadius: 12, paddingHorizontal: 13, paddingVertical: 11, fontSize: 14.5, color: COLORS.ink, backgroundColor: COLORS.slate50 },
  sendBtn: { backgroundColor: COLORS.orange, borderRadius: 12, paddingHorizontal: 18, alignItems: "center", justifyContent: "center" },
  sendTxt: { color: "#FFFFFF", fontSize: 14.5, fontWeight: "800" },
});
