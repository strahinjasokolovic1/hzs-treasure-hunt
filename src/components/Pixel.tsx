import type { ButtonHTMLAttributes, ReactNode } from 'react';
import './Pixel.scss';

type ButtonProps = ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'green' | 'ghost' | 'danger';
  size?: 'md' | 'lg';
};

export function PixelButton({ variant = 'primary', size = 'md', className = '', ...rest }: ButtonProps) {
  return <button className={`px-btn px-btn--${variant} px-btn--${size} ${className}`} {...rest} />;
}

export function PixelPanel({ children, className = '', tone = 'purple' }: { children: ReactNode; className?: string; tone?: 'purple' | 'green' | 'dark' }) {
  return <div className={`px-panel px-panel--${tone} ${className}`}>{children}</div>;
}

/** Naslov u stilu HZS 2026: zelena slova sa sluzi koja se cedi. */
export function SlimeTitle({ children, as: Tag = 'h1', className = '' }: { children: ReactNode; as?: 'h1' | 'h2' | 'h3'; className?: string }) {
  return <Tag className={`px-title ${className}`}>{children}</Tag>;
}

export function Spinner({ label }: { label?: string }) {
  return (
    <span className="px-spinner" role="status">
      <span className="px-spinner-dots" aria-hidden="true">
        <i />
        <i />
        <i />
      </span>
      {label && <span>{label}</span>}
    </span>
  );
}
