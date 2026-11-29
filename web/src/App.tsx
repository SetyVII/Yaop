import { Suspense, lazy } from 'react';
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
  const { status } = useApp();

  if (status === 'loading') return <div className="loading">…</div>;
  if (status === 'onboarding') return <Onboarding />;
  if (status === 'locked') return <LockScreen />;

  return (
    <>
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
    </>
  );
}
