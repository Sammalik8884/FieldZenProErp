import AsyncStorage from "@react-native-async-storage/async-storage";

export const ERP_API_BASE_URL = "https://mytecherp-backend-prod-900.azurewebsites.net/api";

export interface ErpQuotation {
  id: number;
  quoteNumber: string;
  customerName: string;
  headline: string;
  currency: string;
  grandTotal: number;
  status: string;
  createdAt: string;
}

export interface ErpArfRequest {
  id: number;
  arfNumber: string;
  projectSite: string;
  requestedBy: string;
  purpose: string;
  amount: number;
  currency: string;
  status: "Pending Approval" | "Approved" | "Released" | string;
  createdAt: string;
}

export interface ErpInvoice {
  id: number;
  invoiceNumber: string;
  customerName: string;
  totalAmount: number;
  amountPaid: number;
  currency: string;
  status: "Issued" | "Paid" | "Overdue";
  dueDate: string;
  paymentMethod?: string;
}

export interface ErpStockItem {
  id: number;
  itemCode: string;
  name: string;
  warehouse: string;
  quantity: number;
  unit: string;
  reorderLevel: number;
  unitPrice: number;
}

export interface ErpWorkOrder {
  id: number;
  customerName: string;
  siteAddress: string;
  customerPhone: string;
  description: string;
  status: "Created" | "Assigned" | "InProgress" | "Completed";
  assignedTo: string;
}

export const fmtErpMoney = (amount: number, currency = "USD"): string => {
  const n = Number(amount) || 0;
  if (currency === "PKR") {
    return "PKR " + Math.round(n).toLocaleString("en-US");
  }
  if (currency === "AED" || currency === "SAR") {
    return `${currency} ` + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  return "$" + n.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
};

function decodeBase64Utf8(input: string): string {
  let b64 = input.replace(/-/g, "+").replace(/_/g, "/");
  while (b64.length % 4) b64 += "=";
  const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
  let str = "";
  for (let bc = 0, bs = 0, buffer: any, i = 0; (buffer = b64.charAt(i++)); ) {
    buffer = chars.indexOf(buffer);
    if (~buffer) {
      bs = bc % 4 ? bs * 64 + buffer : buffer;
      if (bc++ % 4) str += String.fromCharCode(255 & (bs >> ((-2 * bc) & 6)));
    }
  }
  return decodeURIComponent(
    str
      .split("")
      .map((c) => "%" + ("00" + c.charCodeAt(0).toString(16)).slice(-2))
      .join("")
  );
}

export function isErpJwtExpired(token?: string | null, savedAtRaw?: string | null): boolean {
  if (!token) return true;
  try {
    const parts = token.split(".");
    if (parts.length < 2) return false;
    const payload = JSON.parse(decodeBase64Utf8(parts[1]));
    if (!payload || typeof payload.exp !== "number") return false;
    const refSec = typeof payload.iat === "number" ? payload.iat : typeof payload.nbf === "number" ? payload.nbf : null;
    const lifetimeMs = refSec !== null && payload.exp > refSec ? (payload.exp - refSec) * 1000 : 8 * 60 * 60 * 1000;
    const savedAtMs = savedAtRaw ? Number(savedAtRaw) : NaN;
    if (Number.isFinite(savedAtMs) && savedAtMs > 0) {
      const elapsedMs = Date.now() - savedAtMs;
      if (elapsedMs < 0) return false;
      return elapsedMs >= lifetimeMs - 5000;
    }
    return false;
  } catch {
    return false;
  }
}

export function buildSeedErpWorkspace() {
  const now = new Date().toISOString();
  const quotations: ErpQuotation[] = [
    {
      id: 412,
      quoteNumber: "QT-2026-0412",
      customerName: "Meridian Industrial Park",
      headline: "Addressable Fire Detection & Pump Room Controls",
      currency: "USD",
      grandTotal: 64800,
      status: "PendingApproval",
      createdAt: now,
    },
    {
      id: 415,
      quoteNumber: "QT-2026-0415",
      customerName: "Harbor Cold Chain Logistics",
      headline: "Chiller Plant VFD Panels & Preventive AMC",
      currency: "USD",
      grandTotal: 48500,
      status: "Approved",
      createdAt: now,
    },
    {
      id: 419,
      quoteNumber: "QT-2026-0419",
      customerName: "Apex Commercial Towers",
      headline: "Rooftop HVAC Package Units Supply & Commissioning",
      currency: "USD",
      grandTotal: 71200,
      status: "PendingApproval",
      createdAt: now,
    },
  ];

  const arfRequests: ErpArfRequest[] = [
    {
      id: 1084,
      arfNumber: "ARF-1084",
      projectSite: "Harbor MEP Project",
      requestedBy: "Salman Khan (Site Engineer)",
      purpose: "Crane rental & cable tray rigging advance",
      amount: 2450,
      currency: "USD",
      status: "Pending Approval",
      createdAt: now,
    },
    {
      id: 1085,
      arfNumber: "ARF-1085",
      projectSite: "Meridian Pump Room",
      requestedBy: "Usman Tariq (Supervisor)",
      purpose: "Pressure testing gauges & high-pressure fittings",
      amount: 980,
      currency: "USD",
      status: "Released",
      createdAt: now,
    },
  ];

  const invoices: ErpInvoice[] = [
    {
      id: 701,
      invoiceNumber: "INV-2026-0701",
      customerName: "Harbor Cold Chain Logistics",
      totalAmount: 48500,
      amountPaid: 48500,
      currency: "USD",
      status: "Paid",
      dueDate: now.slice(0, 10),
      paymentMethod: "ACH Bank Transfer",
    },
    {
      id: 702,
      invoiceNumber: "INV-2026-0702",
      customerName: "Meridian Industrial Park",
      totalAmount: 19400,
      amountPaid: 0,
      currency: "USD",
      status: "Issued",
      dueDate: now.slice(0, 10),
    },
  ];

  const stockItems: ErpStockItem[] = [
    {
      id: 1,
      itemCode: "SKU-FD-1052",
      name: "Optical Smoke Detector w/ Isolator Base",
      warehouse: "Central Store HQ",
      quantity: 140,
      unit: "Nos",
      reorderLevel: 30,
      unitPrice: 68,
    },
    {
      id: 2,
      itemCode: "SKU-CB-2540",
      name: "2.5mm Fire-Resistant Shielded Cable (100m Roll)",
      warehouse: "North Industrial Site",
      quantity: 14,
      unit: "Rolls",
      reorderLevel: 20,
      unitPrice: 145,
    },
    {
      id: 3,
      itemCode: "SKU-VF-0090",
      name: "15kW HVAC Variable Frequency Drive Panel",
      warehouse: "Harbor MEP Project",
      quantity: 6,
      unit: "Units",
      reorderLevel: 2,
      unitPrice: 1850,
    },
  ];

  const workOrders: ErpWorkOrder[] = [
    {
      id: 2041,
      customerName: "Meridian Industrial Park",
      siteAddress: "Block C Pump Room, Industrial Zone",
      customerPhone: "(207) 555-0148",
      description: "Loop wiring continuity test & fire alarm panel commissioning",
      status: "InProgress",
      assignedTo: "Engr. Salman",
    },
    {
      id: 2042,
      customerName: "Harbor Cold Chain Logistics",
      siteAddress: "88 Commercial Wharf, Cold Bay 2",
      customerPhone: "(207) 555-0192",
      description: "Quarterly VFD chiller control inspection & thermal scan",
      status: "Assigned",
      assignedTo: "Mike Reynolds",
    },
  ];

  return {
    companyName: "FzpERP Live Workspace",
    quotations,
    arfRequests,
    invoices,
    stockItems,
    workOrders,
  };
}

export const erpMobileApi = {
  async getToken(): Promise<string | null> {
    return AsyncStorage.getItem("fzperp_mobile_token");
  },

  async request<T>(endpoint: string, method = "GET", body?: any): Promise<T> {
    const token = await this.getToken();
    const res = await fetch(`${ERP_API_BASE_URL}${endpoint}`, {
      method,
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      throw new Error(data?.error || data?.Error || data?.message || data?.Message || `HTTP ${res.status}`);
    }
    return data as T;
  },

  async login(email: string, password: string) {
    return this.request<any>("/Auth/login", "POST", { email, password });
  },

  async loginStepTwo(tempToken: string, tenantId: number) {
    return this.request<any>("/Auth/login-step-two", "POST", { tempToken, tenantId });
  },

  async register(payload: { fullName: string; companyName: string; email: string; password: string; countryCode: string }) {
    return this.request<any>("/Auth/register", "POST", payload);
  },

  async forgotPassword(email: string) {
    return this.request<any>("/Auth/forgot-password", "POST", { email });
  },
};
