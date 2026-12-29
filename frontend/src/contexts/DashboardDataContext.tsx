/**
 * Dashboard data context
 *
 * One set of API queries shared by the Custom Dashboard widgets, so they agree
 * with each other. It only ever holds the tenant's own data.
 */
import { createContext, useContext, type ReactNode } from 'react'
import { useDashboardCampaigns, useDashboardOverview } from '@/api/dashboard'
import { useDailyKPIs } from '@/api/pacing'

function useDashboardQueries() {
  const day = (offset: number) =>
    new Date(Date.now() - offset * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)
  return {
    overview: useDashboardOverview('30d'),
    topCampaigns: useDashboardCampaigns({
      status: 'active',
      sort_by: 'roas',
      sort_order: 'desc',
      page_size: 5,
    }),
    daily: useDailyKPIs({ startDate: day(29), endDate: day(0) }),
  }
}

type DashboardData = ReturnType<typeof useDashboardQueries>

const DashboardDataContext = createContext<DashboardData | null>(null)

export function DashboardDataProvider({ children }: { children: ReactNode }) {
  const data = useDashboardQueries()
  return <DashboardDataContext.Provider value={data}>{children}</DashboardDataContext.Provider>
}

/** The shared queries. Must be used inside <DashboardDataProvider>. */
export function useDashboardData(): DashboardData {
  const data = useContext(DashboardDataContext)
  if (!data) {
    throw new Error('useDashboardData must be used inside <DashboardDataProvider>')
  }
  return data
}
