import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { PlatformLogo } from './PlatformLogo';
import { getPlatformBrand } from './platformBrands';

describe('getPlatformBrand', () => {
  it.each([
    ['Meta Ads', 'Meta'],
    ['facebook', 'Meta'],
    ['google_ads', 'Google Ads'],
    ['google', 'Google Ads'],
    ['Google Analytics', 'Google Analytics'],
    ['Snapchat Ads', 'Snapchat'],
    ['Twitter/X Ads', 'X'],
    ['WhatsApp Business', 'WhatsApp'],
  ])('%s is %s', (input, name) => {
    expect(getPlatformBrand(input)?.name).toBe(name);
  });

  it('does not match unknown or inherited names', () => {
    expect(getPlatformBrand('Acme')).toBeUndefined();
    expect(getPlatformBrand('constructor')).toBeUndefined();
  });
});

describe('PlatformLogo', () => {
  it('draws the logo on the brand colour', () => {
    const { container } = render(<PlatformLogo platform="tiktok" />);
    expect(container.querySelector('svg path')).toBeInTheDocument();
    expect(container.firstChild).toHaveStyle({ backgroundColor: '#000000' });
  });

  it('falls back to a label for an unknown platform', () => {
    render(<PlatformLogo platform="Acme" fallback="AC" />);
    expect(screen.getByText('AC')).toBeInTheDocument();
  });
});
