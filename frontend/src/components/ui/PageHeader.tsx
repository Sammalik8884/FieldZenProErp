import React from "react";

export interface PageHeaderProps {
    eyebrow?: string;
    title: string;
    subtitle?: string;
    count?: number | string;
    actions?: React.ReactNode;
    className?: string;
}

export const PageHeader: React.FC<PageHeaderProps> = ({
    eyebrow,
    title,
    subtitle,
    count,
    actions,
    className = "",
}) => {
    return (
        <div
            className={`flex flex-col sm:flex-row sm:items-end sm:justify-between gap-4 pb-5 border-b border-border ${className}`}
        >
            <div className="min-w-0">
                {eyebrow && (
                    <div className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground mb-1">
                        {eyebrow}
                    </div>
                )}
                <div className="flex items-center gap-2.5 flex-wrap">
                    <h1 className="text-2xl sm:text-[26px] font-bold tracking-[-0.025em] text-foreground leading-tight">
                        {title}
                    </h1>
                    {count !== undefined && count !== null && (
                        <span className="inline-flex items-center px-2 py-0.5 rounded-lg text-xs font-semibold bg-secondary text-foreground border border-border">
                            {count}
                        </span>
                    )}
                </div>
                {subtitle && (
                    <p className="text-sm text-muted-foreground mt-1 max-w-2xl">{subtitle}</p>
                )}
            </div>
            {actions && (
                <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div>
            )}
        </div>
    );
};
