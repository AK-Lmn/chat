import { useEffect } from 'react';
import { Button } from '@astryxdesign/core/Button';

export function Notice({ children, onClose, duration = 8000 }) {
  useEffect(() => {
    const t = setTimeout(onClose, duration);
    return () => clearTimeout(t);
  }, [onClose, duration]);

  return (
    <div className="notice" role="status">
      <span>{children}</span>
      <Button label="Close message" size="sm" variant="ghost" onClick={onClose} />
    </div>
  );
}
