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
        <h1 className="text-2xl font-bold text-white">{tx('CMS Settings')}</h1>
        <p className="text-foreground/60 mt-1">{tx('Configure your content management preferences')}</p>
      </div>

      {/* General Settings */}
      <div className="rounded-2xl bg-foreground/5 border border-foreground/10 overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-foreground/10">
          <GlobeAltIcon className="w-5 h-5 text-purple-400" />
          <h2 className="text-lg font-semibold text-white">{tx('General')}</h2>
        </div>
        <div className="p-6 space-y-5">
          <div>
            <label className="block text-sm font-medium text-foreground/70 mb-1.5">{tx('Site Name')}</label>
            <input
              type="text"
              value={settings.siteName}
              onChange={(e) => setSettings((s) => ({ ...s, siteName: e.target.value }))}
              className="w-full px-4 py-2.5 bg-foreground/5 border border-foreground/10 rounded-lg text-white placeholder-foreground/30 focus:outline-none focus:border-purple-500/50"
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
              className="w-full px-4 py-2.5 bg-foreground/5 border border-foreground/10 rounded-lg text-white placeholder-foreground/30 focus:outline-none focus:border-purple-500/50 resize-none"
            />
          </div>
        </div>
      </div>

      {/* Content Settings */}
      <div className="rounded-2xl bg-foreground/5 border border-foreground/10 overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-foreground/10">
          <PaintBrushIcon className="w-5 h-5 text-cyan-400" />
          <h2 className="text-lg font-semibold text-white">{tx('Content')}</h2>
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
                className="w-full px-4 py-2.5 bg-foreground/5 border border-foreground/10 rounded-lg text-white focus:outline-none focus:border-purple-500/50"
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
                className="w-full px-4 py-2.5 bg-foreground/5 border border-foreground/10 rounded-lg text-white focus:outline-none focus:border-purple-500/50"
              >
                <option value="draft" className="bg-neutral-900">{tx('Draft')}</option>
                <option value="in_review" className="bg-neutral-900">{tx('In Review')}</option>
                <option value="published" className="bg-neutral-900">{tx('Published')}</option>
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
                className="w-full px-4 py-2.5 bg-foreground/5 border border-foreground/10 rounded-lg text-white focus:outline-none focus:border-purple-500/50"
              >
                <option value="MMM DD, YYYY" className="bg-neutral-900">{tx('Jan 15, 2026')}</option>
                <option value="DD/MM/YYYY" className="bg-neutral-900">15/01/2026</option>
                <option value="YYYY-MM-DD" className="bg-neutral-900">2026-01-15</option>
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-foreground/70 mb-1.5">{tx('Timezone')}</label>
              <select
                value={settings.timezone}
                onChange={(e) => setSettings((s) => ({ ...s, timezone: e.target.value }))}
                className="w-full px-4 py-2.5 bg-foreground/5 border border-foreground/10 rounded-lg text-white focus:outline-none focus:border-purple-500/50"
              >
                <option value="UTC" className="bg-neutral-900">{tx('UTC')}</option>
                <option value="America/New_York" className="bg-neutral-900">{tx('Eastern (US)')}</option>
                <option value="America/Chicago" className="bg-neutral-900">{tx('Central (US)')}</option>
                <option value="America/Denver" className="bg-neutral-900">{tx('Mountain (US)')}</option>
                <option value="America/Los_Angeles" className="bg-neutral-900">{tx('Pacific (US)')}</option>
                <option value="Europe/London" className="bg-neutral-900">{tx('London')}</option>
                <option value="Asia/Dubai" className="bg-neutral-900">{tx('Dubai')}</option>
                <option value="Asia/Riyadh" className="bg-neutral-900">{tx('Riyadh')}</option>
              </select>
            </div>
          </div>
        </div>
      </div>

      {/* Comments & Interaction */}
      <div className="rounded-2xl bg-foreground/5 border border-foreground/10 overflow-hidden">
        <div className="flex items-center gap-3 px-6 py-4 border-b border-foreground/10">
          <ShieldCheckIcon className="w-5 h-5 text-green-400" />
          <h2 className="text-lg font-semibold text-white">{tx('Comments & Interaction')}</h2>
        </div>
        <div className="p-6 space-y-4">
          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <span className="text-white font-medium">{tx('Allow Comments')}</span>
              <p className="text-sm text-foreground/50">{tx('Enable comments on new posts by default')}</p>
            </div>
            <div
              className={`relative w-12 h-5 flex-shrink-0 ms-3 rounded-full transition-colors cursor-pointer ${settings.allowComments ? 'bg-purple-600' : 'bg-foreground/10'}`}
              onClick={() =>
                setSettings((s) => ({ ...s, allowComments: !s.allowComments }))
              }
            >
              <div
                className={`absolute start-0 top-1 w-4 h-4 rounded-full bg-white transition-transform ${settings.allowComments ? 'translate-x-[28px] rtl:-translate-x-[28px]' : 'translate-x-1 rtl:-translate-x-1'}`}
              />
            </div>
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <span className="text-white font-medium">{tx('Moderate Comments')}</span>
              <p className="text-sm text-foreground/50">{tx('Require approval before comments appear')}</p>
            </div>
            <div
              className={`relative w-12 h-5 flex-shrink-0 ms-3 rounded-full transition-colors cursor-pointer ${settings.moderateComments ? 'bg-purple-600' : 'bg-foreground/10'}`}
              onClick={() =>
                setSettings((s) => ({ ...s, moderateComments: !s.moderateComments }))
              }
            >
              <div
                className={`absolute start-0 top-1 w-4 h-4 rounded-full bg-white transition-transform ${settings.moderateComments ? 'translate-x-[28px] rtl:-translate-x-[28px]' : 'translate-x-1 rtl:-translate-x-1'}`}
              />
            </div>
          </label>

          <label className="flex items-center justify-between cursor-pointer">
            <div>
              <span className="text-white font-medium">{tx('RSS Feed')}</span>
              <p className="text-sm text-foreground/50">{tx('Generate RSS feed for published posts')}</p>
            </div>
            <div
              className={`relative w-12 h-5 flex-shrink-0 ms-3 rounded-full transition-colors cursor-pointer ${settings.enableRSS ? 'bg-purple-600' : 'bg-foreground/10'}`}
              onClick={() =>
                setSettings((s) => ({ ...s, enableRSS: !s.enableRSS }))
              }
            >
              <div
                className={`absolute start-0 top-1 w-4 h-4 rounded-full bg-white transition-transform ${settings.enableRSS ? 'translate-x-[28px] rtl:-translate-x-[28px]' : 'translate-x-1 rtl:-translate-x-1'}`}
              />
            </div>
          </label>
        </div>
      </div>

      {/* Save Button */}
      <div className="flex items-center justify-end gap-4">
        {saved && (
          <span className="text-sm text-green-400">{tx('Settings saved successfully')}</span>
        )}
        <button
          onClick={handleSave}
          className="px-6 py-2.5 bg-purple-600 hover:bg-purple-700 text-white rounded-lg font-medium transition-colors"
        >
          {tx('Save Settings')}
        </button>
      </div>
    </div>
  );
}
