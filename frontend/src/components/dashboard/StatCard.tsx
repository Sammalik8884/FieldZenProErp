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

const iconBoxMap: Record<string, { box: string; icon: string }> = {
    blue: { box: "bg-[#EFF6FF] border-[#BFDBFE]", icon: "text-[#1E3A8A]" },
    indigo: { box: "bg-[#EFF6FF] border-[#BFDBFE]", icon: "text-[#1E3A8A]" },
    emerald: { box: "bg-emerald-50 border-emerald-200", icon: "text-emerald-700" },
    amber: { box: "bg-amber-50 border-amber-200", icon: "text-amber-700" },
    rose: { box: "bg-rose-50 border-rose-200", icon: "text-rose-700" },
    violet: { box: "bg-indigo-50 border-indigo-200", icon: "text-indigo-700" },
    cyan: { box: "bg-sky-50 border-sky-200", icon: "text-sky-700" },
    orange: { box: "bg-orange-50 border-orange-200", icon: "text-orange-600" },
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
    const tone = iconBoxMap[accentColor] || iconBoxMap.blue;
    const valLen = String(value).length;

    const handleClick = () => {
        if (isActionable && href) {
            navigate(href);
        }
    };

    return (
        <div
            onClick={isActionable ? handleClick : undefined}
            className={`orderful-card p-4 sm:p-5 relative flex flex-col justify-between min-h-[128px] ${
                isActionable ? "cursor-pointer group" : ""
            }`}
        >
            <div className="flex items-start justify-between gap-3">
                <div className="min-w-0 flex-1">
                    <p className="text-[11px] font-bold uppercase tracking-[0.04em] text-muted-foreground mb-1.5 truncate">
                        {title}
                    </p>
                    <p
                        className={`font-extrabold tabular-nums tracking-[-0.025em] text-foreground leading-tight ${
                            valLen > 16
                                ? "text-base sm:text-lg"
                                : valLen > 12
                                ? "text-lg sm:text-xl"
                                : valLen > 9
                                ? "text-xl sm:text-2xl"
                                : "text-2xl sm:text-[26px]"
                        }`}
                    >
                        {value}
                    </p>
                </div>

                <div className={`h-9 w-9 rounded-lg border flex items-center justify-center shrink-0 ${tone.box}`}>
                    <Icon className={`h-4 w-4 ${tone.icon}`} />
                </div>
            </div>

            {(subtitle || (trend && trendLabel) || isActionable) && (
                <div className="mt-3 pt-2.5 border-t border-border/70 flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                        {trend && trendLabel && (
                            <span
                                className={`inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-md whitespace-nowrap shrink-0 ${
                                    trend === "up"
                                        ? "bg-emerald-50 text-emerald-700 border border-emerald-200"
                                        : trend === "down"
                                        ? "bg-rose-50 text-rose-700 border border-rose-200"
                                        : "bg-secondary text-slate-700 border border-border"
                                }`}
                            >
                                {trend === "up" ? (
                                    <TrendingUp className="h-3 w-3 shrink-0" />
                                ) : trend === "down" ? (
                                    <TrendingDown className="h-3 w-3 shrink-0" />
                                ) : (
                                    <Minus className="h-3 w-3 shrink-0" />
                                )}
                                <span>{trendLabel}</span>
                            </span>
                        )}
                        {subtitle && (
                            <span className="text-xs text-muted-foreground truncate" title={subtitle}>
                                {subtitle}
                            </span>
                        )}
                    </div>
                    {isActionable && (
                        <ArrowUpRight className="h-3.5 w-3.5 text-muted-foreground group-hover:text-primary transition-colors shrink-0" />
                    )}
                </div>
            )}
        </div>
    );
};
