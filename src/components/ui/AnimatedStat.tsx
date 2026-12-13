import { useEffect, useState } from 'react';
import { useSpring } from 'framer-motion';

interface AnimatedStatProps {
  value: number;
  format: (value: number) => string;
  className?: string;
}

export function AnimatedStat({ value, format, className = '' }: AnimatedStatProps) {
  const spring = useSpring(0, { stiffness: 120, damping: 24, mass: 0.8 });
  const [display, setDisplay] = useState(() => format(0));

  useEffect(() => {
    spring.set(value);
  }, [spring, value]);

  useEffect(() => {
    const unsubscribe = spring.on('change', (latest) => {
      setDisplay(format(Math.max(0, latest)));
    });
    return unsubscribe;
  }, [spring, format]);

  return <span className={className}>{display}</span>;
}
