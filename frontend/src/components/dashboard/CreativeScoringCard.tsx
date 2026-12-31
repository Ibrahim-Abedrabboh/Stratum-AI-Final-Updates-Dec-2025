/**
 * Feature #14 — Campaign Creative Scoring Card
 *
 * Grades creatives A-F, detects fatigue, identifies winners vs underperformers.
 */

import { useState } from 'react';
import {
  Palette,
  Trophy,
  AlertTriangle,
  ChevronDown,
  ChevronRight,
  CheckCircle2,
  Zap,
  BarChart3,
  RefreshCw,
  Pause,
} from 'lucide-react';
import {
  useCreativeScoring,
  type CreativeScore,
  type PlatformCreativeSummary,
  type CreativeInsight,
} from '@/api/dashboard';
import { tx } from '@/i18n/tx';

const gradeConfig: Record<string, { color: string; bg: string; ring: string }> = {
  A: { color: 'text-emerald-600', bg: 'bg-emerald-50', ring: 'stroke-emerald-500' },
  B: { color: 'text-blue-600', bg: 'bg-blue-50', ring: 'stroke-blue-500' },
  C: { color: 'text-amber-600', bg: 'bg-amber-50', ring: 'stroke-amber-500' },
  D: { color: 'text-orange-600', bg: 'bg-orange-50', ring: 'stroke-orange-500' },
  F: { color: 'text-red-600', bg: 'bg-red-50', ring: 'stroke-red-500' },
};

const statusConfig: Record<string, { color: string; bg: string; label: string; icon: typeof Trophy }> = {
  winner: { color: 'text-emerald-600', bg: 'bg-emerald-50', label: 'Winner', icon: Trophy },
  active: { color: 'text-blue-600', bg: 'bg-blue-50', label: 'Active', icon: Zap },
  underperforming: { color: 'text-red-600', bg: 'bg-red-50', label: 'Underperforming', icon: Pause },
  fatigued: { color: 'text-amber-600', bg: 'bg-amber-50', label: 'Fatigued', icon: RefreshCw },
  new: { color: 'text-muted-foreground', bg: 'bg-muted/30', label: 'New', icon: Zap },
};

const severityConfig: Record<string, { color: string; bg: string; icon: typeof CheckCircle2 }> = {
  positive: { color: 'text-emerald-600', bg: 'bg-emerald-50', icon: CheckCircle2 },
  info: { color: 'text-blue-600', bg: 'bg-blue-50', icon: BarChart3 },
  warning: { color: 'text-amber-600', bg: 'bg-amber-50', icon: AlertTriangle },
  critical: { color: 'text-red-600', bg: 'bg-red-50', icon: AlertTriangle },
};

function GradeBadge({ grade, size = 'md' }: { grade: string; size?: 'sm' | 'md' }) {
  const cfg = gradeConfig[grade] || gradeConfig.C;
  const sz = size === 'sm' ? 'w-6 h-6 text-sm' : 'w-12 h-12 text-xl';
  return (
    <div className={`${sz} rounded-xl ${cfg.bg} ${cfg.color} font-black flex items-center justify-center`}>
      {grade}
    </div>
  );
}

function ScoreBar({ label, score, color }: { label: string; score: number; color: string }) {
  return (
    <div>
      <div className="flex justify-between text-[10px] mb-1">
        <span className="text-muted-foreground/50 uppercase font-bold">{tx(label)}</span>
        <span className="font-bold text-muted-foreground">{score.toFixed(0)}</span>
      </div>
      <div className="h-1.5 bg-muted rounded-full overflow-hidden">
        <div className={`h-full rounded-full ${color}`} style={{ width: `${Math.min(score, 100)}%` }} />
      </div>
    </div>
  );
}

function CreativeRow({ creative }: { creative: CreativeScore }) {
  const [open, setOpen] = useState(false);
  const gcfg = gradeConfig[creative.grade] || gradeConfig.C;
  const scfg = statusConfig[creative.status] || statusConfig.active;
  const StatusIcon = scfg.icon;

  return (
    <div className={`border rounded-xl transition-colors ${open ? 'border-foreground/15' : ''}`}>
      <button onClick={() => setOpen(!open)} className="w-full flex items-center gap-3 p-3 text-start hover:bg-muted/30 rounded-xl transition-colors">
        <GradeBadge grade={creative.grade} size="sm" />
        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2">
            <span className="font-semibold text-sm text-foreground truncate">{creative.campaign_name}</span>
            <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded flex items-center gap-1 ${scfg.bg} ${scfg.color}`}>
              <StatusIcon className="w-3 h-3" />{tx(scfg.label)}
            </span>
          </div>
          <div className="flex gap-3 mt-0.5 text-xs text-muted-foreground">
            <span>{creative.platform}</span>
            <span>{tx('{{roas}}x ROAS', { roas: creative.roas.toFixed(1) })}</span>
            <span>{tx('{{ctr}}% CTR', { ctr: creative.ctr.toFixed(2) })}</span>
          </div>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <span className={`text-sm font-bold ${gcfg.color}`}>{creative.overall_score.toFixed(0)}</span>
          {open ? <ChevronDown className="w-4 h-4 text-muted-foreground/50" /> : <ChevronRight className="rtl-flip w-4 h-4 text-muted-foreground/50" />}
        </div>
      </button>
      {open && (
        <div className="px-4 pb-4 pt-1 border-t border space-y-3">
          <div className="grid grid-cols-2 gap-3">
            <ScoreBar label={tx('CTR')} score={creative.ctr_score} color="bg-blue-500" />
            <ScoreBar label={tx('CVR')} score={creative.cvr_score} color="bg-indigo-500" />
            <ScoreBar label={tx('ROAS')} score={creative.roas_score} color="bg-emerald-500" />
            <ScoreBar label={tx('CPA')} score={creative.cpa_score} color="bg-purple-500" />
          </div>
          {creative.fatigue_level !== 'none' && (
            <div className="flex items-center gap-2 text-xs">
              <RefreshCw className="w-3.5 h-3.5 text-amber-500" />
              <span className="text-amber-600 font-semibold">{tx('Fatigue: {{fatigue_level}} ({{fatigue_score}}%)', { fatigue_level: tx(creative.fatigue_level), fatigue_score: creative.fatigue_score.toFixed(0) })}</span>
            </div>
          )}
          <div className="flex gap-4 text-xs text-muted-foreground">
            <span>{tx('${{spend}} spend', { spend: creative.spend.toLocaleString(undefined, { maximumFractionDigits: 0 }) })}</span>
            <span>{tx('{{conversions}} conv', { conversions: creative.conversions.toLocaleString() })}</span>
            <span>{tx('{{days_running}}d running', { days_running: creative.days_running })}</span>
          </div>
          <div className="text-xs text-muted-foreground bg-muted/30 rounded-lg px-3 py-2 italic">
            {tx(creative.recommendation)}
          </div>
        </div>
      )}
    </div>
  );
}

function PlatformSummaryRow({ ps }: { ps: PlatformCreativeSummary }) {
  const grade = ps.avg_score >= 80 ? 'A' : ps.avg_score >= 65 ? 'B' : ps.avg_score >= 50 ? 'C' : ps.avg_score >= 35 ? 'D' : 'F';
  const cfg = gradeConfig[grade];
  return (
    <div className="flex items-center gap-3 p-3 rounded-xl border">
      <GradeBadge grade={grade} size="sm" />
      <div className="flex-1 min-w-0">
        <div className="font-semibold text-sm text-foreground">{ps.platform}</div>
        <div className="flex gap-3 text-xs text-muted-foreground mt-0.5">
          <span>{tx('{{total_creatives}} creatives', { total_creatives: ps.total_creatives })}</span>
          <span className="text-emerald-600">{tx('{{winners}} winner{{s}}', { winners: ps.winners, s: ps.winners !== 1 ? 's' : '' })}</span>
          {ps.fatigued > 0 && <span className="text-amber-600">{tx('{{fatigued}} fatigued', { fatigued: ps.fatigued })}</span>}
        </div>
      </div>
      <div className="text-end">
        <div className={`text-sm font-bold ${cfg.color}`}>{ps.avg_score.toFixed(0)}</div>
        <div className="text-[10px] text-muted-foreground/50">{tx('avg score')}</div>
      </div>
    </div>
  );
}

function InsightRow({ insight }: { insight: CreativeInsight }) {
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

type TabKey = 'creatives' | 'platforms' | 'insights';

export function CreativeScoringCard() {
  const { data, isLoading, error } = useCreativeScoring();
  const [tab, setTab] = useState<TabKey>('creatives');

  if (isLoading) {
    return (
      <div className="rounded-xl border bg-card p-6 animate-pulse">
        <div className="h-6 bg-muted rounded w-48 mb-4" />
        <div className="h-20 bg-muted/30 rounded-xl" />
      </div>
    );
  }

  if (error || !data) return null;

  const gcfg = gradeConfig[data.overall_grade] || gradeConfig.C;

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: 'creatives', label: 'Creatives', count: data.total_creatives },
    { key: 'platforms', label: 'By Platform', count: data.platform_summaries.length },
    { key: 'insights', label: 'Insights', count: data.insights.length },
  ];

  return (
    <div className="rounded-xl border bg-card shadow-sm overflow-hidden">
      <div className="px-6 pt-5 pb-4 border-b border">
        <div className="flex items-start justify-between">
          <div className="flex items-center gap-3">
            <div className="w-7 h-7 flex-shrink-0 rounded-lg bg-purple-50 flex items-center justify-center">
              <Palette className="w-5 h-5 text-purple-600" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h3 className="font-semibold text-foreground">{tx('Creative Scoring')}</h3>
                <span className={`text-[10px] font-bold uppercase px-1.5 py-0.5 rounded ${gcfg.bg} ${gcfg.color}`}>
                  {tx('Grade {{overall_grade}}', { overall_grade: data.overall_grade })}
                </span>
              </div>
              <p className="text-xs text-muted-foreground mt-0.5">{tx(data.summary)}</p>
            </div>
          </div>
          <GradeBadge grade={data.overall_grade} />
        </div>

        <div className="flex gap-3 mt-4 text-xs">
          <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-emerald-50 rounded-lg text-emerald-600">
            <Trophy className="w-3.5 h-3.5" />
            <span>{tx('{{winners_count}} winner{{s}}', { winners_count: data.winners_count, s: data.winners_count !== 1 ? 's' : '' })}</span>
          </div>
          {data.fatigued_count > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-amber-50 rounded-lg text-amber-600">
              <RefreshCw className="w-3.5 h-3.5" />
              <span>{tx('{{fatigued_count}} fatigued', { fatigued_count: data.fatigued_count })}</span>
            </div>
          )}
          {data.underperforming_count > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-red-50 rounded-lg text-red-600">
              <Pause className="w-3.5 h-3.5" />
              <span>{tx('{{underperforming_count}} underperforming', { underperforming_count: data.underperforming_count })}</span>
            </div>
          )}
          {data.refresh_needed_pct > 0 && (
            <div className="flex items-center gap-1.5 px-2.5 py-1.5 bg-muted/30 rounded-lg text-muted-foreground">
              <span>{tx('{{refresh_needed_pct}}% need refresh', { refresh_needed_pct: data.refresh_needed_pct.toFixed(0) })}</span>
            </div>
          )}
        </div>
      </div>

      <div className="flex border-b border px-6">
        {tabs.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`px-3 py-2.5 text-xs font-semibold border-b-2 transition-colors ${
              tab === t.key ? 'border-purple-600 text-purple-600' : 'border-transparent text-muted-foreground/50 hover:text-muted-foreground'
            }`}
          >
            {tx(t.label)}
            {t.count !== undefined && <span className="ms-1 text-[10px] text-muted-foreground/50">({t.count})</span>}
          </button>
        ))}
      </div>

      <div className="p-4 space-y-2 max-h-[30rem] overflow-y-auto">
        {tab === 'creatives' && data.creatives.map((cr, i) => <CreativeRow key={cr.creative_id || i} creative={cr} />)}
        {tab === 'platforms' && data.platform_summaries.map((ps, i) => <PlatformSummaryRow key={ps.platform || i} ps={ps} />)}
        {tab === 'insights' && data.insights.map((ins, i) => <InsightRow key={`${ins.title}-${i}`} insight={ins} />)}
      </div>
    </div>
  );
}
