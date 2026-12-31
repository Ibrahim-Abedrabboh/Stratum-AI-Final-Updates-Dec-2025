/**
 * System Status Page — landing-themed (ink + ember).
 */

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { usePageContent, type StatusPageContent } from '@/api/cms';
import { PageLayout } from '@/components/landing/PageLayout';
import { CTA } from '@/components/landing/CTA';
import { MktCard, MktHero } from '@/components/landing/marketing';
import {
  ArrowPathIcon,
  CheckCircleIcon,
  ClockIcon,
  CloudIcon,
  CpuChipIcon,
  ExclamationTriangleIcon,
  ServerIcon,
  ShieldCheckIcon,
  SignalIcon,
  XCircleIcon,
} from '@heroicons/react/24/outline';
import { tx } from '@/i18n/tx';

type ServiceStatus = 'operational' | 'degraded' | 'outage' | 'maintenance';

interface Service {
  name: string;
  status: ServiceStatus;
  uptime: string;
  latency: string;
  icon: typeof ServerIcon;
}

interface Incident {
  id: string;
  title: string;
  status: 'investigating' | 'identified' | 'monitoring' | 'resolved';
  severity: 'minor' | 'major' | 'critical';
  createdAt: string;
  updatedAt: string;
  updates: { time: string; message: string }[];
}

const getStatusTextClass = (status: ServiceStatus) => {
  switch (status) {
    case 'operational':
      return 'text-success';
    case 'degraded':
      return 'text-warning';
    case 'outage':
      return 'text-destructive';
    case 'maintenance':
      return 'text-accent';
    default:
      return 'text-muted-foreground';
  }
};

const getStatusIcon = (status: ServiceStatus) => {
  switch (status) {
    case 'operational':
      return <CheckCircleIcon className="w-5 h-5 text-success" />;
    case 'degraded':
      return <ExclamationTriangleIcon className="w-5 h-5 text-warning" />;
    case 'outage':
      return <XCircleIcon className="w-5 h-5 text-destructive" />;
    case 'maintenance':
      return <ClockIcon className="w-5 h-5 text-accent" />;
    default:
      return null;
  }
};

const getSeverityDotClass = (severity: string) => {
  switch (severity) {
    case 'minor':
      return 'bg-warning';
    case 'major':
      return 'bg-destructive';
    case 'critical':
      return 'bg-destructive';
    default:
      return 'bg-muted-foreground';
  }
};

const serviceIconMap: Record<string, typeof ServerIcon> = {
  ServerIcon,
  CloudIcon,
  ShieldCheckIcon,
  CpuChipIcon,
  ArrowPathIcon,
  SignalIcon,
};

export default function StatusPage() {
  const { content } = usePageContent<StatusPageContent>('status');
  const [expandedIncident, setExpandedIncident] = useState<string | null>(null);

  // Never show a status nobody measured: services and incidents come only from
  // the CMS, and the page says so when there are none.
  const services: Service[] = (content?.services ?? []).map((s) => ({
        name: s.name,
        status: s.status as ServiceStatus,
        uptime: s.uptime,
        latency: s.latency,
        icon: serviceIconMap[s.name.replace(/\s+/g, '')] || ServerIcon,
      }));

  const recentIncidents: Incident[] = (content?.incidents ?? []).map((inc, i) => ({
        id: String(i + 1),
        title: inc.title,
        status: inc.status as Incident['status'],
        severity: inc.severity as Incident['severity'],
        createdAt: inc.date,
        updatedAt: inc.date,
        updates: inc.updates,
      }));

  const allOperational = services.every((s) => s.status === 'operational');

  return (
    <PageLayout>
      <MktHero
        title={tx('System Status')}
        subtitle={tx('The state of each Stratum AI service, and any recent incidents.')}
      >
        {services.length > 0 && (
          <p
            className={`mt-6 flex items-center gap-3 text-lg font-semibold ${
              allOperational ? 'text-success' : 'text-warning'
            }`}
          >
            {allOperational ? (
              <CheckCircleIcon className="h-6 w-6" />
            ) : (
              <ExclamationTriangleIcon className="h-6 w-6" />
            )}
            {allOperational ? tx('All Systems Operational') : tx('Some Systems Degraded')}
          </p>
        )}
      </MktHero>

      {services.length > 0 ? (
        <>
          {/* Services List */}
          <section className="pb-7">
            <div className="max-w-4xl mx-auto px-6 lg:px-8">
              <h2 className="text-h1 text-foreground font-semibold mb-6">{tx('Services')}</h2>
              <div className="space-y-3">
                {services.map((service) => (
                  <MktCard
                    key={service.name}
                    className="!rounded-2xl flex flex-wrap items-center justify-between gap-3 p-4"
                  >
                    <div className="flex items-center gap-4">
                      <service.icon className="w-5 h-5 text-muted-foreground" />
                      <span className="text-body text-foreground font-medium">{tx(service.name)}</span>
                    </div>
                    <div className="flex items-center gap-6">
                      <div className="text-end">
                        <span className="text-micro text-muted-foreground">{tx('Uptime')}</span>
                        <p className="text-meta text-foreground font-mono">{service.uptime}</p>
                      </div>
                      <div className="text-end">
                        <span className="text-micro text-muted-foreground">{tx('Latency')}</span>
                        <p className="text-meta text-foreground font-mono">{service.latency}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        {getStatusIcon(service.status)}
                        <span
                          className={`text-meta font-medium capitalize ${getStatusTextClass(
                            service.status
                          )}`}
                        >
                          {tx(service.status)}
                        </span>
                      </div>
                    </div>
                  </MktCard>
                ))}
              </div>
            </div>
          </section>

          {/* Recent Incidents */}
          <section className="pb-7">
            <div className="max-w-4xl mx-auto px-6 lg:px-8">
              <h2 className="text-h1 text-foreground font-semibold mb-6">{tx('Recent Incidents')}</h2>

              {recentIncidents.length === 0 ? (
                <MktCard className="p-6 text-center">
                  <CheckCircleIcon className="w-12 h-12 mx-auto mb-4 text-success" />
                  <p className="text-body text-foreground font-medium">{tx('No incidents reported')}</p>
                  <p className="text-meta text-muted-foreground mt-1">
                    {tx('All systems have been operating normally.')}
                  </p>
                </MktCard>
              ) : (
                <div className="space-y-4">
                  {recentIncidents.map((incident) => (
                    <MktCard key={incident.id} className="overflow-hidden">
                      <button
                        className="w-full flex items-center justify-between p-4"
                        onClick={() =>
                          setExpandedIncident(expandedIncident === incident.id ? null : incident.id)
                        }
                      >
                        <div className="flex items-center gap-3">
                          <span
                            className={`w-2 h-2 rounded-full ${getSeverityDotClass(
                              incident.severity
                            )}`}
                          />
                          <span className="text-body text-foreground font-medium">
                            {tx(incident.title)}
                          </span>
                          <span
                            className={`text-micro font-medium px-2 py-0.5 rounded-full capitalize border ${
                              incident.status === 'resolved'
                                ? 'bg-success/10 text-success border-success/20'
                                : 'bg-warning/10 text-warning border-warning/20'
                            }`}
                          >
                            {tx(incident.status)}
                          </span>
                        </div>
                        <span className="text-meta text-muted-foreground">{incident.createdAt}</span>
                      </button>

                      {expandedIncident === incident.id && (
                        <div className="px-4 pb-4 border-t border-border">
                          <div className="mt-4 space-y-3">
                            {incident.updates.map((update, i) => (
                              <div key={i} className="flex gap-3">
                                <span className="text-micro w-12 flex-shrink-0 text-muted-foreground">
                                  {tx(update.time)}
                                </span>
                                <span className="text-meta text-muted-foreground">
                                  {tx(update.message)}
                                </span>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}
                    </MktCard>
                  ))}
                </div>
              )}
            </div>
          </section>
        </>
      ) : (
        <section>
          <div className="mkt-wrap">
            <MktCard className="max-w-3xl p-6">
              <h2 className="mkt-md">{tx('No live status yet')}</h2>
              <p className="mkt-lead mt-3">
                {tx("We don't publish service status here yet. If something isn't working, tell us and we'll look into it.")}
              </p>
              <Link to="/contact" className="mkt-btn mkt-btn-outline mt-5">
                {tx('Contact Support')}
              </Link>
            </MktCard>
          </div>
        </section>
      )}

      <CTA />
    </PageLayout>
  );
}
