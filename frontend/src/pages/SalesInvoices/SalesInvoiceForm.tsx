import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiClient as api } from "../../services/apiClient";
import { Save, Plus, Trash2, ArrowLeft, Loader2, Building2, Receipt, FileCheck2 } from "lucide-react";
import { AutoResizeTextarea } from "../../components/common/AutoResizeTextarea";
import { PageHeader } from "../../components/ui/PageHeader";
import { useAuth } from "../../auth/AuthContext";
import { toast } from "react-hot-toast";

function numberToWords(num: number): string {
    if (num === 0) return "Zero";
    const a = [
        "",
        "One",
        "Two",
        "Three",
        "Four",
        "Five",
        "Six",
        "Seven",
        "Eight",
        "Nine",
        "Ten",
        "Eleven",
        "Twelve",
        "Thirteen",
        "Fourteen",
        "Fifteen",
        "Sixteen",
        "Seventeen",
        "Eighteen",
        "Nineteen",
    ];
    const b = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];

    function convert(n: number): string {
        if (n < 20) return a[n];
        if (n < 100) return b[Math.floor(n / 10)] + (n % 10 !== 0 ? " " + a[n % 10] : "");
        if (n < 1000) return a[Math.floor(n / 100)] + " Hundred" + (n % 100 !== 0 ? " and " + convert(n % 100) : "");
        if (n < 100000) return convert(Math.floor(n / 1000)) + " Thousand" + (n % 1000 !== 0 ? " " + convert(n % 1000) : "");
        if (n < 10000000) return convert(Math.floor(n / 100000)) + " Lakh" + (n % 100000 !== 0 ? " " + convert(n % 100000) : "");
        return convert(Math.floor(n / 10000000)) + " Crore" + (n % 10000000 !== 0 ? " " + convert(n % 10000000) : "");
    }

    return convert(Math.floor(num)) + " Only";
}

export function SalesInvoiceForm() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { countryProfile, formatMoney } = useAuth();

    const [invoiceNumber, setInvoiceNumber] = useState("");
    const [invoiceDate, setInvoiceDate] = useState(new Date().toISOString().substring(0, 10));
    const [invoiceType, setInvoiceType] = useState("Sales Tax Invoice");
    const [customerName, setCustomerName] = useState("");
    const [contactPerson, setContactPerson] = useState("");
    const [siteName, setSiteName] = useState("");
    const [siteNtn, setSiteNtn] = useState("");
    const [projectName, setProjectName] = useState("");
    const [scopeOfWork, setScopeOfWork] = useState("");
    const [poRef, setPoRef] = useState("");
    const [sesRef, setSesRef] = useState("");
    const [companyNtnRef, setCompanyNtnRef] = useState("");

    const [items, setItems] = useState<any[]>([
        { sNo: 1, description: "", itemReferenceNumber: "", quantity: 1, unit: "", rate: 0, amount: 0 },
    ]);

    const [subTotal, setSubTotal] = useState(0);
    const [gstPercentage, setGstPercentage] = useState(18);
    const [gstAmount, setGstAmount] = useState(0);
    const [grandTotal, setGrandTotal] = useState(0);
    const [amountInWords, setAmountInWords] = useState("");
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (id) {
            fetchData();
        } else {
            api.get("/company/settings")
                .then((res) => {
                    const s = res.data;
                    if (!s) return;
                    setCompanyNtnRef(s.ntnNumber || "");
                    if (typeof s.defaultGstPercent === "number") {
                        setGstPercentage(s.defaultGstPercent);
                    }
                    if (s.invoicePrefix) {
                        setInvoiceNumber(`${s.invoicePrefix}-`);
                    }
                })
                .catch(() => {
                    api.get("/company/me")
                        .then((r) => {
                            const c = r.data?.company;
                            if (!c) return;
                            setCompanyNtnRef(c.ntnNumber || "");
                            if (typeof c.defaultGstPercent === "number") {
                                setGstPercentage(c.defaultGstPercent);
                            }
                            if (c.invoicePrefix) {
                                setInvoiceNumber(`${c.invoicePrefix}-`);
                            }
                        })
                        .catch(() => undefined);
                });
        }
    }, [id]);

    const fetchData = async () => {
        try {
            const res = await api.get(`/salesinvoice/${id}`);
            const d = res.data;
            setInvoiceNumber(d.invoiceNumber || "");
            setInvoiceDate(
                d.invoiceDate
                    ? new Date(d.invoiceDate).toISOString().substring(0, 10)
                    : new Date().toISOString().substring(0, 10)
            );
            setInvoiceType(d.invoiceType || "Sales Tax Invoice");
            setCustomerName(d.customerName || "");
            setContactPerson(d.contactPerson || "");
            setSiteName(d.siteName || "");
            setSiteNtn(d.siteNtn || "");
            setProjectName(d.projectName || "");
            setScopeOfWork(d.scopeOfWork || "");
            setPoRef(d.poRef || "");
            setSesRef(d.sesRef || "");
            setCompanyNtnRef(d.companyNtnRef || "");

            if (d.items && d.items.length > 0) {
                setItems(d.items);
            }
            setGstPercentage(d.gstPercentage || 0);
        } catch (error) {
            console.error("Failed to fetch invoice", error);
            toast.error("Failed to load sales invoice");
        }
    };

    useEffect(() => {
        const currentSubTotal = items.reduce((sum, item) => sum + (parseFloat(item.amount) || 0), 0);
        const computedGstAmount = currentSubTotal * (gstPercentage / 100);
        const computedGrandTotal = currentSubTotal + computedGstAmount;

        setSubTotal(currentSubTotal);
        setGstAmount(computedGstAmount);
        setGrandTotal(computedGrandTotal);
        setAmountInWords(numberToWords(computedGrandTotal));
    }, [items, gstPercentage]);

    const addItem = () => {
        setItems([
            ...items,
            { sNo: items.length + 1, description: "", itemReferenceNumber: "", quantity: 1, unit: "", rate: 0, amount: 0 },
        ]);
    };

    const removeItem = (idx: number) => {
        if (items.length <= 1) return;
        setItems(items.filter((_, i) => i !== idx).map((item, i) => ({ ...item, sNo: i + 1 })));
    };

    const updateItem = (idx: number, field: string, val: any) => {
        const newItems = [...items];
        newItems[idx][field] = val;

        if (field === "quantity" || field === "rate") {
            const q = parseFloat(newItems[idx].quantity) || 0;
            const r = parseFloat(newItems[idx].rate) || 0;
            newItems[idx].amount = q * r;
        }

        setItems(newItems);
    };

    const save = async () => {
        setIsSaving(true);
        const payload = {
            invoiceNumber,
            invoiceDate,
            invoiceType,
            customerName,
            contactPerson,
            siteName,
            siteNtn,
            projectName,
            scopeOfWork,
            poRef,
            sesRef,
            companyNtnRef,
            subTotal,
            gstPercentage,
            gstAmount,
            grandTotal,
            amountInWords,
            items,
        };

        try {
            if (id) {
                await api.put(`/salesinvoice/${id}`, payload);
                toast.success("Sales invoice updated");
            } else {
                await api.post("/salesinvoice", payload);
                toast.success("Sales invoice created");
            }
            navigate("/sales-invoices");
        } catch (error) {
            console.error(error);
            toast.error("Failed to save invoice.");
        } finally {
            setIsSaving(false);
        }
    };

    const inputClass =
        "w-full h-10 rounded-lg border border-input bg-background px-3 text-sm text-foreground focus:outline-none focus:ring-2 focus:ring-primary/25 focus:border-primary transition-colors";

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6 animate-in fade-in duration-300">
            <PageHeader
                eyebrow="Estimations & Billing"
                title={id ? "Edit Sales Invoice" : "New Sales Invoice"}
                subtitle="Configure client tax identifiers, PO/SES references, line items, and automated tax totals."
                actions={
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => navigate("/sales-invoices")}
                            className="h-10 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-sm font-semibold inline-flex items-center gap-2 transition-colors"
                        >
                            <ArrowLeft className="h-4 w-4" />
                            <span>Back</span>
                        </button>
                        <button
                            type="button"
                            onClick={save}
                            disabled={isSaving}
                            className="h-10 px-5 btn-vermillion text-sm inline-flex items-center gap-2 disabled:opacity-60"
                        >
                            {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                            <span>{isSaving ? "Saving..." : "Save Invoice"}</span>
                        </button>
                    </div>
                }
            />

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="orderful-card p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-2.5 pb-3 border-b border-border">
                        <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center">
                            <Building2 className="h-4 w-4" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-foreground">Client &amp; Site Tax Details</h2>
                            <p className="text-xs text-muted-foreground">Customer billing entity and site tax registration</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Customer Name</label>
                            <input
                                type="text"
                                placeholder="e.g. Engro Polymer & Chemicals Ltd."
                                value={customerName}
                                onChange={(e) => setCustomerName(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Contact Person</label>
                            <input
                                type="text"
                                placeholder="Attention / Finance Manager"
                                value={contactPerson}
                                onChange={(e) => setContactPerson(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
                                Site {countryProfile.primaryTaxIdShort}
                            </label>
                            <input
                                type="text"
                                placeholder={`Client ${countryProfile.primaryTaxIdShort} number`}
                                value={siteNtn}
                                onChange={(e) => setSiteNtn(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div className="sm:col-span-2">
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Site Name / Location</label>
                            <input
                                type="text"
                                placeholder="Delivery or installation site"
                                value={siteName}
                                onChange={(e) => setSiteName(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                    </div>
                </div>

                <div className="orderful-card p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-2.5 pb-3 border-b border-border">
                        <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center">
                            <Receipt className="h-4 w-4" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-foreground">Invoice &amp; Project Metadata</h2>
                            <p className="text-xs text-muted-foreground">Tax regime, invoice numbering, and project scope</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Invoice Number</label>
                            <input
                                type="text"
                                value={invoiceNumber}
                                onChange={(e) => setInvoiceNumber(e.target.value)}
                                placeholder="Auto or custom prefix"
                                className={`${inputClass} font-mono`}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Invoice Date</label>
                            <input
                                type="date"
                                value={invoiceDate}
                                onChange={(e) => setInvoiceDate(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div className="sm:col-span-2">
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Invoice Tax Category</label>
                            <select
                                value={invoiceType}
                                onChange={(e) => {
                                    setInvoiceType(e.target.value);
                                    if (e.target.value === "Sales Tax Invoice") {
                                        setGstPercentage(countryProfile.defaultPrimaryTaxPercent || 18);
                                    } else if (e.target.value === "Service Tax Invoice") {
                                        setGstPercentage(countryProfile.defaultSecondaryTaxPercent || 15);
                                    }
                                }}
                                className={inputClass}
                            >
                                <option value="Sales Tax Invoice">
                                    Sales Tax Invoice ({countryProfile.defaultPrimaryTaxPercent || 18}% {countryProfile.primaryTaxName})
                                </option>
                                <option value="Service Tax Invoice">
                                    Service Tax Invoice ({countryProfile.defaultSecondaryTaxPercent || 15}% {countryProfile.secondaryTaxName})
                                </option>
                            </select>
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Project Name</label>
                            <input
                                type="text"
                                value={projectName}
                                onChange={(e) => setProjectName(e.target.value)}
                                placeholder="Project reference"
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Scope of Work</label>
                            <input
                                type="text"
                                value={scopeOfWork}
                                onChange={(e) => setScopeOfWork(e.target.value)}
                                placeholder="Supply / installation summary"
                                className={inputClass}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Commercial References Card */}
            <div className="orderful-card p-5 sm:p-6">
                <div className="flex items-center gap-2 mb-4">
                    <FileCheck2 className="h-4 w-4 text-primary" />
                    <h2 className="text-sm font-bold text-foreground">Purchase Order, SES &amp; Tax Registration References</h2>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">PO Reference</label>
                        <input
                            type="text"
                            placeholder="e.g. PO-450019283"
                            value={poRef}
                            onChange={(e) => setPoRef(e.target.value)}
                            className={inputClass}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">SES / GRN Reference</label>
                        <input
                            type="text"
                            placeholder="e.g. SES-100284"
                            value={sesRef}
                            onChange={(e) => setSesRef(e.target.value)}
                            className={inputClass}
                        />
                    </div>
                    <div>
                        <label className="block text-xs font-semibold text-muted-foreground mb-1.5">
                            Company {countryProfile.primaryTaxIdShort} Reference
                        </label>
                        <input
                            type="text"
                            value={companyNtnRef}
                            onChange={(e) => setCompanyNtnRef(e.target.value)}
                            className={inputClass}
                        />
                    </div>
                </div>
            </div>

            {/* Line Items Table Card */}
            <div className="orderful-card overflow-hidden">
                <div className="px-5 py-4 border-b border-border bg-muted/30 flex items-center justify-between gap-3">
                    <div>
                        <h2 className="text-sm font-bold text-foreground">Invoice Line Items ({items.length})</h2>
                        <p className="text-xs text-muted-foreground">Quantities and unit rates automatically compute line totals and tax</p>
                    </div>
                    <button
                        type="button"
                        onClick={addItem}
                        className="h-9 px-3.5 btn-vermillion text-xs inline-flex items-center gap-1.5"
                    >
                        <Plus className="h-3.5 w-3.5" />
                        <span>Add Line Item</span>
                    </button>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                        <thead className="bg-secondary/60 border-b border-border text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            <tr>
                                <th className="px-3 py-3 border-r border-border text-center w-14">#</th>
                                <th className="px-3 py-3 border-r border-border text-left min-w-[260px]">Description</th>
                                <th className="px-3 py-3 border-r border-border text-center w-36">Item Ref #</th>
                                <th className="px-3 py-3 border-r border-border text-center w-24">Qty</th>
                                <th className="px-3 py-3 border-r border-border text-center w-24">Unit</th>
                                <th className="px-3 py-3 border-r border-border text-right w-36">Unit Rate</th>
                                <th className="px-3 py-3 border-r border-border text-right w-36">Amount</th>
                                <th className="px-3 py-3 text-center w-12"></th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-border">
                            {items.map((item, idx) => (
                                <tr key={idx} className="hover:bg-muted/20 transition-colors">
                                    <td className="px-3 py-2.5 border-r border-border text-center font-mono text-xs text-muted-foreground align-top pt-3.5">
                                        {item.sNo}
                                    </td>
                                    <td className="px-2.5 py-2 border-r border-border align-top">
                                        <AutoResizeTextarea
                                            rows={1}
                                            value={item.description}
                                            onChange={(e) => updateItem(idx, "description", e.target.value)}
                                            className="w-full bg-background outline-none resize-y min-h-[38px] px-2.5 py-1.5 border border-input focus:border-primary focus:ring-2 focus:ring-primary/20 rounded-lg text-sm"
                                            placeholder="Item or service description"
                                        />
                                    </td>
                                    <td className="px-2.5 py-2 border-r border-border align-top">
                                        <input
                                            type="text"
                                            value={item.itemReferenceNumber || ""}
                                            onChange={(e) => updateItem(idx, "itemReferenceNumber", e.target.value)}
                                            className="w-full h-[38px] text-center bg-background border border-input focus:border-primary rounded-lg px-2 font-mono text-xs"
                                            placeholder="BOQ / PO Line"
                                        />
                                    </td>
                                    <td className="px-2.5 py-2 border-r border-border align-top">
                                        <input
                                            type="number"
                                            value={item.quantity}
                                            onChange={(e) => updateItem(idx, "quantity", parseFloat(e.target.value) || 0)}
                                            className="w-full h-[38px] text-center bg-background border border-input focus:border-primary rounded-lg px-2 tabular-nums"
                                        />
                                    </td>
                                    <td className="px-2.5 py-2 border-r border-border align-top">
                                        <input
                                            type="text"
                                            value={item.unit}
                                            onChange={(e) => updateItem(idx, "unit", e.target.value)}
                                            className="w-full h-[38px] text-center bg-background border border-input focus:border-primary rounded-lg px-2"
                                            placeholder="Nos / Job"
                                        />
                                    </td>
                                    <td className="px-2.5 py-2 border-r border-border align-top">
                                        <input
                                            type="number"
                                            value={item.rate}
                                            onChange={(e) => updateItem(idx, "rate", parseFloat(e.target.value) || 0)}
                                            className="w-full h-[38px] text-right bg-background border border-input focus:border-primary rounded-lg px-2.5 tabular-nums"
                                        />
                                    </td>
                                    <td className="px-3 py-2 border-r border-border align-top">
                                        <input
                                            type="number"
                                            value={item.amount}
                                            readOnly
                                            className="w-full h-[38px] text-right bg-[#EFF6FF]/60 border border-[#BFDBFE] rounded-lg px-2.5 font-bold text-[#1E3A8A] tabular-nums"
                                        />
                                    </td>
                                    <td className="px-2 py-2 text-center align-top pt-3">
                                        <button
                                            type="button"
                                            onClick={() => removeItem(idx)}
                                            disabled={items.length <= 1}
                                            className="p-1.5 rounded-lg text-muted-foreground hover:text-rose-600 hover:bg-rose-50 disabled:opacity-30 transition-colors"
                                            title="Remove row"
                                        >
                                            <Trash2 className="h-4 w-4 mx-auto" />
                                        </button>
                                    </td>
                                </tr>
                            ))}
                        </tbody>
                    </table>
                </div>

                <div className="p-5 border-t border-border bg-muted/20 grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
                    <div className="lg:col-span-7 space-y-3">
                        <button
                            type="button"
                            onClick={addItem}
                            className="h-9 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5"
                        >
                            <Plus className="h-3.5 w-3.5 text-primary" />
                            <span>Add Another Row</span>
                        </button>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Amount in Words</label>
                            <input
                                type="text"
                                value={amountInWords}
                                onChange={(e) => setAmountInWords(e.target.value)}
                                className={`${inputClass} font-medium`}
                            />
                        </div>
                    </div>

                    <div className="lg:col-span-5 bg-card border border-border rounded-xl p-4 space-y-3">
                        <div className="flex justify-between items-center text-sm">
                            <span className="font-medium text-muted-foreground">Subtotal (Excl. Tax)</span>
                            <span className="font-bold tabular-nums">{formatMoney(subTotal)}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <div className="flex items-center gap-2">
                                <span className="font-medium text-muted-foreground">
                                    {invoiceType === "Service Tax Invoice" ? countryProfile.secondaryTaxName : countryProfile.primaryTaxName} (%)
                                </span>
                                <input
                                    type="number"
                                    value={gstPercentage}
                                    onChange={(e) => setGstPercentage(parseFloat(e.target.value) || 0)}
                                    className="w-20 h-8 border border-input bg-background rounded-lg px-2 text-center text-sm font-semibold tabular-nums"
                                />
                            </div>
                            <span className="font-semibold tabular-nums">{formatMoney(gstAmount)}</span>
                        </div>
                        <div className="flex justify-between items-center text-base border-t border-border pt-2.5">
                            <span className="font-extrabold text-foreground">Grand Total</span>
                            <span className="font-extrabold text-[#1E3A8A] tabular-nums">{formatMoney(grandTotal)}</span>
                        </div>
                    </div>
                </div>
            </div>

            <div className="flex justify-end gap-3 pt-2">
                <button
                    type="button"
                    onClick={() => navigate("/sales-invoices")}
                    className="h-11 px-5 rounded-lg border border-border bg-card hover:bg-secondary text-sm font-semibold text-foreground"
                >
                    Cancel
                </button>
                <button
                    type="button"
                    onClick={save}
                    disabled={isSaving}
                    className="h-11 px-7 btn-vermillion text-sm inline-flex items-center gap-2 disabled:opacity-60"
                >
                    {isSaving ? <Loader2 className="h-4 w-4 animate-spin" /> : <Save className="h-4 w-4" />}
                    <span>{isSaving ? "Saving..." : "Save Sales Invoice"}</span>
                </button>
            </div>
        </div>
    );
}
