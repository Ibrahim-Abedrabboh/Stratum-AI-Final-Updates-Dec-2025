import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { Logo, LogoMark } from './Logo';

describe('Logo', () => {
  it('exposes the brand name to assistive technology', () => {
    render(<Logo />);
    expect(screen.getByRole('img', { name: 'Stratum AI' })).toBeInTheDocument();
  });

  it('gives a link that holds only the logo an accessible name', () => {
    render(
      <a href="/">
        <Logo />
      </a>
    );
    expect(screen.getByRole('link', { name: 'Stratum AI' })).toBeInTheDocument();
  });

  it('lets a page override the size', () => {
    render(<Logo className="h-7" />);
    const logo = screen.getByRole('img');
    expect(logo).toHaveClass('h-7');
    expect(logo).not.toHaveClass('h-6');
  });

  it('keeps the bare symbol decorative', () => {
    const { container } = render(<LogoMark />);
    expect(container.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
  });
});
