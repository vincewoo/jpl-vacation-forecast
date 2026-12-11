import { useAuth } from '../../hooks/useAuth';
import { CloudIcon } from '../Icons/Icons';
import './SyncStatusIndicator.css';

interface SyncStatusIndicatorProps {
  onClick?: () => void;
}

/**
 * Small indicator showing cloud sync status in the header
 */
export function SyncStatusIndicator({ onClick }: SyncStatusIndicatorProps) {
  const { user, isFirebaseAvailable } = useAuth();

  // Don't show anything if Firebase isn't configured
  if (!isFirebaseAvailable) {
    return null;
  }

  const isSignedIn = !!user;
  const buttonText = isSignedIn ? 'Synced' : 'Sync';
  const buttonTitle = isSignedIn ? 'Cloud sync enabled - Click to manage' : 'Click to enable cloud sync';

  return (
    <button
      className={`sync-status-indicator ${isSignedIn ? 'is-synced' : ''}`}
      title={buttonTitle}
      aria-label={buttonTitle}
      onClick={onClick}
    >
      <CloudIcon />
      <span className="sync-text">{buttonText}</span>
      {isSignedIn && <span className="sync-dot" aria-hidden="true" />}
    </button>
  );
}
