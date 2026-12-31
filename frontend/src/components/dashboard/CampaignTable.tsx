/**
 * Campaign Table Component
 * Displays campaign performance data in a sortable, filterable table
 */

import React, { useState, useMemo } from 'react'
import { ArrowUp, ArrowDown, Filter, Search, RefreshCw } from 'lucide-react'
import { cn, formatCurrency } from '@/lib/utils'
import { Campaign, TableSortConfig } from '@/types/dashboard'
import { tx } from '@/i18n/tx'

interface CampaignTableProps {
  campaigns: Campaign[]
  onCampaignClick?: (campaignId: string) => void
  onSyncCampaign?: (campaignId: string) => void
  syncingCampaignId?: string | null
  showPriceMetrics?: boolean
  pageSize?: number
}

export const CampaignTable: React.FC<CampaignTableProps> = ({
  campaigns,
  onCampaignClick,
  onSyncCampaign,
  syncingCampaignId,
  showPriceMetrics = true,
  pageSize = 10,
}) => {
  const [sortConfig, setSortConfig] = useState<TableSortConfig>({
    key: 'roas',
    direction: 'desc',
  })
  const [currentPage, setCurrentPage] = useState(1)
  const [searchTerm, setSearchTerm] = useState('')

  // Sort campaigns
  const sortedCampaigns = useMemo(() => {
    const sorted = [...campaigns].sort((a, b) => {
      const aValue = a[sortConfig.key as keyof Campaign]
      const bValue = b[sortConfig.key as keyof Campaign]

      if (typeof aValue === 'number' && typeof bValue === 'number') {
        return sortConfig.direction === 'asc' ? aValue - bValue : bValue - aValue
      }

      const aString = String(aValue).toLowerCase()
      const bString = String(bValue).toLowerCase()

      if (sortConfig.direction === 'asc') {
        return aString.localeCompare(bString)
      } else {
        return bString.localeCompare(aString)
      }
    })

    // Filter by search term
    if (searchTerm) {
      return sorted.filter(
        (campaign) =>
          campaign.campaign_name.toLowerCase().includes(searchTerm.toLowerCase()) ||
          campaign.platform.toLowerCase().includes(searchTerm.toLowerCase())
      )
    }

    return sorted
  }, [campaigns, sortConfig, searchTerm])

  // Pagination
  const totalPages = Math.ceil(sortedCampaigns.length / pageSize)
  const paginatedCampaigns = sortedCampaigns.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize
  )

  // Handle sort
  const handleSort = (key: string) => {
    setSortConfig((prev) => ({
      key,
      direction: prev.key === key && prev.direction === 'desc' ? 'asc' : 'desc',
    }))
  }

  // Get ROAS color - uses semantic status colors from design system
  const getROASColor = (roas: number) => {
    if (roas >= 3.0) return 'text-emerald-600 dark:text-emerald-400 font-bold'
    if (roas >= 2.0) return 'text-emerald-500 dark:text-emerald-500'
    if (roas >= 1.0) return 'text-amber-600 dark:text-amber-400'
    return 'text-red-500 dark:text-red-400'
  }

  // Column header component
  const ColumnHeader: React.FC<{
    label: string
    sortKey: string
    align?: 'left' | 'center' | 'right'
  }> = ({ label, sortKey, align = 'left' }) => {
    const isSorted = sortConfig.key === sortKey
    const alignClass =
      align === 'center' ? 'text-center' : align === 'right' ? 'text-end' : 'text-start'

    return (
      <th
        className={cn(
          'px-6 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider',
          alignClass
        )}
      >
        <button
          type="button"
          onClick={() => handleSort(sortKey)}
          className={cn(
            'flex items-center gap-1 w-full hover:text-foreground transition-colors',
            'focus:outline-none focus-visible:text-foreground focus-visible:underline',
            align === 'center' ? 'justify-center' : align === 'right' ? 'justify-end' : 'justify-start'
          )}
          aria-label={tx('Sort by {{label}} {{isSorted}}', { label: tx(label), isSorted: isSorted ? (sortConfig.direction === 'asc' ? tx('descending') : tx('ascending')) : tx('ascending') })}
          aria-sort={isSorted ? (sortConfig.direction === 'asc' ? 'ascending' : 'descending') : undefined}
        >
          {tx(label)}
          {isSorted &&
            (sortConfig.direction === 'asc' ? (
              <ArrowUp className="h-4 w-4" aria-hidden="true" />
            ) : (
              <ArrowDown className="h-4 w-4" aria-hidden="true" />
            ))}
        </button>
      </th>
    )
  }

  return (
    <div className="w-full">
      {/* Search Bar */}
      <div className="px-6 py-4 border-b">
        <div className="flex items-center gap-4">
          <div className="flex-1 relative">
            <Search className="absolute start-3 top-1/2 -translate-y-1/2 h-4 w-4 text-muted-foreground" />
            <input
              type="text"
              placeholder={tx('Search campaigns...')}
              value={searchTerm}
              onChange={(e) => {
                setSearchTerm(e.target.value)
                setCurrentPage(1)
              }}
              className="w-full ps-10 pe-4 py-2 border rounded-lg bg-background text-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 transition-colors"
              aria-label={tx('Search campaigns by name or platform')}
            />
          </div>
          <button
            className="inline-flex items-center px-4 py-2 border rounded-lg text-sm font-medium text-foreground bg-background hover:bg-muted transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2"
            aria-label={tx('Filter campaigns')}
          >
            <Filter className="h-5 w-5 me-2" aria-hidden="true" />
            {tx('Filter')}
          </button>
        </div>
      </div>

      {/* Table */}
      <div className="overflow-x-auto">
        <table className="min-w-full divide-y divide-border">
          <thead className="bg-muted/50">
            <tr>
              <ColumnHeader label={tx('Campaign Name')} sortKey="campaign_name" />
              <ColumnHeader label={tx('Platform')} sortKey="platform" />
              {showPriceMetrics && <ColumnHeader label={tx('Spend')} sortKey="spend" align="right" />}
              {showPriceMetrics && <ColumnHeader label={tx('Revenue')} sortKey="revenue" align="right" />}
              {showPriceMetrics && <ColumnHeader label={tx('ROAS')} sortKey="roas" align="center" />}
              {showPriceMetrics && <ColumnHeader label={tx('CPA')} sortKey="cpa" align="right" />}
              <ColumnHeader label={tx('Conversions')} sortKey="conversions" align="center" />
              <ColumnHeader label={tx('CTR')} sortKey="ctr" align="center" />
              {onSyncCampaign && (
                <th className="px-4 py-3 text-xs font-medium text-muted-foreground uppercase tracking-wider text-center">
                  {tx('Sync')}
                </th>
              )}
            </tr>
          </thead>
          <tbody className="bg-card divide-y divide-border">
            {paginatedCampaigns.map((campaign) => (
              <tr
                key={campaign.campaign_id}
                onClick={() => onCampaignClick?.(campaign.campaign_id)}
                className="hover:bg-muted/50 cursor-pointer transition-colors"
              >
                <td className="px-6 py-4 md:whitespace-nowrap">
                  <div className="text-sm font-medium text-foreground">{campaign.campaign_name}</div>
                  <div className="text-xs text-muted-foreground">
                    {tx(campaign.campaign_type)} &bull; {campaign.region}
                  </div>
                </td>
                <td className="px-6 py-4 md:whitespace-nowrap">
                  <span className="px-2 py-1 inline-flex text-xs leading-5 font-semibold rounded-full bg-primary/10 text-primary">
                    {tx(campaign.platform)}
                  </span>
                </td>
                {showPriceMetrics && (
                  <td className="px-6 py-4 md:whitespace-nowrap text-sm text-foreground text-end">
                    {formatCurrency(campaign.spend)}
                  </td>
                )}
                {showPriceMetrics && (
                  <td className="px-6 py-4 md:whitespace-nowrap text-sm text-foreground text-end">
                    {formatCurrency(campaign.revenue)}
                  </td>
                )}
                {showPriceMetrics && (
                  <td className="px-6 py-4 md:whitespace-nowrap text-center">
                    <span className={cn('text-sm font-semibold', getROASColor(campaign.roas))}>
                      {campaign.roas.toFixed(2)}x
                    </span>
                  </td>
                )}
                {showPriceMetrics && (
                  <td className="px-6 py-4 md:whitespace-nowrap text-sm text-foreground text-end">
                    {formatCurrency(campaign.cpa)}
                  </td>
                )}
                <td className="px-6 py-4 md:whitespace-nowrap text-sm text-foreground text-center">
                  {campaign.conversions.toLocaleString()}
                </td>
                <td className="px-6 py-4 md:whitespace-nowrap text-sm text-foreground text-center">
                  {campaign.ctr.toFixed(2)}%
                </td>
                {onSyncCampaign && (
                  <td className="px-4 py-4 md:whitespace-nowrap text-center">
                    <button
                      onClick={(e) => {
                        e.stopPropagation()
                        onSyncCampaign(campaign.campaign_id)
                      }}
                      disabled={syncingCampaignId === campaign.campaign_id}
                      className="inline-flex items-center justify-center w-6 h-6 rounded-md hover:bg-muted transition-colors disabled:opacity-50"
                      aria-label={tx('Sync {{campaign_name}}', { campaign_name: campaign.campaign_name })}
                      title={tx('Sync {{campaign_name}} from {{platform}}', { campaign_name: campaign.campaign_name, platform: tx(campaign.platform) })}
                    >
                      <RefreshCw
                        className={cn(
                          'w-4 h-4 text-muted-foreground hover:text-primary',
                          syncingCampaignId === campaign.campaign_id && 'animate-spin text-primary'
                        )}
                      />
                    </button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Pagination */}
      {totalPages > 1 && (
        <div className="px-6 py-4 border-t flex items-center justify-between">
          <div className="text-sm text-muted-foreground">
            {tx('Showing {{currentPage}} to {{currentPage2}} of {{count}} campaigns', { currentPage: (currentPage - 1) * pageSize + 1, currentPage2: Math.min(currentPage * pageSize, sortedCampaigns.length), count: sortedCampaigns.length })}
          </div>
          <div className="flex gap-2">
            <button
              onClick={() => setCurrentPage((prev) => Math.max(1, prev - 1))}
              disabled={currentPage === 1}
              className="px-4 py-2 border rounded-lg text-sm font-medium text-foreground bg-background hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {tx('Previous')}
            </button>
            <span className="px-4 py-2 text-sm text-foreground">
              {tx('Page {{currentPage}} of {{totalPages}}', { currentPage, totalPages })}
            </span>
            <button
              onClick={() => setCurrentPage((prev) => Math.min(totalPages, prev + 1))}
              disabled={currentPage === totalPages}
              className="px-4 py-2 border rounded-lg text-sm font-medium text-foreground bg-background hover:bg-muted disabled:opacity-50 disabled:cursor-not-allowed transition-colors"
            >
              {tx('Next')}
            </button>
          </div>
        </div>
      )}
    </div>
  )
}

export default CampaignTable
