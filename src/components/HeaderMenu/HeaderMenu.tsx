import React, { useEffect, useRef, useState } from 'react';
import { MoreIcon, PencilIcon, RotateIcon } from '../Icons/Icons';
import './HeaderMenu.css';

interface HeaderMenuProps {
  onUpdateBalance: () => void;
  onResetProfile: () => void;
}

/** Overflow menu in the header for rarely used and destructive actions. */
const HeaderMenu: React.FC<HeaderMenuProps> = ({ onUpdateBalance, onResetProfile }) => {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement>(null);
  const firstItemRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    firstItemRef.current?.focus();
    const handlePointerDown = (e: PointerEvent) => {
      if (!containerRef.current?.contains(e.target as Node)) setIsOpen(false);
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen]);

  return (
    <div className="header-menu" ref={containerRef}>
      <button
        className="icon-btn"
        aria-label="More options"
        aria-haspopup="menu"
        aria-expanded={isOpen}
        title="More options"
        onClick={() => setIsOpen((open) => !open)}
      >
        <MoreIcon />
      </button>
      {isOpen && (
        <div className="header-menu-popover" role="menu">
          <button
            ref={firstItemRef}
            role="menuitem"
            className="header-menu-item"
            onClick={() => {
              setIsOpen(false);
              onUpdateBalance();
            }}
          >
            <PencilIcon />
            <span>
              Update balance…
              <small>Enter the hours from your latest paystub</small>
            </span>
          </button>
          <button
            role="menuitem"
            className="header-menu-item danger"
            onClick={() => {
              setIsOpen(false);
              onResetProfile();
            }}
          >
            <RotateIcon />
            <span>
              Reset profile…
              <small>Re-enter start date, balance and schedule</small>
            </span>
          </button>
        </div>
      )}
    </div>
  );
};

export default HeaderMenu;
