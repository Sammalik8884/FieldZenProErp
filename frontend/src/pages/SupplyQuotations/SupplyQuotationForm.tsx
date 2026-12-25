import { useState, useEffect } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { apiClient as api } from "../../services/apiClient";
import { Save, Plus, Trash2, ArrowLeft, Loader2, Building2, FileText, Columns3 } from "lucide-react";
import { TermsAndConditionsSection } from "../../components/TermsAndConditionsSection";
import { PromptModal } from "../../components/common/PromptModal";
import { AutoResizeTextarea } from "../../components/common/AutoResizeTextarea";
import { PageHeader } from "../../components/ui/PageHeader";
import { useAuth } from "../../auth/AuthContext";
import { toast } from "react-hot-toast";

export function SupplyQuotationForm() {
    const { id } = useParams();
    const navigate = useNavigate();
    const { countryProfile, formatMoney } = useAuth();

    const [quoteDate, setQuoteDate] = useState(new Date().toISOString().substring(0, 10));
    const [quotationFor, setQuotationFor] = useState("");
    const [revisionNumber, setRevisionNumber] = useState("0");
    const [headerToName, setHeaderToName] = useState("");
    const [headerDesignation, setHeaderDesignation] = useState("");
    const [headerCompany, setHeaderCompany] = useState("");
    const [headerLocation, setHeaderLocation] = useState("");
    const [termsAndConditions, setTermsAndConditions] = useState("");

    const [supplyColumns, setSupplyColumns] = useState<string[]>(["Supply-1 Unit Rate"]);
    const [items, setItems] = useState<any[]>([
        { sNo: 1, description: "", remarks: "", quantity: 1, unit: "", rates: { "Supply-1 Unit Rate": 0 }, totalAmount: 0 },
    ]);

    const [isPromptOpen, setIsPromptOpen] = useState(false);
    const [taxPercentage, setTaxPercentage] = useState(0);
    const [taxAmount, setTaxAmount] = useState(0);
    const [netTotal, setNetTotal] = useState(0);
    const [grandTotal, setGrandTotal] = useState(0);
    const [approvedBy, setApprovedBy] = useState("");
    const [issuedBy, setIssuedBy] = useState("");
    const [isSaving, setIsSaving] = useState(false);

    useEffect(() => {
        if (id) {
            fetchData();
        }
    }, [id]);

    const fetchData = async () => {
        try {
            const res = await api.get(`/supplyquotation/${id}`);
            const q = res.data;
            setQuoteDate(new Date(q.quoteDate).toISOString().substring(0, 10));
            setQuotationFor(q.quotationFor || "");
            setRevisionNumber(q.revisionNumber || "0");
            setHeaderToName(q.headerToName || "");
            setHeaderDesignation(q.headerDesignation || "");
            setHeaderCompany(q.headerCompany || "");
            setHeaderLocation(q.headerLocation || "");
            setTermsAndConditions(q.termsAndConditionsJson || "");
            const cols = JSON.parse(q.supplyColumnsJson || '["Supply-1 Unit Rate"]');
            setSupplyColumns(cols);

            const fetchedItems = (q.items || []).map((i: any) => ({
                sNo: i.sNo,
                description: i.description,
                remarks: i.remarks || "",
                quantity: i.quantity,
                unit: i.unit,
                rates: JSON.parse(i.ratesJson || "{}"),
                totalAmount: i.totalAmount,
            }));
            if (fetchedItems.length > 0) setItems(fetchedItems);
            setTaxPercentage(q.taxPercentage || 0);
            setTaxAmount(q.taxAmount || 0);
            setNetTotal(q.netTotal || 0);
            setGrandTotal(q.grandTotal || 0);
            setApprovedBy(q.approvedBy || "");
            setIssuedBy(q.issuedBy || "");
        } catch (error) {
            console.error(error);
            toast.error("Failed to load supply quotation");
        }
    };

    const handlePromptConfirm = (name: string) => {
        setIsPromptOpen(false);
        if (name && !supplyColumns.includes(name)) {
            setSupplyColumns([...supplyColumns, name]);
            setItems(items.map((item) => ({ ...item, rates: { ...item.rates, [name]: 0 } })));
        }
    };

    const addItem = () => {
        const newRates: any = {};
        supplyColumns.forEach((c) => (newRates[c] = 0));
        setItems([
            ...items,
            { sNo: items.length + 1, description: "", remarks: "", quantity: 1, unit: "", rates: newRates, totalAmount: 0 },
        ]);
    };

    const removeItem = (idx: number) => {
        if (items.length <= 1) return;
        setItems(items.filter((_, i) => i !== idx).map((item, i) => ({ ...item, sNo: i + 1 })));
    };

    const removeColumn = (col: string) => {
        if (supplyColumns.length <= 1) {
            toast.error("At least one supply rate column is required.");
            return;
        }
        setSupplyColumns(supplyColumns.filter((c) => c !== col));
        setItems(
            items.map((item) => {
                const newRates = { ...item.rates };
                delete newRates[col];
                const sumRates = Object.values(newRates).reduce(
                    (a: any, b: any) => parseFloat(a || 0) + parseFloat(b || 0),
                    0
                ) as number;
                return { ...item, rates: newRates, totalAmount: sumRates * (parseFloat(item.quantity || 0) as number) };
            })
        );
    };

    const recalculateRowTotal = (item: any) => {
        const sumRates = Object.values(item.rates).reduce(
            (a: any, b: any) => parseFloat(a || 0) + parseFloat(b || 0),
            0
        ) as number;
        return sumRates * (parseFloat(item.quantity || 0) as number);
    };

    useEffect(() => {
        const currentNetTotal = items.reduce((sum, item) => sum + (parseFloat(item.totalAmount) || 0), 0);
        const computedTaxAmount = currentNetTotal * (taxPercentage / 100);
        const computedGrandTotal = currentNetTotal + computedTaxAmount;

        setNetTotal(currentNetTotal);
        setTaxAmount(computedTaxAmount);
        setGrandTotal(computedGrandTotal);
    }, [items, taxPercentage]);

    const updateItem = (idx: number, field: string, val: any) => {
        const newItems = [...items];
        newItems[idx][field] = val;
        if (field === "quantity") {
            newItems[idx].totalAmount = recalculateRowTotal(newItems[idx]);
        }
        setItems(newItems);
    };

    const updateItemRate = (idx: number, col: string, val: any) => {
        const newItems = [...items];
        newItems[idx].rates[col] = parseFloat(val) || 0;
        newItems[idx].totalAmount = recalculateRowTotal(newItems[idx]);
        setItems(newItems);
    };

    const save = async () => {
        setIsSaving(true);
        const payload = {
            quoteDate,
            quotationFor,
            revisionNumber,
            headerToName,
            headerDesignation,
            headerCompany,
            headerLocation,
            termsAndConditionsJson: termsAndConditions,
            supplyColumns,
            taxPercentage,
            taxAmount,
            netTotal,
            grandTotal,
            approvedBy,
            issuedBy,
            items,
        };

        try {
            if (id) {
                await api.put(`/supplyquotation/${id}`, payload);
                toast.success("Supply quotation updated");
            } else {
                await api.post("/supplyquotation", payload);
                toast.success("Supply quotation created");
            }
            navigate("/supply-quotations");
        } catch (error) {
            console.error(error);
            toast.error("Failed to save supply quotation.");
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
                title={id ? "Edit Supply Quotation" : "New Supply Quotation"}
                subtitle="Configure client recipient details, dynamic supply rate columns, tax calculations, and commercial terms."
                actions={
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => navigate("/supply-quotations")}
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
                            <span>{isSaving ? "Saving..." : "Save Quotation"}</span>
                        </button>
                    </div>
                }
            />

            {/* Header & Meta Cards */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
                <div className="orderful-card p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-2.5 pb-3 border-b border-border">
                        <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center">
                            <Building2 className="h-4 w-4" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-foreground">Recipient &amp; Client Details</h2>
                            <p className="text-xs text-muted-foreground">Printed in the top address block of the PDF &amp; Excel sheet</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">To (Attention / Name)</label>
                            <input
                                type="text"
                                placeholder="e.g. Mr. Muhammad Ismail Shah"
                                value={headerToName}
                                onChange={(e) => setHeaderToName(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Designation</label>
                            <input
                                type="text"
                                placeholder="e.g. Electrical Engineer"
                                value={headerDesignation}
                                onChange={(e) => setHeaderDesignation(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Client Company</label>
                            <input
                                type="text"
                                placeholder="e.g. Engro Polymer & Chemicals"
                                value={headerCompany}
                                onChange={(e) => setHeaderCompany(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Site / Location</label>
                            <input
                                type="text"
                                placeholder={`e.g. ${countryProfile.sampleCities[0]}, ${countryProfile.name}`}
                                value={headerLocation}
                                onChange={(e) => setHeaderLocation(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                    </div>
                </div>

                <div className="orderful-card p-5 sm:p-6 space-y-4">
                    <div className="flex items-center gap-2.5 pb-3 border-b border-border">
                        <div className="h-8 w-8 rounded-lg bg-[#EFF6FF] border border-[#BFDBFE] text-[#1E3A8A] flex items-center justify-center">
                            <FileText className="h-4 w-4" />
                        </div>
                        <div>
                            <h2 className="text-sm font-bold text-foreground">Quotation Metadata &amp; Signatories</h2>
                            <p className="text-xs text-muted-foreground">Subject reference, revision control, and approval names</p>
                        </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                        <div className="sm:col-span-2">
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Quotation Subject / For</label>
                            <input
                                type="text"
                                placeholder="e.g. Supply of Industrial Electrical & Safety Items"
                                value={quotationFor}
                                onChange={(e) => setQuotationFor(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Quote Date</label>
                            <input
                                type="date"
                                value={quoteDate}
                                onChange={(e) => setQuoteDate(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Revision Number</label>
                            <input
                                type="text"
                                value={revisionNumber}
                                onChange={(e) => setRevisionNumber(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Issued By (Name &amp; Title)</label>
                            <input
                                type="text"
                                placeholder="e.g. Ali Khan - Sales Manager"
                                value={issuedBy}
                                onChange={(e) => setIssuedBy(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                        <div>
                            <label className="block text-xs font-semibold text-muted-foreground mb-1.5">Approved By (Name &amp; Title)</label>
                            <input
                                type="text"
                                placeholder="e.g. Director Operations"
                                value={approvedBy}
                                onChange={(e) => setApprovedBy(e.target.value)}
                                className={inputClass}
                            />
                        </div>
                    </div>
                </div>
            </div>

            {/* Line Items Matrix Card */}
            <div className="orderful-card overflow-hidden">
                <div className="px-5 py-4 border-b border-border bg-muted/30 flex flex-wrap items-center justify-between gap-3">
                    <div>
                        <h2 className="text-sm font-bold text-foreground">Supply Rate Schedule ({items.length} line items)</h2>
                        <p className="text-xs text-muted-foreground">Add multiple supply rate columns if quoting staged or alternate deliveries</p>
                    </div>
                    <div className="flex items-center gap-2">
                        <button
                            type="button"
                            onClick={() => setIsPromptOpen(true)}
                            className="h-9 px-3.5 rounded-lg border border-[#BFDBFE] bg-[#EFF6FF] text-[#1E3A8A] hover:bg-blue-100 text-xs font-bold inline-flex items-center gap-1.5 transition-colors"
                        >
                            <Columns3 className="h-3.5 w-3.5" />
                            <span>Add Supply Column</span>
                        </button>
                        <button
                            type="button"
                            onClick={addItem}
                            className="h-9 px-3.5 btn-vermillion text-xs inline-flex items-center gap-1.5"
                        >
                            <Plus className="h-3.5 w-3.5" />
                            <span>Add Line Item</span>
                        </button>
                    </div>
                </div>

                <div className="overflow-x-auto">
                    <table className="w-full text-sm border-collapse">
                        <thead className="bg-secondary/60 border-b border-border text-xs font-bold uppercase tracking-wider text-muted-foreground">
                            <tr>
                                <th className="px-3 py-3 border-r border-border text-center w-14">#</th>
                                <th className="px-3 py-3 border-r border-border text-left min-w-[240px]">Description</th>
                                <th className="px-3 py-3 border-r border-border text-left min-w-[160px]">Remarks</th>
                                <th className="px-3 py-3 border-r border-border text-center w-24">Qty</th>
                                <th className="px-3 py-3 border-r border-border text-center w-24">Unit</th>
                                {supplyColumns.map((col, idx) => (
                                    <th key={idx} className="px-3 py-3 border-r border-border text-center min-w-[140px]">
                                        <div className="flex items-center justify-center gap-1.5">
                                            <span>{col}</span>
                                            {supplyColumns.length > 1 && (
                                                <button
                                                    type="button"
                                                    onClick={() => removeColumn(col)}
                                                    className="p-1 rounded hover:bg-rose-100 text-rose-600 transition-colors"
                                                    title={`Remove ${col}`}
                                                >
                                                    <Trash2 className="h-3 w-3" />
                                                </button>
                                            )}
                                        </div>
                                    </th>
                                ))}
                                <th className="px-3 py-3 border-r border-border text-right w-36">Line Total</th>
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
                                            placeholder="Item description & specifications"
                                        />
                                    </td>
                                    <td className="px-2.5 py-2 border-r border-border align-top">
                                        <AutoResizeTextarea
                                            rows={1}
                                            value={item.remarks}
                                            onChange={(e) => updateItem(idx, "remarks", e.target.value)}
                                            className="w-full bg-background outline-none resize-y min-h-[38px] px-2.5 py-1.5 border border-input focus:border-primary focus:ring-2 focus:ring-primary/20 rounded-lg text-sm"
                                            placeholder="Brand / lead time"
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
                                            placeholder="Nos"
                                        />
                                    </td>
                                    {supplyColumns.map((col, cIdx) => (
                                        <td key={cIdx} className="px-2.5 py-2 border-r border-border align-top">
                                            <input
                                                type="number"
                                                value={item.rates[col] || 0}
                                                onChange={(e) => updateItemRate(idx, col, e.target.value)}
                                                className="w-full h-[38px] text-right bg-background border border-input focus:border-primary rounded-lg px-2.5 tabular-nums"
                                            />
                                        </td>
                                    ))}
                                    <td className="px-3 py-2 border-r border-border align-top">
                                        <input
                                            type="number"
                                            value={item.totalAmount}
                                            onChange={(e) => updateItem(idx, "totalAmount", parseFloat(e.target.value) || 0)}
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

                <div className="p-5 border-t border-border bg-muted/20 flex flex-col md:flex-row md:items-start md:justify-between gap-6">
                    <button
                        type="button"
                        onClick={addItem}
                        className="h-9 px-3.5 rounded-lg border border-border bg-card hover:bg-secondary text-foreground text-xs font-semibold inline-flex items-center gap-1.5 self-start"
                    >
                        <Plus className="h-3.5 w-3.5 text-primary" />
                        <span>Add Another Row</span>
                    </button>

                    <div className="w-full md:w-88 bg-card border border-border rounded-xl p-4 space-y-3">
                        <div className="flex justify-between items-center text-sm">
                            <span className="font-medium text-muted-foreground">Net Total</span>
                            <span className="font-bold tabular-nums">{formatMoney(netTotal)}</span>
                        </div>
                        <div className="flex justify-between items-center text-sm">
                            <div className="flex items-center gap-2">
                                <span className="font-medium text-muted-foreground">Tax (%)</span>
                                <input
                                    type="number"
                                    value={taxPercentage}
                                    onChange={(e) => setTaxPercentage(parseFloat(e.target.value) || 0)}
                                    className="w-20 h-8 border border-input bg-background rounded-lg px-2 text-center text-sm font-semibold tabular-nums"
                                />
                            </div>
                            <span className="font-semibold tabular-nums">{formatMoney(taxAmount)}</span>
                        </div>
                        <div className="flex justify-between items-center text-base border-t border-border pt-2.5">
                            <span className="font-extrabold text-foreground">Grand Total</span>
                            <span className="font-extrabold text-[#1E3A8A] tabular-nums">{formatMoney(grandTotal)}</span>
                        </div>
                    </div>
                </div>
            </div>

            {/* Terms & Conditions Card */}
            <div className="orderful-card p-5 sm:p-6 space-y-4">
                <h2 className="text-sm font-bold text-foreground pb-2 border-b border-border">Terms &amp; Conditions</h2>
                <TermsAndConditionsSection valueJson={termsAndConditions} onChangeJson={setTermsAndConditions} />
            </div>

            {/* Bottom Action Bar */}
            <div className="flex justify-end gap-3 pt-2">
                <button
                    type="button"
                    onClick={() => navigate("/supply-quotations")}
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
                    <span>{isSaving ? "Saving..." : "Save Supply Quotation"}</span>
                </button>
            </div>

            <PromptModal
                isOpen={isPromptOpen}
                title="New Supply Column"
                message="Enter new supply rate column heading:"
                placeholder={`Supply-${supplyColumns.length + 1} Unit Rate`}
                onConfirm={handlePromptConfirm}
                onCancel={() => setIsPromptOpen(false)}
            />
        </div>
    );
}
