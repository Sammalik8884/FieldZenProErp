import React from "react";
import { useNavigate } from "react-router-dom";
import { XCircle, ArrowLeft } from "lucide-react";

export const SubscriptionCancelPage: React.FC = () => {
    const navigate = useNavigate();

    return (
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#F8FAFC] p-4 dark:bg-[#141414]">
            <div
                className="w-full max-w-md rounded-lg border border-border bg-card p-8 text-center"
                style={{ boxShadow: "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px" }}
            >
                <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-lg bg-red-50 text-[#dc2626] dark:bg-red-950/40">
                    <XCircle className="h-8 w-8" />
                </div>

                <h1 className="mb-3 text-2xl font-semibold tracking-tight text-foreground">Checkout Canceled</h1>

                <p className="mb-8 text-sm text-muted-foreground">
                    Your subscription checkout was canceled. No charges were made to your account.
                </p>

                <button
                    onClick={() => navigate("/subscription/plans")}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-lg border border-[#101828] bg-transparent text-sm font-semibold uppercase tracking-[0.025em] text-foreground transition-colors hover:bg-secondary dark:border-white"
                >
                    <ArrowLeft className="h-4 w-4" />
                    View Plans Again
                </button>
            </div>
        </div>
    );
};
