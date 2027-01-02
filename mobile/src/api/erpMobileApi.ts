import AsyncStorage from "@react-native-async-storage/async-storage";

export const ERP_API_BASE_URL = "https://mytecherp-backend-prod-900.azurewebsites.net/api";
export const ERP_WEB_PORTAL_URL = "https://erp.fieldzenpro.com";
export const ERP_HRM_PORTAL_URL = "https://hrm.fieldzenpro.com";

export interface ErpClient {
  id: number;
  name: string;
  phone: string;
  email: string;
  city: string;
}

export interface ErpZenToolTrace {
  name: string;
  summary: string;
}

export interface ErpZenProposal {
  id: number;
  actionType: string;
  summary: string;
  status: "Pending" | "Confirmed" | "Cancelled" | "Failed";
  result?: {
    id?: number | string;
    number?: string;
    title?: string;
    unmatchedCount?: number;
    unmatchedItems?: string[];
  } | null;
}

export interface ErpBoqQuoteLine {
  lineNumber: number;
  boqDescription: string;
  matchedDescription?: string | null;
  unit?: string | null;
  quantity: number;
  unitPrice: number;
  lineTotal: number;
  matchSource: string;
  isMissingFromCatalog?: boolean;
}

export interface ErpBoqQuoteResult {
  quotationId: number;
  quoteNumber: string;
  customerName: string;
  totalLines: number;
  historicalMatchedCount: number;
  catalogMatchedCount: number;
  unmatchedCount: number;
  unmatchedItems?: string[];
  subTotal: number;
  gstAmount: number;
  grandTotal: number;
  currency: string;
  items: ErpBoqQuoteLine[];
}

export interface ErpQuotation {
  id: number;
  quoteNumber: string;
  customerName: string;
  headline: string;
  quoteType?: "BOQ Commercial" | "Supply Quotation";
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

export interface ErpCheque {
  id: number;
  chequeNumber: string;
  bankName: string;
  accountName: string;
  initialAmount: number;
  releasedAmount: number;
  remainingBalance: number;
  isActive: boolean;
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

export interface ErpProcurementRequest {
  id: number;
  requestNumber: string;
  title: string;
  projectSite: string;
  requestedBy: string;
  vendorName: string;
  estimatedAmount: number;
  status: "Pending Approval" | "Approved" | "Ordered";
  createdAt: string;
}

export interface ErpEmployee {
  id: number;
  employeeNumber: string;
  employeeName: string;
  designation: string;
  department: string;
  employmentType: "Permanent Employee" | "Temporary Employee";
  mobileNumber: string;
  emailAddress: string;
  isActive: boolean;
}

export interface ErpAuditLogItem {
  id: number;
  actorName: string;
  actorRole: string;
  action: "Created" | "Updated" | "Approved";
  moduleName: string;
  summary: string;
  timestamp: string;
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

export interface ErpPlanTier {
  key: "starter" | "growth" | "enterprise";
  name: string;
  monthlyUsd: number;
  annualMonthlyUsd: number;
  usersLabel: string;
  popular?: boolean;
  highlights: string[];
}

export const ERP_INTERNATIONAL_PLANS: ErpPlanTier[] = [
  {
    key: "starter",
    name: "Commercial Core",
    monthlyUsd: 299,
    annualMonthlyUsd: 249,
    usersLabel: "Up to 10 active users · 1 company / 2 warehouses",
    highlights: [
      "Clients, multi-site hierarchy & product catalog",
      "BOQ & supply quotations, work orders & sales invoicing",
      "Branded PDF & spreadsheet exports with letterhead",
      "Offline working mode + web & mobile app access",
    ],
  },
  {
    key: "growth",
    name: "Operations & Treasury Pro",
    monthlyUsd: 599,
    annualMonthlyUsd: 499,
    usersLabel: "Up to 30 active users · Unlimited warehouses",
    popular: true,
    highlights: [
      "Everything in Commercial Core",
      "Multi-stage procurement approvals & vendor POs",
      "Amount Request Forms (ARF) & cheque treasury ledger",
      "Multi-warehouse stock ledger, GRNs & Zen AI Copilot",
    ],
  },
  {
    key: "enterprise",
    name: "Enterprise Multi-Branch",
    monthlyUsd: 1199,
    annualMonthlyUsd: 999,
    usersLabel: "Unlimited active users · Multi-branch workflows",
    highlights: [
      "Everything in Operations & Treasury Pro",
      "Custom department approval matrix & module controls",
      "1-click Enterprise HRM double-entry payroll finance sync",
      "Paginated user activity audit trails & white-glove onboarding",
    ],
  },
];

export const fmtErpMoney = (amount: number, currency = "USD"): string => {
  const n = Number(amount) || 0;
  if (currency === "PKR") {
    return "PKR " + Math.round(n).toLocaleString("en-US");
  }
  if (currency === "AED" || currency === "SAR" || currency === "GBP") {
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
  const now = new Date();
  const nowIso = now.toISOString();
  const minsAgo = (m: number) => new Date(now.getTime() - m * 60000).toISOString();

  const clients: ErpClient[] = [
    {
      id: 1,
      name: "Meridian Industrial Park",
      phone: "+1 (214) 555-0148",
      email: "procurement@meridianpark.example.com",
      city: "Dallas",
    },
    {
      id: 2,
      name: "Harbor Cold Chain Logistics",
      phone: "+1 (214) 555-0192",
      email: "ops@harborcoldchain.example.com",
      city: "Houston",
    },
    {
      id: 3,
      name: "Apex Commercial Towers",
      phone: "+1 (214) 555-0115",
      email: "tenders@apextowers.example.com",
      city: "Austin",
    },
  ];

  const quotations: ErpQuotation[] = [
    {
      id: 412,
      quoteNumber: "QT-2026-0412",
      customerName: "Meridian Industrial Park",
      headline: "Addressable Fire Detection & Pump Room Controls",
      quoteType: "BOQ Commercial",
      currency: "USD",
      grandTotal: 64800,
      status: "PendingApproval",
      createdAt: minsAgo(180),
    },
    {
      id: 415,
      quoteNumber: "SQ-2026-0415",
      customerName: "Harbor Cold Chain Logistics",
      headline: "Chiller Plant VFD Panels & Preventive AMC Supply",
      quoteType: "Supply Quotation",
      currency: "USD",
      grandTotal: 48500,
      status: "Approved",
      createdAt: minsAgo(360),
    },
    {
      id: 419,
      quoteNumber: "QT-2026-0419",
      customerName: "Apex Commercial Towers",
      headline: "Rooftop HVAC Package Units Supply & Commissioning",
      quoteType: "BOQ Commercial",
      currency: "USD",
      grandTotal: 71200,
      status: "PendingApproval",
      createdAt: minsAgo(90),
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
      createdAt: minsAgo(75),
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
      createdAt: minsAgo(240),
    },
  ];

  const cheques: ErpCheque[] = [
    {
      id: 301,
      chequeNumber: "CHQ-884120",
      bankName: "First Commercial Bank",
      accountName: "FzpERP Operations Treasury",
      initialAmount: 25000,
      releasedAmount: 9430,
      remainingBalance: 15570,
      isActive: true,
      createdAt: minsAgo(420),
    },
    {
      id: 302,
      chequeNumber: "CHQ-884121",
      bankName: "First Commercial Bank",
      accountName: "Site Disbursement Imprest",
      initialAmount: 15000,
      releasedAmount: 4200,
      remainingBalance: 10800,
      isActive: true,
      createdAt: minsAgo(150),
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
      dueDate: nowIso.slice(0, 10),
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
      dueDate: nowIso.slice(0, 10),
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

  const procurements: ErpProcurementRequest[] = [
    {
      id: 601,
      requestNumber: "PR-2026-0601",
      title: "25 Rolls Fire-Resistant Shielded Cable (Replenishment)",
      projectSite: "North Industrial Site",
      requestedBy: "Store Manager — Bilal Ahmed",
      vendorName: "Fire Parts Direct Supply",
      estimatedAmount: 3625,
      status: "Pending Approval",
      createdAt: minsAgo(48),
    },
    {
      id: 602,
      requestNumber: "PR-2026-0602",
      title: "UL-Listed Jockey Pump Controller & Pressure Switches",
      projectSite: "Meridian Industrial Park",
      requestedBy: "Lead Estimator — Nadia Malik",
      vendorName: "Global MEP Supply Co.",
      estimatedAmount: 5480,
      status: "Pending Approval",
      createdAt: minsAgo(110),
    },
    {
      id: 603,
      requestNumber: "PR-2026-0603",
      title: "Chiller VFD Contactors & Copper Busbars",
      projectSite: "Harbor MEP Project",
      requestedBy: "Project Engineer — Salman Khan",
      vendorName: "Industrial Controls Supply",
      estimatedAmount: 2890,
      status: "Approved",
      createdAt: minsAgo(310),
    },
  ];

  const employees: ErpEmployee[] = [
    {
      id: 101,
      employeeNumber: "EMP-0101",
      employeeName: "Salman Khan",
      designation: "Senior Site MEP Engineer",
      department: "Project Execution",
      employmentType: "Permanent Employee",
      mobileNumber: "+1 (214) 555-0142",
      emailAddress: "salman.khan@fzperp.example.com",
      isActive: true,
    },
    {
      id: 102,
      employeeNumber: "EMP-0102",
      employeeName: "Nadia Malik",
      designation: "Lead BOQ Estimator",
      department: "Commercial Estimation",
      employmentType: "Permanent Employee",
      mobileNumber: "+1 (214) 555-0168",
      emailAddress: "nadia.malik@fzperp.example.com",
      isActive: true,
    },
    {
      id: 103,
      employeeNumber: "EMP-0103",
      employeeName: "Bilal Ahmed",
      designation: "Multi-Warehouse Store Lead",
      department: "Stores & Procurement",
      employmentType: "Permanent Employee",
      mobileNumber: "+1 (214) 555-0174",
      emailAddress: "bilal.ahmed@fzperp.example.com",
      isActive: true,
    },
    {
      id: 104,
      employeeNumber: "EMP-0104",
      employeeName: "Mike Reynolds",
      designation: "Commissioning Technician",
      department: "Field Commissioning",
      employmentType: "Temporary Employee",
      mobileNumber: "+1 (207) 555-0188",
      emailAddress: "mike.reynolds@fzperp.example.com",
      isActive: true,
    },
  ];

  const auditLogs: ErpAuditLogItem[] = [
    { id: 901, actorName: "Nadia Malik", actorRole: "Lead Estimator", action: "Created", moduleName: "BOQ Quotation", summary: "Created QT-2026-0419 for Apex Commercial Towers ($71,200)", timestamp: minsAgo(25) },
    { id: 902, actorName: "Bilal Ahmed", actorRole: "Store Lead", action: "Created", moduleName: "Procurement", summary: "Submitted PR-2026-0601 for 25 cable rolls ($3,625)", timestamp: minsAgo(48) },
    { id: 903, actorName: "Salman Khan", actorRole: "Site Engineer", action: "Created", moduleName: "ARF Treasury", summary: "Requested ARF-1084 crane & rigging funds ($2,450)", timestamp: minsAgo(75) },
    { id: 904, actorName: "Finance Controller", actorRole: "Treasury", action: "Approved", moduleName: "Sales Invoice", summary: "Recorded ACH Bank payment on INV-2026-0701 ($48,500)", timestamp: minsAgo(120) },
    { id: 905, actorName: "Project Director", actorRole: "Director", action: "Approved", moduleName: "Supply Quotation", summary: "Approved SQ-2026-0415 for Harbor Cold Chain ($48,500)", timestamp: minsAgo(185) },
    { id: 906, actorName: "Finance Controller", actorRole: "Treasury", action: "Updated", moduleName: "Cheque Ledger", summary: "Released $980 from CHQ-884120 against ARF-1085", timestamp: minsAgo(235) },
    { id: 907, actorName: "Project Director", actorRole: "Director", action: "Approved", moduleName: "Procurement", summary: "Approved PR-2026-0603 Chiller VFD Contactors ($2,890)", timestamp: minsAgo(310) },
    { id: 908, actorName: "HR & Ops Admin", actorRole: "Admin", action: "Updated", moduleName: "Employee Directory", summary: "Synced EMP-0101..EMP-0104 roster with Enterprise HRM", timestamp: minsAgo(390) },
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

  async getZenAiStatus() {
    return this.request<any>("/ai/status", "GET");
  },

  async zenAiChat(payload: { conversationId?: number | null; message: string; currentPath?: string }) {
    return this.request<any>("/ai/chat", "POST", payload);
  },

  async confirmZenAiAction(actionId: number) {
    return this.request<ErpZenProposal>(`/ai/actions/${actionId}/confirm`, "POST");
  },

  async cancelZenAiAction(actionId: number) {
    return this.request<{ id: number; status: "Cancelled" }>(`/ai/actions/${actionId}/cancel`, "POST");
  },

  async boqTextToQuote(payload: {
    boqText: string;
    customerId?: number | null;
    customerName?: string;
    quoteHeadline?: string;
  }) {
    return this.request<ErpBoqQuoteResult>("/ai/boq-text-to-quote", "POST", payload);
  },
};
