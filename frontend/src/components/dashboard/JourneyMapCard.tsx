/**
 * Feature #19 — Cross-Channel Journey Mapping Card
 *
 * Shows customer journey paths, channel contributions, and drop-off points.
 */

import { useState } from 'react';
import {
  Route,
  ArrowRight,
  MapPin,
  CheckCircle2,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  Eye,
  MousePointerClick,
  ShoppingCart,
  Zap,
} from 'lucide-react';
import {
  useJourneyMap,
  type JourneyPath,
  type ChannelContribution,
  type JourneyInsight,
} from '@/api/dashboard';
import { tx } from '@/i18n/tx';

const interactionIcon: Record<string, typeof Eye> = {
  impression: Eye,
  click: MousePointerClick,
  visit: MapPin,
  conversion: ShoppingCart,
};

const severityConfig: Record<string, { color: string; bg: string; icon: typeof CheckCircle2 }> = {
  positive: { color: 'text-emerald-600', bg: 'bg-emerald-50', icon: CheckCircle2 },
  info: { color: 'text-blue-600', bg: 'bg-blue-50', icon: Zap },
  warning: { color: 'text-amber-600', bg: 'bg-amber-50', icon: AlertTriangle },
  critical: { color: 'text-red-600', bg: 'bg-red-50', icon: AlertTriangle },
};

function PathRow({ path }: { path: JourneyPath }) {
  const [open, setOpen] = useState(false);

  return (
    <div className={`border rounded-xl transition-colors ${open ? 'border-foreground/15' : ''}`}>
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-3 p-3 text-start hover:bg-muted/30 rounded-xl transition-colors">
        <div className="w-7 h-7 rounded-lg bg-teal-50 flex items-center justify-center shrink-0">
          <Route className="w-4.5 h-4.5 text-teal-600" />
        </div>
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-foreground truncate">{path.path_name}</span>
            <span className="text-[10px] font-bold px-1.5 py-0.5 rounded bg-teal-50 text-teal-600">
              {tx('{{frequency}}% of journeys', { frequency: path.frequency.toFixed(0) })}
            </span>
          </div>
          <div className="flex gap-3 mt-0.5 text-xs text-muted-foreground">
            <span>{tx('{{count}} touchpoints', { count: path.touchpoints.length })}</span>
            <span>{tx('{{avg_days_to_convert}}d avg', { avg_days_to_convert: path.avg_days_to_convert.toFixed(1) })}</span>
            <span>{tx('{{conversion_rate}}% CVR', { conversion_rate: path.conversion_rate.toFixed(1) })}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className="text-sm font-bold text-foreground">{path.avg_conversions.toLocaleString()}</span>
          <span className="text-[10px] text-muted-foreground/50">{tx('conv')}</span>
          {open ? <ChevronDown className="w-4 h-4 text-muted-foreground/50" /> : <ChevronRight className="rtl-flip w-4 h-4 text-muted-foreground/50" />}
        </div>
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 border-t border">
          <div className="flex items-center gap-1 py-3 overflow-x-auto">
            {path.touchpoints.map((tp, i) => {
              const TpIcon = interactionIcon[tp.interaction_type] || Eye;
              const isLast = i === path.touchpoints.length - 1;
              return (
                <div key={i} className="flex items-center gap-1 shrink-0">
                  <div className="flex flex-col items-center gap-1">
                    <div className={`w-7 h-7 flex-shrink-0 rounded-lg flex items-center justify-center ${tp.interaction_type === 'conversion' ? 'bg-emerald-50' : 'bg-muted/30'}`}>
                      <TpIcon className={`w-4.5 h-4.5 ${tp.interaction_type === 'conversion' ? 'text-emerald-600' : 'text-muted-foreground/50'}`} />
                    </div>
                    <span className="text-[10px] font-bold text-muted-foreground">{tp.platform.slice(0, 6)}</span>
                    <span className="text-[9px] text-muted-foreground/50 capitalize">{tx(tp.interaction_type)}</span>
                    {tp.drop_off_rate > 0 && (
                      <span className="text-[9px] text-red-400">-{tp.drop_off_rate.toFixed(0)}%</span>
                    )}
                  </div>
                  {!isLast && (
                    <div className="flex flex-col items-center mx-1">
                      <ArrowRight className="rtl-flip w-3.5 h-3.5 text-muted-foreground/30" />
                      {tp.avg_time_to_next && (
                        <span className="text-[9px] text-muted-foreground/50 mt-0.5">{tp.avg_time_to_next}</span>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
          <div className="flex gap-4 text-xs text-muted-foreground mt-2 pt-2 border-t border">
            <span>{tx('${{avg_revenue_per_journey}} avg rev', { avg_revenue_per_journey: path.avg_revenue_per_journey.toFixed(0) })}</span>
            <span>{tx('{{avg_days_to_convert}} days avg', { avg_days_to_convert: path.avg_days_to_convert.toFixed(1) })}</span>
            <span>{tx('{{conversion_rate}}% CVR', { conversion_rate: path.conversion_rate.toFixed(1) })}</span>
          </div>
        </div>
      )}
    </div>
  );
}

function ContributionRow({ cc }: { cc: ChannelContribution }) {
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl border">
      <div className="w-6 h-6 rounded-lg bg-muted/30 flex items-center justify-center shrink-0">
        <MapPin className="w-4 h-4 text-muted-foreground/50" />
      </div>
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm text-foreground">{cc.platform}</div>
        <div className="flex gap-2 mt-1">
          <div className="flex-1">
            <div className="text-[10px] text-muted-foreground/50 mb-0.5">{tx('First Touch')}</div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div className="h-full rounded-full bg-blue-500" style={{ width: `${cc.first_touch_pct}%` }} />
            </div>
          </div>
          <div className="flex-1">
            <div className="text-[10px] text-muted-foreground/50 mb-0.5">{tx('Assist')}</div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div className="h-full rounded-full bg-amber-500" style={{ width: `${cc.assist_pct}%` }} />
            </div>
          </div>
          <div className="flex-1">
            <div className="text-[10px] text-muted-foreground/50 mb-0.5">{tx('Last Touch')}</div>
            <div className="h-1.5 bg-muted rounded-full overflow-hidden">
              <div className="h-full rounded-full bg-emerald-500" style={{ width: `${cc.last_touch_pct}%` }} />
            </div>
          </div>
        </div>
      </div>
      <div className="text-end shrink-0">
        <div className="text-xs text-muted-foreground/50">{tx('Avg Position')}</div>
        <div className="text-sm font-bold text-foreground">{cc.avg_position.toFixed(1)}</div>
      </div>
    </div>
  );
}

function InsightRow({ insight }: { insight: JourneyInsight }) {
  const cfg = severityConfig[insight.severity] || severityConfig.info;
  const Icon = cfg.icon;
  return (
    <div className="flex items-start gap-3 p-3 rounded-xl border">
      <div className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${cfg.bg}`}>
        <Icon className={`w-4 h-4 ${cfg.color}`} />
      </div>
      <div className="flex-1">
        <div className="text-sm font-semibold text-foreground">{tx(insight.title)}</div>
        <div className="text-xs text-muted-foreground mt-0.5">{tx(insight.description)}</div>
      </div>
      {insight.action_label && (
        <span className={`text-[10px] font-bold uppercase px-2 py-1 rounded-lg shrink-0 ${cfg.bg} ${cfg.color}`}>
          {insight.action_label}
        </span>
      )}
    </div>
  );
}

type TabKey = 'paths' | 'channels' | 'insights';

export function JourneyMapCard() {
  const { data, isLoading, error } = useJourneyMap();
  const [tab, setTab] = useState<TabKey>('paths');

  if (isLoading) {
    return (
      <div className="rounded-xl border bg-card p-6 animate-pulse">
        <div className="h-6 bg-muted rounded w-48 mb-4" />
        <div className="h-20 bg-muted/30 rounded-xl" />
      </div>
    );
  }

  if (error || !data) return null;

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'paths', label: 'Journeys', count: data.top_paths.length },
    { key: 'channels', label: 'Channel Mix', count: data.channel_contributions.length },
    { key: 'insights', label: 'Insights', count: data.insights.length },
  ];

  return (
    <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
      <div className="px-6 pt-5 pb-4 border-b border">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 flex-shrink-0 rounded-lg bg-teal-50 flex items-center justify-center">
              <Route className="w-5 h-5 text-teal-600" />
            </div>
            <div>
              <h3 className="font-semibold text-foreground">{tx('Journey Mapping')}</h3>
              <p className="text-xs text-muted-foreground mt-0.5">{tx(data.summary)}</p>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mt-4">
          <div className="bg-muted/30 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-muted-foreground/50">{tx('Avg Touchpoints')}</div>
            <div className="text-lg font-bold text-foreground">{data.avg_touchpoints.toFixed(1)}</div>
          </div>
          <div className="bg-muted/30 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-muted-foreground/50">{tx('Days to Convert')}</div>
            <div className="text-lg font-bold text-foreground">{data.avg_days_to_convert.toFixed(1)}</div>
          </div>
          <div className="bg-muted/30 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-muted-foreground/50">{tx('Entry Channel')}</div>
            <div className="text-sm font-bold text-blue-600 truncate">{data.top_entry_channel}</div>
          </div>
          <div className="bg-muted/30 rounded-xl p-3">
            <div className="text-[10px] font-bold uppercase text-muted-foreground/50">{tx('Closing Channel')}</div>
            <div className="text-sm font-bold text-emerald-600 truncate">{data.top_closing_channel}</div>
          </div>
        </div>
      </div>

      <div className="flex border-b border px-6">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === t.key ? 'border-teal-600 text-teal-600' : 'border-transparent text-muted-foreground/50 hover:text-muted-foreground'
            }`}
          >
            {tx(t.label)}
            {t.count !== undefined && <span className="ms-1 text-[10px] text-muted-foreground/50">({t.count})</span>}
          </button>
        ))}
      </div>

      <div className="p-4 space-y-2 max-h-[30rem] overflow-y-auto">
        {tab === 'paths' && data.top_paths.map((p, i) => <PathRow key={p.path_id || i} path={p} />)}
        {tab === 'channels' && data.channel_contributions.map((c, i) => <ContributionRow key={c.platform || i} cc={c} />)}
        {tab === 'insights' && data.insights.map((ins, i) => <InsightRow key={`${ins.title}-${i}`} insight={ins} />)}
      </div>
    </div>
  );
}
