import { useEffect, useState } from 'react';

interface ConfirmButtonProps {
  label: string;
  confirmLabel?: string;
  onConfirm: () => void | Promise<void>;
  className?: string;
  disabled?: boolean;
}

export function ConfirmButton({
  label,
  confirmLabel,
  onConfirm,
  className = '',
  disabled = false,
}: ConfirmButtonProps) {
  const [armed, setArmed] = useState(false);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!armed) return;
    const timer = setTimeout(() => setArmed(false), 4500);
    return () => clearTimeout(timer);
  }, [armed]);

  const handleClick = async () => {
    if (disabled || busy) return;
    if (!armed) {
      setArmed(true);
      return;
    }
    setBusy(true);
    try {
      await onConfirm();
    } finally {
      setBusy(false);
      setArmed(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      disabled={disabled || busy}
      className={`inline-flex items-center justify-center rounded-lg px-3 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 transition-colors cursor-pointer disabled:opacity-50 ${
        armed
          ? 'bg-red-700 text-white hover:bg-red-800'
          : className || 'border border-[#d8e2e0] bg-white text-[#b91c1c] hover:bg-red-50'
      }`}
    >
      {busy ? 'Memproses...' : armed ? (confirmLabel || `Yakin ${label.toLowerCase()}?`) : label}
    </button>
  );
}
