import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import {
  X,
  BookOpen,
  PlayCircle,
  FileText,
  ChevronRight,
  Search,
  GraduationCap,
  Lightbulb,
  Zap,
} from 'lucide-react'
import { useJoyride } from './JoyrideWrapper'
import { tx } from '@/i18n/tx'

interface LearningHubProps {
  isOpen: boolean
  onClose: () => void
}

interface LearningResource {
  /** Route of an existing public page. */
  href: string
  title: string
  description: string
}

interface LearningCategory {
  id: string
  title: string
  icon: React.ReactNode
  resources: LearningResource[]
}

export function LearningHub({ isOpen, onClose }: LearningHubProps) {
  const { t } = useTranslation()
  const { startTour } = useJoyride()
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null)

  const categories: LearningCategory[] = [
    {
      id: 'getting-started',
      title: t('learningHub.categories.gettingStarted'),
      icon: <GraduationCap className="w-5 h-5" />,
      resources: [
        {
          href: '/docs/quickstart',
          title: t('learningHub.resources.quickStart'),
          description: t('learningHub.resources.quickStartDesc'),
        },
        {
          href: '/docs/first-campaign',
          title: t('learningHub.resources.firstCampaign'),
          description: t('learningHub.resources.firstCampaignDesc'),
        },
        {
          href: '/docs/tutorials/troubleshooting',
          title: t('learningHub.resources.troubleshooting'),
          description: t('learningHub.resources.troubleshootingDesc'),
        },
      ],
    },
    {
      id: 'analytics',
      title: t('learningHub.categories.analytics'),
      icon: <Lightbulb className="w-5 h-5" />,
      resources: [
        {
          href: '/docs/signal-health',
          title: t('learningHub.resources.signalHealth'),
          description: t('learningHub.resources.signalHealthDesc'),
        },
        {
          href: '/glossary',
          title: t('learningHub.resources.glossary'),
          description: t('learningHub.resources.glossaryDesc'),
        },
      ],
    },
    {
      id: 'automation',
      title: t('learningHub.categories.automation'),
      icon: <Zap className="w-5 h-5" />,
      resources: [
        {
          href: '/docs/autopilot',
          title: t('learningHub.resources.autopilotRules'),
          description: t('learningHub.resources.autopilotRulesDesc'),
        },
        {
          href: '/docs/tutorials/best-practices',
          title: t('learningHub.resources.bestPractices'),
          description: t('learningHub.resources.bestPracticesDesc'),
        },
      ],
    },
  ]

  const filteredCategories = categories
    .map((category) => ({
      ...category,
      resources: category.resources.filter(
        (resource) =>
          resource.title.toLowerCase().includes(searchQuery.toLowerCase()) ||
          resource.description.toLowerCase().includes(searchQuery.toLowerCase())
      ),
    }))
    .filter((category) => category.resources.length > 0)

  if (!isOpen) return null

  return (
    <div className="fixed inset-y-0 end-0 w-96 max-w-full bg-background border-s shadow-xl z-50 flex flex-col">
      {/* Header */}
      <div className="flex items-center justify-between p-4 border-b">
        <div className="flex items-center gap-2">
          <BookOpen className="w-5 h-5 text-primary" />
          <h2 className="font-semibold">{t('learningHub.title')}</h2>
        </div>
        <button
          onClick={onClose}
          aria-label={t('learningHub.close')}
          className="p-1.5 rounded-lg hover:bg-muted transition-colors"
        >
          <X className="w-5 h-5" />
        </button>
      </div>

      {/* Search */}
      <div className="p-4 border-b">
        <div className="relative">
          <Search className="absolute start-3 top-1/2 -translate-y-1/2 w-4 h-4 text-muted-foreground" />
          <input
            type="text"
            placeholder={t('learningHub.searchPlaceholder')}
            aria-label={t('learningHub.searchPlaceholder')}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full ps-10 pe-4 py-2 rounded-lg border bg-background focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
        </div>
      </div>

      {/* Quick Actions */}
      <div className="p-4 border-b bg-muted/30">
        <button
          onClick={() => {
            startTour()
            onClose()
          }}
          className="w-full flex items-center gap-3 p-3 rounded-lg bg-primary/10 hover:bg-primary/20 transition-colors text-start"
        >
          <div className="p-2 rounded-lg bg-primary/20">
            <PlayCircle className="w-5 h-5 text-primary" />
          </div>
          <div>
            <p className="font-medium text-sm">{t('learningHub.restartTour')}</p>
            <p className="text-xs text-muted-foreground">
              {t('learningHub.restartTourDesc')}
            </p>
          </div>
          <ChevronRight className="w-4 h-4 ms-auto text-muted-foreground rtl:rotate-180" />
        </button>
      </div>

      {/* Content */}
      <div className="flex-1 overflow-y-auto p-4 space-y-6">
        {selectedCategory ? (
          // Show resources for selected category
          <div>
            <button
              onClick={() => setSelectedCategory(null)}
              className="text-sm text-primary hover:underline mb-4 flex items-center gap-1"
            >
              <ChevronRight className="w-4 h-4 rotate-180 rtl:rotate-0" />
              {t('learningHub.backToCategories')}
            </button>
            {categories
              .find((c) => c.id === selectedCategory)
              ?.resources.map((resource) => (
                <ResourceCard key={resource.href} resource={resource} />
              ))}
            <p className="text-xs text-muted-foreground">{t('learningHub.linkNote')}</p>
          </div>
        ) : filteredCategories.length === 0 ? (
          <p role="status" className="text-sm text-muted-foreground text-center">
            {t('learningHub.noResults')}
          </p>
        ) : (
          // Show categories
          filteredCategories.map((category) => (
            <div key={category.id}>
              <button
                onClick={() => setSelectedCategory(category.id)}
                className="w-full flex items-center justify-between p-3 rounded-lg hover:bg-muted transition-colors"
              >
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-primary/10">{category.icon}</div>
                  <div className="text-start">
                    <p className="font-medium">{tx(category.title)}</p>
                    <p className="text-xs text-muted-foreground">
                      {t('learningHub.guideCount', { total: category.resources.length })}
                    </p>
                  </div>
                </div>
                <ChevronRight className="w-4 h-4 text-muted-foreground rtl:rotate-180" />
              </button>

              {/* Preview first 2 resources */}
              <div className="ms-12 mt-2 space-y-2">
                {category.resources.slice(0, 2).map((resource) => (
                  <div
                    key={resource.href}
                    className="flex items-center gap-2 text-sm text-muted-foreground"
                  >
                    <FileText className="w-4 h-4 text-primary flex-shrink-0" />
                    <span className="truncate">{tx(resource.title)}</span>
                  </div>
                ))}
              </div>
            </div>
          ))
        )}
      </div>

      {/* Footer */}
      <div className="p-4 border-t bg-muted/30">
        <p className="text-xs text-muted-foreground text-center">
          {t('learningHub.needHelp')}{' '}
          <Link
            to="/contact"
            target="_blank"
            rel="noopener noreferrer"
            className="text-primary hover:underline"
          >
            {t('learningHub.contactSupport')}
          </Link>
        </p>
      </div>
    </div>
  )
}

function ResourceCard({ resource }: { resource: LearningResource }) {
  return (
    <Link
      to={resource.href}
      target="_blank"
      rel="noopener noreferrer"
      className="block p-4 rounded-lg border bg-card hover:shadow-md transition-shadow mb-3 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
    >
      <div className="flex items-start gap-3">
        <div className="p-2 rounded-lg bg-primary/10 text-primary">
          <FileText className="w-5 h-5" />
        </div>
        <div className="flex-1 min-w-0">
          <h4 className="font-medium text-sm">{tx(resource.title)}</h4>
          <p className="text-xs text-muted-foreground mt-1">{tx(resource.description)}</p>
        </div>
      </div>
    </Link>
  )
}

export default LearningHub
