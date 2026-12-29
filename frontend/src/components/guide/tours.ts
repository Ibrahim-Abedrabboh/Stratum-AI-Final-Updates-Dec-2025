/**
 * Role-Based Tour Definitions
 *
 * Each tour is designed for a specific user role to help them
 * understand their primary workflows and features.
 */

import { Step } from 'react-joyride'

export type TourRole = 'superadmin' | 'account_manager' | 'tenant_admin' | 'media_buyer' | 'data_team' | 'general'

export interface TourStep extends Omit<Step, 'content' | 'target'> {
  target: string
  contentKey: string
}

export interface TourConfig {
  id: string
  role: TourRole
  /** Translation keys; the copy lives in the locale files. */
  nameKey: string
  descriptionKey: string
  steps: TourStep[]
}

/**
 * Super Admin Tour
 * Focus: Platform profitability, tenant health, systemic risk
 */
export const superAdminTour: TourConfig = {
  id: 'superadmin-tour',
  role: 'superadmin',
  nameKey: 'tours.superadmin.name',
  descriptionKey: 'tours.superadmin.description',
  steps: [
    {
      target: 'body',
      contentKey: 'tours.superadmin.steps.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="portfolio-kpis"]',
      contentKey: 'tours.superadmin.steps.portfolioKpis',
      placement: 'bottom',
    },
    {
      target: '[data-tour="tenant-health"]',
      contentKey: 'tours.superadmin.steps.tenantHealth',
      placement: 'bottom',
    },
    {
      target: '[data-tour="emq-benchmarks"]',
      contentKey: 'tours.superadmin.steps.emqBenchmarks',
      placement: 'left',
    },
    {
      target: '[data-tour="top-issues"]',
      contentKey: 'tours.superadmin.steps.topIssues',
      placement: 'left',
    },
    {
      target: '[data-tour="autopilot-distribution"]',
      contentKey: 'tours.superadmin.steps.autopilotDistribution',
      placement: 'top',
    },
    {
      target: '[data-tour="tenant-actions"]',
      contentKey: 'tours.superadmin.steps.tenantActions',
      placement: 'bottom',
    },
  ],
}

/**
 * Account Manager Tour
 * Focus: Reduce firefighting, explain performance, drive renewals
 */
export const accountManagerTour: TourConfig = {
  id: 'account-manager-tour',
  role: 'account_manager',
  nameKey: 'tours.accountManager.name',
  descriptionKey: 'tours.accountManager.description',
  steps: [
    {
      target: 'body',
      contentKey: 'tours.accountManager.steps.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="portfolio-list"]',
      contentKey: 'tours.accountManager.steps.portfolioList',
      placement: 'bottom',
    },
    {
      target: '[data-tour="priority-alerts"]',
      contentKey: 'tours.accountManager.steps.priorityAlerts',
      placement: 'bottom',
    },
    {
      target: '[data-tour="tenant-narrative"]',
      contentKey: 'tours.accountManager.steps.tenantNarrative',
      placement: 'right',
    },
    {
      target: '[data-tour="fix-playbook"]',
      contentKey: 'tours.accountManager.steps.fixPlaybook',
      placement: 'left',
    },
    {
      target: '[data-tour="export-pdf"]',
      contentKey: 'tours.accountManager.steps.exportPdf',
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
  nameKey: 'tours.tenantAdmin.name',
  descriptionKey: 'tours.tenantAdmin.description',
  steps: [
    {
      target: 'body',
      contentKey: 'tours.tenantAdmin.steps.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="trust-header"]',
      contentKey: 'tours.tenantAdmin.steps.trustHeader',
      placement: 'bottom',
    },
    {
      target: '[data-tour="confidence-band"]',
      contentKey: 'tours.tenantAdmin.steps.confidenceBand',
      placement: 'bottom',
    },
    {
      target: '[data-tour="autopilot-mode"]',
      contentKey: 'tours.tenantAdmin.steps.autopilotMode',
      placement: 'bottom',
    },
    {
      target: '[data-tour="kpi-strip"]',
      contentKey: 'tours.tenantAdmin.steps.kpiStrip',
      placement: 'bottom',
    },
    {
      target: '[data-tour="fix-playbook"]',
      contentKey: 'tours.tenantAdmin.steps.fixPlaybook',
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
  nameKey: 'tours.mediaBuyer.name',
  descriptionKey: 'tours.mediaBuyer.description',
  steps: [
    {
      target: 'body',
      contentKey: 'tours.mediaBuyer.steps.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="console-header"]',
      contentKey: 'tours.mediaBuyer.steps.consoleHeader',
      placement: 'bottom',
    },
    {
      target: '[data-tour="allowed-actions"]',
      contentKey: 'tours.mediaBuyer.steps.allowedActions',
      placement: 'bottom',
    },
    {
      target: '[data-tour="action-cards"]',
      contentKey: 'tours.mediaBuyer.steps.actionCards',
      placement: 'left',
    },
    {
      target: '[data-tour="apply-action"]',
      contentKey: 'tours.mediaBuyer.steps.applyAction',
      placement: 'left',
    },
    {
      target: '[data-tour="fix-first"]',
      contentKey: 'tours.mediaBuyer.steps.fixFirst',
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
  nameKey: 'tours.dataTeam.name',
  descriptionKey: 'tours.dataTeam.description',
  steps: [
    {
      target: 'body',
      contentKey: 'tours.dataTeam.steps.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="platform-signals"]',
      contentKey: 'tours.dataTeam.steps.platformSignals',
      placement: 'bottom',
    },
    {
      target: '[data-tour="emq-drivers"]',
      contentKey: 'tours.dataTeam.steps.emqDrivers',
      placement: 'left',
    },
    {
      target: '[data-tour="active-incidents"]',
      contentKey: 'tours.dataTeam.steps.activeIncidents',
      placement: 'left',
    },
    {
      target: '[data-tour="resolution-steps"]',
      contentKey: 'tours.dataTeam.steps.resolutionSteps',
      placement: 'right',
    },
    {
      target: '[data-tour="recovery-metrics"]',
      contentKey: 'tours.dataTeam.steps.recoveryMetrics',
      placement: 'left',
    },
    {
      target: '[data-tour="volatility-badge"]',
      contentKey: 'tours.dataTeam.steps.volatilityBadge',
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
  nameKey: 'tours.general.name',
  descriptionKey: 'tours.general.description',
  steps: [
    {
      target: 'body',
      contentKey: 'tours.general.steps.welcome',
      placement: 'center',
      disableBeacon: true,
    },
    {
      target: '[data-tour="sidebar"]',
      contentKey: 'tours.general.steps.sidebar',
      placement: 'right',
    },
    {
      target: '[data-tour="overview"]',
      contentKey: 'tours.general.steps.overview',
      placement: 'bottom',
    },
    {
      target: '[data-tour="settings"]',
      contentKey: 'tours.general.steps.settings',
      placement: 'left',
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
      return accountManagerTour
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
 * Get all available tours
 */
export function getAllTours(): TourConfig[] {
  return [
    superAdminTour,
    accountManagerTour,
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
