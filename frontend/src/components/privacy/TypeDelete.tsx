import { useId } from 'react'
import { useTranslation } from 'react-i18next'

/** The word people type to confirm an action that cannot be undone. */
export const DELETE_WORD = 'DELETE'

export function TypeDelete({ value, onChange }: { value: string; onChange: (v: string) => void }) {
  const { t } = useTranslation()
  const id = useId()
  return (
    <div className="mt-4">
      <label htmlFor={id} className="text-sm text-muted-foreground">
        {t('deletion.typeToConfirm')}
      </label>
      <input
        id={id}
        type="text"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        autoComplete="off"
        className="mt-2 w-full rounded-lg border border-border bg-card px-3 py-2 font-mono text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
      />
    </div>
  )
}
