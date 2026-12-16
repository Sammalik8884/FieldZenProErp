import React, { useEffect } from "react";
import { AlertTriangle, Info, X, Loader2 } from "lucide-react";

export interface ConfirmDialogProps {
    open: boolean;
    title: string;
    description: React.ReactNode;
    confirmLabel?: string;
    cancelLabel?: string;
    variant?: "primary" | "destructive" | "warning";
    loading?: boolean;
    onConfirm: () => void;
    onCancel: () => void;
    children?: React.ReactNode;
}

export const ConfirmDialog: React.FC<ConfirmDialogProps> = ({
    open,
    title,
    description,
    confirmLabel = "Confirm",
    cancelLabel = "Cancel",
    variant = "primary",
    loading = false,
    onConfirm,
    onCancel,
    children,
}) => {
    useEffect(() => {
        if (!open) return;
        const onKeyDown = (e: KeyboardEvent) => {
            if (e.key === "Escape" && !loading) {
                e.preventDefault();
                onCancel();
            }
        };
        window.addEventListener("keydown", onKeyDown);
        return () => window.removeEventListener("keydown", onKeyDown);
    }, [open, loading, onCancel]);

    if (!open) return null;

    const isDestructive = variant === "destructive";
    const isWarning = variant === "warning";

    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/45 backdrop-blur-[2px]"
            onMouseDown={(e) => {
                if (e.target === e.currentTarget && !loading) onCancel();
            }}
            role="dialog"
            aria-modal="true"
            aria-labelledby="orderful-confirm-title"
        >
            <div className="bg-card text-card-foreground w-full max-w-md rounded-lg border border-border elevation-2 overflow-hidden">
                <div className="p-5">
                    <div className="flex items-start justify-between gap-3">
                        <div className="flex items-center gap-3 min-w-0">
                            <div
                                className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${
                                    isDestructive
                                        ? "bg-destructive/10 border-destructive/25 text-destructive"
                                        : isWarning
                                        ? "bg-amber-500/10 border-amber-500/25 text-amber-600 dark:text-amber-400"
                                        : "bg-primary/10 border-primary/25 text-primary"
                                }`}
                            >
                                {isDestructive || isWarning ? (
                                    <AlertTriangle className="h-4 w-4" />
                                ) : (
                                    <Info className="h-4 w-4" />
                                )}
                            </div>
                            <h2
                                id="orderful-confirm-title"
                                className="text-base font-bold tracking-[-0.015em] text-foreground truncate"
                            >
                                {title}
                            </h2>
                        </div>
                        <button
                            type="button"
                            onClick={onCancel}
                            disabled={loading}
                            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
                            aria-label="Close dialog"
                        >
                            <X className="h-4 w-4" />
                        </button>
                    </div>

                    <div className="mt-3 text-sm text-muted-foreground leading-relaxed">
                        {description}
                    </div>

                    {children && <div className="mt-4">{children}</div>}
                </div>

                <div className="px-5 py-3 bg-background/70 border-t border-border flex items-center justify-end gap-2">
                    <button
                        type="button"
                        onClick={onCancel}
                        disabled={loading}
                        className="h-9 px-3.5 text-xs font-semibold rounded-lg border border-input bg-card text-foreground hover:bg-secondary transition-colors disabled:opacity-50"
                    >
                        {cancelLabel}
                    </button>
                    <button
                        type="button"
                        onClick={onConfirm}
                        disabled={loading}
                        className={`h-9 px-4 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors disabled:opacity-50 ${
                            isDestructive
                                ? "bg-destructive text-destructive-foreground hover:bg-destructive/90"
                                : isWarning
                                ? "bg-amber-600 text-white hover:bg-amber-700"
                                : "btn-vermillion"
                        }`}
                    >
                        {loading && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                        <span>{confirmLabel}</span>
                    </button>
                </div>
            </div>
        </div>
    );
};
