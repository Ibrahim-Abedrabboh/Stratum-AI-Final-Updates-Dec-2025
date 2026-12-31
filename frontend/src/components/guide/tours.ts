/**
 * Role-Based Tour Definitions
 *
 * Each tour is designed for a specific user role to help them
 * understand their primary workflows and features.
 */

import { Step } from 'react-joyride'

export type TourRole = 'superadmin' | 'account_manager' | 'tenant_admin' | 'media_buyer' | 'data_team' | 'general'

export interface TourStep extends Omit<Step, 'content'> {
  /** Translation key for the copy. */
  contentKey: string
}

export interface TourConfig {
  id: string
  role: TourRole
  name: string
  description: string
  steps: TourStep[]
}

/**
 * Super Admin Tour
 * Focus: Platform profitability, tenant health, systemic risk
 */
export const superAdminTour: TourConfig = {
  id: 'superadmin-tour',
  role: 'superadmin',
  name: 'Platform Control Tour',
  description: 'Learn how to monitor and manage your entire platform',
  steps: [
    {
      target: 'body',
      contentKey: 'tour.superadmin.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="portfolio-kpis"]',
      contentKey: 'tour.superadmin.portfolioKpis',
      placement: 'bottom',
    },
    {
      target: '[data-tour="tenant-health"]',
      contentKey: 'tour.superadmin.tenantHealth',
      placement: 'bottom',
    },
    {
      target: '[data-tour="emq-benchmarks"]',
      contentKey: 'tour.superadmin.emqBenchmarks',
      placement: 'left',
    },
    {
      target: '[data-tour="tenant-actions"]',
      contentKey: 'tour.superadmin.tenantActions',
      placement: 'bottom',
    },
  ],
}

/**
 * Account Manager Tour: the portfolio page
 * Focus: Reduce firefighting, drive renewals
 */
export const portfolioTour: TourConfig = {
  id: 'account-manager-tour',
  role: 'account_manager',
  name: 'Portfolio Management Tour',
  description: 'Learn how to manage your assigned tenants effectively',
  steps: [
    {
      target: 'body',
      contentKey: 'tour.accountManager.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="portfolio-list"]',
      contentKey: 'tour.accountManager.portfolioList',
      placement: 'bottom',
    },
    {
      target: '[data-tour="priority-alerts"]',
      contentKey: 'tour.accountManager.priorityAlerts',
      placement: 'bottom',
    },
  ],
}

/**
 * Account Manager Tour: one tenant's narrative page
 * Focus: Explain performance to stakeholders
 */
export const tenantNarrativeTour: TourConfig = {
  id: 'tenant-narrative-tour',
  role: 'account_manager',
  name: 'Tenant Narrative Tour',
  description: 'Learn how to explain a tenant\'s performance',
  steps: [
    {
      target: '[data-tour="narrative-tabs"]',
      contentKey: 'tour.accountManager.tenantNarrative',
      placement: 'bottom',
      disableBeacon: true,
    },
    {
      target: '[data-tour="fix-playbook"]',
      contentKey: 'tour.accountManager.fixPlaybook',
      placement: 'left',
    },
    {
      target: '[data-tour="export-pdf"]',
      contentKey: 'tour.accountManager.exportPdf',
      placement: 'bottom',
    },
  ],
}

/**
 * Tenant Admin Tour
 * Focus: Trust, control, decisions, reporting
 */
export const tenantAdminTour: TourConfig = {
  id: 'tenant-admin-tour',
  role: 'tenant_admin',
  name: 'Trust Dashboard Tour',
  description: 'Learn how to trust your data and make confident decisions',
  steps: [
    {
      target: 'body',
      contentKey: 'tour.tenantAdmin.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="trust-header"]',
      contentKey: 'tour.tenantAdmin.trustHeader',
      placement: 'bottom',
    },
    {
      target: '[data-tour="confidence-band"]',
      contentKey: 'tour.tenantAdmin.confidenceBand',
      placement: 'bottom',
    },
    {
      target: '[data-tour="autopilot-mode"]',
      contentKey: 'tour.tenantAdmin.autopilotMode',
      placement: 'bottom',
    },
    {
      target: '[data-tour="kpi-strip"]',
      contentKey: 'tour.tenantAdmin.kpiStrip',
      placement: 'bottom',
    },
    {
      target: '[data-tour="fix-playbook"]',
      contentKey: 'tour.tenantAdmin.fixPlaybook',
      placement: 'left',
    },
  ],
}

/**
 * Media Buyer Tour
 * Focus: Optimize fast but safely; know what's allowed today
 */
export const mediaBuyerTour: TourConfig = {
  id: 'media-buyer-tour',
  role: 'media_buyer',
  name: 'Daily Console Tour',
  description: 'Learn how to optimize campaigns while staying safe',
  steps: [
    {
      target: 'body',
      contentKey: 'tour.mediaBuyer.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="console-header"]',
      contentKey: 'tour.mediaBuyer.consoleHeader',
      placement: 'bottom',
    },
    {
      target: '[data-tour="allowed-actions"]',
      contentKey: 'tour.mediaBuyer.allowedActions',
      placement: 'bottom',
    },
    {
      target: '[data-tour="action-cards"]',
      contentKey: 'tour.mediaBuyer.actionCards',
      placement: 'left',
    },
    {
      target: '[data-tour="fix-first"]',
      contentKey: 'tour.mediaBuyer.fixFirst',
      placement: 'top',
    },
  ],
}

/**
 * Data Team Tour
 * Focus: Diagnose signal issues, recover fast, reduce volatility
 */
export const dataTeamTour: TourConfig = {
  id: 'data-team-tour',
  role: 'data_team',
  name: 'Signal Hub Tour',
  description: 'Learn how to diagnose and fix signal issues',
  steps: [
    {
      target: 'body',
      contentKey: 'tour.dataTeam.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="platform-signals"]',
      contentKey: 'tour.dataTeam.platformSignals',
      placement: 'bottom',
    },
    {
      target: '[data-tour="emq-drivers"]',
      contentKey: 'tour.dataTeam.emqDrivers',
      placement: 'left',
    },
    {
      target: '[data-tour="active-incidents"]',
      contentKey: 'tour.dataTeam.activeIncidents',
      placement: 'left',
    },
    {
      target: '[data-tour="resolution-steps"]',
      contentKey: 'tour.dataTeam.resolutionSteps',
      placement: 'right',
    },
    {
      target: '[data-tour="volatility-badge"]',
      contentKey: 'tour.dataTeam.volatilityBadge',
      placement: 'bottom',
    },
  ],
}

/**
 * General Tour (for users without specific role)
 */
export const generalTour: TourConfig = {
  id: 'general-tour',
  role: 'general',
  name: 'Platform Overview',
  description: 'Get familiar with the Stratum AI platform',
  steps: [
    {
      target: 'body',
      contentKey: 'tour.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="sidebar"]',
      contentKey: 'tour.sidebar',
      placement: 'right',
    },
    {
      target: '[data-tour="overview"]',
      contentKey: 'tour.overview',
      placement: 'right',
    },
    {
      target: '[data-tour="settings"]',
      contentKey: 'tour.settings',
      placement: 'bottom',
    },
  ],
}

/**
 * Get tour by role
 */
export function getTourByRole(role: TourRole): TourConfig {
  switch (role) {
    case 'superadmin':
      return superAdminTour
    case 'account_manager':
      return portfolioTour
    case 'tenant_admin':
      return tenantAdminTour
    case 'media_buyer':
      return mediaBuyerTour
    case 'data_team':
      return dataTeamTour
    default:
      return generalTour
  }
}

/**
 * The step whose target tells which page a tour is about: its first element.
 * Later targets can appear on several pages.
 */
export function getPageMarker(tour: TourConfig): TourStep | undefined {
  return tour.steps.find((step) => step.target !== 'body')
}

/**
 * Get all available tours
 */
export function getAllTours(): TourConfig[] {
  return [
    superAdminTour,
    portfolioTour,
    tenantNarrativeTour,
    tenantAdminTour,
    mediaBuyerTour,
    dataTeamTour,
    generalTour,
  ]
}

/**
 * Check if user has completed a specific tour
 */
export function hasTourCompleted(tourId: string): boolean {
  return localStorage.getItem(`stratum_tour_${tourId}_completed`) === 'true'
}

/**
 * Mark tour as completed
 */
export function markTourCompleted(tourId: string): void {
  localStorage.setItem(`stratum_tour_${tourId}_completed`, 'true')
}

/**
 * Reset tour completion status
 */
export function resetTour(tourId: string): void {
  localStorage.removeItem(`stratum_tour_${tourId}_completed`)
}

/**
 * Reset all tours
 */
export function resetAllTours(): void {
  getAllTours().forEach(tour => resetTour(tour.id))
}
