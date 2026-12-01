import React, { useRef } from 'react';
import { usePreferences } from '../context/PreferencesContext';

interface TiltCardProps {
  children: React.ReactNode;
  className?: string;
  maxTiltDeg?: number;
}

/**
 * Lightweight CSS-variable 3D perspective tilt card.
 * Automatically disables on touch devices, flat surface mode, or reduced/minimal motion.
 */
export const TiltCard: React.FC<TiltCardProps> = ({
  children,
  className = '',
  maxTiltDeg = 3,
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const { preferences } = usePreferences();

  const tiltEnabled =
    preferences.motionIntensity === 'full' && preferences.cardStyle !== 'flat';

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!tiltEnabled || e.pointerType !== 'mouse') return;
    const el = ref.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;

    const normX = (e.clientX - rect.left) / rect.width - 0.5;
    const normY = (e.clientY - rect.top) / rect.height - 0.5;

    const rotateX = (-normY * maxTiltDeg * 2).toFixed(2);
    const rotateY = (normX * maxTiltDeg * 2).toFixed(2);
    const glareX = ((normX + 0.5) * 100).toFixed(1);
    const glareY = ((normY + 0.5) * 100).toFixed(1);

    el.style.setProperty('--tilt-x', `${rotateX}deg`);
    el.style.setProperty('--tilt-y', `${rotateY}deg`);
    el.style.setProperty('--glare-x', `${glareX}%`);
    el.style.setProperty('--glare-y', `${glareY}%`);
  };

  const handlePointerLeave = () => {
    const el = ref.current;
    if (!el) return;
    el.style.removeProperty('--tilt-x');
    el.style.removeProperty('--tilt-y');
    el.style.removeProperty('--glare-x');
    el.style.removeProperty('--glare-y');
  };

  return (
    <div
      ref={ref}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      className={`${tiltEnabled ? 'pd-tilt-card' : ''} ${className}`}
    >
      {children}
    </div>
  );
};
