import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { apiClient } from '@/api/client'
import { toast } from '@/components/ui/use-toast'
import { useAuth } from '@/contexts/AuthContext'
import { tx } from '@/i18n/tx'

const FIELDS = [
  ['current', 'settings.currentPassword', 'current-password'],
  ['next', 'settings.newPassword', 'new-password'],
  ['confirm', 'settings.confirmPassword', 'new-password'],
] as const

/** Change your own password. The API ends every session, so this signs out too. */
export function ChangePassword() {
  const { t } = useTranslation()
  const { logout } = useAuth()
  const [values, setValues] = useState({ current: '', next: '', confirm: '' })
  const [error, setError] = useState('')
  const [saving, setSaving] = useState(false)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (values.next !== values.confirm) {
      setError(t('settings.passwordMismatch'))
      return
    }
    setError('')
    setSaving(true)
    try {
      await apiClient.post('/users/me/password', {
        current_password: values.current,
        new_password: values.next,
      })
      toast({ title: t('settings.passwordChanged') })
      logout()
    } catch (err) {
      const response = (err as { response?: { status?: number; data?: { detail?: unknown } } })
        .response
      const detail = response?.data?.detail
      if (response?.status === 422) setError(t('settings.passwordRules'))
      else if ([400, 429].includes(response?.status ?? 0) && typeof detail === 'string') {
        setError(tx(detail))
      } else setError(t('settings.passwordNotChanged'))
    } finally {
      setSaving(false)
    }
  }

  return (
    <form onSubmit={submit} className="space-y-3">
      {FIELDS.map(([key, label, autoComplete]) => (
        <input
          key={key}
          type="password"
          required
          autoComplete={autoComplete}
          aria-label={t(label)}
          placeholder={t(label)}
          value={values[key]}
          onChange={(e) => setValues((v) => ({ ...v, [key]: e.target.value }))}
          className="w-full rounded-xl border border-border bg-background px-4 py-2 focus:outline-none focus:ring-2 focus:ring-primary/20"
        />
      ))}
      <p className="text-sm text-muted-foreground">{t('settings.passwordRules')}</p>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {tx(error)}
        </p>
      )}
      <button
        type="submit"
        disabled={saving}
        className="rounded-full bg-primary px-4 py-2 text-primary-foreground transition-colors hover:bg-primary/90 disabled:opacity-50"
      >
        {t('settings.updatePassword')}
      </button>
    </form>
  )
}
