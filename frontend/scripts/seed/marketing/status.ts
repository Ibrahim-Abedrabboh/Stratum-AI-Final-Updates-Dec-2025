import type { MarketingSeedEntry } from './types';
import type { StatusPageContent } from '../../../src/api/cms';

const content_json: StatusPageContent = {
  services: [],
  incidents: [],
};

const entry: MarketingSeedEntry = {
  slug: 'status',
  title: 'System Status',
  template: 'status',
  meta_title: 'Stratum AI System Status',
  meta_description:
    'The state of each Stratum AI service, and any recent incidents.',
  content_json,
};

export default entry;
