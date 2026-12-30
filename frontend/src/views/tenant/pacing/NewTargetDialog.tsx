/**
 * NewTargetDialog — create a pacing target.
 *
 * Alert recipients are chosen from the workspace's active members and sent
 * as user IDs (owner decision): the server stores no addresses and looks up
 * each member's email or phone only when an alert goes out.
 */

import { useId, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { FormField } from '@/components/ui/form-field'
import { useCreateTarget, type TargetMetric, type TargetPeriod } from '@/api/pacing'
import { useTeamMembers } from '@/api/team'
import { tx } from '@/i18n/tx'

const METRICS: TargetMetric[] = [
  'spend',
  'revenue',
  'roas',
  'conversions',
  'leads',
  'pipeline_value',
  'won_revenue',
  'cpa',
  'cpl',
]
const PERIODS: TargetPeriod[] = ['monthly', 'quarterly', 'yearly', 'custom']
const PLATFORMS = ['meta', 'google', 'tiktok', 'snapchat', 'linkedin'] as const

type Field = 'name' | 'value' | 'start' | 'end' | 'warning' | 'critical' | 'recipients'
type Errors = Partial<Record<Field, string>>
// Order in which the first invalid field receives focus.
const FIELD_ORDER: Field[] = ['name', 'value', 'start', 'end', 'warning', 'critical']

function serverDetail(err: unknown): string | undefined {
  const detail = (err as { response?: { data?: { detail?: unknown } } })?.response?.data?.detail
  return typeof detail === 'string' ? detail : undefined
}

interface NewTargetDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  /** Called with the new target's name after it is created. */
  onCreated?: (name: string) => void
}

export function NewTargetDialog({ open, onOpenChange, onCreated }: NewTargetDialogProps) {
  const { t } = useTranslation()
  const createTarget = useCreateTarget()
  const members = useTeamMembers()
  const ids = useId()

  const [name, setName] = useState('')
  const [metricType, setMetricType] = useState<TargetMetric>('spend')
  const [targetValue, setTargetValue] = useState('')
  const [periodType, setPeriodType] = useState<TargetPeriod>('monthly')
  const [periodStart, setPeriodStart] = useState('')
  const [periodEnd, setPeriodEnd] = useState('')
  const [platform, setPlatform] = useState('')
  const [warningPct, setWarningPct] = useState('10')
  const [criticalPct, setCriticalPct] = useState('20')
  const [notifySlack, setNotifySlack] = useState(true)
  const [notifyEmail, setNotifyEmail] = useState(true)
  const [notifyWhatsapp, setNotifyWhatsapp] = useState(false)
  const [recipients, setRecipients] = useState<number[]>([])
  const [errors, setErrors] = useState<Errors>({})
  const [submitError, setSubmitError] = useState<string | null>(null)

  const fieldRefs = {
    name: useRef<HTMLInputElement>(null),
    value: useRef<HTMLInputElement>(null),
    start: useRef<HTMLInputElement>(null),
    end: useRef<HTMLInputElement>(null),
    warning: useRef<HTMLInputElement>(null),
    critical: useRef<HTMLInputElement>(null),
  }

  const activeMembers = useMemo(
    () => (members.data ?? []).filter((m) => m.is_active),
    [members.data]
  )
  // Members deactivated since they were ticked are dropped: they have no
  // checkbox any more and the server would refuse them.
  const activeRecipients = recipients.filter((id) => activeMembers.some((m) => m.id === id))

  const validate = (): Errors => {
    const next: Errors = {}
    if (!name.trim()) next.name = t('pacing.newTarget.errors.nameRequired')
    const value = Number(targetValue)
    if (!targetValue || !Number.isFinite(value) || value <= 0) {
      next.value = t('pacing.newTarget.errors.valueRequired')
    }
    if (!periodStart) next.start = t('pacing.newTarget.errors.startRequired')
    if (!periodEnd) next.end = t('pacing.newTarget.errors.endRequired')
    else if (periodStart && periodEnd < periodStart) {
      next.end = t('pacing.newTarget.errors.endBeforeStart')
    }
    const pct = (raw: string) => (raw.trim() === '' ? NaN : Number(raw))
    const warning = pct(warningPct)
    const critical = pct(criticalPct)
    const inRange = (v: number) => Number.isFinite(v) && v >= 0 && v <= 100
    if (!inRange(warning)) next.warning = t('pacing.newTarget.errors.thresholds')
    if (!inRange(critical) || (inRange(warning) && warning > critical)) {
      next.critical = t('pacing.newTarget.errors.thresholds')
    }
    if ((notifyEmail || notifyWhatsapp) && activeRecipients.length === 0) {
      next.recipients = t('pacing.newTarget.errors.recipientRequired')
    }
    return next
  }

  const handleSubmit = async (event: FormEvent) => {
    event.preventDefault()
    setSubmitError(null)
    const found = validate()
    setErrors(found)
    if (Object.keys(found).length > 0) {
      const first = FIELD_ORDER.find((field) => found[field])
      if (first) fieldRefs[first as keyof typeof fieldRefs].current?.focus()
      return
    }

    const trimmed = name.trim()
    try {
      await createTarget.mutateAsync({
        name: trimmed,
        metricType,
        targetValue: Number(targetValue),
        periodType,
        periodStart,
        periodEnd,
        platform: platform || undefined,
        warningThresholdPct: Number(warningPct),
        criticalThresholdPct: Number(criticalPct),
        notifySlack,
        notifyEmail,
        notifyWhatsapp,
        notificationRecipients: activeRecipients,
      })
      onCreated?.(trimmed)
      onOpenChange(false)
    } catch (err) {
      setSubmitError(serverDetail(err) ?? t('pacing.newTarget.errors.failed'))
      // A refusal can mean the member list is stale (someone was deactivated).
      void members.refetch()
    }
  }

  const toggleRecipient = (userId: number) =>
    setRecipients((current) =>
      current.includes(userId) ? current.filter((id) => id !== userId) : [...current, userId]
    )

  const selectClass =
    'w-full py-3 px-4 rounded-xl bg-background border border-border text-foreground focus:border-primary focus:ring-2 focus:ring-primary/20 outline-none'
  const labelClass = 'block text-sm font-medium text-foreground mb-1.5'

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!createTarget.isPending) onOpenChange(next)
      }}
    >
      <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto">
        <DialogHeader>
          <DialogTitle>{t('pacing.newTarget.title')}</DialogTitle>
          <DialogDescription>{t('pacing.newTarget.description')}</DialogDescription>
        </DialogHeader>

        <form onSubmit={handleSubmit} noValidate className="space-y-4">
          {submitError && (
            <div
              role="alert"
              className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950/20 px-4 py-3 text-sm text-red-700 dark:text-red-300"
            >
              {tx(submitError)}
            </div>
          )}

          <FormField
            ref={fieldRefs.name}
            label={t('pacing.newTarget.name')}
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            error={errors.name}
            maxLength={255}
          />

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label htmlFor={`${ids}-metric`} className={labelClass}>
                {t('pacing.newTarget.metric')}
              </label>
              <select
                id={`${ids}-metric`}
                className={selectClass}
                value={metricType}
                onChange={(e) => setMetricType(e.target.value as TargetMetric)}
              >
                {METRICS.map((m) => (
                  <option key={m} value={m}>
                    {t(`pacing.newTarget.metrics.${m}`)}
                  </option>
                ))}
              </select>
            </div>
            <FormField
              ref={fieldRefs.value}
              label={t('pacing.newTarget.value')}
              required
              type="number"
              inputMode="decimal"
              min="0"
              step="any"
              value={targetValue}
              onChange={(e) => setTargetValue(e.target.value)}
              error={errors.value}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor={`${ids}-period`} className={labelClass}>
                {t('pacing.newTarget.period')}
              </label>
              <select
                id={`${ids}-period`}
                className={selectClass}
                value={periodType}
                onChange={(e) => setPeriodType(e.target.value as TargetPeriod)}
              >
                {PERIODS.map((p) => (
                  <option key={p} value={p}>
                    {t(`pacing.newTarget.periods.${p}`)}
                  </option>
                ))}
              </select>
            </div>
            <FormField
              ref={fieldRefs.start}
              label={t('pacing.newTarget.startDate')}
              required
              type="date"
              value={periodStart}
              onChange={(e) => setPeriodStart(e.target.value)}
              error={errors.start}
            />
            <FormField
              ref={fieldRefs.end}
              label={t('pacing.newTarget.endDate')}
              required
              type="date"
              value={periodEnd}
              onChange={(e) => setPeriodEnd(e.target.value)}
              error={errors.end}
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div>
              <label htmlFor={`${ids}-platform`} className={labelClass}>
                {t('pacing.newTarget.platform')}
              </label>
              <select
                id={`${ids}-platform`}
                className={selectClass}
                value={platform}
                onChange={(e) => setPlatform(e.target.value)}
              >
                <option value="">{t('pacing.newTarget.allPlatforms')}</option>
                {PLATFORMS.map((p) => (
                  <option key={p} value={p}>
                    {tx(p.charAt(0).toUpperCase() + p.slice(1))}
                  </option>
                ))}
              </select>
            </div>
            <FormField
              ref={fieldRefs.warning}
              label={t('pacing.newTarget.warningPct')}
              required
              type="number"
              min="0"
              max="100"
              value={warningPct}
              onChange={(e) => setWarningPct(e.target.value)}
              error={errors.warning}
            />
            <FormField
              ref={fieldRefs.critical}
              label={t('pacing.newTarget.criticalPct')}
              required
              type="number"
              min="0"
              max="100"
              value={criticalPct}
              onChange={(e) => setCriticalPct(e.target.value)}
              error={errors.critical}
            />
          </div>

          <fieldset>
            <legend className={labelClass}>{t('pacing.newTarget.notifyVia')}</legend>
            <div className="flex flex-wrap gap-4">
              {(
                [
                  ['slack', notifySlack, setNotifySlack],
                  ['email', notifyEmail, setNotifyEmail],
                  ['whatsapp', notifyWhatsapp, setNotifyWhatsapp],
                ] as const
              ).map(([key, checked, setChecked]) => (
                <label key={key} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={(e) => setChecked(e.target.checked)}
                  />
                  {t(`pacing.newTarget.${key}`)}
                </label>
              ))}
            </div>
          </fieldset>

          <fieldset
            aria-describedby={[
              `${ids}-recipients-help`,
              errors.recipients ? `${ids}-recipients-error` : '',
            ]
              .filter(Boolean)
              .join(' ')}
            aria-invalid={errors.recipients ? true : undefined}
          >
            <legend className={labelClass}>{t('pacing.newTarget.recipients')}</legend>
            <p id={`${ids}-recipients-help`} className="text-xs text-muted-foreground mb-2">
              {t('pacing.newTarget.recipientsHelp')}
            </p>
            {errors.recipients && (
              <p id={`${ids}-recipients-error`} className="text-sm text-red-600 mb-2">
                {errors.recipients}
              </p>
            )}
            {members.isLoading ? (
              <p className="text-sm text-muted-foreground">
                {t('pacing.newTarget.loadingMembers')}
              </p>
            ) : members.isError ? (
              <p className="text-sm text-red-600">{t('pacing.newTarget.membersError')}</p>
            ) : activeMembers.length === 0 && !members.isLoading ? (
              <p className="text-sm text-muted-foreground">{t('pacing.newTarget.noMembers')}</p>
            ) : (
              <div className="max-h-40 overflow-y-auto space-y-1">
                {activeMembers.map((member) => (
                  <label key={member.id} className="flex items-center gap-2 text-sm">
                    <input
                      type="checkbox"
                      checked={recipients.includes(member.id)}
                      onChange={() => toggleRecipient(member.id)}
                    />
                    <span>
                      {member.full_name || member.email}
                      {member.full_name && (
                        <span className="text-muted-foreground"> ({member.email})</span>
                      )}
                    </span>
                  </label>
                ))}
              </div>
            )}
          </fieldset>

          <DialogFooter className="gap-2">
            <button
              type="button"
              onClick={() => onOpenChange(false)}
              disabled={createTarget.isPending}
              className="px-4 py-2 rounded-lg border hover:bg-muted disabled:opacity-50"
            >
              {t('pacing.newTarget.cancel')}
            </button>
            <button
              type="submit"
              disabled={createTarget.isPending}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50"
            >
              {createTarget.isPending ? t('pacing.newTarget.creating') : t('pacing.newTarget.create')}
            </button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  )
}
