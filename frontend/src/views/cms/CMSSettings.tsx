/**
 * CMS Settings
 * General CMS configuration and preferences
 */

import { useState, useEffect, useRef } from 'react';
import {
  GlobeAltIcon,
  PaintBrushIcon,
  ShieldCheckIcon,
} from '@heroicons/react/24/outline';
import { tx } from '@/i18n/tx';

interface CMSSettingsData {
  siteName: string;
  siteDescription: string;
  postsPerPage: number;
  defaultPostStatus: string;
  allowComments: boolean;
  moderateComments: boolean;
  enableRSS: boolean;
  dateFormat: string;
  timezone: string;
}

export default function CMSSettings() {
  const [settings, setSettings] = useState<CMSSettingsData>({
    siteName: 'Stratum AI Blog',
    siteDescription: 'Revenue Operating System insights, guides, and updates',
    postsPerPage: 12,
    defaultPostStatus: 'draft',
    allowComments: true,
    moderateComments: true,
    enableRSS: true,
    dateFormat: 'MMM DD, YYYY',
    timezone: 'UTC',
  });
  const [saved, setSaved] = useState(false);
  const timeoutsRef = useRef<Set<ReturnType<typeof setTimeout>>>(new Set());

  useEffect(() => {
    return () => {
      timeoutsRef.current.forEach(clearTimeout);
      timeoutsRef.current.clear();
    };
  }, []);

  const handleSave = () => {
    // Settings would be persisted to the backend
    setSaved(true);
    const id = setTimeout(() => setSaved(false), 3000);
    timeoutsRef.current.add(id);
  };

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Header */}
      <div>
        <h1 className="text-2xl font-bold text-foreground">{tx('CMS Settings')}</h1>
        <p className="text-foreground/60 mt-1">{tx('Configure your content management preferences')}</p>
      </div>

      {/* General Settings */}
      <div className="rounded-2xl bg-card border border-border overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-foreground/10">
          <GlobeAltIcon className="w-5 h-5 text-primary" />
          <h2 className="text-lg font-semibold text-foreground">{tx('General')}</h2>
        </div>
        <div className="p-6 space-y-5">
          <div>
            <label className="block text-sm font-medium text-foreground/70 mb-1.5">{tx('Site Name')}</label>
            <input
              type="text"
              value={settings.siteName}
              onChange={(e) => setSettings((s) => ({ ...s, siteName: e.target.value }))}
              className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder-foreground/30 focus:outline-none focus:border-primary/50"
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground/70 mb-1.5">
              {tx('Site Description')}
            </label>
            <textarea
              value={settings.siteDescription}
              onChange={(e) => setSettings((s) => ({ ...s, siteDescription: e.target.value }))}
              rows={2}
              className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground placeholder-foreground/30 focus:outline-none focus:border-primary/50 resize-none"
            />
          </div>
        </div>
      </div>

      {/* Content Settings */}
      <div className="rounded-2xl bg-card border border-border overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-foreground/10">
          <PaintBrushIcon className="w-5 h-5 text-info" />
          <h2 className="text-lg font-semibold text-foreground">{tx('Content')}</h2>
        </div>
        <div className="p-6 space-y-5">
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-foreground/70 mb-1.5">
                {tx('Posts Per Page')}
              </label>
              <input
                type="number"
                value={settings.postsPerPage}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, postsPerPage: Number(e.target.value) }))
                }
                min={1}
                max={50}
                className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:border-primary/50"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground/70 mb-1.5">
                {tx('Default Post Status')}
              </label>
              <select
                value={settings.defaultPostStatus}
                onChange={(e) =>
                  setSettings((s) => ({ ...s, defaultPostStatus: e.target.value }))
                }
                className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:border-primary/50"
              >
                <option value="draft" className="bg-card">{tx('Draft')}</option>
                <option value="in_review" className="bg-card">{tx('In Review')}</option>
                <option value="published" className="bg-card">{tx('Published')}</option>
              </select>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="block text-sm font-medium text-foreground/70 mb-1.5">
                {tx('Date Format')}
              </label>
              <select
                value={settings.dateFormat}
                onChange={(e) => setSettings((s) => ({ ...s, dateFormat: e.target.value }))}
                className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:border-primary/50"
              >
                <option value="MMM DD, YYYY" className="bg-card">{tx('Jan 15, 2026')}</option>
                <option value="DD/MM/YYYY" className="bg-card">15/01/2026</option>
                <option value="YYYY-MM-DD" className="bg-card">2026-01-15</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground/70 mb-1.5">{tx('Timezone')}</label>
              <select
                value={settings.timezone}
                onChange={(e) => setSettings((s) => ({ ...s, timezone: e.target.value }))}
                className="w-full px-4 py-2.5 bg-card border border-border rounded-lg text-foreground focus:outline-none focus:border-primary/50"
              >
                <option value="UTC" className="bg-card">{tx('UTC')}</option>
                <option value="America/New_York" className="bg-card">{tx('Eastern (US)')}</option>
                <option value="America/Chicago" className="bg-card">{tx('Central (US)')}</option>
                <option value="America/Denver" className="bg-card">{tx('Mountain (US)')}</option>
                <option value="America/Los_Angeles" className="bg-card">{tx('Pacific (US)')}</option>
                <option value="Europe/London" className="bg-card">{tx('London')}</option>
                <option value="Asia/Dubai" className="bg-card">{tx('Dubai')}</option>
                <option value="Asia/Riyadh" className="bg-card">{tx('Riyadh')}</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Comments & Interaction */}
      <div className="rounded-2xl bg-card border border-border overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-foreground/10">
          <ShieldCheckIcon className="w-5 h-5 text-success" />
          <h2 className="text-lg font-semibold text-foreground">{tx('Comments & Interaction')}</h2>
        </div>
        <div className="p-6 space-y-4">
          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <span className="text-foreground font-medium">{tx('Allow Comments')}</span>
              <p className="text-sm text-muted-foreground">{tx('Enable comments on new posts by default')}</p>
            </div>
            <div
              className={`relative w-12 h-5 flex-shrink-0 ms-3 rounded-full transition-colors cursor-pointer ${settings.allowComments ? 'bg-primary' : 'bg-foreground/10'}`}
              onClick={() =>
                setSettings((s) => ({ ...s, allowComments: !s.allowComments }))
              }
            >
              <div
                className={`absolute start-0 top-1 w-4 h-4 rounded-full bg-card transition-transform ${settings.allowComments ? 'translate-x-[28px] rtl:-translate-x-[28px]' : 'translate-x-1 rtl:-translate-x-1'}`}
              />
            </div>
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <span className="text-foreground font-medium">{tx('Moderate Comments')}</span>
              <p className="text-sm text-muted-foreground">{tx('Require approval before comments appear')}</p>
            </div>
            <div
              className={`relative w-12 h-5 flex-shrink-0 ms-3 rounded-full transition-colors cursor-pointer ${settings.moderateComments ? 'bg-primary' : 'bg-foreground/10'}`}
              onClick={() =>
                setSettings((s) => ({ ...s, moderateComments: !s.moderateComments }))
              }
            >
              <div
                className={`absolute start-0 top-1 w-4 h-4 rounded-full bg-card transition-transform ${settings.moderateComments ? 'translate-x-[28px] rtl:-translate-x-[28px]' : 'translate-x-1 rtl:-translate-x-1'}`}
              />
            </div>
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <span className="text-foreground font-medium">{tx('RSS Feed')}</span>
              <p className="text-sm text-muted-foreground">{tx('Generate RSS feed for published posts')}</p>
            </div>
            <div
              className={`relative w-12 h-5 flex-shrink-0 ms-3 rounded-full transition-colors cursor-pointer ${settings.enableRSS ? 'bg-primary' : 'bg-foreground/10'}`}
              onClick={() =>
                setSettings((s) => ({ ...s, enableRSS: !s.enableRSS }))
              }
            >
              <div
                className={`absolute start-0 top-1 w-4 h-4 rounded-full bg-card transition-transform ${settings.enableRSS ? 'translate-x-[28px] rtl:-translate-x-[28px]' : 'translate-x-1 rtl:-translate-x-1'}`}
              />
            </div>
          </label>
        </div>
      </div>

      {/* Save Button */}
      <div className="flex items-center justify-end gap-4">
        {saved && (
          <span className="text-sm text-success">{tx('Settings saved successfully')}</span>
        )}
        <button
          onClick={handleSave}
          className="px-6 py-2.5 bg-primary hover:bg-primary/90 text-primary-foreground rounded-full font-medium transition-colors"
        >
          {tx('Save Settings')}
        </button>
      </div>
    </div>
  );
}
