import React, { createContext, useContext, useState, useEffect, useRef } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  erpMobileApi,
  ErpClient,
  ErpQuotation,
  ErpArfRequest,
  ErpCheque,
  ErpInvoice,
  ErpStockItem,
  ErpProcurementRequest,
  ErpEmployee,
  ErpAuditLogItem,
  ErpWorkOrder,
  buildSeedErpWorkspace,
  isErpJwtExpired,
  fmtErpMoney,
} from "../api/erpMobileApi";

export type ErpMobileTab = "overview" | "approvals" | "sales" | "inventory" | "copilot";

export interface ErpTenantChoice {
  tenantId: number;
  companyName: string;
  userId: string;
}

interface ErpOfflineAction {
  id: string;
  endpoint: string;
  method: "POST" | "PUT";
  body?: any;
}

interface ErpWorkspaceSnapshot {
  clients: ErpClient[];
  quotations: ErpQuotation[];
  arfRequests: ErpArfRequest[];
  cheques: ErpCheque[];
  invoices: ErpInvoice[];
  stockItems: ErpStockItem[];
  procurements: ErpProcurementRequest[];
  employees: ErpEmployee[];
  auditLogs: ErpAuditLogItem[];
  workOrders: ErpWorkOrder[];
}

interface ErpMobileContextValue {
  isAuthenticated: boolean;
  isDemo: boolean;
  isOfflineMode: boolean;
  pendingOfflineCount: number;
  toggleOfflineMode: () => Promise<void>;
  syncOfflineNow: () => Promise<void>;
  companyName: string;
  userEmail: string;
  currency: string;
  activeTab: ErpMobileTab;
  setActiveTab: (t: ErpMobileTab) => void;
  clients: ErpClient[];
  quotations: ErpQuotation[];
  arfRequests: ErpArfRequest[];
  cheques: ErpCheque[];
  invoices: ErpInvoice[];
  stockItems: ErpStockItem[];
  procurements: ErpProcurementRequest[];
  employees: ErpEmployee[];
  auditLogs: ErpAuditLogItem[];
  workOrders: ErpWorkOrder[];
  startInstantDemo: () => void;
  signIn: (email: string, password: string) => Promise<{ requiresTenantSelection: boolean; tempToken?: string; tenants?: ErpTenantChoice[] }>;
  signInStepTwo: (tempToken: string, tenantId: number) => Promise<void>;
  signOut: () => Promise<void>;
  refreshData: () => Promise<void>;
  createClientRecord: (input: { name: string; phone?: string; email?: string; city?: string }) => Promise<ErpClient>;
  approveQuotation: (id: number) => Promise<void>;
  createQuickQuotation: (input: { customerId?: number; customerName: string; headline: string; amount: number; quoteType?: "BOQ Commercial" | "Supply Quotation" }) => Promise<void>;
  approveAndReleaseArf: (id: number) => Promise<void>;
  createArfRequest: (input: { projectSite: string; purpose: string; amount: number }) => Promise<void>;
  createCheque: (input: { chequeNumber: string; bankName: string; accountName: string; initialAmount: number }) => Promise<void>;
  releaseFromCheque: (id: number, releaseAmount: number) => Promise<void>;
  markInvoicePaid: (id: number, method: string) => Promise<void>;
  createPurchaseRequisition: (input: { itemName: string; warehouse: string; quantity: number; estimatedAmount?: number; vendorName?: string }) => Promise<void>;
  approveProcurementRequest: (id: number) => Promise<void>;
  addEmployeeRecord: (input: { employeeName: string; designation: string; department: string; employmentType: ErpEmployee["employmentType"]; mobileNumber: string; emailAddress: string }) => Promise<void>;
  updateWorkOrderStatus: (id: number, status: ErpWorkOrder["status"]) => Promise<void>;
}

const ErpMobileContext = createContext<ErpMobileContextValue | undefined>(undefined);

const CACHE_KEY = "fzperp_mobile_cache";

export const ErpMobileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<ErpOfflineAction[]>([]);
  const [companyName, setCompanyName] = useState("FzpERP");
  const [userEmail, setUserEmail] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [activeTab, setActiveTab] = useState<ErpMobileTab>("overview");

  const [clients, setClients] = useState<ErpClient[]>([]);
  const [quotations, setQuotations] = useState<ErpQuotation[]>([]);
  const [arfRequests, setArfRequests] = useState<ErpArfRequest[]>([]);
  const [cheques, setCheques] = useState<ErpCheque[]>([]);
  const [invoices, setInvoices] = useState<ErpInvoice[]>([]);
  const [stockItems, setStockItems] = useState<ErpStockItem[]>([]);
  const [procurements, setProcurements] = useState<ErpProcurementRequest[]>([]);
  const [employees, setEmployees] = useState<ErpEmployee[]>([]);
  const [auditLogs, setAuditLogs] = useState<ErpAuditLogItem[]>([]);
  const [workOrders, setWorkOrders] = useState<ErpWorkOrder[]>([]);

  const hydratedRef = useRef(false);

  // Persist workspace snapshot on device for reliable 0-signal offline reload
  useEffect(() => {
    if (!hydratedRef.current || !isAuthenticated || isDemo) return;
    const snap: ErpWorkspaceSnapshot = {
      clients,
      quotations,
      arfRequests,
      cheques,
      invoices,
      stockItems,
      procurements,
      employees,
      auditLogs,
      workOrders,
    };
    AsyncStorage.setItem(CACHE_KEY, JSON.stringify(snap)).catch(() => {});
  }, [isAuthenticated, isDemo, clients, quotations, arfRequests, cheques, invoices, stockItems, procurements, employees, auditLogs, workOrders]);

  useEffect(() => {
    (async () => {
      const simOff = await AsyncStorage.getItem("fzperp_mobile_offline");
      if (simOff === "1") setIsOfflineMode(true);
      const rawOutbox = await AsyncStorage.getItem("fzperp_mobile_outbox");
      if (rawOutbox) {
        try {
          setOfflineQueue(JSON.parse(rawOutbox));
        } catch {}
      }
      const token = await AsyncStorage.getItem("fzperp_mobile_token");
      const savedAt = await AsyncStorage.getItem("fzperp_mobile_token_at");
      const savedUser = await AsyncStorage.getItem("fzperp_mobile_user");
      if (token && savedUser) {
        if (isErpJwtExpired(token, savedAt)) {
          await AsyncStorage.multiRemove(["fzperp_mobile_token", "fzperp_mobile_token_at", "fzperp_mobile_user"]);
          hydratedRef.current = true;
          return;
        }
        const parsed = JSON.parse(savedUser);
        setCompanyName(parsed.companyName || "FzpERP");
        setUserEmail(parsed.email || "");
        setIsDemo(false);
        setIsAuthenticated(true);
        const rawCache = await AsyncStorage.getItem(CACHE_KEY);
        if (rawCache) {
          try {
            const cached: Partial<ErpWorkspaceSnapshot> = JSON.parse(rawCache);
            if (cached.clients) setClients(cached.clients);
            if (cached.quotations) setQuotations(cached.quotations);
            if (cached.arfRequests) setArfRequests(cached.arfRequests);
            if (cached.cheques) setCheques(cached.cheques);
            if (cached.invoices) setInvoices(cached.invoices);
            if (cached.stockItems) setStockItems(cached.stockItems);
            if (cached.procurements) setProcurements(cached.procurements);
            if (cached.employees) setEmployees(cached.employees);
            if (cached.auditLogs) setAuditLogs(cached.auditLogs);
            if (cached.workOrders) setWorkOrders(cached.workOrders);
          } catch {}
        }
        hydratedRef.current = true;
        if (simOff !== "1") {
          await loadCloudData();
        }
      } else {
        hydratedRef.current = true;
      }
    })();
  }, []);

  const appendUserAudit = (action: ErpAuditLogItem["action"], moduleName: string, summary: string) => {
    const entry: ErpAuditLogItem = {
      id: Date.now(),
      actorName: userEmail || "Executive User",
      actorRole: isDemo ? "Live Trial" : "Operations",
      action,
      moduleName,
      summary,
      timestamp: new Date().toISOString(),
    };
    setAuditLogs((prev) => [entry, ...prev]);
  };

  const enqueueOfflineAction = async (endpoint: string, method: "POST" | "PUT", body?: any) => {
    const item: ErpOfflineAction = { id: `${Date.now()}-${Math.random()}`, endpoint, method, body };
    setOfflineQueue((prev) => {
      const next = [...prev, item];
      AsyncStorage.setItem("fzperp_mobile_outbox", JSON.stringify(next)).catch(() => {});
      return next;
    });
  };

  const runOrQueue = async (endpoint: string, method: "POST" | "PUT", body?: any) => {
    if (isOfflineMode) {
      await enqueueOfflineAction(endpoint, method, body);
      return true;
    }
    if (isDemo) return false;
    try {
      await erpMobileApi.request(endpoint, method, body);
      return false;
    } catch {
      await enqueueOfflineAction(endpoint, method, body);
      return true;
    }
  };

  const syncOfflineNow = async () => {
    const raw = await AsyncStorage.getItem("fzperp_mobile_outbox");
    const items: ErpOfflineAction[] = raw ? JSON.parse(raw) : offlineQueue;
    if (!items.length) return;
    const remaining: ErpOfflineAction[] = [];
    for (const act of items) {
      if (!isDemo) {
        try {
          await erpMobileApi.request(act.endpoint, act.method, act.body);
        } catch {
          remaining.push(act);
        }
      }
    }
    setOfflineQueue(remaining);
    await AsyncStorage.setItem("fzperp_mobile_outbox", JSON.stringify(remaining));
    if (!isDemo && remaining.length === 0) {
      await loadCloudData();
    }
  };

  const toggleOfflineMode = async () => {
    const next = !isOfflineMode;
    setIsOfflineMode(next);
    await AsyncStorage.setItem("fzperp_mobile_offline", next ? "1" : "0");
    if (!next) {
      await syncOfflineNow();
    }
  };

  const loadCloudData = async () => {
    const [settings, custsRaw, quotesRaw, arfsRaw, chequesRaw, invsRaw, prodsRaw, procRaw, empRaw, auditRes, wosRaw] = await Promise.all([
      erpMobileApi.request<any>("/CompanySettings").catch(() => null),
      erpMobileApi.request<any[]>("/Customers").catch(() => []),
      erpMobileApi.request<any[]>("/Quotation").catch(() => []),
      erpMobileApi.request<any[]>("/AmountRequestForms").catch(() => []),
      erpMobileApi.request<any[]>("/cheques").catch(() => []),
      erpMobileApi.request<any[]>("/Invoice").catch(() => []),
      erpMobileApi.request<any[]>("/Product").catch(() => []),
      erpMobileApi.request<any[]>("/Procurement").catch(() => []),
      erpMobileApi.request<any[]>("/EmployeeInfo").catch(() => []),
      erpMobileApi.request<any>("/Audit/logs?page=1&pageSize=40&onlyUserActions=true").catch(() => null),
      erpMobileApi.request<any[]>("/WorkOrders?pageNumber=1&pageSize=100").catch(() => []),
    ]);

    let curr = "USD";
    if (settings) {
      if (settings.companyName) setCompanyName(settings.companyName);
      if (settings.currency) {
        curr = settings.currency;
        setCurrency(curr);
      }
    }

    if (Array.isArray(custsRaw)) {
      setClients(
        custsRaw.slice(0, 150).map((c: any) => ({
          id: Number(c.id),
          name: c.companyName || c.name || "Commercial Client",
          phone: c.phone || c.mobile || "",
          email: c.email || "",
          city: c.city || c.address || "",
        }))
      );
    }

    if (Array.isArray(quotesRaw)) {
      setQuotations(
        quotesRaw.slice(0, 50).map((q: any) => ({
          id: Number(q.id),
          quoteNumber: q.quoteNumber || `QT-${q.id}`,
          customerName: q.customerName || "Commercial Client",
          headline: q.quoteHeadline || q.notes || "Commercial Quotation",
          quoteType: String(q.quoteNumber || "").startsWith("SQ") ? "Supply Quotation" : "BOQ Commercial",
          currency: q.currency || curr,
          grandTotal: Number(q.grandTotal) || Number(q.totalAmount) || 0,
          status: String(q.statusString || q.status || "Draft"),
          createdAt: q.quotationDate || q.createdAt || new Date().toISOString(),
        }))
      );
    }

    if (Array.isArray(arfsRaw)) {
      setArfRequests(
        arfsRaw.slice(0, 50).map((a: any) => ({
          id: Number(a.id),
          arfNumber: a.arfNumber || `ARF-${a.id}`,
          projectSite: a.siteName || a.officeName || a.projectName || "Head Office",
          requestedBy: a.requestedByName || a.applicantName || "Project Team",
          purpose: a.purpose || a.description || "Operational Fund Request",
          amount: Number(a.amount) || Number(a.requestedAmount) || 0,
          currency: curr,
          status: String(a.statusString || a.status || "Pending Approval"),
          createdAt: a.createdAt || new Date().toISOString(),
        }))
      );
    }

    if (Array.isArray(chequesRaw)) {
      setCheques(
        chequesRaw.slice(0, 40).map((c: any) => {
          const initial = Number(c.initialAmount) || 0;
          const released = Number(c.releasedAmount) || 0;
          return {
            id: Number(c.id),
            chequeNumber: c.chequeNumber || `CHQ-${c.id}`,
            bankName: c.bankName || "Corporate Bank",
            accountName: c.accountName || "Operations Treasury",
            initialAmount: initial,
            releasedAmount: released,
            remainingBalance: Number(c.remainingBalance ?? Math.max(0, initial - released)),
            isActive: c.isActive !== false,
            createdAt: c.createdAt || new Date().toISOString(),
          };
        })
      );
    }

    if (Array.isArray(invsRaw)) {
      setInvoices(
        invsRaw.slice(0, 50).map((i: any) => {
          const st = Number(i.status);
          const statusLabel: ErpInvoice["status"] = st === 2 || i.status === "Paid" ? "Paid" : st === 3 ? "Overdue" : "Issued";
          return {
            id: Number(i.id),
            invoiceNumber: i.invoiceNumber || `INV-${i.id}`,
            customerName: i.customerName || "Commercial Client",
            totalAmount: Number(i.totalAmount) || 0,
            amountPaid: Number(i.amountPaid) || 0,
            currency: curr,
            status: statusLabel,
            dueDate: String(i.dueDate || new Date().toISOString()).slice(0, 10),
            paymentMethod: i.paymentMethod || undefined,
          };
        })
      );
    }

    if (Array.isArray(prodsRaw)) {
      setStockItems(
        prodsRaw.slice(0, 50).map((p: any) => ({
          id: Number(p.id),
          itemCode: p.itemCode || p.sku || `ITEM-${p.id}`,
          name: p.name || "Catalog Item",
          warehouse: p.categoryName || "Central Store",
          quantity: Number(p.stockQuantity ?? p.quantity ?? 25),
          unit: p.unit || "Nos",
          reorderLevel: Number(p.reorderLevel ?? 10),
          unitPrice: Number(p.price) || 0,
        }))
      );
    }

    if (Array.isArray(procRaw)) {
      setProcurements(
        procRaw.slice(0, 40).map((pr: any) => {
          const rawSt = String(pr.statusString || pr.status || "Pending Approval");
          const status: ErpProcurementRequest["status"] = /complete|procure|order/i.test(rawSt)
            ? "Ordered"
            : /approv/i.test(rawSt)
            ? "Approved"
            : "Pending Approval";
          return {
            id: Number(pr.id),
            requestNumber: pr.requestNumber || pr.prNumber || `PR-${pr.id}`,
            title: pr.title || pr.itemDescription || pr.remarks || "Material Procurement Request",
            projectSite: pr.projectName || pr.siteName || "Central Operations",
            requestedBy: pr.requestedByName || pr.createdByName || "Project Engineer",
            vendorName: pr.vendorName || pr.selectedVendorName || "Approved Vendor",
            estimatedAmount: Number(pr.estimatedAmount ?? pr.totalAmount ?? 0),
            status,
            createdAt: pr.createdAt || new Date().toISOString(),
          };
        })
      );
    }

    if (Array.isArray(empRaw)) {
      setEmployees(
        empRaw.slice(0, 60).map((e: any) => ({
          id: Number(e.id),
          employeeNumber: e.employeeNumber || `EMP-${String(e.id).padStart(4, "0")}`,
          employeeName: e.employeeName || e.fullName || "Team Member",
          designation: e.designation || e.jobTitle || "Operations Staff",
          department: e.department || "Field & Operations",
          employmentType: e.employmentType === "Temporary Employee" ? "Temporary Employee" : "Permanent Employee",
          mobileNumber: e.mobileNumber || e.phone || "",
          emailAddress: e.emailAddress || e.email || "",
          isActive: e.isActive !== false,
        }))
      );
    }

    const auditItems = Array.isArray(auditRes?.items) ? auditRes.items : Array.isArray(auditRes) ? auditRes : [];
    if (auditItems.length > 0) {
      setAuditLogs(
        auditItems.map((a: any, idx: number) => {
          const rawAct = String(a.action || "Updated");
          const action: ErpAuditLogItem["action"] = /create|add/i.test(rawAct)
            ? "Created"
            : /approv|release/i.test(rawAct)
            ? "Approved"
            : "Updated";
          return {
            id: Number(a.id) || idx + 1,
            actorName: a.changedByName || a.userName || a.changedByEmail || "Team Member",
            actorRole: a.changedByDesignation || "Authorized User",
            action,
            moduleName: a.friendlyEntityName || a.entityName || "Workspace Record",
            summary: a.summary || `${rawAct} ${a.friendlyEntityName || a.entityName || "record"} #${a.entityId || ""}`.trim(),
            timestamp: a.timestamp || a.createdAt || new Date().toISOString(),
          };
        })
      );
    }

    if (Array.isArray(wosRaw)) {
      setWorkOrders(
        wosRaw.slice(0, 50).map((w: any) => ({
          id: Number(w.id),
          customerName: w.customerName || w.customer?.name || "Client Site",
          siteAddress: w.customerAddress || w.siteName || "Assigned Project Site",
          customerPhone: w.customerPhone || "",
          description: w.description || "Field Engineering Work Order",
          status: (["Created", "Assigned", "InProgress", "Completed"].includes(w.status) ? w.status : "Assigned") as ErpWorkOrder["status"],
          assignedTo: w.technicianName || "Field Engineer",
        }))
      );
    }
  };

  const startInstantDemo = () => {
    const seeded = buildSeedErpWorkspace();
    setCompanyName(seeded.companyName);
    setCurrency("USD");
    setClients(seeded.clients);
    setQuotations(seeded.quotations);
    setArfRequests(seeded.arfRequests);
    setCheques(seeded.cheques);
    setInvoices(seeded.invoices);
    setStockItems(seeded.stockItems);
    setProcurements(seeded.procurements);
    setEmployees(seeded.employees);
    setAuditLogs(seeded.auditLogs);
    setWorkOrders(seeded.workOrders);
    setActiveTab("overview");
    setIsDemo(true);
    setIsAuthenticated(true);
  };

  const persistSession = async (data: any) => {
    const comp = data.companyName || data.fullName || "FzpERP Workspace";
    await AsyncStorage.setItem("fzperp_mobile_token", data.token);
    await AsyncStorage.setItem("fzperp_mobile_token_at", String(Date.now()));
    await AsyncStorage.setItem("fzperp_mobile_user", JSON.stringify({ email: data.email || "", companyName: comp }));
    setCompanyName(comp);
    setUserEmail(data.email || "");
    setIsDemo(false);
    setIsAuthenticated(true);
    setActiveTab("overview");
    await loadCloudData();
  };

  const signIn = async (email: string, password: string) => {
    const data = await erpMobileApi.login(email, password);
    if (data?.requiresTenantSelection) {
      return { requiresTenantSelection: true, tempToken: data.tempToken, tenants: data.tenants || [] };
    }
    if (!data?.token) throw new Error("Invalid email or password.");
    await persistSession(data);
    return { requiresTenantSelection: false };
  };

  const signInStepTwo = async (tempToken: string, tenantId: number) => {
    const data = await erpMobileApi.loginStepTwo(tempToken, tenantId);
    if (!data?.token) throw new Error("Could not enter workspace.");
    await persistSession(data);
  };

  const signOut = async () => {
    await AsyncStorage.multiRemove(["fzperp_mobile_token", "fzperp_mobile_token_at", "fzperp_mobile_user"]);
    setIsDemo(false);
    setIsAuthenticated(false);
  };

  const createClientRecord = async (input: { name: string; phone?: string; email?: string; city?: string }): Promise<ErpClient> => {
    const cleanName = input.name.trim();
    const existing = clients.find((c) => c.name.toLowerCase() === cleanName.toLowerCase());
    if (existing) return existing;

    const localId = clients.reduce((m, c) => Math.max(m, c.id), 20) + 1;
    const created: ErpClient = {
      id: localId,
      name: cleanName,
      phone: (input.phone || "").trim(),
      email: (input.email || "").trim(),
      city: (input.city || "").trim(),
    };

    if (!isDemo && !isOfflineMode) {
      try {
        const res = await erpMobileApi.request<{ id?: number }>("/Customers", "POST", {
          name: created.name,
          companyName: created.name,
          phone: created.phone,
          email: created.email,
          address: created.city,
          city: created.city,
        });
        if (res?.id) created.id = Number(res.id);
      } catch {
        await enqueueOfflineAction("/Customers", "POST", {
          name: created.name,
          companyName: created.name,
          phone: created.phone,
          email: created.email,
          address: created.city,
        });
      }
    } else if (isOfflineMode) {
      await enqueueOfflineAction("/Customers", "POST", {
        name: created.name,
        companyName: created.name,
        phone: created.phone,
        email: created.email,
        address: created.city,
      });
    }

    setClients((prev) => [created, ...prev]);
    appendUserAudit("Created", "Clients", `Added client company ${created.name}`);
    return created;
  };

  const approveQuotation = async (id: number) => {
    const target = quotations.find((q) => q.id === id);
    setQuotations((prev) => prev.map((q) => (q.id === id ? { ...q, status: "Approved" } : q)));
    appendUserAudit("Approved", target?.quoteType || "Quotation", `Approved ${target?.quoteNumber || `QT-${id}`} (${fmtErpMoney(target?.grandTotal || 0, currency)})`);
    const queued = await runOrQueue(`/Quotation/${id}/approve`, "POST");
    if (!queued && !isDemo) await loadCloudData();
  };

  const createQuickQuotation = async (input: {
    customerId?: number;
    customerName: string;
    headline: string;
    amount: number;
    quoteType?: "BOQ Commercial" | "Supply Quotation";
  }) => {
    const nextId = quotations.reduce((m, q) => Math.max(m, q.id), 420) + 1;
    const prefix = input.quoteType === "Supply Quotation" ? "SQ" : "QT";
    const item: ErpQuotation = {
      id: nextId,
      quoteNumber: `${prefix}-2026-0${nextId}`,
      customerName: input.customerName.trim(),
      headline: input.headline.trim(),
      quoteType: input.quoteType || "BOQ Commercial",
      currency,
      grandTotal: input.amount,
      status: "PendingApproval",
      createdAt: new Date().toISOString(),
    };
    setQuotations((prev) => [item, ...prev]);
    appendUserAudit("Created", item.quoteType || "Quotation", `Created ${item.quoteNumber} for ${item.customerName} (${fmtErpMoney(item.grandTotal, currency)})`);
    await runOrQueue("/Quotation", "POST", {
      ...(input.customerId ? { customerId: input.customerId } : {}),
      customerName: item.customerName,
      quoteHeadline: item.headline,
      notes: item.headline,
      currency,
      grandTotal: item.grandTotal,
      items: [{ description: item.headline, quantity: 1, unitPrice: item.grandTotal }],
    });
  };

  const approveAndReleaseArf = async (id: number) => {
    const target = arfRequests.find((a) => a.id === id);
    setArfRequests((prev) => prev.map((a) => (a.id === id ? { ...a, status: "Released" } : a)));
    appendUserAudit("Approved", "ARF Treasury", `Approved & released ${target?.arfNumber || `ARF-${id}`} (${fmtErpMoney(target?.amount || 0, currency)})`);
    await runOrQueue(`/AmountRequestForms/${id}/approve`, "POST");
  };

  const createArfRequest = async (input: { projectSite: string; purpose: string; amount: number }) => {
    const nextId = arfRequests.reduce((m, a) => Math.max(m, a.id), 1086) + 1;
    const created: ErpArfRequest = {
      id: nextId,
      arfNumber: `ARF-${nextId}`,
      projectSite: input.projectSite.trim(),
      requestedBy: userEmail || "Mobile Executive",
      purpose: input.purpose.trim(),
      amount: input.amount,
      currency,
      status: "Pending Approval",
      createdAt: new Date().toISOString(),
    };
    setArfRequests((prev) => [created, ...prev]);
    appendUserAudit("Created", "ARF Treasury", `Submitted ${created.arfNumber} for ${created.projectSite} (${fmtErpMoney(created.amount, currency)})`);
    await runOrQueue("/AmountRequestForms", "POST", {
      siteName: created.projectSite,
      purpose: created.purpose,
      amount: created.amount,
    });
  };

  const createCheque = async (input: { chequeNumber: string; bankName: string; accountName: string; initialAmount: number }) => {
    const nextId = cheques.reduce((m, c) => Math.max(m, c.id), 310) + 1;
    const created: ErpCheque = {
      id: nextId,
      chequeNumber: input.chequeNumber.trim(),
      bankName: input.bankName.trim(),
      accountName: input.accountName.trim(),
      initialAmount: input.initialAmount,
      releasedAmount: 0,
      remainingBalance: input.initialAmount,
      isActive: true,
      createdAt: new Date().toISOString(),
    };
    setCheques((prev) => [created, ...prev]);
    appendUserAudit("Created", "Cheque Ledger", `Registered cheque ${created.chequeNumber} (${created.bankName} · ${fmtErpMoney(created.initialAmount, currency)})`);
    await runOrQueue("/cheques", "POST", {
      chequeNumber: created.chequeNumber,
      bankName: created.bankName,
      accountName: created.accountName,
      accountNumber: "",
      initialAmount: created.initialAmount,
      isActive: true,
    });
  };

  const releaseFromCheque = async (id: number, releaseAmount: number) => {
    const target = cheques.find((c) => c.id === id);
    if (!target) return;
    const delta = Math.min(releaseAmount, target.remainingBalance);
    if (delta <= 0) return;
    const updatedReleased = target.releasedAmount + delta;
    const updatedRemaining = Math.max(0, target.initialAmount - updatedReleased);
    setCheques((prev) =>
      prev.map((c) =>
        c.id === id ? { ...c, releasedAmount: updatedReleased, remainingBalance: updatedRemaining } : c
      )
    );
    appendUserAudit("Updated", "Cheque Ledger", `Disbursed ${fmtErpMoney(delta, currency)} from ${target.chequeNumber} (Remaining: ${fmtErpMoney(updatedRemaining, currency)})`);
    await runOrQueue(`/cheques/${id}`, "PUT", {
      ...target,
      releasedAmount: updatedReleased,
      remainingBalance: updatedRemaining,
    });
  };

  const markInvoicePaid = async (id: number, method: string) => {
    const target = invoices.find((i) => i.id === id);
    setInvoices((prev) =>
      prev.map((i) => (i.id === id ? { ...i, status: "Paid", amountPaid: i.totalAmount, paymentMethod: method } : i))
    );
    appendUserAudit("Approved", "Sales Invoice", `Recorded ${method} payment on ${target?.invoiceNumber || `INV-${id}`}`);
    await runOrQueue(`/Invoice/${id}/mark-paid`, "PUT", { paymentMethod: method });
  };

  const createPurchaseRequisition = async (input: {
    itemName: string;
    warehouse: string;
    quantity: number;
    estimatedAmount?: number;
    vendorName?: string;
  }) => {
    const nextStockId = stockItems.reduce((m, s) => Math.max(m, s.id), 100) + 1;
    const nextPrId = procurements.reduce((m, p) => Math.max(m, p.id), 610) + 1;
    const est = input.estimatedAmount && input.estimatedAmount > 0 ? input.estimatedAmount : input.quantity * 85;
    const pr: ErpProcurementRequest = {
      id: nextPrId,
      requestNumber: `PR-2026-0${nextPrId}`,
      title: `${input.quantity} Nos · ${input.itemName.trim()}`,
      projectSite: input.warehouse,
      requestedBy: userEmail || "Mobile Executive",
      vendorName: input.vendorName?.trim() || "Approved Supply Partner",
      estimatedAmount: est,
      status: "Pending Approval",
      createdAt: new Date().toISOString(),
    };
    setProcurements((prev) => [pr, ...prev]);
    setStockItems((prev) => [
      {
        id: nextStockId,
        itemCode: `PO-${20260 + nextStockId}`,
        name: `${input.itemName.trim()} (On Order)`,
        warehouse: input.warehouse,
        quantity: input.quantity,
        unit: "Nos",
        reorderLevel: 5,
        unitPrice: Math.round(est / Math.max(1, input.quantity)),
      },
      ...prev,
    ]);
    appendUserAudit("Created", "Procurement", `Raised ${pr.requestNumber} for ${input.warehouse} (${fmtErpMoney(est, currency)})`);
    await runOrQueue("/Procurement", "POST", {
      title: pr.title,
      siteName: pr.projectSite,
      estimatedAmount: pr.estimatedAmount,
      vendorName: pr.vendorName,
    });
  };

  const approveProcurementRequest = async (id: number) => {
    const target = procurements.find((p) => p.id === id);
    setProcurements((prev) => prev.map((p) => (p.id === id ? { ...p, status: "Approved" } : p)));
    appendUserAudit("Approved", "Procurement", `Approved ${target?.requestNumber || `PR-${id}`} (${fmtErpMoney(target?.estimatedAmount || 0, currency)})`);
    await runOrQueue(`/Procurement/${id}/pd-review`, "POST", { isApproved: true, remarks: "Approved on FzpERP Mobile" });
  };

  const addEmployeeRecord = async (input: {
    employeeName: string;
    designation: string;
    department: string;
    employmentType: ErpEmployee["employmentType"];
    mobileNumber: string;
    emailAddress: string;
  }) => {
    const nextId = employees.reduce((m, e) => Math.max(m, e.id), 110) + 1;
    const emp: ErpEmployee = {
      id: nextId,
      employeeNumber: `EMP-${String(nextId).padStart(4, "0")}`,
      employeeName: input.employeeName.trim(),
      designation: input.designation.trim() || "Field Operations Specialist",
      department: input.department.trim() || "Operations",
      employmentType: input.employmentType,
      mobileNumber: input.mobileNumber.trim(),
      emailAddress: input.emailAddress.trim(),
      isActive: true,
    };
    setEmployees((prev) => [emp, ...prev]);
    appendUserAudit("Created", "Employee Directory", `Added ${emp.employeeName} (${emp.employeeNumber} · ${emp.designation})`);
    await runOrQueue("/EmployeeInfo", "POST", emp);
  };

  const updateWorkOrderStatus = async (id: number, status: ErpWorkOrder["status"]) => {
    setWorkOrders((prev) => prev.map((w) => (w.id === id ? { ...w, status } : w)));
    appendUserAudit("Updated", "Work Order", `Updated WO-${id} status to ${status}`);
    if (status === "Completed") {
      await runOrQueue(`/WorkOrders/${id}/complete`, "POST", { notes: "Completed via FzpERP Mobile", result: 1 });
    } else {
      await runOrQueue(`/WorkOrders/${id}`, "PUT", { id, status });
    }
  };

  return (
    <ErpMobileContext.Provider
      value={{
        isAuthenticated,
        isDemo,
        isOfflineMode,
        pendingOfflineCount: offlineQueue.length,
        toggleOfflineMode,
        syncOfflineNow,
        companyName,
        userEmail,
        currency,
        activeTab,
        setActiveTab,
        clients,
        quotations,
        arfRequests,
        cheques,
        invoices,
        stockItems,
        procurements,
        employees,
        auditLogs,
        workOrders,
        startInstantDemo,
        signIn,
        signInStepTwo,
        signOut,
        refreshData: loadCloudData,
        createClientRecord,
        approveQuotation,
        createQuickQuotation,
        approveAndReleaseArf,
        createArfRequest,
        createCheque,
        releaseFromCheque,
        markInvoicePaid,
        createPurchaseRequisition,
        approveProcurementRequest,
        addEmployeeRecord,
        updateWorkOrderStatus,
      }}
    >
      {children}
    </ErpMobileContext.Provider>
  );
};

export const useErpMobile = () => {
  const ctx = useContext(ErpMobileContext);
  if (!ctx) throw new Error("useErpMobile must be used within ErpMobileProvider");
  return ctx;
};
