import { Check } from 'lucide-react';

interface ToastProps {
  message: string | null;
  placement?: 'page' | 'lightbox';
}

export function Toast({ message, placement = 'page' }: ToastProps) {
  if (!message) return null;

  return (
    <div
      className={`toast toast-${placement}`}
      role="status"
      aria-live="polite"
      aria-atomic="true"
    >
      <Check size={14} aria-hidden="true" />
      <span>{message}</span>
    </div>
  );
}
