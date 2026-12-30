/**
 * Knowledge Graph Insights View
 *
 * Dashboard page for viewing AI-powered problem detection
 * and suggested solutions from the Knowledge Graph.
 */

import { Helmet } from 'react-helmet-async';
import { KGInsights } from '@/components/knowledge-graph';
import { tx } from '@/i18n/tx';

export default function KnowledgeGraphInsights() {
  return (
    <>
      <Helmet>
        <title>{tx('Knowledge Graph Insights | Stratum AI')}</title>
        <meta
          name="description"
          content="AI-powered problem detection with root cause analysis and suggested solutions"
        />
      </Helmet>

      <div className="max-w-7xl mx-auto">
        <KGInsights />
      </div>
    </>
  );
}
