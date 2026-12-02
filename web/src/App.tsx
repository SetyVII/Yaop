import { Suspense, lazy, useEffect } from 'react';
import { ErrorBoundary } from './components/ErrorBoundary';
import { useApp } from './state/app';
import { Shell } from './views/Shell';
import { Onboarding } from './views/Onboarding';
import { LockScreen } from './views/LockScreen';
import { CommandPalette } from './views/CommandPalette';
import { CreateObjectModal } from './views/CreateObjectModal';
import { PeekModal } from './views/PeekModal';
import { QuickCaptureModal } from './views/QuickCaptureModal';
import { Toast } from './views/Toast';
import { LoginApprovals } from './views/LoginApprovals';

// Settings is the biggest screen and nobody opens it on every load.
const SettingsModal = lazy(() =>
  import('./views/Settings').then((module) => ({ default: module.SettingsModal })),
);

export function App() {
  const { status, lang, t, toast } = useApp();

  // Errors outside rendering (handlers, promises) never blank the page; say so instead of failing silently.
  useEffect(() => {
    const report = (reason: unknown) => {
      const detail = reason instanceof Error ? reason.message : typeof reason === 'string' ? reason : '';
      toast(detail !== '' ? `${t.toast.error}: ${detail}` : t.toast.error);
    };
    const onError = (event: ErrorEvent) => report(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => report(event.reason);
    window.addEventListener('error', onError);
    window.addEventListener('unhandledrejection', onRejection);
    return () => {
      window.removeEventListener('error', onError);
      window.removeEventListener('unhandledrejection', onRejection);
    };
  }, [toast, t]);

  if (status === 'loading') return <div className="loading">…</div>;
  if (status === 'onboarding') return <Onboarding />;
  if (status === 'locked') return <LockScreen />;

  return (
    <ErrorBoundary lang={lang}>
      <Shell />
      <CommandPalette />
      <CreateObjectModal />
      <PeekModal />
      <QuickCaptureModal />
      <Suspense fallback={null}>
        <SettingsModal />
      </Suspense>
      <LoginApprovals />
      <Toast />
    </ErrorBoundary>
  );
}
