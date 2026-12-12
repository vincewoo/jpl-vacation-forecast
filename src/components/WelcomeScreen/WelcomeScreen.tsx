import React, { useEffect, useState } from 'react';
import { useAuth } from '../../hooks/useAuth';
import { prefetchFirebase } from '../../config/firebase';
import PrivacyNotice from '../PrivacyNotice/PrivacyNotice';
import { logError } from '../../utils/logger';
import { AppMark, CloudIcon, UserPlusIcon } from '../Icons/Icons';
import './WelcomeScreen.css';

interface WelcomeScreenProps {
  onNewUser: () => void;
}

const WelcomeScreen: React.FC<WelcomeScreenProps> = ({ onNewUser }) => {
  const { signInWithGoogle, error, loading, isFirebaseAvailable } = useAuth();
  const [signingIn, setSigningIn] = useState(false);

  // "Already set up" users sign in from here, so fetch the cloud sync code
  // in the background once the screen is up
  useEffect(() => {
    if (!isFirebaseAvailable) return;
    const id = window.setTimeout(prefetchFirebase, 1500);
    return () => window.clearTimeout(id);
  }, [isFirebaseAvailable]);

  const handleExistingUser = async () => {
    setSigningIn(true);
    try {
      await signInWithGoogle();
      // After sign-in, the auth state change will trigger cloud sync
      // and the App component will handle the transition
    } catch (err) {
      logError('Sign-in error', err);
      setSigningIn(false);
    }
  };

  return (
    <div className="welcome-screen">
      <div className="welcome-content">
        <div className="welcome-hero">
          <AppMark size={56} />
          <h2>Plan your time off with confidence</h2>
          <p className="welcome-subtitle">
            See your JPL vacation balance week by week, try out trips before you book them, and find
            the days that stretch your hours the furthest.
          </p>
        </div>

        <div className={`user-choice-container ${isFirebaseAvailable ? '' : 'single'}`}>
          <div className="choice-card card">
            <span className="choice-icon" aria-hidden="true">
              <UserPlusIcon />
            </span>
            <h3>New here</h3>
            <p>Set up your profile in about a minute: start date, current balance and work schedule.</p>
            <button
              onClick={onNewUser}
              className="btn btn-primary btn-lg btn-block"
              disabled={signingIn}
            >
              Get Started
            </button>
          </div>

          {isFirebaseAvailable && (
            <div className="choice-card card">
              <span className="choice-icon secondary" aria-hidden="true">
                <CloudIcon />
              </span>
              <h3>Already set up</h3>
              <p>Sign in to load your saved profile and vacations from another device.</p>
              <button
                onClick={handleExistingUser}
                className="btn btn-secondary btn-lg btn-block"
                disabled={loading || signingIn}
              >
                {signingIn ? 'Signing in…' : 'Sign in with Google'}
              </button>
            </div>
          )}
        </div>

        {error && (
          <div className="alert alert-error" role="alert">
            {error}
          </div>
        )}

        <PrivacyNotice context="welcome" />

        {!isFirebaseAvailable && (
          <p className="welcome-footnote">
            Cloud sync isn't available here, so your data stays in this browser only.
          </p>
        )}
      </div>
    </div>
  );
};

export default WelcomeScreen;
