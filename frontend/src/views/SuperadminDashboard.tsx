/**
 * Superadmin Dashboard
 * Comprehensive dashboard for system-wide management and monitoring
 * Blends MRR/ARR metrics, churn prediction, system health, and tenant management
 */

import { useState, useEffect, useMemo, useCallback } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Users,
  Building2,
  Server,
  Activity,
  DollarSign,
  AlertTriangle,
  TrendingUp,
  ChevronRight,
  Shield,
  Globe,
  Database,
  Zap,
  RefreshCw,
  Plus,
  Search,
  CheckCircle2,
  XCircle,
  Eye,
  Edit,
  Ban,
  Settings,
  Key,
  CreditCard,
  BarChart3,
  PieChart,
  ArrowUpRight,
  ArrowDownRight,
  AlertCircle,
  Loader2,
  Crown,
  FileText,
  Receipt,
  Package,
  Calendar,
} from 'lucide-react'
import { cn } from '@/lib/utils'
import { ErrorBoundary } from '@/components/ui/ErrorBoundary'
import { usePriceMetrics } from '@/hooks/usePriceMetrics'
import { useAuth } from '@/contexts/AuthContext'
import apiClient from '@/api/client'
import { dateLocale, ltrSign, tx } from '@/i18n/tx'

const formatCurrency = (num: number) => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
    minimumFractionDigits: 0,
    maximumFractionDigits: 0,
  }).format(num)
}

// =============================================================================
// Types
// =============================================================================
interface RevenueMetrics {
  mrr: number
  arr: number
  arpa: number
  active_tenants: number
  trial_tenants: number
  total_tenants: number
}

interface TenantPortfolioItem {
  id: number
  name: string
  slug: string
  plan: string
  status: string
  mrr: number
  users_count: number
  users_limit: number
  campaigns_count: number
  connectors: string[]
  signal_health: string
  churn_risk: number | null
  last_admin_login: string | null
  created_at: string
}

interface ChurnRisk {
  tenant_id: number
  tenant_name: string
  plan: string
  risk_score: number
  risk_factors: string[]
  recommended_actions: string[]
  mrr_at_risk: number
}

interface SystemHealth {
  // null: the backend does not measure this yet
  pipeline: { success_rate_24h: number | null; jobs_failed_24h: number | null }
  api: { requests_24h: number | null; error_rate: number | null; latency_p50_ms: number | null }
  queue: { depth: number }
  platforms: Record<string, { status: string; success_rate: number | null }>
  resources: {
    cpu_percent: number | null
    memory_percent: number | null
    disk_percent: number | null
  }
  services: Record<string, string>
}

interface SystemAlert {
  id: string
  type: 'error' | 'warning' | 'info'
  message: string
  component: string
  timestamp: string
}

interface BillingPlan {
  id: string
  name: string
  display_name?: string
  tier: string
  price: number
  billing_period?: string
  limits?: { max_users?: number; max_campaigns?: number; max_connectors?: number }
  is_active?: boolean
}

interface Invoice {
  id: string
  invoice_number: string
  tenant_name: string
  total: number
  status: 'paid' | 'pending' | 'overdue'
  due_date?: string
}

interface Subscription {
  id: string
  tenantName: string
  plan: string
  status: string
  nextBilling: Date | null
}

interface AuditLogEntry {
  id: string
  timestamp?: string
  action: string
  user_email?: string
  user_id?: number
  tenant_id?: number
  resource_type?: string
  resource_id?: number
  success?: boolean
  details?: Record<string, unknown>
}

/** Derive system alerts from live health data instead of hardcoding */
const NOT_MEASURED = 'Not measured'

/** A figure with its unit, or "Not measured" when the backend sends null. */
function measured(value: number | null | undefined, unit = ''): string {
  return typeof value === 'number' ? `${value.toLocaleString()}${unit}` : NOT_MEASURED
}

function deriveAlerts(health: SystemHealth | null, tenantCount: number, churnCount: number): SystemAlert[] {
  const alerts: SystemAlert[] = []

  if (health) {
    // An unmeasured figure raises no alert, so give it its best value.
    const pipelineRate = health.pipeline.success_rate_24h ?? 100
    const errorRate = health.api.error_rate ?? 0
    const latency = health.api.latency_p50_ms ?? 0
    const cpu = health.resources.cpu_percent ?? 0
    const memory = health.resources.memory_percent ?? 0

    Object.entries(health.services)
      .filter(([, status]) => status !== 'healthy')
      .forEach(([service, status]) => {
        alerts.push({
          id: `service-${service}`,
          type: 'error',
          message: tx('{{service}} is {{status}}', { service, status }),
          component: 'Infrastructure',
          timestamp: 'Current',
        })
      })
    if (pipelineRate < 99) {
      alerts.push({
        id: 'pipe-1',
        type: pipelineRate < 95 ? 'error' : 'warning',
        message: tx('Pipeline success rate at {{pipelineRate}}% — {{measured}} jobs failed in 24h', { pipelineRate, measured: measured(health.pipeline.jobs_failed_24h) }),
        component: 'Pipeline',
        timestamp: 'Last 24h',
      })
    }
    if (errorRate >= 1) {
      alerts.push({
        id: 'api-1',
        type: errorRate >= 5 ? 'error' : 'warning',
        message: tx('API error rate at {{errorRate}}% ({{measured}} requests in 24h)', { errorRate, measured: measured(health.api.requests_24h) }),
        component: 'API Gateway',
        timestamp: 'Last 24h',
      })
    }
    if (latency > 200) {
      alerts.push({
        id: 'api-2',
        type: 'warning',
        message: tx('High API latency detected — p50 at {{latency}}ms', { latency }),
        component: 'API Gateway',
        timestamp: 'Current',
      })
    }
    if (cpu >= 80) {
      alerts.push({
        id: 'res-1',
        type: cpu >= 90 ? 'error' : 'warning',
        message: tx('CPU usage at {{cpu}}% — consider scaling', { cpu }),
        component: 'Infrastructure',
        timestamp: 'Current',
      })
    }
    if (memory >= 80) {
      alerts.push({
        id: 'res-2',
        type: memory >= 90 ? 'error' : 'warning',
        message: tx('Memory usage at {{memory}}% — monitor closely', { memory }),
        component: 'Infrastructure',
        timestamp: 'Current',
      })
    }
    Object.entries(health.platforms).forEach(([platform, data]) => {
      if (data.success_rate !== null && data.success_rate < 95) {
        alerts.push({
          id: `plat-${platform}`,
          type: data.success_rate < 80 ? 'error' : 'warning',
          message: tx('{{platform}} sync success rate at {{success_rate}}%', { platform, success_rate: data.success_rate }),
          component: 'Sync Service',
          timestamp: 'Last 24h',
        })
      }
    })
  }

  if (churnCount > 0) {
    alerts.push({
      id: 'churn-1',
      type: churnCount >= 5 ? 'error' : 'warning',
      message: tx('{{churnCount}} tenant{{s}} at high churn risk — review recommended', { churnCount, s: churnCount > 1 ? 's' : '' }),
      component: 'Churn Engine',
      timestamp: 'Current',
    })
  }

  if (alerts.length === 0 && health) {
    alerts.push({
      id: 'ok-1',
      type: 'info',
      message: tx('No alerts from the checks we run. {{tenantCount}} active tenants.', { tenantCount }),
      component: 'System',
      timestamp: new Date().toLocaleTimeString(dateLocale()),
    })
  }

  return alerts
}

// =============================================================================
// Main Component
// =============================================================================
export default function SuperadminDashboard() {
  const { t: _t } = useTranslation()
  const { showPriceMetrics } = usePriceMetrics()
  const { user } = useAuth()
  const [isRefreshing, setIsRefreshing] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  /** Sections whose last request failed. Their empty lists mean unknown, not none. */
  const [failed, setFailed] = useState<string[]>([])
  const [activeTab, setActiveTab] = useState<'overview' | 'tenants' | 'system' | 'churn' | 'billing' | 'audit'>('overview')
  const [billingSubTab, setBillingSubTab] = useState<'overview' | 'plans' | 'invoices' | 'subscriptions'>('overview')
  const [searchQuery, setSearchQuery] = useState('')
  const [auditFilter, setAuditFilter] = useState({ action: '', tenant_id: '' })

  // API Data
  const [revenueMetrics, setRevenueMetrics] = useState<RevenueMetrics | null>(null)
  const [tenants, setTenants] = useState<TenantPortfolioItem[]>([])
  const [churnRisks, setChurnRisks] = useState<ChurnRisk[]>([])
  const [systemHealth, setSystemHealth] = useState<SystemHealth | null>(null)
  const [plans, setPlans] = useState<BillingPlan[]>([])
  const [invoices, setInvoices] = useState<Invoice[]>([])
  const [subscriptions, setSubscriptions] = useState<Subscription[]>([])
  const [auditLogs, setAuditLogs] = useState<AuditLogEntry[]>([])

  const fetchData = useCallback(async () => {
    setIsLoading(true)
    setError(null)

    try {
      const [revenueRes, tenantsRes, healthRes, churnRes, plansRes, invoicesRes, subscriptionsRes, auditRes] = await Promise.allSettled([
        apiClient.get('/superadmin/revenue'),
        apiClient.get('/superadmin/tenants/portfolio'),
        apiClient.get('/superadmin/system/health'),
        apiClient.get('/superadmin/churn/risks'),
        apiClient.get('/superadmin/billing/plans'),
        apiClient.get('/superadmin/billing/invoices'),
        apiClient.get('/superadmin/billing/subscriptions'),
        apiClient.get('/superadmin/audit', { params: { limit: 100 } }),
      ])

      const failures = Object.entries({
        revenue: revenueRes,
        tenants: tenantsRes,
        'system health': healthRes,
        'churn risk': churnRes,
        plans: plansRes,
        invoices: invoicesRes,
        subscriptions: subscriptionsRes,
        'audit log': auditRes,
      })
        .filter(([, res]) => res.status === 'rejected' || !res.value.data.success)
        .map(([name]) => name)
      setFailed(failures)
      if (failures.length > 0) setError(tx('Could not be loaded: {{failures}}.', { failures: failures.join(', ') }))

      // Handle each response individually
      if (revenueRes.status === 'fulfilled' && revenueRes.value.data.success) {
        setRevenueMetrics(revenueRes.value.data.data)
      }
      if (tenantsRes.status === 'fulfilled' && tenantsRes.value.data.success) {
        setTenants(tenantsRes.value.data.data.tenants || [])
      }
      if (healthRes.status === 'fulfilled' && healthRes.value.data.success) {
        setSystemHealth(healthRes.value.data.data)
      }
      if (churnRes.status === 'fulfilled' && churnRes.value.data.success) {
        setChurnRisks(churnRes.value.data.data.at_risk_tenants || [])
      }
      if (plansRes.status === 'fulfilled' && plansRes.value.data.success) {
        setPlans(plansRes.value.data.data.plans || [])
      }
      if (invoicesRes.status === 'fulfilled' && invoicesRes.value.data.success) {
        setInvoices(invoicesRes.value.data.data.invoices || [])
      }
      if (subscriptionsRes.status === 'fulfilled' && subscriptionsRes.value.data.success) {
        const subs = subscriptionsRes.value.data.data.subscriptions || []
        setSubscriptions(subs.map((s: { id: number; tenant_name?: string; tenant_id: number; plan_name?: string; status?: string; current_period_end?: string }) => ({
          id: s.id,
          tenantName: s.tenant_name || tx('Tenant {{id}}', { id: s.tenant_id }),
          plan: s.plan_name || 'unknown',
          status: s.status || 'unknown',
          nextBilling: s.current_period_end ? new Date(s.current_period_end) : null,
        })))
      }
      if (auditRes.status === 'fulfilled' && auditRes.value.data.success) {
        setAuditLogs(auditRes.value.data.data.logs || [])
      }
    } catch (err: unknown) {
      const axiosErr = err as { response?: { data?: { detail?: string } } };
      setError(tx(axiosErr.response?.data?.detail) || tx('Failed to load dashboard data'))
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    fetchData()
  }, [fetchData])

  const handleRefresh = () => {
    setIsRefreshing(true)
    fetchData().finally(() => setIsRefreshing(false))
  }

  const filteredTenants = useMemo(() => {
    if (!searchQuery) return tenants
    const query = searchQuery.toLowerCase()
    return tenants.filter(
      (t) =>
        t.name.toLowerCase().includes(query) ||
        t.slug.toLowerCase().includes(query) ||
        t.plan.toLowerCase().includes(query)
    )
  }, [tenants, searchQuery])

  if (isLoading) {
    return (
      <div className="flex items-center justify-center h-96 motion-enter">
        <Loader2 className="h-6 w-6 animate-spin text-primary" />
        <span className="ms-3 text-muted-foreground">{tx('Loading Super Admin Dashboard...')}</span>
      </div>
    )
  }

  return (
    <ErrorBoundary>
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4 motion-enter">
        <div>
          <h1 className="text-2xl font-bold flex items-center gap-2">
            <Crown className="w-7 h-7 text-warning" />
            {tx('Superadmin Dashboard')}
          </h1>
          <p className="text-muted-foreground mt-1">
            {tx('System-wide management and monitoring • Welcome back, {{name}}', { name: user?.name })}
          </p>
        </div>

        <div className="flex items-center gap-3">
          <button
            onClick={handleRefresh}
            disabled={isRefreshing}
            className="flex items-center gap-2 px-4 py-2 rounded-lg border hover:bg-muted transition-colors motion-card"
          >
            <RefreshCw className={cn('w-4 h-4', isRefreshing && 'animate-spin')} />
            {tx('Refresh')}
          </button>
          <button className="flex items-center gap-2 px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 transition-colors motion-card">
            <Plus className="w-4 h-4" />
            {tx('New Tenant')}
          </button>
        </div>
      </div>

      {error && (
        <div role="alert" className="flex items-center gap-2 p-4 rounded-lg bg-destructive/10 text-destructive border border-destructive/20 motion-critical">
          <AlertTriangle className="h-5 w-5 flex-shrink-0" />
          <span>{tx(error)}</span>
        </div>
      )}

      {/* Tab Navigation */}
      <div className="flex items-center gap-1 p-1 rounded-lg bg-muted/50 w-fit max-w-full motion-enter overflow-x-auto">
        {[
          { id: 'overview', label: 'Overview', icon: BarChart3 },
          { id: 'tenants', label: 'Tenants', icon: Building2 },
          { id: 'system', label: 'System', icon: Server },
          { id: 'churn', label: 'Churn Risk', icon: AlertTriangle },
          { id: 'billing', label: 'Billing', icon: CreditCard },
          { id: 'audit', label: 'Audit Log', icon: FileText },
        ].map(tab => (
          <button
            key={tab.id}
            onClick={() => setActiveTab(tab.id as typeof activeTab)}
            className={cn(
              'flex items-center gap-2 px-4 py-2 rounded-md text-sm font-medium transition-colors whitespace-nowrap',
              activeTab === tab.id
                ? 'bg-background shadow text-foreground'
                : 'text-muted-foreground hover:text-foreground'
            )}
          >
            <tab.icon className="w-4 h-4" />
            {tx(tab.label)}
          </button>
        ))}
      </div>

      {/* =========================================================================
          Overview Tab - Revenue KPIs + Quick Stats
      ========================================================================= */}
      {activeTab === 'overview' && (
        <div className="space-y-6 motion-enter">
          {/* Revenue KPIs */}
          <div className={cn('grid grid-cols-2 gap-4', showPriceMetrics ? 'md:grid-cols-4' : 'md:grid-cols-1')}>
            {showPriceMetrics && (
            <KPICard
              icon={DollarSign}
              label={tx('MRR')}
              value={revenueMetrics ? formatCurrency(revenueMetrics.mrr) : '—'}
              color="green"
            />
            )}
            {showPriceMetrics && (
            <KPICard
              icon={TrendingUp}
              label={tx('ARR')}
              value={revenueMetrics ? formatCurrency(revenueMetrics.arr) : '—'}
              color="purple"
            />
            )}
            <KPICard
              icon={Building2}
              label={tx('Active Tenants')}
              value={revenueMetrics?.active_tenants ?? '—'}
              subValue={revenueMetrics ? `${revenueMetrics.trial_tenants} trials` : undefined}
              color="blue"
            />
            {showPriceMetrics && (
            <KPICard
              icon={BarChart3}
              label={tx('ARPA')}
              value={revenueMetrics ? formatCurrency(revenueMetrics.arpa) : '—'}
              color="amber"
            />
            )}
          </div>

          {/* Secondary Metrics */}
          <div className="grid grid-cols-1 gap-4">
            <MetricCard
              label={tx('Total Tenants')}
              value={revenueMetrics?.total_tenants ?? '—'}
              status="blue"
            />
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
            {/* At Risk Tenants */}
            <div className="rounded-xl border bg-card p-5 shadow-card motion-card">
              <h3 className="font-semibold mb-4 flex items-center gap-2">
                <AlertTriangle className="w-5 h-5 text-warning" />
                {tx('Tenants at Churn Risk')}
                {showPriceMetrics && churnRisks.length > 0 && (
                  <span className="ms-auto text-sm font-normal text-warning">
                    {tx('${{reduce}}/mo at risk', { reduce: churnRisks.reduce((sum, r) => sum + r.mrr_at_risk, 0).toLocaleString() })}
                  </span>
                )}
              </h3>
              {churnRisks.length === 0 ? (
                <p className="text-muted-foreground py-4 text-center">{failed.includes('churn risk') ? tx('Could not be loaded.') : tx('No tenants at high churn risk 🎉')}</p>
              ) : (
                <div className="space-y-3">
                  {churnRisks.slice(0, 5).map((risk, idx) => (
                    <div
                      key={risk.tenant_id}
                      className="flex items-center justify-between p-3 rounded-lg bg-muted/50 motion-enter"
                      style={{ animationDelay: `${idx * 50}ms` }}
                    >
                      <div>
                        <p className="font-medium">{risk.tenant_name}</p>
                        <p className="text-xs text-muted-foreground">{risk.risk_factors[0]}</p>
                      </div>
                      <div className="text-end">
                        <p className={cn(
                          'font-bold',
                          risk.risk_score >= 0.7 ? 'text-danger' : risk.risk_score >= 0.5 ? 'text-warning' : 'text-success'
                        )}>
                          {tx('{{risk_score}}% risk', { risk_score: (risk.risk_score * 100).toFixed(0) })}
                        </p>
                        {showPriceMetrics && <p className="text-xs text-muted-foreground">{tx('${{mrr_at_risk}}/mo', { mrr_at_risk: risk.mrr_at_risk })}</p>}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* System Health Summary */}
            <div className="rounded-xl border bg-card p-5 shadow-card motion-card">
              <h3 className="font-semibold mb-4 flex items-center gap-2">
                <Activity className="w-5 h-5 text-success" />
                {tx('System Health')}
              </h3>
              {systemHealth ? (
                <div className="space-y-3">
                  {Object.entries(systemHealth.services).map(([service, status]) => (
                    <HealthRow
                      key={service}
                      label={tx(service.charAt(0).toUpperCase() + service.slice(1))}
                      value={status}
                      status={status === 'healthy' ? 'green' : 'red'}
                    />
                  ))}
                  <UnratedRow
                    label={tx('Jobs in queue')}
                    value={
                      systemHealth.services.redis === 'healthy'
                        ? measured(systemHealth.queue.depth)
                        : 'Unknown'
                    }
                  />
                  <UnratedRow
                    label={tx('Pipeline Success Rate')}
                    value={measured(systemHealth.pipeline.success_rate_24h, '%')}
                  />
                  <UnratedRow
                    label={tx('API Error Rate')}
                    value={measured(systemHealth.api.error_rate, '%')}
                  />
                </div>
              ) : (
                <p className="text-muted-foreground py-4 text-center">{tx('Could not be loaded.')}</p>
              )}
            </div>
          </div>

          {/* System Alerts */}
          <div className="rounded-xl border bg-card p-6 shadow-card motion-card">
            <h3 className="font-semibold mb-4 flex items-center gap-2">
              <AlertCircle className="w-5 h-5 text-primary" />
              {tx('System Alerts')}
            </h3>
            <div className="space-y-3">
              {deriveAlerts(systemHealth, revenueMetrics?.active_tenants || tenants.length, churnRisks.length).map((alert, idx) => (
                <div
                  key={alert.id}
                  className={cn(
                    'flex items-start gap-3 p-3 rounded-lg border motion-enter',
                    alert.type === 'error' && 'bg-danger/5 border-red-500/20',
                    alert.type === 'warning' && 'bg-warning/5 border-amber-500/20',
                    alert.type === 'info' && 'bg-info/5 border-blue-500/20'
                  )}
                  style={{ animationDelay: `${idx * 30}ms` }}
                >
                  {alert.type === 'error' && <XCircle className="w-5 h-5 text-danger flex-shrink-0" />}
                  {alert.type === 'warning' && <AlertTriangle className="w-5 h-5 text-warning flex-shrink-0" />}
                  {alert.type === 'info' && <CheckCircle2 className="w-5 h-5 text-info flex-shrink-0" />}
                  <div className="flex-1">
                    <p className="text-sm font-medium">{tx(alert.message)}</p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {tx(alert.component)} • {alert.timestamp}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>

          {/* Usage Limits & Overage Warnings */}
          <div className="rounded-xl border bg-card p-6 shadow-card motion-card">
            <h3 className="font-semibold mb-4 flex items-center gap-2">
              <Package className="w-5 h-5 text-purple-500" />
              {tx('Usage Limits')}
              <span className="ms-auto text-xs font-normal text-muted-foreground">
                {tx('Tenants approaching plan limits')}
              </span>
            </h3>
            {(() => {
              // Calculate tenants near limits
              const tenantsNearLimits = tenants.filter(t => {
                const usersPct = (t.users_count / t.users_limit) * 100
                return usersPct >= 75
              })

              if (tenantsNearLimits.length === 0) {
                return (
                  <p className="text-muted-foreground text-center py-4">
                    {failed.includes('tenants')
                      ? tx('Could not be loaded.')
                      : tx('All tenants are within their usage limits')}
                  </p>
                )
              }

              return (
                <div className="space-y-3">
                  {tenantsNearLimits.slice(0, 5).map((tenant, idx) => {
                    const usersPct = (tenant.users_count / tenant.users_limit) * 100
                    const isOverLimit = usersPct >= 100
                    const isNearLimit = usersPct >= 90

                    return (
                      <div
                        key={tenant.id}
                        className={cn(
                          'flex items-center justify-between p-3 rounded-lg border motion-enter',
                          isOverLimit ? 'bg-danger/5 border-red-500/20' :
                          isNearLimit ? 'bg-warning/5 border-amber-500/20' :
                          'bg-info/5 border-blue-500/20'
                        )}
                        style={{ animationDelay: `${idx * 40}ms` }}
                      >
                        <div className="flex items-center gap-3">
                          <div className={cn(
                            'w-6 h-6 flex-shrink-0 rounded-lg flex items-center justify-center text-white font-bold text-xs',
                            isOverLimit ? 'bg-danger' : isNearLimit ? 'bg-warning' : 'bg-info'
                          )}>
                            {tenant.name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium">{tenant.name}</p>
                            <p className="text-xs text-muted-foreground capitalize">{tx('{{plan}} plan', { plan: tenant.plan })}</p>
                          </div>
                        </div>
                        <div className="text-end">
                          <div className="flex items-center gap-2">
                            <Users className="w-4 h-4 text-muted-foreground" />
                            <span className={cn(
                              'font-medium',
                              isOverLimit ? 'text-danger' : isNearLimit ? 'text-warning' : 'text-info'
                            )}>
                              {tenant.users_count}/{tenant.users_limit}
                            </span>
                          </div>
                          <div className="w-20 h-1.5 bg-muted rounded-full mt-1">
                            <div
                              className={cn(
                                'h-full rounded-full transition-[width]',
                                isOverLimit ? 'bg-danger' : isNearLimit ? 'bg-warning' : 'bg-info'
                              )}
                              style={{ width: `${Math.min(100, usersPct)}%` }}
                            />
                          </div>
                        </div>
                      </div>
                    )
                  })}
                  {tenantsNearLimits.length > 5 && (
                    <button
                      onClick={() => setActiveTab('tenants')}
                      className="w-full text-center text-sm text-primary hover:underline py-2"
                    >
                      {tx('View all {{count}} tenants approaching limits →', { count: tenantsNearLimits.length })}
                    </button>
                  )}
                </div>
              )
            })()}
          </div>
        </div>
      )}

      {/* =========================================================================
          Tenants Tab - Tenant Portfolio with Health & Churn Indicators
      ========================================================================= */}
      {activeTab === 'tenants' && (
        <div className="space-y-4 motion-enter">
          {/* Search and Filters */}
          <div className="flex items-center gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                placeholder={tx('Search tenants...')}
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="w-full ps-7 pe-4 py-2 rounded-lg border bg-background focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <select className="px-3 py-2 rounded-lg border bg-background">
              <option>{tx('All Plans')}</option>
              <option>{tx('Enterprise')}</option>
              <option>{tx('Professional')}</option>
              <option>{tx('Starter')}</option>
              <option>{tx('Free')}</option>
            </select>
            <select className="px-3 py-2 rounded-lg border bg-background">
              <option>{tx('All Status')}</option>
              <option>{tx('Active')}</option>
              <option>{tx('Trial')}</option>
              <option>{tx('Suspended')}</option>
            </select>
          </div>

          {/* Tenants Table */}
          <div className="rounded-xl border bg-card overflow-hidden shadow-card">
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/30">
                <tr>
                  <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Tenant')}</th>
                  <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Plan')}</th>
                  {showPriceMetrics && <th scope="col" className="text-end py-3 px-4 font-medium">{tx('MRR')}</th>}
                  <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Users')}</th>
                  <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Signal Health')}</th>
                  <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Churn Risk')}</th>
                  <th scope="col" className="text-end py-3 px-4 font-medium">{tx('Actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {filteredTenants.length === 0 ? (
                  <tr>
                    <td colSpan={showPriceMetrics ? 7 : 6} className="py-8 text-center text-muted-foreground">
                      {failed.includes('tenants') ? tx('Could not be loaded.') : tx('No tenants found')}
                    </td>
                  </tr>
                ) : (
                  filteredTenants.map((tenant, idx) => (
                    <tr
                      key={tenant.id}
                      className="hover:bg-muted/30 motion-enter"
                      style={{ animationDelay: `${idx * 20}ms` }}
                    >
                      <td className="py-3 px-4">
                        <div className="flex items-center gap-3">
                          <div className="w-7 h-7 flex-shrink-0 rounded-lg bg-primary flex items-center justify-center text-primary-foreground font-bold">
                            {tenant.name.charAt(0)}
                          </div>
                          <div>
                            <p className="font-medium">{tenant.name}</p>
                            <p className="text-xs text-muted-foreground">{tenant.slug}</p>
                          </div>
                        </div>
                      </td>
                      <td className="py-3 px-4">
                        <PlanBadge plan={tenant.plan} />
                      </td>
                      {showPriceMetrics && (
                      <td className="text-end py-3 px-4 font-medium">
                        {formatCurrency(tenant.mrr)}
                      </td>
                      )}
                      <td className="text-center py-3 px-4">
                        <div className="flex items-center justify-center gap-2">
                          <span>{tenant.users_count}/{tenant.users_limit}</span>
                          <div className="w-12 h-1.5 bg-muted rounded-full">
                            <div
                              className={cn(
                                'h-full rounded-full',
                                (tenant.users_count / tenant.users_limit) >= 0.9 ? 'bg-danger' :
                                (tenant.users_count / tenant.users_limit) >= 0.7 ? 'bg-warning' : 'bg-success'
                              )}
                              style={{ width: `${Math.min(100, (tenant.users_count / tenant.users_limit) * 100)}%` }}
                            />
                          </div>
                        </div>
                      </td>
                      <td className="text-center py-3 px-4">
                        <HealthBadge status={tenant.signal_health} />
                      </td>
                      <td className="text-center py-3 px-4">
                        {tenant.churn_risk !== null ? (
                          <span className={cn(
                            'font-medium',
                            tenant.churn_risk >= 0.7 ? 'text-danger' :
                            tenant.churn_risk >= 0.4 ? 'text-warning' : 'text-success'
                          )}>
                            {(tenant.churn_risk * 100).toFixed(0)}%
                          </span>
                        ) : (
                          <span className="text-muted-foreground">-</span>
                        )}
                      </td>
                      <td className="text-end py-3 px-4">
                        <div className="flex items-center justify-end gap-1">
                          <button className="p-1.5 rounded hover:bg-muted" title={tx('View')} aria-label={tx('View tenant')}>
                            <Eye className="w-4 h-4" />
                          </button>
                          <button className="p-1.5 rounded hover:bg-muted" title={tx('Edit')} aria-label={tx('Edit tenant')}>
                            <Edit className="w-4 h-4" />
                          </button>
                          <button className="p-1.5 rounded hover:bg-muted text-danger" title={tx('Suspend')} aria-label={tx('Suspend tenant')}>
                            <Ban className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          System Tab - Infrastructure Status & Platform Health
      ========================================================================= */}
      {activeTab === 'system' && (
        <div className="space-y-6 motion-enter">
          {/* Platform Health Grid */}
          {systemHealth && (
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
              {Object.entries(systemHealth.platforms).map(([platform, data], idx) => (
                <div
                  key={platform}
                  className="rounded-xl border bg-card p-4 shadow-card motion-card"
                  style={{ animationDelay: `${idx * 50}ms` }}
                >
                  <div className="flex items-center justify-between mb-3">
                    <span className="font-medium capitalize">{platform}</span>
                    <HealthBadge status={data.status} />
                  </div>
                  <p className="text-2xl font-bold">{measured(data.success_rate, '%')}</p>
                  <p className="text-xs text-muted-foreground">{tx('Success Rate')}</p>
                </div>
              ))}
            </div>
          )}

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
            {/* Infrastructure Status */}
            <div className="rounded-xl border bg-card p-6 shadow-card motion-card">
              <h3 className="font-semibold mb-4 flex items-center gap-2">
                <Server className="w-5 h-5 text-primary" />
                {tx('Infrastructure Status')}
              </h3>
              <div className="space-y-3">
                {systemHealth ? (
                  Object.entries(systemHealth.services).map(([service, status]) => (
                    <HealthRow
                      key={service}
                      label={tx(service.charAt(0).toUpperCase() + service.slice(1))}
                      value={status}
                      status={status === 'healthy' ? 'green' : 'red'}
                    />
                  ))
                ) : (
                  <p className="text-sm text-muted-foreground">{tx('Service health has not loaded.')}</p>
                )}
              </div>
            </div>

            {/* Detailed API Metrics */}
            {systemHealth && (
              <div className="rounded-xl border bg-card p-6 shadow-card motion-card">
                <h3 className="font-semibold mb-4 flex items-center gap-2">
                  <Zap className="w-5 h-5 text-warning" />
                  {tx('API Metrics (24h)')}
                </h3>
                <div className="space-y-3">
                  <UnratedRow label={tx('Requests')} value={measured(systemHealth.api.requests_24h)} />
                  <UnratedRow label={tx('Error rate')} value={measured(systemHealth.api.error_rate, '%')} />
                  <UnratedRow
                    label={tx('Latency p50')}
                    value={measured(systemHealth.api.latency_p50_ms, 'ms')}
                  />
                  <UnratedRow
                    label={tx('CPU')}
                    value={measured(systemHealth.resources.cpu_percent, '%')}
                  />
                  <UnratedRow
                    label={tx('Memory')}
                    value={measured(systemHealth.resources.memory_percent, '%')}
                  />
                  <UnratedRow
                    label={tx('Disk')}
                    value={measured(systemHealth.resources.disk_percent, '%')}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Quick Actions */}
          <div className="rounded-xl border bg-card p-6 shadow-card motion-card">
            <h3 className="font-semibold mb-4 flex items-center gap-2">
              <Settings className="w-5 h-5 text-primary" />
              {tx('Quick Actions')}
            </h3>
            <div className="grid grid-cols-2 md:grid-cols-3 lg:grid-cols-6 gap-3">
              {[
                { icon: Database, label: 'Backup Database', color: 'text-info' },
                { icon: RefreshCw, label: 'Clear Cache', color: 'text-success' },
                { icon: Key, label: 'Rotate Keys', color: 'text-warning' },
                { icon: Globe, label: 'CDN Purge', color: 'text-purple-500' },
                { icon: Activity, label: 'Health Check', color: 'text-cyan-500' },
                { icon: Shield, label: 'Security Scan', color: 'text-danger' },
              ].map((action, idx) => (
                <button
                  key={idx}
                  className="flex flex-col items-center gap-2 p-4 rounded-lg border hover:bg-muted transition-colors motion-card"
                >
                  <action.icon className={cn('w-6 h-6', action.color)} />
                  <span className="text-xs font-medium text-center">{tx(action.label)}</span>
                </button>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* =========================================================================
          Churn Risk Tab - Detailed Churn Analysis
      ========================================================================= */}
      {activeTab === 'churn' && (
        <div className="space-y-6 motion-enter">
          {/* Summary */}
          <div className={cn('grid grid-cols-1 gap-4', showPriceMetrics ? 'md:grid-cols-3' : 'md:grid-cols-2')}>
            <div className="rounded-xl border bg-card p-5 shadow-card motion-card">
              <p className="text-muted-foreground text-sm mb-2">{tx('Tenants at Risk')}</p>
              <p className="text-3xl font-bold text-danger">
                {failed.includes('churn risk') ? '—' : churnRisks.length}
              </p>
            </div>
            {showPriceMetrics && (
            <div className="rounded-xl border bg-card p-5 shadow-card motion-card">
              <p className="text-muted-foreground text-sm mb-2">{tx('MRR at Risk')}</p>
              <p className="text-3xl font-bold text-warning">
                {failed.includes('churn risk')
                  ? '—'
                  : formatCurrency(churnRisks.reduce((sum, r) => sum + r.mrr_at_risk, 0))}
              </p>
            </div>
            )}
            <div className="rounded-xl border bg-card p-5 shadow-card motion-card">
              <p className="text-muted-foreground text-sm mb-2">{tx('Avg Risk Score')}</p>
              <p className="text-3xl font-bold">
                {churnRisks.length > 0
                  ? `${(churnRisks.reduce((sum, r) => sum + r.risk_score, 0) / churnRisks.length * 100).toFixed(0)}%`
                  : '—'}
              </p>
            </div>
          </div>

          {/* Churn Risk List */}
          {failed.includes('churn risk') ? (
            <div className="rounded-xl border bg-card p-8 text-center text-muted-foreground shadow-card">
              {tx('Churn risk could not be loaded.')}
            </div>
          ) : churnRisks.length === 0 ? (
            <div className="rounded-xl border bg-card p-8 text-center shadow-card motion-card">
              <CheckCircle2 className="w-12 h-12 text-success mx-auto mb-4" />
              <p className="text-lg font-medium">{tx('All Clear!')}</p>
              <p className="text-muted-foreground">{tx('No tenants are at high churn risk at this time.')}</p>
            </div>
          ) : (
            <div className="space-y-4">
              {churnRisks.map((risk, idx) => (
                <div
                  key={risk.tenant_id}
                  className="rounded-xl border bg-card p-5 shadow-card motion-enter"
                  style={{ animationDelay: `${idx * 50}ms` }}
                >
                  <div className="flex items-start justify-between mb-4">
                    <div>
                      <h3 className="text-lg font-semibold">{risk.tenant_name}</h3>
                      <p className="text-sm text-muted-foreground">{tx('{{plan}} plan', { plan: risk.plan })}</p>
                    </div>
                    <div className="text-end">
                      <p className={cn(
                        'text-2xl font-bold motion-delta',
                        risk.risk_score >= 0.7 ? 'text-danger' : risk.risk_score >= 0.5 ? 'text-warning' : 'text-success'
                      )}>
                        {(risk.risk_score * 100).toFixed(0)}%
                      </p>
                      {showPriceMetrics && <p className="text-sm text-muted-foreground">{tx('{{mrr_at_risk}}/mo at risk', { mrr_at_risk: formatCurrency(risk.mrr_at_risk) })}</p>}
                    </div>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div>
                      <p className="text-sm font-medium text-muted-foreground mb-2">{tx('Risk Factors')}</p>
                      <ul className="space-y-2">
                        {risk.risk_factors.map((factor, i) => (
                          <li key={i} className="flex items-center gap-2 text-sm motion-enter" style={{ animationDelay: `${i * 30}ms` }}>
                            <AlertCircle className="w-4 h-4 text-warning flex-shrink-0" />
                            {tx(factor)}
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div>
                      <p className="text-sm font-medium text-muted-foreground mb-2">{tx('Recommended Actions')}</p>
                      <ul className="space-y-2">
                        {risk.recommended_actions.map((action, i) => (
                          <li key={i} className="flex items-center gap-2 text-sm motion-enter" style={{ animationDelay: `${i * 30}ms` }}>
                            <ChevronRight className="rtl-flip w-4 h-4 text-primary flex-shrink-0" />
                            {tx(action)}
                          </li>
                        ))}
                      </ul>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          Billing Tab - Enhanced with Sub-tabs
      ========================================================================= */}
      {activeTab === 'billing' && (
        <div className="space-y-6 motion-enter">
          {/* Billing Sub-tabs */}
          <div className="flex items-center gap-2 border-b pb-3">
            {[
              { id: 'overview', label: 'Overview', icon: BarChart3 },
              { id: 'plans', label: 'Plans Catalog', icon: Package },
              { id: 'invoices', label: 'Invoices', icon: Receipt },
              { id: 'subscriptions', label: 'Subscriptions', icon: Calendar },
            ].map(tab => (
              <button
                key={tab.id}
                onClick={() => setBillingSubTab(tab.id as typeof billingSubTab)}
                className={cn(
                  'flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition-colors',
                  billingSubTab === tab.id
                    ? 'bg-primary/10 text-primary font-medium'
                    : 'text-muted-foreground hover:text-foreground'
                )}
              >
                <tab.icon className="w-4 h-4" />
                {tx(tab.label)}
              </button>
            ))}
          </div>

          {/* Billing Overview */}
          {billingSubTab === 'overview' && (
            <>
              <div className={cn('grid grid-cols-1 gap-4', showPriceMetrics ? 'md:grid-cols-4' : 'md:grid-cols-2')}>
                {showPriceMetrics && (
                <div className="p-5 rounded-xl bg-success/10 border border-green-500/20 shadow-card motion-card">
                  <p className="text-sm text-muted-foreground">{tx('MRR')}</p>
                  <p className="text-3xl font-bold text-success">
                    {revenueMetrics ? formatCurrency(revenueMetrics.mrr) : '—'}
                  </p>
                </div>
                )}
                {showPriceMetrics && (
                <div className="p-5 rounded-xl bg-purple-500/10 border border-purple-500/20 shadow-card motion-card">
                  <p className="text-sm text-muted-foreground">{tx('ARR')}</p>
                  <p className="text-3xl font-bold text-purple-500">
                    {revenueMetrics ? formatCurrency(revenueMetrics.arr) : '—'}
                  </p>
                </div>
                )}
                <div className="p-5 rounded-xl bg-info/10 border border-blue-500/20 shadow-card motion-card">
                  <p className="text-sm text-muted-foreground">{tx('Pending')}</p>
                  <p className="text-3xl font-bold text-info">
                    {formatCurrency(invoices.filter(i => i.status === 'pending').reduce((s, i) => s + i.total, 0))}
                  </p>
                  <p className="text-xs text-muted-foreground mt-2">
                    {tx('{{count}} invoices', { count: invoices.filter(i => i.status === 'pending').length })}
                  </p>
                </div>
                <div className="p-5 rounded-xl bg-warning/10 border border-amber-500/20 shadow-card motion-card">
                  <p className="text-sm text-muted-foreground">{tx('Overdue')}</p>
                  <p className="text-3xl font-bold text-warning">
                    {formatCurrency(invoices.filter(i => i.status === 'overdue').reduce((s, i) => s + i.total, 0))}
                  </p>
                  <p className="text-xs text-amber-600 mt-2">
                    {tx('{{count}} invoices', { count: invoices.filter(i => i.status === 'overdue').length })}
                  </p>
                </div>
              </div>

              {/* Plan Distribution */}
              {showPriceMetrics && (
              <div className="rounded-xl border bg-card p-6 shadow-card motion-card">
                <h3 className="font-semibold flex items-center gap-2 mb-4">
                  <PieChart className="w-5 h-5 text-primary" />
                  {tx('Revenue by Plan')}
                </h3>
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
                  {plans.map((plan, idx) => (
                    <div key={plan.id} className="p-4 rounded-lg bg-muted/30 motion-enter" style={{ animationDelay: `${idx * 50}ms` }}>
                      <div className="flex items-center gap-2 mb-2">
                        <div className={cn(
                          'w-3 h-3 rounded-full',
                          plan.tier === 'enterprise' ? 'bg-purple-500' :
                          plan.tier === 'professional' ? 'bg-info' :
                          plan.tier === 'starter' ? 'bg-success' : 'bg-gray-500'
                        )} />
                        <span className="font-medium">{plan.display_name || plan.name}</span>
                      </div>
                      <p className="text-xl font-bold">{tx('{{price}}/mo', { price: formatCurrency(plan.price || 0) })}</p>
                      <p className="text-xs text-muted-foreground">
                        {tx('{{max_users}} users, {{max_campaigns}} campaigns', { max_users: plan.limits?.max_users || 0, max_campaigns: plan.limits?.max_campaigns || 0 })}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
              )}
            </>
          )}

          {/* Plans Catalog */}
          {billingSubTab === 'plans' && (
            <div className="rounded-xl border bg-card shadow-card overflow-hidden">
              <div className="p-4 border-b flex items-center justify-between">
                <h3 className="font-semibold">{tx('Subscription Plans')}</h3>
                <button className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm">
                  <Plus className="w-4 h-4" />
                  {tx('Add Plan')}
                </button>
              </div>
              <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="bg-muted/30">
                  <tr>
                    <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Plan')}</th>
                    <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Tier')}</th>
                    {showPriceMetrics && <th scope="col" className="text-end py-3 px-4 font-medium">{tx('Price')}</th>}
                    <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Users')}</th>
                    <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Campaigns')}</th>
                    <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Connectors')}</th>
                    <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Status')}</th>
                    <th scope="col" className="text-end py-3 px-4 font-medium">{tx('Actions')}</th>
                  </tr>
                </thead>
                <tbody className="divide-y">
                  {plans.map((plan, idx) => (
                    <tr key={plan.id} className="hover:bg-muted/30 motion-enter" style={{ animationDelay: `${idx * 20}ms` }}>
                      <td className="py-3 px-4 font-medium">{plan.display_name || plan.name}</td>
                      <td className="py-3 px-4">
                        <PlanBadge plan={plan.tier} />
                      </td>
                      {showPriceMetrics && (
                      <td className="py-3 px-4 text-end font-medium">
                        {formatCurrency(plan.price || 0)}
                        <span className="text-muted-foreground text-xs">/{plan.billing_period || tx('mo')}</span>
                      </td>
                      )}
                      <td className="py-3 px-4 text-center">{plan.limits?.max_users || '-'}</td>
                      <td className="py-3 px-4 text-center">{plan.limits?.max_campaigns || '-'}</td>
                      <td className="py-3 px-4 text-center">{plan.limits?.max_connectors || '-'}</td>
                      <td className="py-3 px-4 text-center">
                        <span className={cn(
                          'px-2 py-1 rounded-full text-xs',
                          plan.is_active !== false ? 'bg-success/10 text-success' : 'bg-gray-500/10 text-gray-500'
                        )}>
                          {plan.is_active !== false ? tx('Active') : tx('Inactive')}
                        </span>
                      </td>
                      <td className="py-3 px-4 text-end">
                        <button className="p-1.5 rounded hover:bg-muted" title={tx('Edit')} aria-label={tx('Edit')}>
                          <Edit className="w-4 h-4" />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </div>
          )}

          {/* Invoices */}
          {billingSubTab === 'invoices' && (
            <div className="rounded-xl border bg-card shadow-card overflow-hidden">
              <div className="p-4 border-b flex items-center justify-between">
                <h3 className="font-semibold">{tx('Invoices')}</h3>
                <div className="flex items-center gap-2">
                  <select className="px-3 py-1.5 rounded-lg border bg-background text-sm">
                    <option>{tx('All Status')}</option>
                    <option>{tx('Paid')}</option>
                    <option>{tx('Pending')}</option>
                    <option>{tx('Overdue')}</option>
                  </select>
                  <button className="flex items-center gap-2 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm">
                    <Plus className="w-4 h-4" />
                    {tx('Generate Invoice')}
                  </button>
                </div>
              </div>
              {invoices.length === 0 ? (
                <div className="p-8 text-center text-muted-foreground">
                  <Receipt className="w-12 h-12 mx-auto mb-3 opacity-50" />
                  <p>{failed.includes('invoices') ? tx('Could not be loaded.') : tx('No invoices found')}</p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead className="bg-muted/30">
                    <tr>
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Invoice')}</th>
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Tenant')}</th>
                      {showPriceMetrics && <th scope="col" className="text-end py-3 px-4 font-medium">{tx('Amount')}</th>}
                      <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Status')}</th>
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Due Date')}</th>
                      <th scope="col" className="text-end py-3 px-4 font-medium">{tx('Actions')}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y">
                    {invoices.map((inv, _idx) => (
                      <tr key={inv.id} className="hover:bg-muted/30">
                        <td className="py-3 px-4 font-medium">{inv.invoice_number}</td>
                        <td className="py-3 px-4">{inv.tenant_name}</td>
                        {showPriceMetrics && <td className="py-3 px-4 text-end font-medium">{formatCurrency(inv.total)}</td>}
                        <td className="py-3 px-4 text-center">
                          <span className={cn(
                            'px-2 py-1 rounded-full text-xs',
                            inv.status === 'paid' ? 'bg-success/10 text-success' :
                            inv.status === 'pending' ? 'bg-info/10 text-info' :
                            inv.status === 'overdue' ? 'bg-danger/10 text-danger' : 'bg-gray-500/10 text-gray-500'
                          )}>
                            {tx(inv.status)}
                          </span>
                        </td>
                        <td className="py-3 px-4">{inv.due_date || '-'}</td>
                        <td className="py-3 px-4 text-end">
                          <button className="p-1.5 rounded hover:bg-muted" title={tx('View')} aria-label={tx('View')}>
                            <Eye className="w-4 h-4" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          )}

          {/* Subscriptions */}
          {billingSubTab === 'subscriptions' && (
            <div className="rounded-xl border bg-card p-6 shadow-card">
              <h3 className="font-semibold mb-4">{tx('Active Subscriptions')}</h3>
              {subscriptions.length === 0 ? (
                <p className="text-muted-foreground text-center py-8">
                  {failed.includes('subscriptions')
                    ? tx('Could not be loaded.')
                    : tx('No active subscriptions found.')}
                </p>
              ) : (
                <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b text-muted-foreground">
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Tenant')}</th>
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Plan')}</th>
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Status')}</th>
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Next Billing')}</th>
                      <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Actions')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {subscriptions.map((sub) => (
                      <tr key={sub.id} className="border-b hover:bg-muted/50">
                        <td className="py-3 px-4 font-medium">{sub.tenantName}</td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded-full text-xs bg-primary/10 text-primary capitalize">
                            {sub.plan}
                          </span>
                        </td>
                        <td className="py-3 px-4">
                          <span className={`px-2 py-0.5 rounded-full text-xs ${
                            sub.status === 'active' ? 'bg-success/10 text-success' :
                            sub.status === 'past_due' ? 'bg-danger/10 text-danger' :
                            sub.status === 'trialing' ? 'bg-info/10 text-info' :
                            'bg-muted text-muted-foreground'
                          }`}>
                            {tx(sub.status)}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-muted-foreground">
                          {sub.nextBilling?.toLocaleDateString(dateLocale()) ?? '—'}
                        </td>
                        <td className="py-3 px-4">
                          <div className="flex gap-2">
                            <button
                              onClick={() => window.location.href = `/superadmin/billing/subscriptions/${sub.id}`}
                              className="text-xs px-2 py-1 rounded bg-muted text-muted-foreground hover:bg-muted/80 transition-colors"
                            >
                              {tx('Manage')}
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* =========================================================================
          Audit Log Tab
      ========================================================================= */}
      {activeTab === 'audit' && (
        <div className="space-y-4 motion-enter">
          {/* Filters */}
          <div className="flex items-center gap-4">
            <div className="relative flex-1 max-w-md">
              <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
              <input
                type="text"
                placeholder={tx('Search actions...')}
                value={auditFilter.action}
                onChange={(e) => setAuditFilter(f => ({ ...f, action: e.target.value }))}
                className="w-full ps-7 pe-4 py-2 rounded-lg border bg-background focus:ring-2 focus:ring-primary/20"
              />
            </div>
            <select
              className="px-3 py-2 rounded-lg border bg-background"
              value={auditFilter.tenant_id}
              onChange={(e) => setAuditFilter(f => ({ ...f, tenant_id: e.target.value }))}
            >
              <option value="">{tx('All Tenants')}</option>
              {tenants.map(t => (
                <option key={t.id} value={t.id}>{t.name}</option>
              ))}
            </select>
            <button
              onClick={handleRefresh}
              className="flex items-center gap-2 px-3 py-2 rounded-lg border hover:bg-muted"
            >
              <RefreshCw className="w-4 h-4" />
              {tx('Refresh')}
            </button>
          </div>

          {/* Audit Log Table */}
          <div className="rounded-xl border bg-card shadow-card overflow-hidden">
            <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/30">
                <tr>
                  <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Timestamp')}</th>
                  <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Action')}</th>
                  <th scope="col" className="text-start py-3 px-4 font-medium">{tx('User')}</th>
                  <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Resource')}</th>
                  <th scope="col" className="text-center py-3 px-4 font-medium">{tx('Status')}</th>
                  <th scope="col" className="text-start py-3 px-4 font-medium">{tx('Details')}</th>
                </tr>
              </thead>
              <tbody className="divide-y">
                {auditLogs.length === 0 ? (
                  <tr>
                    <td colSpan={6} className="py-8 text-center text-muted-foreground">
                      <FileText className="w-12 h-12 mx-auto mb-3 opacity-50" />
                      <p>
                        {failed.includes('audit log') ? tx('Could not be loaded.') : tx('No audit logs found')}
                      </p>
                    </td>
                  </tr>
                ) : (
                  auditLogs
                    .filter(log => {
                      if (auditFilter.action && !log.action?.toLowerCase().includes(auditFilter.action.toLowerCase())) return false
                      if (auditFilter.tenant_id && log.tenant_id !== parseInt(auditFilter.tenant_id)) return false
                      return true
                    })
                    .map((log, idx) => (
                      <tr key={log.id} className="hover:bg-muted/30 motion-enter" style={{ animationDelay: `${idx * 10}ms` }}>
                        <td className="py-3 px-4 text-muted-foreground">
                          {log.timestamp ? new Date(log.timestamp).toLocaleString(dateLocale()) : '-'}
                        </td>
                        <td className="py-3 px-4">
                          <span className="font-medium">{tx(log.action)}</span>
                        </td>
                        <td className="py-3 px-4">{log.user_email || tx('User #{{user_id}}', { user_id: log.user_id })}</td>
                        <td className="py-3 px-4">
                          {log.resource_type && (
                            <span className="text-muted-foreground">
                              {log.resource_type}
                              {log.resource_id && <span className="ms-1">#{log.resource_id}</span>}
                            </span>
                          )}
                        </td>
                        <td className="py-3 px-4 text-center">
                          {log.success ? (
                            <CheckCircle2 className="w-4 h-4 text-success mx-auto" />
                          ) : (
                            <XCircle className="w-4 h-4 text-danger mx-auto" />
                          )}
                        </td>
                        <td className="py-3 px-4 text-muted-foreground text-xs max-w-52 truncate">
                          {log.details ? JSON.stringify(log.details) : '-'}
                        </td>
                      </tr>
                    ))
                )}
              </tbody>
            </table>
            </div>
          </div>
        </div>
      )}
    </div>
    </ErrorBoundary>
  )
}

// =============================================================================
// Sub-Components
// =============================================================================
function KPICard({
  icon: Icon,
  label,
  value,
  delta,
  deltaLabel,
  subValue,
  color = 'blue',
}: {
  icon: React.ComponentType<{ className?: string }>
  label: string
  value: string | number
  delta?: number
  deltaLabel?: string
  subValue?: string
  color?: 'blue' | 'green' | 'amber' | 'red' | 'purple'
}) {
  const colorClasses = {
    blue: 'bg-info/10 text-info',
    green: 'bg-success/10 text-success',
    amber: 'bg-warning/10 text-warning',
    red: 'bg-danger/10 text-danger',
    purple: 'bg-purple-500/10 text-purple-500',
  }

  return (
    <div className="rounded-xl border bg-card p-5 shadow-card hover:shadow-card-hover transition-colors motion-card">
      <div className="flex items-center gap-3 mb-3">
        <div className={cn('p-2 rounded-lg', colorClasses[color])}>
          <Icon className="w-5 h-5" />
        </div>
        <span className="text-sm text-muted-foreground">{tx(label)}</span>
      </div>
      <p className="text-2xl font-bold">{tx(value)}</p>
      {delta !== undefined && (
        <div className="flex items-center gap-1 mt-1">
          {delta >= 0 ? (
            <ArrowUpRight className="w-4 h-4 text-success" />
          ) : (
            <ArrowDownRight className="w-4 h-4 text-danger" />
          )}
          <span className={cn('text-sm font-medium', delta >= 0 ? 'text-success' : 'text-danger')}>
            {delta >= 0 ? ltrSign('+') : ltrSign('')}{delta}%
          </span>
          {deltaLabel && <span className="text-xs text-muted-foreground">{tx(deltaLabel)}</span>}
        </div>
      )}
      {subValue && <p className="text-sm text-muted-foreground mt-1">{subValue}</p>}
    </div>
  )
}

function MetricCard({
  label,
  value,
  status,
}: {
  label: string
  value: string | number
  status: 'green' | 'amber' | 'red' | 'blue'
}) {
  const statusColors = {
    green: 'text-success',
    amber: 'text-warning',
    red: 'text-danger',
    blue: 'text-info',
  }

  return (
    <div className="rounded-xl border bg-card p-4 shadow-card motion-card">
      <p className="text-sm text-muted-foreground mb-1">{tx(label)}</p>
      <p className={cn('text-xl font-bold', statusColors[status])}>{tx(value)}</p>
    </div>
  )
}

/** A figure with no health rating. */
function UnratedRow({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/30">
      <span className="text-sm">{tx(label)}</span>
      <span className={cn('font-medium', value === NOT_MEASURED && 'text-muted-foreground')}>
        {tx(value)}
      </span>
    </div>
  )
}

function HealthRow({
  label,
  value,
  status,
}: {
  label: string
  value: string
  status: 'green' | 'amber' | 'red'
}) {
  const icons = {
    green: <CheckCircle2 className="w-4 h-4 text-success" />,
    amber: <AlertCircle className="w-4 h-4 text-warning" />,
    red: <AlertTriangle className="w-4 h-4 text-danger" />,
  }

  return (
    <div className="flex items-center justify-between p-3 rounded-lg bg-muted/30">
      <span className="text-sm">{tx(label)}</span>
      <div className="flex items-center gap-2">
        <span className="font-medium">{tx(value)}</span>
        {icons[status]}
      </div>
    </div>
  )
}

function PlanBadge({ plan }: { plan: string }) {
  const colors: Record<string, string> = {
    free: 'bg-gray-500/10 text-gray-500',
    trial: 'bg-cyan-500/10 text-cyan-500',
    starter: 'bg-success/10 text-success',
    professional: 'bg-info/10 text-info',
    enterprise: 'bg-purple-500/10 text-purple-500',
  }

  return (
    <span className={cn('px-2 py-1 rounded-md text-xs font-medium capitalize', colors[plan] || colors.free)}>
      {plan}
    </span>
  )
}

function HealthBadge({ status }: { status: string }) {
  const colors: Record<string, string> = {
    healthy: 'bg-success/10 text-success',
    risk: 'bg-warning/10 text-warning',
    degraded: 'bg-orange-500/10 text-orange-500',
    critical: 'bg-danger/10 text-danger',
  }

  const icons: Record<string, React.ReactNode> = {
    healthy: <CheckCircle2 className="w-3 h-3" />,
    risk: <AlertCircle className="w-3 h-3" />,
    degraded: <AlertTriangle className="w-3 h-3" />,
    critical: <XCircle className="w-3 h-3" />,
  }

  return (
    <span className={cn('inline-flex items-center gap-1 px-2 py-1 rounded-md text-xs font-medium capitalize', colors[status] || 'bg-muted text-muted-foreground')}>
      {icons[status]}
      {tx(status)}
    </span>
  )
}
