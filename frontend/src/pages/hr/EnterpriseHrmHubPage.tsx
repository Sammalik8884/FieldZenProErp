import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
    ArrowRight, Banknote, Building2, CheckCircle2, ChevronDown, ChevronRight, CircleDashed, ExternalLink, Landmark,
    Link2, Loader2, PlayCircle, RefreshCw, ShieldCheck, Sparkles, Users, XCircle,
} from "lucide-react";
import { toast } from "react-hot-toast";
import { PageHeader } from "../../components/ui/PageHeader";
import { apiClient } from "../../services/apiClient";
import { useAuth } from "../../auth/AuthContext";
import { formatCompanyMoney } from "../../utils/countryProfile";
import {
    HRM_EVENT_LABELS, hrmIntegrationService,
    type HrmStatus, type HrmVoucher, type HrmWorkflowResult,
} from "../../services/hrmIntegrationService";

const money = (v: number, cur = "PKR") => formatCompanyMoney(v, cur, { decimals: 2 });

const errMsg = (e: any, fallback: string) =>
    e?.response?.data?.error || e?.response?.data?.message || e?.message || fallback;

const PIPELINE = [
    { icon: Link2, title: "Isolated company link", hint: "Your company gets its own private HR & Payroll workspace" },
    { icon: Users, title: "Workforce & cost centers", hint: "Employees and offices stay in sync both ways" },
    { icon: Landmark, title: "Statutory payroll, loans & advances", hint: "EOBI, SESSI, funds, recoveries — calculated in HRM" },
    { icon: ShieldCheck, title: "Balanced journal vouchers", hint: "Every payroll event becomes a Dr = Cr voucher here" },
    { icon: Building2, title: "Accounts payout queue", hint: "An ARF lands in Accounts — no re-typing" },
    { icon: Banknote, title: "Bank / cheque release", hint: "Release once; HRM is told instantly" },
];

function StatusPill({ v }: { v: HrmVoucher }) {
    const map: Record<string, string> = {
        PostedPendingDisbursement: "bg-amber-50 text-amber-700 border-amber-200",
        PartiallyReleased: "bg-blue-50 text-blue-700 border-blue-200",
        DisbursedAndReconciled: "bg-emerald-50 text-emerald-700 border-emerald-200",
        SettledZeroNet: "bg-slate-50 text-slate-600 border-slate-200",
    };
    const label: Record<string, string> = {
        PostedPendingDisbursement: "Waiting for Accounts",
        PartiallyReleased: "Partly paid",
        DisbursedAndReconciled: "Paid & reconciled",
        SettledZeroNet: "Nothing to pay",
    };
    return <span className={`px-2 py-0.5 rounded-full text-xs font-semibold border ${map[v.paymentStatus] ?? map.SettledZeroNet}`}>{label[v.paymentStatus] ?? v.paymentStatus}</span>;
}

export default function EnterpriseHrmHubPage() {
    const { companyCurrency, countryCode } = useAuth();
    const [status, setStatus] = useState<HrmStatus | null>(null);
    const [loading, setLoading] = useState(true);
    const [busy, setBusy] = useState<string | null>(null);
    const [workflow, setWorkflow] = useState<HrmWorkflowResult | null>(null);
    const [expanded, setExpanded] = useState<number | null>(null);
    const [payTarget, setPayTarget] = useState<HrmVoucher | null>(null);
    const [seedDemo, setSeedDemo] = useState(true);
    const [withAdvance, setWithAdvance] = useState(true);
    const [autoRelease, setAutoRelease] = useState(false);
    const [showRemoteCfg, setShowRemoteCfg] = useState(false);
    const [remoteApiUrl, setRemoteApiUrl] = useState("");
    const [remoteFrontUrl, setRemoteFrontUrl] = useState("");
    const [remoteBootstrapKey, setRemoteBootstrapKey] = useState("");

    const load = useCallback(async () => {
        try {
            const sData = await hrmIntegrationService.status();
            setStatus(sData);
            setRemoteApiUrl((prev) => prev || sData.hrmApiBaseUrl || "");
            setRemoteFrontUrl((prev) => prev || sData.hrmFrontendUrl || "");
            if (!sData.isConnected && !sData.serverDefaultsConfigured) {
                setShowRemoteCfg(true);
            }
        } catch (e: any) {
            toast.error(errMsg(e, "Could not load the HR & Payroll hub."));
        } finally {
            setLoading(false);
        }
    }, []);

    useEffect(() => { load(); }, [load]);

    const run = async (key: string, fn: () => Promise<void>) => {
        setBusy(key);
        try { await fn(); } catch (e: any) { toast.error(errMsg(e, "That didn't work.")); } finally { setBusy(null); }
    };

    const connect = () => run("connect", async () => {
        setStatus(await hrmIntegrationService.connect({
            hrmApiBaseUrl: remoteApiUrl.trim() || undefined,
            hrmFrontendUrl: remoteFrontUrl.trim() || undefined,
            bootstrapKey: remoteBootstrapKey.trim() || undefined,
        }));
        setShowRemoteCfg(false);
        toast.success("Connected to your own isolated HR & Payroll workspace.");
    });

    const sync = () => run("sync", async () => {
        const r = await hrmIntegrationService.syncWorkforce(false);
        toast.success(`Workforce synced — ${r.employeesSent} sent, ${r.hrmTotalEmployees} now in HRM.`);
        await load();
    });

    const pull = () => run("pull", async () => {
        const r = await hrmIntegrationService.pullFinances();
        toast.success(`${r.vouchersPosted} new voucher(s) posted, ${r.alreadyPosted} already up to date.`);
        await load();
    });

    const openHrm = () => run("sso", async () => {
        const r = await hrmIntegrationService.ssoLaunch();
        window.open(r.url, "_blank", "noopener");
    });

    const runWorkflow = () => run("workflow", async () => {
        setWorkflow(null);
        const r = await hrmIntegrationService.runCompleteWorkflow({
            seedDemoStaffIfEmpty: seedDemo, createSalaryAdvance: withAdvance, autoDisburseInAccounts: autoRelease,
        });
        setWorkflow(r);
        r.success ? toast.success("Complete enterprise workflow finished.") : toast.error(r.error || "Workflow stopped.");
        await load();
    });

    const s = status?.summary;
    const connected = !!status?.isConnected;
    const statutorySub = countryCode === "PK" ? "EOBI · SESSI · funds" : "Statutory taxes & benefit contributions";
    const cards = useMemo(() => s ? [
        { label: "Gross payroll posted", value: money(s.totalGrossPosted, companyCurrency), sub: "from finalized HRM runs" },
        { label: "Statutory liabilities", value: money(s.totalStatutoryLiabilities, companyCurrency), sub: statutorySub },
        { label: "Advances & loans receivable", value: money(s.advancesAndLoansReceivable, companyCurrency), sub: "recovered through payroll" },
        { label: "Paid vs waiting", value: `${money(s.disbursed, companyCurrency)} / ${money(s.pendingDisbursement, companyCurrency)}`, sub: `${s.disbursedVouchers} paid · ${s.pendingVouchers} waiting` },
    ] : [], [s, companyCurrency, statutorySub]);

    if (loading) return <div className="p-8 flex justify-center"><Loader2 className="animate-spin" /></div>;

    return (
        <div className="p-4 sm:p-6 lg:p-8 max-w-7xl mx-auto space-y-6">
            <PageHeader
                eyebrow="HR, Governance & Settings"
                title="Enterprise HRM & Finance"
                subtitle="Payroll, loans, advances and settlements calculated in a full HR & Payroll engine — and posted into your finance books with one click."
                actions={connected ? (
                    <>
                        <button onClick={openHrm} disabled={busy === "sso"} className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60">
                            {busy === "sso" ? <Loader2 size={15} className="animate-spin" /> : <ExternalLink size={15} />} Open Enterprise HRM
                        </button>
                        <button onClick={pull} disabled={!!busy} className="px-4 py-2 border border-border rounded-lg text-sm font-medium hover:bg-muted inline-flex items-center gap-2 disabled:opacity-60">
                            <RefreshCw size={15} className={busy === "pull" ? "animate-spin" : ""} /> Pull &amp; reconcile
                        </button>
                    </>
                ) : undefined}
            />

            {/* Connection card */}
            <div className="bg-card border border-border/50 rounded-2xl shadow-sm p-5 flex flex-wrap items-center gap-4">
                <div className={`h-11 w-11 rounded-xl grid place-items-center ${connected ? "bg-emerald-50" : "bg-secondary"}`}>
                    <Link2 size={22} className={connected ? "text-emerald-600" : "text-muted-foreground"} />
                </div>
                <div className="flex-1 min-w-[240px]">
                    <div className="font-semibold text-foreground">
                        {connected ? `Connected — ${status?.tenantName} ↔ HRM workspace “${status?.hrmCompanyName}” (#${status?.hrmCompanyId})` : "Not connected yet"}
                    </div>
                    <div className="text-sm text-muted-foreground mt-0.5">
                        {connected
                            ? (status?.hrmReachable ? "HRM is online. Your data is isolated from every other company." : (status?.hrmError ?? "HRM is offline — payroll keeps working there and syncs when it is back."))
                            : "One click creates a private HR & Payroll workspace just for your company. Nothing is shared with any other company."}
                    </div>
                    {connected && status?.lastSyncSummary && <div className="text-xs text-muted-foreground mt-1">{status.lastSyncSummary}</div>}
                </div>
                {!connected ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => setShowRemoteCfg((v) => !v)} className="px-3.5 py-2 border border-border rounded-lg text-xs font-semibold hover:bg-muted">
                            {showRemoteCfg ? "Hide remote server URL" : "Remote HRM server URL"}
                        </button>
                        <button onClick={connect} disabled={!!busy} className="px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60">
                            {busy === "connect" ? <Loader2 size={15} className="animate-spin" /> : <Link2 size={15} />} Connect in one click
                        </button>
                    </div>
                ) : (
                    <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => setShowRemoteCfg((v) => !v)} className="px-3 py-2 border border-border rounded-lg text-xs font-medium hover:bg-muted">
                            Server URL
                        </button>
                        <button onClick={sync} disabled={!!busy} className="px-4 py-2 border border-border rounded-lg text-sm font-medium hover:bg-muted inline-flex items-center gap-2 disabled:opacity-60">
                            <Users size={15} className={busy === "sync" ? "animate-pulse" : ""} /> Sync workforce ({status?.erpEmployeeCount} employees)
                        </button>
                    </div>
                )}
            </div>

            {showRemoteCfg && (
                <div className="bg-card border border-border rounded-2xl shadow-sm p-5 space-y-3">
                    <div className="flex items-center justify-between gap-2">
                        <div>
                            <h3 className="font-bold text-sm text-foreground">Remote Enterprise HRM Server Connection</h3>
                            <p className="text-xs text-muted-foreground">Point this ERP server to your Enterprise HRM cloud server over HTTPS (no code redeploy required).</p>
                        </div>
                    </div>
                    <div className="grid gap-3 sm:grid-cols-3">
                        <label className="text-xs font-semibold space-y-1">
                            <span>HRM Backend API URL</span>
                            <input value={remoteApiUrl} onChange={(e) => setRemoteApiUrl(e.target.value)} placeholder="https://enterprise-hrm-60450.azurewebsites.net" className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal" />
                        </label>
                        <label className="text-xs font-semibold space-y-1">
                            <span>HRM Frontend Portal URL</span>
                            <input value={remoteFrontUrl} onChange={(e) => setRemoteFrontUrl(e.target.value)} placeholder="https://hrm.fieldzenpro.com" className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal" />
                        </label>
                        <label className="text-xs font-semibold space-y-1">
                            <span>Server Bootstrap Key {status?.serverDefaultsConfigured ? "(optional override)" : ""}</span>
                            <input type="password" value={remoteBootstrapKey} onChange={(e) => setRemoteBootstrapKey(e.target.value)} placeholder={status?.serverDefaultsConfigured ? "Using server configured key" : "Paste IntegrationSettings:BootstrapKey"} className="w-full h-9 px-3 rounded-lg border border-border bg-background text-sm font-normal" />
                        </label>
                    </div>
                    <div className="flex justify-end">
                        <button type="button" onClick={connect} disabled={!!busy} className="px-4 py-2 bg-primary text-primary-foreground rounded-lg text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60">
                            {busy === "connect" ? <Loader2 size={14} className="animate-spin" /> : <Link2 size={14} />} Save &amp; Connect Remote HRM Server
                        </button>
                    </div>
                </div>
            )}

            {/* Pipeline + one-click workflow */}
            <div className="bg-card border border-border/50 rounded-2xl shadow-sm p-5">
                <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
                    <div>
                        <h2 className="font-bold text-foreground flex items-center gap-2"><Sparkles size={16} className="text-primary" /> See the whole flow in one click</h2>
                        <p className="text-sm text-muted-foreground">Runs a real payroll cycle end-to-end and shows each stage as it happens.</p>
                    </div>
                    <button onClick={runWorkflow} disabled={!!busy} className="px-5 py-2.5 bg-primary text-primary-foreground rounded-lg text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60">
                        {busy === "workflow" ? <Loader2 size={15} className="animate-spin" /> : <PlayCircle size={16} />} Run complete workflow
                    </button>
                </div>
                <div className="flex flex-wrap gap-x-5 gap-y-1 text-sm mb-4">
                    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={seedDemo} onChange={(e) => setSeedDemo(e.target.checked)} /> Add 3 sample staff if I have none</label>
                    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={withAdvance} onChange={(e) => setWithAdvance(e.target.checked)} /> Include a salary advance</label>
                    <label className="inline-flex items-center gap-2"><input type="checkbox" checked={autoRelease} onChange={(e) => setAutoRelease(e.target.checked)} /> Also release the payouts in Accounts</label>
                </div>
                <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {PIPELINE.map((p, i) => {
                        const st = workflow?.stages.find((x) => x.stage === i + 1);
                        const Icon = p.icon;
                        return (
                            <li key={p.title} className={`rounded-xl border p-3 ${st?.status === "failed" ? "border-red-300 bg-red-50" : st?.status === "done" ? "border-emerald-200 bg-emerald-50/50" : "border-border/60"}`}>
                                <div className="flex items-start gap-3">
                                    <div className="h-8 w-8 rounded-lg bg-secondary grid place-items-center shrink-0"><Icon size={16} /></div>
                                    <div className="min-w-0 flex-1">
                                        <div className="text-sm font-semibold flex items-center gap-1.5">
                                            <span className="text-muted-foreground">{i + 1}.</span> {p.title}
                                            {st?.status === "done" && <CheckCircle2 size={14} className="text-emerald-600" />}
                                            {st?.status === "failed" && <XCircle size={14} className="text-red-600" />}
                                            {st?.status === "skipped" && <CircleDashed size={14} className="text-muted-foreground" />}
                                            {busy === "workflow" && !st && <Loader2 size={13} className="animate-spin text-muted-foreground" />}
                                        </div>
                                        <div className="text-xs text-muted-foreground mt-0.5">{st ? st.detail.replace("(skipped) ", "") : p.hint}</div>
                                        {st && <div className="text-[11px] text-muted-foreground mt-1">{st.elapsedMs} ms</div>}
                                    </div>
                                </div>
                            </li>
                        );
                    })}
                </ol>
                {workflow?.success && (
                    <div className="mt-4 flex flex-wrap gap-2 text-sm">
                        <Link to="/accounts/arf-dashboard" className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted inline-flex items-center gap-1.5">Accounts payout queue <ArrowRight size={13} /></Link>
                        <Link to="/expenses" className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted inline-flex items-center gap-1.5">Expenses <ArrowRight size={13} /></Link>
                        <Link to="/payroll" className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted inline-flex items-center gap-1.5">Payslips <ArrowRight size={13} /></Link>
                        <Link to="/dashboard" className="px-3 py-1.5 rounded-lg border border-border hover:bg-muted inline-flex items-center gap-1.5">Executive dashboard <ArrowRight size={13} /></Link>
                    </div>
                )}
            </div>

            {/* KPI cards */}
            {s && s.voucherCount > 0 && (
                <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    {cards.map((c) => (
                        <div key={c.label} className="bg-card border border-border/50 rounded-2xl shadow-sm p-4">
                            <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{c.label}</div>
                            <div className="text-lg font-bold text-foreground mt-1 break-words">{c.value}</div>
                            <div className="text-xs text-muted-foreground mt-0.5">{c.sub}</div>
                        </div>
                    ))}
                </div>
            )}

            {/* Voucher register */}
            <div className="bg-card border border-border/50 rounded-2xl shadow-sm overflow-hidden">
                <div className="px-5 py-4 border-b border-border/60 flex items-center justify-between">
                    <h2 className="font-bold text-foreground">Journal vouchers &amp; payouts</h2>
                    <span className="text-xs text-muted-foreground">{status?.vouchers.length ?? 0} shown</span>
                </div>
                {(status?.vouchers.length ?? 0) === 0 ? (
                    <div className="p-10 text-center text-sm text-muted-foreground">
                        Nothing posted yet. Finalize a payroll run in HRM — or press <strong>Run complete workflow</strong> above.
                    </div>
                ) : (
                    <div className="divide-y divide-border/60">
                        {status!.vouchers.map((v) => (
                            <div key={v.id}>
                                <div className="px-5 py-3 flex flex-wrap items-center gap-x-4 gap-y-2">
                                    <button onClick={() => setExpanded(expanded === v.id ? null : v.id)} className="p-1 rounded hover:bg-muted" aria-label="Show journal lines">
                                        {expanded === v.id ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                                    </button>
                                    <div className="min-w-[150px]">
                                        <div className="font-semibold text-sm">{v.voucherNumber}</div>
                                        <div className="text-xs text-muted-foreground">{HRM_EVENT_LABELS[v.eventType] ?? v.eventType} · {v.hrmReferenceCode}</div>
                                    </div>
                                    <div className="flex-1 min-w-[180px] text-sm text-muted-foreground">{v.summaryDescription}</div>
                                    <div className="text-sm font-semibold">{money(v.netPayableAmount, v.currency)}</div>
                                    {v.linkedArfNumber && <Link to="/accounts/arf-dashboard" className="text-xs font-semibold px-2 py-0.5 rounded bg-secondary hover:bg-muted">{v.linkedArfNumber}</Link>}
                                    <StatusPill v={v} />
                                    {v.paymentStatus !== "DisbursedAndReconciled" && v.paymentStatus !== "SettledZeroNet" && v.linkedAmountRequestFormId && (
                                        <button onClick={() => setPayTarget(v)} className="px-3 py-1.5 bg-primary text-primary-foreground rounded-lg text-xs font-semibold">Release payment</button>
                                    )}
                                </div>
                                {v.paymentReference && <div className="px-14 pb-2 text-xs text-muted-foreground">Paid via {v.paymentReference}</div>}
                                {expanded === v.id && (
                                    <div className="px-5 pb-4 overflow-x-auto">
                                        <table className="w-full text-sm border border-border/60 rounded-lg overflow-hidden">
                                            <thead className="bg-muted/40 text-xs uppercase text-muted-foreground">
                                                <tr>
                                                    <th className="text-left px-3 py-2">Account</th><th className="text-left px-3 py-2">Cost center</th>
                                                    <th className="text-right px-3 py-2">Debit</th><th className="text-right px-3 py-2">Credit</th>
                                                </tr>
                                            </thead>
                                            <tbody>
                                                {v.lines.map((l, i) => (
                                                    <tr key={i} className="border-t border-border/50">
                                                        <td className="px-3 py-1.5"><span className="font-mono text-xs text-muted-foreground mr-2">{l.accountCode}</span>{l.accountName}</td>
                                                        <td className="px-3 py-1.5 text-muted-foreground">{l.costCenterOrDepartment ?? l.employeeName ?? "—"}</td>
                                                        <td className="px-3 py-1.5 text-right">{l.debit ? money(l.debit, v.currency) : ""}</td>
                                                        <td className="px-3 py-1.5 text-right">{l.credit ? money(l.credit, v.currency) : ""}</td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                            <tfoot className="border-t-2 border-border font-semibold">
                                                <tr>
                                                    <td className="px-3 py-2" colSpan={2}>Total {v.isBalanced ? <span className="text-emerald-600 text-xs ml-2">✓ balanced</span> : <span className="text-red-600 text-xs ml-2">out of balance</span>}</td>
                                                    <td className="px-3 py-2 text-right">{money(v.totalDebit, v.currency)}</td>
                                                    <td className="px-3 py-2 text-right">{money(v.totalCredit, v.currency)}</td>
                                                </tr>
                                            </tfoot>
                                        </table>
                                    </div>
                                )}
                            </div>
                        ))}
                    </div>
                )}
            </div>

            {payTarget && <ReleaseModal voucher={payTarget} onClose={() => setPayTarget(null)} onDone={async () => { setPayTarget(null); await load(); }} />}
        </div>
    );
}

function ReleaseModal({ voucher, onClose, onDone }: { voucher: HrmVoucher; onClose: () => void; onDone: () => void }) {
    const [mode, setMode] = useState<"Transfer" | "Cheque">("Transfer");
    const [ref, setRef] = useState("");
    const [chequeId, setChequeId] = useState<number | "">("");
    const [cheques, setCheques] = useState<{ id: number; chequeNumber: string; bankName: string; remainingBalance: number; isActive: boolean }[]>([]);
    const [saving, setSaving] = useState(false);
    const remaining = Math.max(0, voucher.netPayableAmount - voucher.disbursedAmount);

    useEffect(() => {
        apiClient.get("/Cheques").then((r) => setCheques((r.data as any[]).filter((c) => c.isActive))).catch(() => setCheques([]));
    }, []);

    const submit = async () => {
        if (mode === "Cheque" && !chequeId) { toast.error("Pick a cheque."); return; }
        setSaving(true);
        try {
            await hrmIntegrationService.disburse(voucher.id, { modeOfPayment: mode, bankReference: ref || undefined, chequeId: mode === "Cheque" ? Number(chequeId) : undefined });
            toast.success("Payment released — and HRM has been told.");
            onDone();
        } catch (e: any) {
            toast.error(errMsg(e, "Could not release the payment."));
        } finally { setSaving(false); }
    };

    return (
        <div className="fixed inset-0 z-[100] bg-black/50 flex items-center justify-center p-4" role="dialog" aria-modal="true">
            <div className="bg-background rounded-2xl shadow-2xl w-full max-w-md overflow-hidden">
                <div className="px-6 py-4 border-b border-border">
                    <h3 className="font-bold text-lg">Release payment</h3>
                    <p className="text-sm text-muted-foreground">{voucher.voucherNumber} · {voucher.linkedArfNumber}</p>
                </div>
                <div className="p-6 space-y-4">
                    <div className="rounded-xl bg-secondary p-4 text-center">
                        <div className="text-xs uppercase font-semibold text-muted-foreground">Amount to release</div>
                        <div className="text-2xl font-bold">{money(remaining, voucher.currency)}</div>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                        {(["Transfer", "Cheque"] as const).map((m) => (
                            <button key={m} type="button" onClick={() => setMode(m)} className={`py-2.5 rounded-lg border text-sm font-semibold ${mode === m ? "border-primary bg-primary/5 text-primary" : "border-border"}`}>
                                {m === "Transfer" ? "Bank transfer" : "Cheque"}
                            </button>
                        ))}
                    </div>
                    {mode === "Transfer" ? (
                        <input value={ref} onChange={(e) => setRef(e.target.value)} placeholder="Bank reference (optional)" className="w-full p-2.5 rounded-xl border border-input bg-background outline-none focus:ring-2 focus:ring-primary/20" />
                    ) : (
                        <select value={chequeId} onChange={(e) => setChequeId(e.target.value ? Number(e.target.value) : "")} className="w-full p-2.5 rounded-xl border border-input bg-background">
                            <option value="">Select a cheque…</option>
                            {cheques.map((c) => <option key={c.id} value={c.id}>#{c.chequeNumber} · {c.bankName} · {money(c.remainingBalance, voucher.currency)} left</option>)}
                        </select>
                    )}
                    <p className="text-xs text-muted-foreground">This records the payment on the Accounts ARF and marks the HRM record as paid, with this reference.</p>
                </div>
                <div className="px-6 py-4 bg-muted/30 border-t border-border flex justify-end gap-3">
                    <button onClick={onClose} className="px-4 py-2 border border-border rounded-lg text-sm font-medium hover:bg-muted">Cancel</button>
                    <button onClick={submit} disabled={saving} className="px-5 py-2 bg-primary text-primary-foreground rounded-lg text-sm font-semibold inline-flex items-center gap-2 disabled:opacity-60">
                        {saving && <Loader2 size={14} className="animate-spin" />} Release &amp; notify HRM
                    </button>
                </div>
            </div>
        </div>
    );
}
