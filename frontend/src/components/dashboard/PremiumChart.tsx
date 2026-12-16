import React, { useState } from "react";
import {
    LineChart,
    Line,
    BarChart,
    Bar,
    AreaChart,
    Area,
    PieChart,
    Pie,
    Cell,
    XAxis,
    YAxis,
    CartesianGrid,
    Tooltip,
    Legend,
    ResponsiveContainer,
} from "recharts";
import { BarChart2, TrendingUp, Activity, PieChart as PieIcon } from "lucide-react";

export type ChartDataPoint = { name: string; value: number; secondaryValue?: number };
export type ChartType = "line" | "bar" | "area" | "pie";

interface PremiumChartProps {
    title: string;
    subtitle?: string;
    data: ChartDataPoint[];
    defaultType?: ChartType;
    color?: string;
    secondaryColor?: string;
    allowedTypes?: ChartType[];
    valuePrefix?: string;
    valueSuffix?: string;
    height?: number;
}

/* Orderful Industrial Command Deck Chart Palette */
const PIE_COLORS = ["#e42b0c", "#101828", "#364153", "#676767", "#16a34a", "#d97706", "#2563eb"];

const CustomTooltip = ({ active, payload, label, valuePrefix = "", valueSuffix = "" }: any) => {
    if (!active || !payload?.length) return null;
    return (
        <div className="bg-card border border-border rounded-lg px-3.5 py-2.5 elevation-2 text-xs">
            <p className="text-muted-foreground font-semibold uppercase tracking-[0.03em] mb-1">
                {label}
            </p>
            {payload.map((p: any, i: number) => (
                <p key={i} className="font-bold text-sm text-foreground tabular-nums">
                    {valuePrefix}
                    {typeof p.value === "number"
                        ? p.value.toLocaleString(undefined, { maximumFractionDigits: 0 })
                        : p.value}
                    {valueSuffix}
                </p>
            ))}
        </div>
    );
};

const CustomPieTooltip = ({ active, payload, valuePrefix = "", valueSuffix = "" }: any) => {
    if (!active || !payload?.length) return null;
    const item = payload[0];
    return (
        <div className="bg-card border border-border rounded-lg px-3.5 py-2.5 elevation-2 text-xs">
            <p className="text-muted-foreground font-semibold">{item.name}</p>
            <p className="font-bold text-base text-foreground tabular-nums mt-0.5">
                {valuePrefix}
                {Number(item.value).toLocaleString(undefined, { maximumFractionDigits: 0 })}
                {valueSuffix}
            </p>
        </div>
    );
};

export const PremiumChart: React.FC<PremiumChartProps> = ({
    title,
    subtitle,
    data,
    defaultType = "area",
    color = "#e42b0c",
    allowedTypes = ["line", "bar", "area"],
    valuePrefix = "",
    valueSuffix = "",
    height = 240,
}) => {
    const [chartType, setChartType] = useState<ChartType>(defaultType);

    const chartData = data.map((d) => ({ name: d.name, value: d.value, secondary: d.secondaryValue }));
    const gradId = `grad-${title.replace(/[^a-zA-Z0-9]/g, "-")}`;

    const typeConfig: Record<ChartType, { icon: React.ReactNode; label: string }> = {
        line: { icon: <TrendingUp size={12} />, label: "Line" },
        bar: { icon: <BarChart2 size={12} />, label: "Bar" },
        area: { icon: <Activity size={12} />, label: "Area" },
        pie: { icon: <PieIcon size={12} />, label: "Pie" },
    };

    const renderChart = () => {
        const commonProps = {
            data: chartData,
            margin: { top: 6, right: 10, left: -10, bottom: 0 },
        };
        const xAxis = (
            <XAxis
                dataKey="name"
                tick={{ fontSize: 11, fill: "#676767" }}
                axisLine={false}
                tickLine={false}
            />
        );
        const yAxis = (
            <YAxis
                tick={{ fontSize: 11, fill: "#676767" }}
                axisLine={false}
                tickLine={false}
                width={76}
                tickFormatter={(v) => `${valuePrefix}${Number(v).toLocaleString()}`}
            />
        );
        const grid = (
            <CartesianGrid strokeDasharray="3 3" stroke="hsl(var(--border))" strokeOpacity={0.7} />
        );
        const tooltip = (
            <Tooltip content={<CustomTooltip valuePrefix={valuePrefix} valueSuffix={valueSuffix} />} />
        );

        if (chartType === "pie") {
            return (
                <PieChart>
                    <Pie
                        data={chartData}
                        dataKey="value"
                        nameKey="name"
                        cx="50%"
                        cy="50%"
                        outerRadius={height / 2 - 20}
                        innerRadius={height / 2 - 56}
                        paddingAngle={2}
                    >
                        {chartData.map((_, i) => (
                            <Cell key={i} fill={PIE_COLORS[i % PIE_COLORS.length]} />
                        ))}
                    </Pie>
                    <Tooltip
                        content={
                            <CustomPieTooltip valuePrefix={valuePrefix} valueSuffix={valueSuffix} />
                        }
                    />
                    <Legend
                        formatter={(v) => (
                            <span style={{ fontSize: 11, color: "#676767" }}>{v}</span>
                        )}
                    />
                </PieChart>
            );
        }

        if (chartType === "bar") {
            return (
                <BarChart {...commonProps}>
                    {grid}
                    {xAxis}
                    {yAxis}
                    {tooltip}
                    <Bar dataKey="value" fill={color} radius={[4, 4, 0, 0]} />
                </BarChart>
            );
        }

        if (chartType === "line") {
            return (
                <LineChart {...commonProps}>
                    {grid}
                    {xAxis}
                    {yAxis}
                    {tooltip}
                    <Line
                        type="monotone"
                        dataKey="value"
                        stroke={color}
                        strokeWidth={2}
                        dot={{ fill: color, r: 3, strokeWidth: 0 }}
                        activeDot={{ r: 5 }}
                    />
                </LineChart>
            );
        }

        return (
            <AreaChart {...commonProps}>
                <defs>
                    <linearGradient id={gradId} x1="0" y1="0" x2="0" y2="1">
                        <stop offset="5%" stopColor={color} stopOpacity={0.18} />
                        <stop offset="95%" stopColor={color} stopOpacity={0} />
                    </linearGradient>
                </defs>
                {grid}
                {xAxis}
                {yAxis}
                {tooltip}
                <Area
                    type="monotone"
                    dataKey="value"
                    stroke={color}
                    strokeWidth={2}
                    fill={`url(#${gradId})`}
                    dot={{ fill: color, r: 2.5, strokeWidth: 0 }}
                    activeDot={{ r: 4.5 }}
                />
            </AreaChart>
        );
    };

    return (
        <div className="orderful-card p-5">
            <div className="flex items-start justify-between gap-3 mb-4">
                <div className="min-w-0">
                    <h3 className="font-bold text-foreground text-sm tracking-[-0.015em]">{title}</h3>
                    {subtitle && (
                        <p className="text-xs text-muted-foreground mt-0.5 truncate">{subtitle}</p>
                    )}
                </div>
                <div className="flex items-center bg-background border border-border rounded-lg p-0.5 gap-0.5 shrink-0">
                    {allowedTypes.map((t) => (
                        <button
                            key={t}
                            type="button"
                            onClick={() => setChartType(t)}
                            className={`flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                                chartType === t
                                    ? "bg-[#1f1f1f] text-white dark:bg-white dark:text-[#101828]"
                                    : "text-muted-foreground hover:text-foreground"
                            }`}
                        >
                            {typeConfig[t].icon}
                            <span className="hidden sm:inline">{typeConfig[t].label}</span>
                        </button>
                    ))}
                </div>
            </div>
            <ResponsiveContainer width="100%" height={height}>
                {renderChart()}
            </ResponsiveContainer>
        </div>
    );
};
