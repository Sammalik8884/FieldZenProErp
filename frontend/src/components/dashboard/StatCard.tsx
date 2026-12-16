import React from "react";
import { useNavigate } from "react-router-dom";
import { LucideIcon, TrendingUp, TrendingDown, Minus, ArrowUpRight } from "lucide-react";

interface StatCardProps {
    title: string;
    value: string | number;
    subtitle?: string;
    icon: LucideIcon;
    href?: string;
    trend?: "up" | "down" | "neutral";
    trendLabel?: string;
    accentColor?: string;
}

const iconToneMap: Record<string, string> = {
    blue: "text-slate-700 dark:text-slate-200",
    indigo: "text-slate-700 dark:text-slate-200",
    emerald: "text-emerald-700 dark:text-emerald-400",
    amber: "text-amber-700 dark:text-amber-400",
    rose: "text-[#dc2626] dark:text-red-400",
    violet: "text-slate-700 dark:text-slate-200",
    cyan: "text-slate-700 dark:text-slate-200",
    orange: "text-[#e42b0c]",
};

export const StatCard: React.FC<StatCardProps> = ({
    title,
    value,
    subtitle,
    icon: Icon,
    href,
    trend,
    trendLabel,
    accentColor = "blue",
}) => {
    const navigate = useNavigate();
    const isActionable = Boolean(href && href !== "#");
    const iconTone = iconToneMap[accentColor] || "text-foreground";
    const valLen = String(value).length;

    const handleClick = () => {
        if (isActionable && href) {
            navigate(href);
        }
    };

    return (
        <div
            onClick={isActionable ? handleClick : undefined}
            className={`orderful-card p-4 sm:p-5 relative flex flex-col justify-between ${
                isActionable ? "cursor-pointer group" : ""
            }`}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-semibold uppercase tracking-[0.04em] text-muted-foreground mb-1.5">
                        {title}
                    </p>
                    <p
                        className={`font-bold tabular-nums tracking-[-0.025em] text-foreground leading-tight ${
                            valLen > 15
                                ? "text-base"
                                : valLen > 12
                                ? "text-lg"
                                : valLen > 9
                                ? "text-xl"
                                : "text-2xl sm:text-[26px]"
                        }`}
                    >
                        {value}
                    </p>
                </div>

                <div className="h-9 w-9 rounded-lg bg-background border border-border flex items-center justify-center shrink-0">
                    <Icon className={`h-4 w-4 ${iconTone}`} />
                </div>
            </div>

            {(subtitle || (trend && trendLabel) || isActionable) && (
                <div className="mt-3 pt-2.5 border-t border-border/60 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                        {trend && trendLabel && (
                            <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-1.5 py-0.5 rounded ${
                                    trend === "up"
                                        ? "bg-emerald-500/10 text-emerald-700 dark:text-emerald-400"
                                        : trend === "down"
                                        ? "bg-destructive/10 text-destructive"
                                        : "bg-secondary text-muted-foreground"
                                }`}
                            >
                                {trend === "up" ? (
                                    <TrendingUp className="h-3 w-3" />
                                ) : trend === "down" ? (
                                    <TrendingDown className="h-3 w-3" />
                                ) : (
                                    <Minus className="h-3 w-3" />
                                )}
                                <span>{trendLabel}</span>
                            </span>
                        )}
                        {subtitle && (
                            <span className="text-xs text-muted-foreground truncate">{subtitle}</span>
                        )}
                    </div>
                    {isActionable && (
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-foreground transition-colors shrink-0" />
                    )}
                </div>
            )}
        </div>
    );
};
