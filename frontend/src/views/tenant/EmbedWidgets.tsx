/**
 * Embed Widgets Management
 *
 * Allows users to create, manage, and configure embeddable widgets
 * with tier-appropriate branding levels.
 */

import { useState, useEffect, useRef } from 'react';
import {
  ChartBarIcon,
  CheckIcon,
  ClipboardIcon,
  CodeBracketIcon,
  CurrencyDollarIcon,
  ExclamationTriangleIcon,
  EyeIcon,
  GlobeAltIcon,
  KeyIcon,
  LockClosedIcon,
  PlusIcon,
  ShieldCheckIcon,
  TableCellsIcon,
  TrashIcon,
} from '@heroicons/react/24/outline';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { Separator } from '@/components/ui/separator';
import {
  BrandingLevel,
  DomainWhitelist,
  EmbedWidget,
  WIDGET_DIMENSIONS,
  WIDGET_TYPE_INFO,
  WidgetSize,
  WidgetType,
} from '@/types/embedWidgets';
import { tx } from '@/i18n/tx';

const widgetTypeIcons: Record<WidgetType, React.ReactNode> = {
  signal_health: <ShieldCheckIcon className="w-5 h-5" />,
  roas_display: <ChartBarIcon className="w-5 h-5" />,
  campaign_performance: <TableCellsIcon className="w-5 h-5" />,
  trust_gate_status: <LockClosedIcon className="w-5 h-5" />,
  spend_tracker: <CurrencyDollarIcon className="w-5 h-5" />,
  anomaly_alert: <ExclamationTriangleIcon className="w-5 h-5" />,
};

const brandingBadgeColors: Record<BrandingLevel, string> = {
  full: 'bg-warning/20 text-warning border-warning/30',
  minimal: 'bg-info/20 text-info border-info/30',
  none: 'bg-primary/10 text-primary border-primary/30',
};

export default function EmbedWidgets() {
  const [widgets, setWidgets] = useState<EmbedWidget[]>([]);
  const [domains, setDomains] = useState<DomainWhitelist[]>([]);
  const [tierInfo] = useState<{
    tier: string;
    branding_level: BrandingLevel;
    limits: { max_widgets: number; max_domains: number };
    features: { basic_widgets: boolean; minimal_branding: boolean; white_label: boolean };
  } | null>(null);
  const [showCreateDialog, setShowCreateDialog] = useState(false);
  const [showDomainDialog, setShowDomainDialog] = useState(false);
  const [showEmbedCodeDialog, setShowEmbedCodeDialog] = useState(false);
  const [selectedWidget, setSelectedWidget] = useState<EmbedWidget | null>(null);
  const [copiedCode, setCopiedCode] = useState<string | null>(null);
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    return () => {
      timeoutsRef.current.forEach(clearTimeout);
      timeoutsRef.current.clear();
    };
  }, []);

  // New widget form state
  const [newWidget, setNewWidget] = useState({
    name: '',
    description: '',
    widget_type: 'signal_health' as WidgetType,
    widget_size: 'standard' as WidgetSize,
  });

  // New domain form state
  const [newDomain, setNewDomain] = useState({
    domain_pattern: '',
    description: '',
  });

  const handleCreateWidget = () => {
    const widget: EmbedWidget = {
      id: Date.now().toString(),
      ...newWidget,
      branding_level: tierInfo?.branding_level ?? 'full',
      data_scope: { date_range_days: 30 },
      refresh_interval_seconds: 300,
      is_active: true,
      total_views: 0,
      created_at: new Date().toISOString(),
      updated_at: new Date().toISOString(),
    };
    setWidgets([widget, ...widgets]);
    setShowCreateDialog(false);
    setNewWidget({
      name: '',
      description: '',
      widget_type: 'signal_health',
      widget_size: 'standard',
    });
  };

  const handleAddDomain = () => {
    const domain: DomainWhitelist = {
      id: Date.now().toString(),
      domain_pattern: newDomain.domain_pattern.toLowerCase(),
      is_verified: false,
      is_active: true,
      description: newDomain.description,
      created_at: new Date().toISOString(),
    };
    setDomains([domain, ...domains]);
    setShowDomainDialog(false);
    setNewDomain({ domain_pattern: '', description: '' });
  };

  const handleCopyCode = (code: string, type: string) => {
    navigator.clipboard.writeText(code);
    setCopiedCode(type);
    const id = setTimeout(() => setCopiedCode(null), 2000);
    timeoutsRef.current.add(id);
  };

  const generateIframeCode = (widget: EmbedWidget) => {
    const { width, height } =
      widget.widget_size === 'custom'
        ? { width: widget.custom_width, height: widget.custom_height }
        : WIDGET_DIMENSIONS[widget.widget_size];

    return `<iframe
  src="https://app.stratum.ai/embed/v1/widget/${widget.id}?token={YOUR_TOKEN}"
  width="${width}"
  height="${height}"
  frameborder="0"
  sandbox="allow-scripts allow-same-origin"
  loading="lazy"
  title="${widget.name}"
></iframe>`;
  };

  const generateScriptCode = (widget: EmbedWidget) => {
    return `<div id="stratum-widget-${widget.id}"></div>
<script>
(function() {
  var w = document.createElement('script');
  w.src = 'https://app.stratum.ai/embed/v1/loader.js';
  w.async = true;
  w.dataset.widgetId = '${widget.id}';
  w.dataset.token = '{YOUR_TOKEN}';
  document.head.appendChild(w);
})();
</script>`;
  };

  return (
    <div className="p-6 space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h1 className="text-2xl font-bold text-foreground">{tx('Embed Widgets')}</h1>
          <p className="text-muted-foreground mt-1">
            {tx('Create embeddable widgets for external dashboards and reports')}
          </p>
        </div>
        <div className="flex items-center gap-3">
          {tierInfo && (
            <Badge variant="outline" className={brandingBadgeColors[tierInfo.branding_level]}>
              {tierInfo.branding_level === 'full' && tx('Full Branding')}
              {tierInfo.branding_level === 'minimal' && tx('Minimal Branding')}
              {tierInfo.branding_level === 'none' && tx('White Label')}
            </Badge>
          )}
          <Button onClick={() => setShowCreateDialog(true)}>
            <PlusIcon className="w-4 h-4 me-2" />
            {tx('Create Widget')}
          </Button>
        </div>
      </div>

      {/* Tier Info Card */}
      {tierInfo && (
        <Card className="bg-muted border-foreground/10">
          <CardContent className="p-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-6">
                <div>
                  <div className="text-sm text-muted-foreground">{tx('Widgets Used')}</div>
                  <div className="text-2xl font-bold text-foreground">
                    {widgets.length} / {tierInfo.limits.max_widgets}
                  </div>
                </div>
                <Separator orientation="vertical" className="h-12 bg-foreground/10" />
                <div>
                  <div className="text-sm text-muted-foreground">{tx('Domains Whitelisted')}</div>
                  <div className="text-2xl font-bold text-foreground">
                    {domains.length} / {tierInfo.limits.max_domains}
                  </div>
                </div>
                <Separator orientation="vertical" className="h-12 bg-foreground/10" />
                <div>
                  <div className="text-sm text-muted-foreground">{tx('Branding Level')}</div>
                  <div className="text-lg font-semibold text-foreground capitalize">
                    {tierInfo.branding_level === 'none' ? tx('White Label') : tx(tierInfo.branding_level)}
                  </div>
                </div>
              </div>
              {!tierInfo.features.white_label && (
                <Button
                  variant="outline"
                  className="text-primary border-primary/30 hover:bg-primary/10"
                >
                  {tx('Upgrade for White Label')}
                </Button>
              )}
            </div>
          </CardContent>
        </Card>
      )}

      {/* Main Content Tabs */}
      <Tabs defaultValue="widgets" className="space-y-6">
        <TabsList className="bg-card">
          <TabsTrigger value="widgets">{tx('Widgets')}</TabsTrigger>
          <TabsTrigger value="domains">{tx('Domain Whitelist')}</TabsTrigger>
        </TabsList>

        {/* Widgets Tab */}
        <TabsContent value="widgets" className="space-y-4">
          {widgets.length === 0 ? (
            <Card className="bg-card border-foreground/5">
              <CardContent className="p-12 text-center">
                <CodeBracketIcon className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium text-foreground mb-2">{tx('No widgets yet')}</h3>
                <p className="text-muted-foreground mb-4">{tx('Create your first embeddable widget')}</p>
                <Button onClick={() => setShowCreateDialog(true)}>
                  <PlusIcon className="w-4 h-4 me-2" />
                  {tx('Create Widget')}
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
              {widgets.map((widget) => (
                <Card
                  key={widget.id}
                  className="bg-card border-foreground/5 hover:border-foreground/10 transition-colors"
                >
                  <CardHeader className="pb-3">
                    <div className="flex items-start justify-between">
                      <div className="flex items-center gap-3">
                        <div className="p-2 rounded-lg bg-foreground/5">
                          {widgetTypeIcons[widget.widget_type]}
                        </div>
                        <div>
                          <CardTitle className="text-base text-foreground">{tx(widget.name)}</CardTitle>
                          <CardDescription className="text-xs">
                            {tx(WIDGET_TYPE_INFO[widget.widget_type].label)}
                          </CardDescription>
                        </div>
                      </div>
                      <Badge
                        variant="outline"
                        className={
                          widget.is_active
                            ? 'text-success border-success/30'
                            : 'text-muted-foreground border-border'
                        }
                      >
                        {widget.is_active ? tx('Active') : tx('Inactive')}
                      </Badge>
                    </div>
                  </CardHeader>
                  <CardContent className="space-y-4">
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{tx('Size')}</span>
                      <span className="text-foreground capitalize">{tx(widget.widget_size)}</span>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{tx('Branding')}</span>
                      <Badge
                        variant="outline"
                        className={brandingBadgeColors[widget.branding_level]}
                      >
                        {widget.branding_level === 'none' ? tx('None') : tx(widget.branding_level)}
                      </Badge>
                    </div>
                    <div className="flex items-center justify-between text-sm">
                      <span className="text-muted-foreground">{tx('Total Views')}</span>
                      <span className="text-foreground">{widget.total_views.toLocaleString()}</span>
                    </div>
                    <Separator className="bg-foreground/5" />
                    <div className="flex items-center gap-2">
                      <Button
                        variant="outline"
                        size="sm"
                        className="flex-1"
                        onClick={() => {
                          setSelectedWidget(widget);
                          setShowEmbedCodeDialog(true);
                        }}
                      >
                        <CodeBracketIcon className="w-4 h-4 me-1" />
                        {tx('Get Code')}
                      </Button>
                      <Button variant="ghost" size="sm">
                        <EyeIcon className="w-4 h-4" />
                      </Button>
                      <Button
                        variant="ghost"
                        size="sm"
                        className="text-danger hover:text-danger hover:bg-danger/10"
                      >
                        <TrashIcon className="w-4 h-4" />
                      </Button>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>

        {/* Domains Tab */}
        <TabsContent value="domains" className="space-y-4">
          <div className="flex items-center justify-between">
            <p className="text-sm text-muted-foreground">
              {tx('Domains must be whitelisted before they can be used with embed tokens.')}
            </p>
            <Button variant="outline" onClick={() => setShowDomainDialog(true)}>
              <GlobeAltIcon className="w-4 h-4 me-2" />
              {tx('Add Domain')}
            </Button>
          </div>

          {domains.length === 0 ? (
            <Card className="bg-card border-foreground/5">
              <CardContent className="p-12 text-center">
                <GlobeAltIcon className="w-12 h-12 text-muted-foreground mx-auto mb-4" />
                <h3 className="text-lg font-medium text-foreground mb-2">{tx('No domains whitelisted')}</h3>
                <p className="text-muted-foreground mb-4">
                  {tx('Add domains where your widgets will be embedded')}
                </p>
                <Button onClick={() => setShowDomainDialog(true)}>
                  <PlusIcon className="w-4 h-4 me-2" />
                  {tx('Add Domain')}
                </Button>
              </CardContent>
            </Card>
          ) : (
            <div className="space-y-2">
              {domains.map((domain) => (
                <Card key={domain.id} className="bg-card border-foreground/5">
                  <CardContent className="p-4">
                    <div className="flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <GlobeAltIcon className="w-5 h-5 text-muted-foreground" />
                        <div>
                          <div className="font-mono text-foreground">{domain.domain_pattern}</div>
                          {domain.description && (
                            <div className="text-sm text-muted-foreground">{tx(domain.description)}</div>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-3">
                        {domain.is_verified ? (
                          <Badge variant="outline" className="text-success border-success/30">
                            <CheckIcon className="w-3 h-3 me-1" />
                            {tx('Verified')}
                          </Badge>
                        ) : (
                          <Badge variant="outline" className="text-warning border-warning/30">
                            {tx('Pending')}
                          </Badge>
                        )}
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-danger hover:text-danger hover:bg-danger/10"
                        >
                          <TrashIcon className="w-4 h-4" />
                        </Button>
                      </div>
                    </div>
                  </CardContent>
                </Card>
              ))}
            </div>
          )}
        </TabsContent>
      </Tabs>

      {/* Create Widget Dialog */}
      <Dialog open={showCreateDialog} onOpenChange={setShowCreateDialog}>
        <DialogContent className="bg-card border-foreground/10">
          <DialogHeader>
            <DialogTitle className="text-foreground">{tx('Create Embed Widget')}</DialogTitle>
            <DialogDescription>
              {tx('Create a new embeddable widget. Your current branding level will be applied automatically.')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">{tx('Widget Name')}</label>
              <Input
                placeholder={tx('e.g., Client Dashboard Signal Health')}
                value={newWidget.name}
                onChange={(e) => setNewWidget({ ...newWidget, name: e.target.value })}
                className="bg-muted border-foreground/10"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">{tx('Description (optional)')}</label>
              <Input
                placeholder={tx('Brief description of where this widget will be used')}
                value={newWidget.description}
                onChange={(e) => setNewWidget({ ...newWidget, description: e.target.value })}
                className="bg-muted border-foreground/10"
              />
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">{tx('Widget Type')}</label>
              <Select
                value={newWidget.widget_type}
                onValueChange={(value: WidgetType) =>
                  setNewWidget({ ...newWidget, widget_type: value })
                }
              >
                <SelectTrigger className="bg-muted border-foreground/10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-muted border-foreground/10">
                  {Object.entries(WIDGET_TYPE_INFO).map(([type, info]) => (
                    <SelectItem key={type} value={type}>
                      <div className="flex items-center gap-2">
                        {widgetTypeIcons[type as WidgetType]}
                        <span>{tx(info.label)}</span>
                      </div>
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <p className="text-xs text-muted-foreground">
                {tx(WIDGET_TYPE_INFO[newWidget.widget_type].description)}
              </p>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">{tx('Widget Size')}</label>
              <Select
                value={newWidget.widget_size}
                onValueChange={(value: WidgetSize) =>
                  setNewWidget({ ...newWidget, widget_size: value })
                }
              >
                <SelectTrigger className="bg-muted border-foreground/10">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="bg-muted border-foreground/10">
                  <SelectItem value="badge">{tx('Badge (120x40)')}</SelectItem>
                  <SelectItem value="compact">{tx('Compact (200x100)')}</SelectItem>
                  <SelectItem value="standard">{tx('Standard (300x200)')}</SelectItem>
                  <SelectItem value="large">{tx('Large (400x300)')}</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowCreateDialog(false)}>
              {tx('Cancel')}
            </Button>
            <Button onClick={handleCreateWidget} disabled={!newWidget.name}>
              {tx('Create Widget')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Add Domain Dialog */}
      <Dialog open={showDomainDialog} onOpenChange={setShowDomainDialog}>
        <DialogContent className="bg-card border-foreground/10">
          <DialogHeader>
            <DialogTitle className="text-foreground">{tx('Add Domain to Whitelist')}</DialogTitle>
            <DialogDescription>
              {tx('Add a domain where your widgets will be embedded. Supports wildcards like *.example.com')}
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-4">
            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">{tx('Domain Pattern')}</label>
              <Input
                placeholder={tx('e.g., dashboard.example.com or *.example.com')}
                value={newDomain.domain_pattern}
                onChange={(e) => setNewDomain({ ...newDomain, domain_pattern: e.target.value })}
                className="bg-muted border-foreground/10 font-mono"
              />
              <p className="text-xs text-muted-foreground">{tx('Use *.domain.com to allow all subdomains')}</p>
            </div>

            <div className="space-y-2">
              <label className="text-sm text-muted-foreground">{tx('Description (optional)')}</label>
              <Input
                placeholder={tx('e.g., Client reporting portal')}
                value={newDomain.description}
                onChange={(e) => setNewDomain({ ...newDomain, description: e.target.value })}
                className="bg-muted border-foreground/10"
              />
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowDomainDialog(false)}>
              {tx('Cancel')}
            </Button>
            <Button onClick={handleAddDomain} disabled={!newDomain.domain_pattern}>
              {tx('Add Domain')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Embed Code Dialog */}
      <Dialog open={showEmbedCodeDialog} onOpenChange={setShowEmbedCodeDialog}>
        <DialogContent className="bg-card border-foreground/10 max-w-2xl">
          <DialogHeader>
            <DialogTitle className="text-foreground">{tx('Embed Code')}</DialogTitle>
            <DialogDescription>
              {tx('Copy the embed code to add this widget to your site. Replace {YOUR_TOKEN} with your actual token.')}
            </DialogDescription>
          </DialogHeader>

          {selectedWidget && (
            <Tabs defaultValue="iframe" className="mt-4">
              <TabsList className="bg-muted">
                <TabsTrigger value="iframe">{tx('Iframe')}</TabsTrigger>
                <TabsTrigger value="script">{tx('Script')}</TabsTrigger>
              </TabsList>

              <TabsContent value="iframe" className="space-y-3">
                <div className="relative">
                  <pre className="p-4 bg-muted rounded-lg text-sm text-foreground overflow-x-auto">
                    {generateIframeCode(selectedWidget)}
                  </pre>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="absolute top-2 end-2"
                    onClick={() => handleCopyCode(generateIframeCode(selectedWidget), 'iframe')}
                  >
                    {copiedCode === 'iframe' ? (
                      <CheckIcon className="w-4 h-4 text-success" />
                    ) : (
                      <ClipboardIcon className="w-4 h-4" />
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {tx('Simple iframe embed. Best for basic integration.')}
                </p>
              </TabsContent>

              <TabsContent value="script" className="space-y-3">
                <div className="relative">
                  <pre className="p-4 bg-muted rounded-lg text-sm text-foreground overflow-x-auto">
                    {generateScriptCode(selectedWidget)}
                  </pre>
                  <Button
                    variant="ghost"
                    size="sm"
                    className="absolute top-2 end-2"
                    onClick={() => handleCopyCode(generateScriptCode(selectedWidget), 'script')}
                  >
                    {copiedCode === 'script' ? (
                      <CheckIcon className="w-4 h-4 text-success" />
                    ) : (
                      <ClipboardIcon className="w-4 h-4" />
                    )}
                  </Button>
                </div>
                <p className="text-xs text-muted-foreground">
                  {tx('Script embed with automatic loading. More flexible for styling.')}
                </p>
              </TabsContent>
            </Tabs>
          )}

          <div className="mt-4 p-4 bg-warning/10 border border-warning/30 rounded-lg">
            <div className="flex items-start gap-3">
              <KeyIcon className="w-5 h-5 text-warning mt-0.5" />
              <div>
                <div className="text-sm font-medium text-warning">{tx('Token Required')}</div>
                <div className="text-xs text-warning mt-1">
                  {tx('Create an embed token in the Tokens section and replace {YOUR_TOKEN} with the actual token value. Tokens are domain-bound for security.')}
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="ghost" onClick={() => setShowEmbedCodeDialog(false)}>
              {tx('Close')}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
