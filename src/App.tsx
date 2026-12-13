import { MotionConfig } from 'framer-motion';
import { useEffect } from 'react';
import { CompressScreen } from './components/CompressScreen';
import { DoneScreen } from './components/DoneScreen';
import { ImportScreen } from './components/ImportScreen';
import { ReviewScreen } from './components/ReviewScreen';
import { SwipeScreen } from './components/SwipeScreen';
import { UploadScreen } from './components/UploadScreen';
import { ScreenTransition } from './components/transitions/ScreenTransition';
import { ToastContainer } from './components/ui/ToastContainer';
import { useAppStore } from './store/useAppStore';

export function App() {
  const screen = useAppStore((s) => s.screen);
  const transitionKind = useAppStore((s) => s.transitionKind);
  const hydrateFromDb = useAppStore((s) => s.hydrateFromDb);
  const setOffline = useAppStore((s) => s.setOffline);

  useEffect(() => {
    void hydrateFromDb();

    const handleOnline = () => setOffline(false);
    const handleOffline = () => setOffline(true);
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [hydrateFromDb, setOffline]);

  const renderScreen = () => {
    switch (screen) {
      case 'import':
        return <ImportScreen />;
      case 'swipe':
        return <SwipeScreen />;
      case 'review':
        return <ReviewScreen />;
      case 'compress':
        return <CompressScreen />;
      case 'upload':
        return <UploadScreen />;
      case 'done':
        return <DoneScreen />;
    }
  };

  return (
    <MotionConfig reducedMotion="user">
      <ScreenTransition screenKey={screen} transitionKind={transitionKind}>
        {renderScreen()}
      </ScreenTransition>
      <ToastContainer />
    </MotionConfig>
  );
}

export default App;
