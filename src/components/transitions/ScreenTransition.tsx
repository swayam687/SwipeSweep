import { motion, type MotionProps } from 'framer-motion';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { TransitionKind } from '../../store/useAppStore';

interface ScreenTransitionProps {
  screenKey: string;
  transitionKind: TransitionKind;
  children: ReactNode;
}

function getInitialProps(kind: TransitionKind): MotionProps['initial'] {
  switch (kind) {
    case 'color-stack':
      return { y: 48, scale: 0.98, opacity: 0 };
    case 'clip-reveal':
      return {
        scale: 0.9,
        opacity: 0,
        clipPath: 'inset(12% 10% 12% 10% round 24px)',
      };
    case 'fade-sweep':
      return { y: 10, opacity: 0 };
  }
}

function getAnimateProps(kind: TransitionKind): MotionProps['animate'] {
  switch (kind) {
    case 'color-stack':
      return {
        y: 0,
        scale: 1,
        opacity: 1,
        transition: {
          type: 'spring',
          stiffness: 300,
          damping: 30,
          mass: 0.45,
          restDelta: 0.01,
          restSpeed: 0.01,
        },
      };
    case 'clip-reveal':
      return {
        scale: 1,
        opacity: 1,
        clipPath: 'inset(0% 0% 0% 0% round 0px)',
        transition: { duration: 0.28, ease: 'easeOut' },
      };
    case 'fade-sweep':
      return {
        y: 0,
        opacity: 1,
        transition: { duration: 0.28, ease: 'easeOut', delay: 0.04 },
      };
  }
}

function getExitProps(kind: TransitionKind): MotionProps['animate'] {
  switch (kind) {
    case 'color-stack':
      return {
        y: 40,
        scale: 0.94,
        opacity: 0,
        transition: { type: 'spring', stiffness: 300, damping: 30, mass: 0.45 },
      };
    case 'clip-reveal':
      return {
        y: -28,
        opacity: 0,
        transition: { duration: 0.24, ease: 'easeOut' },
      };
    case 'fade-sweep':
      return {
        opacity: 0,
        transition: { duration: 0.22, ease: 'easeOut' },
      };
  }
}

interface Snapshot {
  key: string;
  node: ReactNode;
  kind: TransitionKind;
}

export function ScreenTransition({
  screenKey,
  transitionKind,
  children,
}: ScreenTransitionProps) {
  const prevRef = useRef<Snapshot>({ key: screenKey, node: children, kind: transitionKind });
  const [exiting, setExiting] = useState<Snapshot | null>(null);
  const hasMountedRef = useRef(false);

  useEffect(() => {
    if (!hasMountedRef.current) {
      hasMountedRef.current = true;
      prevRef.current = { key: screenKey, node: children, kind: transitionKind };
      return;
    }

    if (prevRef.current.key !== screenKey) {
      setExiting({
        key: prevRef.current.key,
        node: prevRef.current.node,
        kind: transitionKind,
      });
      prevRef.current = { key: screenKey, node: children, kind: transitionKind };

      const timer = window.setTimeout(() => {
        setExiting(null);
      }, 310);
      return () => window.clearTimeout(timer);
    }

    prevRef.current = { key: screenKey, node: children, kind: transitionKind };
    return undefined;
  }, [screenKey, transitionKind, children]);

  return (
    <div className="min-h-app relative w-full overflow-hidden bg-slate-950">
      {exiting && (
        <motion.div
          key={`exit-${exiting.key}`}
          initial={false}
          animate={getExitProps(exiting.kind)}
          aria-hidden="true"
          className="min-h-app pointer-events-none absolute inset-x-0 top-0 z-0 w-full"
        >
          {exiting.node}
        </motion.div>
      )}

      <motion.div
        key={`active-${screenKey}`}
        initial={hasMountedRef.current ? getInitialProps(transitionKind) : false}
        animate={getAnimateProps(transitionKind)}
        className="min-h-app relative z-10 w-full"
      >
        {children}
      </motion.div>

      {exiting && exiting.kind === 'fade-sweep' && (
        <motion.div
          key={`sweep-${screenKey}`}
          initial={{ x: '-100%', opacity: 0.9 }}
          animate={{ x: '110%', opacity: 0 }}
          transition={{ duration: 0.3, ease: 'easeOut' }}
          aria-hidden="true"
          className="sweep-gradient-overlay pointer-events-none fixed inset-0 z-50"
        />
      )}
    </div>
  );
}
