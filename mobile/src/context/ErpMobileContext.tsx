import React, { createContext, useContext, useState, useEffect } from "react";
import AsyncStorage from "@react-native-async-storage/async-storage";
import {
  erpMobileApi,
  ErpQuotation,
  ErpArfRequest,
  ErpInvoice,
  ErpStockItem,
  ErpWorkOrder,
  buildSeedErpWorkspace,
  isErpJwtExpired,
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
  quotations: ErpQuotation[];
  arfRequests: ErpArfRequest[];
  invoices: ErpInvoice[];
  stockItems: ErpStockItem[];
  workOrders: ErpWorkOrder[];
  startInstantDemo: () => void;
  signIn: (email: string, password: string) => Promise<{ requiresTenantSelection: boolean; tempToken?: string; tenants?: ErpTenantChoice[] }>;
  signInStepTwo: (tempToken: string, tenantId: number) => Promise<void>;
  signOut: () => Promise<void>;
  refreshData: () => Promise<void>;
  approveQuotation: (id: number) => Promise<void>;
  createQuickQuotation: (input: { customerName: string; headline: string; amount: number }) => Promise<void>;
  approveAndReleaseArf: (id: number) => Promise<void>;
  createArfRequest: (input: { projectSite: string; purpose: string; amount: number }) => Promise<void>;
  markInvoicePaid: (id: number, method: string) => Promise<void>;
  createPurchaseRequisition: (input: { itemName: string; warehouse: string; quantity: number }) => Promise<void>;
  updateWorkOrderStatus: (id: number, status: ErpWorkOrder["status"]) => Promise<void>;
}

const ErpMobileContext = createContext<ErpMobileContextValue | undefined>(undefined);

export const ErpMobileProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [isAuthenticated, setIsAuthenticated] = useState(false);
  const [isDemo, setIsDemo] = useState(false);
  const [isOfflineMode, setIsOfflineMode] = useState(false);
  const [offlineQueue, setOfflineQueue] = useState<ErpOfflineAction[]>([]);
  const [companyName, setCompanyName] = useState("FzpERP");
  const [userEmail, setUserEmail] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [activeTab, setActiveTab] = useState<ErpMobileTab>("overview");

  const [quotations, setQuotations] = useState<ErpQuotation[]>([]);
  const [arfRequests, setArfRequests] = useState<ErpArfRequest[]>([]);
  const [invoices, setInvoices] = useState<ErpInvoice[]>([]);
  const [stockItems, setStockItems] = useState<ErpStockItem[]>([]);
  const [workOrders, setWorkOrders] = useState<ErpWorkOrder[]>([]);

  useEffect(() => {
    (async () => {
      const simOff = await AsyncStorage.getItem("fzperp_mobile_offline");
      if (simOff === "1") setIsOfflineMode(true);
      const rawOutbox = await AsyncStorage.getItem("fzperp_mobile_outbox");
      if (rawOutbox) {
        try { setOfflineQueue(JSON.parse(rawOutbox)); } catch {}
      }
      const token = await AsyncStorage.getItem("fzperp_mobile_token");
      const savedAt = await AsyncStorage.getItem("fzperp_mobile_token_at");
      const savedUser = await AsyncStorage.getItem("fzperp_mobile_user");
      if (token && savedUser) {
        if (isErpJwtExpired(token, savedAt)) {
          await AsyncStorage.multiRemove(["fzperp_mobile_token", "fzperp_mobile_token_at", "fzperp_mobile_user"]);
          return;
        }
        const parsed = JSON.parse(savedUser);
        setCompanyName(parsed.companyName || "FzpERP");
        setUserEmail(parsed.email || "");
        setIsDemo(false);
        setIsAuthenticated(true);
        const rawCache = await AsyncStorage.getItem("fzperp_mobile_cache");
        if (rawCache) {
          try {
            const cached = JSON.parse(rawCache);
            if (cached.quotations) setQuotations(cached.quotations);
            if (cached.arfRequests) setArfRequests(cached.arfRequests);
            if (cached.invoices) setInvoices(cached.invoices);
            if (cached.stockItems) setStockItems(cached.stockItems);
            if (cached.workOrders) setWorkOrders(cached.workOrders);
          } catch {}
        }
        if (simOff !== "1") {
          await loadCloudData();
        }
      }
    })();
  }, []);

  const enqueueOfflineAction = async (endpoint: string, method: "POST" | "PUT", body?: any) => {
    const item: ErpOfflineAction = { id: `${Date.now()}-${Math.random()}`, endpoint, method, body };
    setOfflineQueue((prev) => {
      const next = [...prev, item];
      AsyncStorage.setItem("fzperp_mobile_outbox", JSON.stringify(next)).catch(() => {});
      return next;
    });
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
    const [settings, quotesRaw, arfsRaw, invsRaw, prodsRaw, wosRaw] = await Promise.all([
      erpMobileApi.request<any>("/CompanySettings").catch(() => null),
      erpMobileApi.request<any[]>("/Quotation").catch(() => []),
      erpMobileApi.request<any[]>("/AmountRequestForms").catch(() => []),
      erpMobileApi.request<any[]>("/Invoice").catch(() => []),
      erpMobileApi.request<any[]>("/Product").catch(() => []),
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

    if (Array.isArray(quotesRaw)) {
      setQuotations(
        quotesRaw.slice(0, 40).map((q: any) => ({
          id: Number(q.id),
          quoteNumber: q.quoteNumber || `QT-${q.id}`,
          customerName: q.customerName || "Commercial Client",
          headline: q.quoteHeadline || q.notes || "Commercial Quotation",
          currency: q.currency || curr,
          grandTotal: Number(q.grandTotal) || Number(q.totalAmount) || 0,
          status: String(q.statusString || q.status || "Draft"),
          createdAt: q.quotationDate || q.createdAt || new Date().toISOString(),
        }))
      );
    }

    if (Array.isArray(arfsRaw)) {
      setArfRequests(
        arfsRaw.slice(0, 40).map((a: any) => ({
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

    if (Array.isArray(invsRaw)) {
      setInvoices(
        invsRaw.slice(0, 40).map((i: any) => {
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
        prodsRaw.slice(0, 40).map((p: any) => ({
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

    if (Array.isArray(wosRaw)) {
      setWorkOrders(
        wosRaw.slice(0, 40).map((w: any) => ({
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
    setQuotations(seeded.quotations);
    setArfRequests(seeded.arfRequests);
    setInvoices(seeded.invoices);
    setStockItems(seeded.stockItems);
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

  const approveQuotation = async (id: number) => {
    setQuotations((prev) => prev.map((q) => (q.id === id ? { ...q, status: "Approved" } : q)));
    if (isOfflineMode) {
      await enqueueOfflineAction(`/Quotation/${id}/approve`, "POST");
      return;
    }
    if (!isDemo) {
      await erpMobileApi.request(`/Quotation/${id}/approve`, "POST").catch(() => enqueueOfflineAction(`/Quotation/${id}/approve`, "POST"));
      await loadCloudData();
    }
  };

  const createQuickQuotation = async (input: { customerName: string; headline: string; amount: number }) => {
    const nextId = quotations.reduce((m, q) => Math.max(m, q.id), 420) + 1;
    const item: ErpQuotation = {
      id: nextId,
      quoteNumber: `QT-2026-0${nextId}`,
      customerName: input.customerName.trim(),
      headline: input.headline.trim(),
      currency,
      grandTotal: input.amount,
      status: "PendingApproval",
      createdAt: new Date().toISOString(),
    };
    setQuotations((prev) => [item, ...prev]);
  };

  const approveAndReleaseArf = async (id: number) => {
    setArfRequests((prev) => prev.map((a) => (a.id === id ? { ...a, status: "Released" } : a)));
    if (isOfflineMode) {
      await enqueueOfflineAction(`/AmountRequestForms/${id}/approve`, "POST");
      return;
    }
    if (!isDemo) {
      await erpMobileApi.request(`/AmountRequestForms/${id}/approve`, "POST").catch(() => enqueueOfflineAction(`/AmountRequestForms/${id}/approve`, "POST"));
    }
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
    if (isOfflineMode) {
      await enqueueOfflineAction("/AmountRequestForms", "POST", { purpose: created.purpose, amount: created.amount });
      return;
    }
    if (!isDemo) {
      await erpMobileApi.request("/AmountRequestForms", "POST", {
        purpose: created.purpose,
        amount: created.amount,
      }).catch(() => enqueueOfflineAction("/AmountRequestForms", "POST", { purpose: created.purpose, amount: created.amount }));
    }
  };

  const markInvoicePaid = async (id: number, method: string) => {
    setInvoices((prev) =>
      prev.map((i) => (i.id === id ? { ...i, status: "Paid", amountPaid: i.totalAmount, paymentMethod: method } : i))
    );
    if (!isDemo) {
      await erpMobileApi.request(`/Invoice/${id}/mark-paid`, "PUT", { paymentMethod: method }).catch(() => {});
    }
  };

  const createPurchaseRequisition = async (input: { itemName: string; warehouse: string; quantity: number }) => {
    const nextId = stockItems.reduce((m, s) => Math.max(m, s.id), 100) + 1;
    setStockItems((prev) => [
      {
        id: nextId,
        itemCode: `PO-${20260 + nextId}`,
        name: `${input.itemName.trim()} (Ordered)`,
        warehouse: input.warehouse,
        quantity: input.quantity,
        unit: "Nos",
        reorderLevel: 5,
        unitPrice: 0,
      },
      ...prev,
    ]);
  };

  const updateWorkOrderStatus = async (id: number, status: ErpWorkOrder["status"]) => {
    setWorkOrders((prev) => prev.map((w) => (w.id === id ? { ...w, status } : w)));
    if (!isDemo) {
      if (status === "Completed") {
        await erpMobileApi.request(`/WorkOrders/${id}/complete`, "POST", { notes: "Completed via FzpERP Mobile", result: 1 }).catch(() => {});
      } else {
        await erpMobileApi.request(`/WorkOrders/${id}`, "PUT", { id, status }).catch(() => {});
      }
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
        quotations,
        arfRequests,
        invoices,
        stockItems,
        workOrders,
        startInstantDemo,
        signIn,
        signInStepTwo,
        signOut,
        refreshData: loadCloudData,
        approveQuotation,
        createQuickQuotation,
        approveAndReleaseArf,
        createArfRequest,
        markInvoicePaid,
        createPurchaseRequisition,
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
