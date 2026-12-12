import React, { useEffect, useId, useRef, useState } from 'react';
import { MAX_PLAN_NAME_LENGTH } from '../../utils/validation';
import '../ConfirmDialog/ConfirmDialog.css';

interface PlanNameDialogProps {
  title: string;
  description?: React.ReactNode;
  initialName: string;
  confirmLabel: string;
  onConfirm: (name: string) => void;
  onCancel: () => void;
}

/** Small modal asking for a plan name (new plan / rename) */
const PlanNameDialog: React.FC<PlanNameDialogProps> = ({
  title,
  description,
  initialName,
  confirmLabel,
  onConfirm,
  onCancel,
}) => {
  const [name, setName] = useState(initialName);
  const inputRef = useRef<HTMLInputElement>(null);
  const titleId = useId();
  const inputId = useId();

  useEffect(() => {
    inputRef.current?.select();
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCancel();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [onCancel]);

  const trimmed = name.trim();

  return (
    <div className="confirm-overlay" onClick={onCancel}>
      <form
        className="confirm-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        onClick={(e) => e.stopPropagation()}
        onSubmit={(e) => {
          e.preventDefault();
          if (trimmed) onConfirm(trimmed);
        }}
      >
        <h2 id={titleId}>{title}</h2>
        {description && <div className="confirm-dialog-message">{description}</div>}
        <div className="field plan-name-field">
          <label htmlFor={inputId}>Plan name</label>
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            value={name}
            maxLength={MAX_PLAN_NAME_LENGTH}
            onChange={(e) => setName(e.target.value)}
            autoComplete="off"
          />
        </div>
        <div className="confirm-dialog-actions">
          <button type="button" className="btn btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="submit" className="btn btn-primary" disabled={!trimmed}>
            {confirmLabel}
          </button>
        </div>
      </form>
    </div>
  );
};

export default PlanNameDialog;
