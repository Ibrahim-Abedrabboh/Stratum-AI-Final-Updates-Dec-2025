import { BuildingOffice2Icon, StarIcon, UsersIcon } from '@heroicons/react/24/solid';
import { Card, CardContent } from '@/components/ui/card';
import type { TierContent, TierTestimonial } from '@/config/tierLandingContent';
import { MktEyebrow } from '../marketing';
import { tx } from '@/i18n/tx';

interface TierTestimonialsProps {
  content: TierContent;
}

function TestimonialCard({
  testimonial,
}: {
  testimonial: TierTestimonial;
}) {

  return (
    <Card className="mkt-tile min-w-0 shadow-none">
      <CardContent className="p-6">
        {/* Stars */}
        <div className="flex gap-1 mb-4">
          {[1, 2, 3, 4, 5].map((star) => (
            <StarIcon key={star} className="w-4 h-4 text-primary" />
          ))}
        </div>

        {/* Quote */}
        <blockquote className="text-foreground text-base leading-relaxed mb-6">
          "{tx(testimonial.quote)}"
        </blockquote>

        {/* Author Info */}
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex items-center gap-3">
            {/* Avatar placeholder */}
            <div
              className="w-12 h-12 rounded-full bg-muted flex shrink-0 items-center justify-center text-primary font-bold text-lg"
            >
              {testimonial.author.charAt(0)}
            </div>
            <div>
              <div className="text-foreground font-medium">{testimonial.author}</div>
              <div className="text-sm text-muted-foreground">{tx(testimonial.role)}</div>
              <div className="flex items-center gap-2 mt-1">
                <BuildingOffice2Icon className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">{testimonial.company}</span>
                <span className="text-muted-foreground">·</span>
                <UsersIcon className="w-3 h-3 text-muted-foreground" />
                <span className="text-xs text-muted-foreground">{tx(testimonial.companySize)}</span>
              </div>
            </div>
          </div>

          {/* Metric Badge */}
          {testimonial.metric && (
            <div className="text-end">
              <div
                className="text-xl font-bold text-foreground tabular-nums"
              >
                {testimonial.metric.value}
              </div>
              <div className="text-xs text-muted-foreground">{tx(testimonial.metric.label)}</div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

export function TierTestimonials({ content }: TierTestimonialsProps) {
  const { testimonials, name } = content;

  if (testimonials.length === 0) return null;

  return (
    <section className="mkt-top">
      <div className="mkt-wrap">
        {/* Section Header */}
        <div className="mb-7">
          <MktEyebrow>{tx('Customer Stories')}</MktEyebrow>
          <h2 className="mkt-lg mb-4 mt-4">
            {tx('Loved by')}{' '}
            <span className="mkt-em">
              {name}
            </span>{' '}
            {tx('customers')}
          </h2>
          <p className="mkt-lead">
            {tx('See how teams like yours are getting results with Stratum AI.')}
          </p>
        </div>

        {/* Testimonials Grid */}
        <div
          className={`grid grid-cols-1 gap-4 ${testimonials.length === 2 ? 'md:grid-cols-2' : 'md:grid-cols-3'}`}
        >
          {testimonials.map((testimonial, index) => (
            <TestimonialCard key={index} testimonial={testimonial} />
          ))}
        </div>

        {/* Stats Summary */}
        <div className="mt-16 flex flex-wrap justify-center gap-8 md:gap-16">
          {[
            { value: '150+', label: 'Growth teams' },
            { value: '$12M+', label: 'Ad spend optimized' },
            { value: '4.2x', label: 'Average ROAS' },
          ].map((stat, i) => (
            <div key={i} className="text-center">
              <div
                className="text-3xl md:text-4xl font-bold text-foreground tabular-nums"
              >
                {tx(stat.value)}
              </div>
              <div className="text-sm text-muted-foreground mt-1">{tx(stat.label)}</div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}
