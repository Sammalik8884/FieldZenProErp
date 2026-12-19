import React, { useEffect } from "react";
import { useNavigate, useSearchParams } from "react-router-dom";
import { CheckCircle2, ArrowRight } from "lucide-react";
import toast from "react-hot-toast";

export const SubscriptionSuccessPage: React.FC = () => {
    const navigate = useNavigate();
    const [searchParams] = useSearchParams();
    const sessionId = searchParams.get("session_id");

    useEffect(() => {
        if (sessionId) {
            toast.success("Subscription payment successful!");
        }
    }, [sessionId]);

    return (
        <div className="flex min-h-[100dvh] items-center justify-center bg-[#f5f5f5] p-4 dark:bg-[#141414]">
            <div
                className="w-full max-w-md rounded-lg border border-border bg-card p-8 text-center"
                style={{ boxShadow: "rgba(0, 0, 0, 0.1) 0px 1px 3px 0px, rgba(0, 0, 0, 0.1) 0px 1px 2px -1px" }}
            >
                <div className="mx-auto mb-6 flex h-16 w-16 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40">
                    <CheckCircle2 className="h-8 w-8" />
                </div>

                <h1 className="mb-3 text-2xl font-semibold tracking-tight text-foreground">Subscription Active</h1>

                <p className="mb-8 text-sm text-muted-foreground">
                    Thank you. Your account has been successfully upgraded and your new limits are instantly active.
                </p>

                <button
                    onClick={() => navigate("/dashboard")}
                    className="flex h-12 w-full items-center justify-center gap-2 rounded-lg bg-[#e42b0c] text-sm font-semibold uppercase tracking-[0.025em] text-white transition-colors hover:bg-[#c92409]"
                >
                    Go to Dashboard
                    <ArrowRight className="h-4 w-4" />
                </button>
            </div>
        </div>
    );
};
