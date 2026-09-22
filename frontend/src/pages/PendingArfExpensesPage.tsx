import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { amountRequestApi } from "../api/amountRequestApi";
import { expenseApi } from "../api/expenseApi";
import { useAuth } from "../auth/AuthContext";
import { AlertCircle, CheckCircle, PlusCircle, FileText } from "lucide-react";

export const PendingArfExpensesPage = () => {
    const navigate = useNavigate();
    const { user } = useAuth();
    const [loading, setLoading] = useState(true);
    const [pendingArfs, setPendingArfs] = useState<any[]>([]);

    useEffect(() => {
        const loadData = async () => {
            try {
                setLoading(true);
                const [arfResp, expenseData] = await Promise.all([
                    amountRequestApi.getAll(),
                    expenseApi.getAll(),
                ]);

                // amountRequestApi returns Axios response, expenseApi returns raw array
                const arfs: any[] = Array.isArray(arfResp) ? arfResp : (arfResp as any)?.data ?? [];
                const expenses: any[] = Array.isArray(expenseData) ? expenseData : [];

                // Build consumed map: arfId -> total expenses submitted (non-rejected)
                const consumedMap: Record<number, number> = {};
                expenses.forEach((e: any) => {
                    if (e.amountRequestFormId && e.status !== "Rejected") {
                        consumedMap[e.amountRequestFormId] = (consumedMap[e.amountRequestFormId] || 0) + (Number(e.totalExpenseAmount) || 0);
                    }
                });

                // Only show Released ARFs that still have unaccounted funds, and belong to the current user
                const pending = arfs
                    .filter((a: any) => {
                        if (a.status !== "Released") return false;
                        if (a.employeeEmail?.toLowerCase() !== user?.email?.toLowerCase()) return false;
                        
                        // Ignore ARFs that are generated to cover excess/already incurred expenses
                        const purpose = (a.purposeOfAdvance || "").toLowerCase();
                        if (purpose.includes("excess amount") || purpose.includes("this expense has been done")) {
                            return false;
                        }
                        
                        const released = Number(a.accountsReleasedAmount) || 0;
                        const consumed = consumedMap[a.id] || 0;
                        return released > consumed;
                    })
                    .map((a: any) => {
                        const released = Number(a.accountsReleasedAmount) || 0;
                        const consumed = consumedMap[a.id] || 0;
                        const remaining = released - consumed;
                        return { ...a, released, consumed, remaining };
                    })
                    .sort((a: any, b: any) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

                setPendingArfs(pending);
            } catch (err) {
                console.error("Failed to load pending ARFs", err);
            } finally {
                setLoading(false);
            }
        };
        loadData();
    }, []);

    return (
        <div className="p-6 max-w-5xl mx-auto space-y-6">
            {/* Header */}
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
                <div>
                    <h1 className="text-2xl font-bold tracking-tight">Pending Expense Uploads</h1>
                    <p className="text-sm text-muted-foreground mt-1">
                        These ARFs have been released but still have unsubmitted expenses.
                    </p>
                </div>
                <div className="flex items-center gap-2 px-4 py-2 bg-amber-50 border border-amber-200 rounded-lg">
                    <AlertCircle className="h-4 w-4 text-amber-600 shrink-0" />
                    <span className="text-sm font-semibold text-amber-700">
                        {loading ? "..." : pendingArfs.length} ARF{pendingArfs.length !== 1 ? "s" : ""} pending
                    </span>
                </div>
            </div>

            {/* Content */}
            {loading ? (
                <div className="flex flex-col items-center justify-center py-24 gap-4">
                    <div className="h-8 w-8 rounded-full border-4 border-primary border-t-transparent animate-spin" />
                    <p className="text-muted-foreground text-sm">Loading your ARFs...</p>
                </div>
            ) : pendingArfs.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-24 gap-4 bg-card border border-border rounded-xl">
                    <CheckCircle className="h-14 w-14 text-emerald-500" />
                    <div className="text-center">
                        <p className="text-lg font-semibold text-foreground">All caught up!</p>
                        <p className="text-sm text-muted-foreground mt-1">All your released ARFs have fully submitted expenses.</p>
                    </div>
                </div>
            ) : (
                <div className="space-y-4">
                    {pendingArfs.map((arf: any) => {
                        const pct = arf.released > 0 ? Math.min(100, Math.round((arf.consumed / arf.released) * 100)) : 0;
                        const location = arf.siteName || arf.officeName || arf.customSiteName || "N/A";
                        return (
                            <div
                                key={arf.id}
                                className="bg-card border border-border rounded-xl p-5 shadow-sm hover:shadow-md transition-shadow"
                            >
                                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                                    {/* Left: ARF info */}
                                    <div className="flex-1 space-y-3">
                                        <div className="flex items-center gap-3 flex-wrap">
                                            <span className="text-base font-bold text-foreground">
                                                {arf.arfNumber || `ARF-${arf.id}`}
                                            </span>
                                            <span className="px-2.5 py-0.5 text-xs font-semibold rounded-full bg-amber-100 text-amber-700 border border-amber-200">
                                                Pending Upload
                                            </span>
                                        </div>

                                        <div className="grid grid-cols-2 md:grid-cols-4 gap-3 text-sm">
                                            <div>
                                                <p className="text-xs text-muted-foreground">Location</p>
                                                <p className="font-medium truncate">{location}</p>
                                            </div>
                                            <div>
                                                <p className="text-xs text-muted-foreground">Released</p>
                                                <p className="font-medium text-emerald-600">Rs {arf.released.toLocaleString()}</p>
                                            </div>
                                            <div>
                                                <p className="text-xs text-muted-foreground">Submitted</p>
                                                <p className="font-medium">Rs {arf.consumed.toLocaleString()}</p>
                                            </div>
                                            <div>
                                                <p className="text-xs text-muted-foreground">Remaining</p>
                                                <p className="font-bold text-amber-600">Rs {arf.remaining.toLocaleString()}</p>
                                            </div>
                                        </div>

                                        {/* Progress bar */}
                                        <div className="space-y-1">
                                            <div className="flex justify-between text-xs text-muted-foreground">
                                                <span>Expense coverage</span>
                                                <span>{pct}%</span>
                                            </div>
                                            <div className="h-2 rounded-full bg-muted overflow-hidden">
                                                <div
                                                    className={`h-full rounded-full transition-all duration-500 ${
                                                        pct >= 80 ? "bg-emerald-500" : pct >= 40 ? "bg-amber-500" : "bg-red-500"
                                                    }`}
                                                    style={{ width: `${pct}%` }}
                                                />
                                            </div>
                                        </div>

                                        {arf.purposeOfAdvance && (
                                            <p className="text-xs text-muted-foreground italic line-clamp-1">
                                                Purpose: {arf.purposeOfAdvance}
                                            </p>
                                        )}
                                    </div>

                                    {/* Right: Actions */}
                                    <div className="flex flex-col gap-2 sm:min-w-[140px]">
                                        <button
                                            onClick={() => navigate(`/expenses/new?arfId=${arf.id}`)}
                                            className="flex items-center justify-center gap-2 px-4 py-2 bg-primary text-white text-sm font-medium rounded-lg hover:bg-primary/90 transition-colors"
                                        >
                                            <PlusCircle className="h-4 w-4" />
                                            Add Expense
                                        </button>
                                        <button
                                            onClick={() => navigate(`/expenses?arf=${arf.arfNumber || arf.id}`)}
                                            className="flex items-center justify-center gap-2 px-4 py-2 border border-border text-sm font-medium rounded-lg hover:bg-muted transition-colors text-muted-foreground"
                                        >
                                            <FileText className="h-4 w-4" />
                                            View Expenses
                                        </button>
                                    </div>
                                </div>
                            </div>
                        );
                    })}
                </div>
            )}
        </div>
    );
};
