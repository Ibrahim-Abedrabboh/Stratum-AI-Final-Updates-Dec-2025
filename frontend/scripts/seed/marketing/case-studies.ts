import type { MarketingSeedEntry } from './types';
import type { CaseStudiesPageContent } from '../../../src/api/cms';

const content_json: CaseStudiesPageContent = {
  stats: [],
  studies: [],
};

const entry: MarketingSeedEntry = {
  slug: 'case-studies',
  title: 'Case Studies',
  template: 'case-studies',
  meta_title: 'Customer Stories',
  meta_description: 'Real results from real accounts, published with permission.',
  content_json,
};

export default entry;
