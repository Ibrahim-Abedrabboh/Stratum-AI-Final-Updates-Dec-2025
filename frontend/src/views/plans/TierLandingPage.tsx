import { Navigate, useParams } from 'react-router-dom';
import { getTierContent, isValidTier } from '@/config/tierLandingContent';
import {
  TierFAQ,
  TierFeatureGrid,
  TierHero,
  TierPricingCTA,
  TierTestimonials,
} from '@/components/landing/tier';
import { PageLayout } from '@/components/landing/PageLayout';

export default function TierLandingPage() {
  const { tier } = useParams<{ tier: string }>();

  // Validate tier parameter
  if (!tier || !isValidTier(tier)) {
    return <Navigate to="/" replace />;
  }

  // Get content for this tier
  const content = getTierContent(tier);
  if (!content) {
    return <Navigate to="/" replace />;
  }

  return (
    <PageLayout key={tier}>
      <TierHero content={content} />
      <TierFeatureGrid content={content} />
      <TierTestimonials content={content} />
      <TierPricingCTA content={content} />
      <TierFAQ content={content} />
    </PageLayout>
  );
}
