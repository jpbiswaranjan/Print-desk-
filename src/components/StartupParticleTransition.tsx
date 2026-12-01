import React, { useCallback, useEffect, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, FastForward, RefreshCw } from 'lucide-react';
import {
  PRINTDESK_OFFICIAL_LOGO_PATH,
  PrintDeskLogo,
  resolvePublicAssetUrl,
} from './PrintDeskLogo';
import { usePreferences } from '../context/PreferencesContext';

export interface TransitionOriginRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface DashboardInitState {
  status: 'initializing' | 'ready' | 'error';
  message: string;
  error?: string;
  retry?: () => void;
}

interface StartupParticleTransitionProps {
  active: boolean;
  originRect: TransitionOriginRect | null;
  initState: DashboardInitState;
  onIntroHidden?: () => void;
  onRevealDashboard: () => void;
  onComplete: () => void;
}

export type SequenceStage =
  | 'intro_exit'
  | 'expansion'
  | 'convergence'
  | 'logo_formation'
  | 'logo_hold'
  | 'final_loading'
  | 'revealing';

interface Particle {
  x: number;
  y: number;
  prevX: number;
  prevY: number;
  startX: number;
  startY: number;
  expandX: number;
  expandY: number;
  targetX: number;
  targetY: number;
  size: number;
  depth: number; // parallax depth factor [0.45, 1.35]
  color: string;
  alpha: number;
  spawnDelayMs: number;
  isAmbient: boolean;
  orbitAngle: number;
  orbitRadius: number;
  orbitSpeed: number;
  twinkleOffset: number;
  driftPhase: number;
  driftAmp: number;
  swirlSign: number;
}

interface LogoSamplePoint {
  nx: number; // normalized [-0.5, 0.5]
  ny: number;
  brightness: number;
  colorHex?: string;
}

// ============================================================================
// Exact 100-Second (100,000 ms) 6-Phase Slow-Motion Cinematic Timeline
//   Phase 1 ( 0s – 10s): Intro exit, dark cinematic environment & subtle depth
//   Phase 2 (10s – 30s): Slow-motion layered particle expansion with soft trails
//   Phase 3 (30s – 55s): Fluid gravity-like convergence toward logo silhouette
//   Phase 4 (55s – 75s): Logo silhouette refinement & real logo asset reveal
//   Phase 5 (75s – 90s): Deliberate cinematic logo hold & subtle ambient motion
//   Phase 6 (90s –100s): Final loading check & smooth 3.5s dashboard reveal
// ============================================================================
export const STARTUP_CINEMATIC_TIMELINE = {
  PHASE_1_INTRO_EXIT_END_MS: 10_000,
  PHASE_2_EXPANSION_END_MS: 30_000,
  PHASE_3_CONVERGENCE_END_MS: 55_000,
  PHASE_4_LOGO_CROSSFADE_START_MS: 61_000,
  PHASE_4_LOGO_FORMATION_END_MS: 75_000,
  PHASE_5_LOGO_HOLD_END_MS: 90_000,
  PHASE_6_REVEAL_START_MS: 96_500,
  PHASE_6_REVEAL_DURATION_MS: 3_500,
  TOTAL_DURATION_MS: 100_000,
  REDUCED_MOTION_MIN_MS: 900,
  REDUCED_MOTION_REVEAL_MS: 350,
  SKIP_SETTLE_MS: 320,
  SKIP_REVEAL_DURATION_MS: 1_100,
  POST_TIMELINE_INIT_TIMEOUT_MS: 18_000,
} as const;

export function getCinematicPhaseAtElapsed(elapsedMs: number): Exclude<SequenceStage, 'revealing'> {
  if (elapsedMs < STARTUP_CINEMATIC_TIMELINE.PHASE_1_INTRO_EXIT_END_MS) {
    return 'intro_exit';
  }
  if (elapsedMs < STARTUP_CINEMATIC_TIMELINE.PHASE_2_EXPANSION_END_MS) {
    return 'expansion';
  }
  if (elapsedMs < STARTUP_CINEMATIC_TIMELINE.PHASE_3_CONVERGENCE_END_MS) {
    return 'convergence';
  }
  if (elapsedMs < STARTUP_CINEMATIC_TIMELINE.PHASE_4_LOGO_FORMATION_END_MS) {
    return 'logo_formation';
  }
  if (elapsedMs < STARTUP_CINEMATIC_TIMELINE.PHASE_5_LOGO_HOLD_END_MS) {
    return 'logo_hold';
  }
  return 'final_loading';
}

function getParticlePalette(): string[] {
  const accent =
    typeof window !== 'undefined'
      ? getComputedStyle(document.documentElement).getPropertyValue('--pd-accent').trim() || '#2563eb'
      : '#2563eb';
  return [
    accent,
    '#3B82F6', // PrintDesk cobalt
    '#60A5FA', // luminous sky blue
    '#6366F1', // royal indigo
    '#818CF8', // soft periwinkle
    '#8B5CF6', // refined violet
    '#C7D2FE', // soft ice lavender
    '#E0E7FF', // crisp mist white
  ];
}

function easeOutCubic(t: number): number {
  return 1 - Math.pow(1 - t, 3);
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

function easeInOutSine(t: number): number {
  return -(Math.cos(Math.PI * t) - 1) / 2;
}

function easeOutQuart(t: number): number {
  return 1 - Math.pow(1 - t, 4);
}

function clamp01(v: number): number {
  return v < 0 ? 0 : v > 1 ? 1 : v;
}

function clampRange(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function generateFallbackLogoPoints(count: number): LogoSamplePoint[] {
  const pts: LogoSamplePoint[] = [];
  for (let i = 0; i < count; i++) {
    const r = i / count;
    if (r < 0.34) {
      const angle = (r / 0.34) * Math.PI * 2;
      const cos = Math.cos(angle);
      const sin = Math.sin(angle);
      const sx = Math.sign(cos) * Math.pow(Math.abs(cos), 0.55) * 0.44;
      const sy = Math.sign(sin) * Math.pow(Math.abs(sin), 0.55) * 0.44;
      pts.push({ nx: sx, ny: sy, brightness: 0.9 });
    } else if (r < 0.56) {
      const p = (r - 0.34) / 0.22;
      const nx = -0.2 + (p % 0.5) * 0.8;
      const ny = -0.3 + Math.floor(p * 2) * 0.14 + (Math.random() - 0.5) * 0.08;
      pts.push({ nx, ny, brightness: 1 });
    } else if (r < 0.82) {
      const nx = (Math.random() - 0.5) * 0.58;
      const ny = -0.06 + (Math.random() - 0.5) * 0.2;
      pts.push({ nx, ny, brightness: 0.95 });
    } else {
      const nx = (Math.random() - 0.5) * 0.36;
      const ny = 0.18 + Math.random() * 0.16;
      pts.push({ nx, ny, brightness: 0.9 });
    }
  }
  return pts;
}

async function sampleOfficialLogoPoints(targetCount: number): Promise<LogoSamplePoint[]> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.decoding = 'async';

    const timeout = window.setTimeout(() => {
      resolve(generateFallbackLogoPoints(targetCount));
    }, 1500);

    img.onload = () => {
      window.clearTimeout(timeout);
      try {
        const size = 96;
        const off = document.createElement('canvas');
        off.width = size;
        off.height = size;
        const ctx = off.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve(generateFallbackLogoPoints(targetCount));
          return;
        }

        ctx.drawImage(img, 0, 0, size, size);
        const data = ctx.getImageData(0, 0, size, size).data;

        const candidates: LogoSamplePoint[] = [];
        const step = 2;
        for (let y = 2; y < size - 2; y += step) {
          for (let x = 2; x < size - 2; x += step) {
            const idx = (y * size + x) * 4;
            const r = data[idx];
            const g = data[idx + 1];
            const b = data[idx + 2];
            const a = data[idx + 3];
            if (a < 100) continue;

            const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
            const maxC = Math.max(r, g, b);
            const minC = Math.min(r, g, b);
            const sat = maxC > 0 ? (maxC - minC) / maxC : 0;

            if (lum > 0.22 || (lum > 0.15 && sat > 0.34)) {
              const hex = `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
              candidates.push({
                nx: x / size - 0.5,
                ny: y / size - 0.5,
                brightness: lum,
                colorHex: lum > 0.4 ? hex : undefined,
              });
            }
          }
        }

        if (candidates.length < 40) {
          resolve(generateFallbackLogoPoints(targetCount));
          return;
        }

        for (let i = candidates.length - 1; i > 0; i--) {
          const j = Math.floor(Math.random() * (i + 1));
          const tmp = candidates[i];
          candidates[i] = candidates[j];
          candidates[j] = tmp;
        }

        const selected: LogoSamplePoint[] = [];
        for (let i = 0; i < targetCount; i++) {
          const src = candidates[i % candidates.length];
          selected.push({
            nx: src.nx + (Math.random() - 0.5) * 0.01,
            ny: src.ny + (Math.random() - 0.5) * 0.01,
            brightness: src.brightness,
            colorHex: src.colorHex,
          });
        }
        resolve(selected);
      } catch {
        resolve(generateFallbackLogoPoints(targetCount));
      }
    };

    img.onerror = () => {
      window.clearTimeout(timeout);
      resolve(generateFallbackLogoPoints(targetCount));
    };

    img.src = resolvePublicAssetUrl(PRINTDESK_OFFICIAL_LOGO_PATH);
  });
}

export const StartupParticleTransition: React.FC<StartupParticleTransitionProps> = ({
  active,
  originRect,
  initState,
  onIntroHidden,
  onRevealDashboard,
  onComplete,
}) => {
  const { preferences } = usePreferences();
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  const [stage, setStage] = useState<SequenceStage>('intro_exit');
  const [overlayEntered, setOverlayEntered] = useState(false);
  const [logoRevealProgress, setLogoRevealProgress] = useState(0); // 0 → 1 smooth reveal during Phase 4
  const [lightSweepActive, setLightSweepActive] = useState(false);
  const [skipped, setSkipped] = useState(false);
  const [timedOut, setTimedOut] = useState(false);
  const [retrying, setRetrying] = useState(false);

  // Refs prevent unrelated React rerenders from ever restarting the 100s sequence
  const initStateRef = useRef(initState);
  initStateRef.current = initState;

  const originRectRef = useRef(originRect);
  originRectRef.current = originRect;

  const onIntroHiddenRef = useRef(onIntroHidden);
  onIntroHiddenRef.current = onIntroHidden;

  const onRevealDashboardRef = useRef(onRevealDashboard);
  onRevealDashboardRef.current = onRevealDashboard;

  const onCompleteRef = useRef(onComplete);
  onCompleteRef.current = onComplete;

  const skippedRef = useRef(false);
  const revealTriggeredRef = useRef(false);
  const completedRef = useRef(false);
  const introHiddenNotifiedRef = useRef(false);
  const startTimeRef = useRef<number>(0);
  const sessionIdRef = useRef<number>(0);
  const revealTimerRef = useRef<number | null>(null);
  const completeTimerRef = useRef<number | null>(null);
  const timeoutTimerRef = useRef<number | null>(null);

  const reducedMotionNow =
    preferences.motionIntensity === 'minimal' ||
    preferences.motionIntensity === 'reduced' ||
    (typeof window !== 'undefined' &&
      Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches));

  const prevActiveRef = useRef<boolean>(false);
  const sessionReducedMotionRef = useRef<boolean>(reducedMotionNow);
  if (active && !prevActiveRef.current) {
    startTimeRef.current = performance.now();
    sessionReducedMotionRef.current = reducedMotionNow;
  } else if (!active && prevActiveRef.current) {
    startTimeRef.current = 0;
  }
  prevActiveRef.current = active;
  const reducedMotion = active ? sessionReducedMotionRef.current : reducedMotionNow;

  // Pre-warm the official PrintDesk logo image into browser cache immediately
  useEffect(() => {
    const preload = new Image();
    preload.src = resolvePublicAssetUrl(PRINTDESK_OFFICIAL_LOGO_PATH);
  }, []);

  const clearScheduledTimers = useCallback(() => {
    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }
    if (completeTimerRef.current !== null) {
      window.clearTimeout(completeTimerRef.current);
      completeTimerRef.current = null;
    }
    if (timeoutTimerRef.current !== null) {
      window.clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }
  }, []);

  const triggerDashboardReveal = useCallback((fastReveal = false) => {
    if (revealTriggeredRef.current) return;
    revealTriggeredRef.current = true;
    const currentSession = sessionIdRef.current;

    if (!introHiddenNotifiedRef.current) {
      introHiddenNotifiedRef.current = true;
      onIntroHiddenRef.current?.();
    }

    setStage('revealing');
    onRevealDashboardRef.current();

    const durationMs = sessionReducedMotionRef.current
      ? STARTUP_CINEMATIC_TIMELINE.REDUCED_MOTION_REVEAL_MS
      : fastReveal
        ? STARTUP_CINEMATIC_TIMELINE.SKIP_REVEAL_DURATION_MS
        : STARTUP_CINEMATIC_TIMELINE.PHASE_6_REVEAL_DURATION_MS;

    completeTimerRef.current = window.setTimeout(() => {
      if (sessionIdRef.current !== currentSession || completedRef.current) return;
      completedRef.current = true;
      onCompleteRef.current();
    }, durationMs);
  }, []);

  // Subtle Skip Animation — jumps cleanly to final loading state without bypassing initialization
  const handleSkipAnimation = useCallback(() => {
    if (revealTriggeredRef.current || skippedRef.current) return;
    skippedRef.current = true;
    setSkipped(true);
    setLogoRevealProgress(1);
    setLightSweepActive(false);
    setStage('final_loading');

    if (!introHiddenNotifiedRef.current) {
      introHiddenNotifiedRef.current = true;
      onIntroHiddenRef.current?.();
    }

    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }

    if (initStateRef.current.status === 'ready') {
      revealTimerRef.current = window.setTimeout(() => {
        triggerDashboardReveal(true);
      }, STARTUP_CINEMATIC_TIMELINE.SKIP_SETTLE_MS);
    }
  }, [triggerDashboardReveal]);

  // Keyboard accessibility: Escape skips the cinematic sequence gracefully
  useEffect(() => {
    if (!active || reducedMotion) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !skippedRef.current && !revealTriggeredRef.current) {
        handleSkipAnimation();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [active, reducedMotion, handleSkipAnimation]);

  // Coordinate reveal with REAL background initialization (never reveals early, never deadlocks)
  useEffect(() => {
    if (!active) return;

    if (revealTimerRef.current !== null) {
      window.clearTimeout(revealTimerRef.current);
      revealTimerRef.current = null;
    }

    if (initState.status === 'ready') {
      setTimedOut(false);
      setRetrying(false);

      if (skippedRef.current) {
        revealTimerRef.current = window.setTimeout(() => {
          triggerDashboardReveal(true);
        }, STARTUP_CINEMATIC_TIMELINE.SKIP_SETTLE_MS);
        return;
      }

      const elapsed = performance.now() - startTimeRef.current;
      const targetRevealStartMs = sessionReducedMotionRef.current
        ? STARTUP_CINEMATIC_TIMELINE.REDUCED_MOTION_MIN_MS
        : STARTUP_CINEMATIC_TIMELINE.PHASE_6_REVEAL_START_MS;
      const remaining = Math.max(0, targetRevealStartMs - elapsed);

      revealTimerRef.current = window.setTimeout(() => {
        triggerDashboardReveal(false);
      }, remaining);
      return;
    }

    if (initState.status === 'error') {
      setRetrying(false);
    }
  }, [active, initState.status, skipped, triggerDashboardReveal]);

  // Post-timeline safety timeout ONLY if initialization is still pending past 100s (or after Skip)
  useEffect(() => {
    if (!active || initState.status !== 'initializing') return;

    if (timeoutTimerRef.current !== null) {
      window.clearTimeout(timeoutTimerRef.current);
      timeoutTimerRef.current = null;
    }

    const elapsed = performance.now() - startTimeRef.current;
    const baseWait =
      skipped || sessionReducedMotionRef.current
        ? STARTUP_CINEMATIC_TIMELINE.POST_TIMELINE_INIT_TIMEOUT_MS
        : Math.max(
            STARTUP_CINEMATIC_TIMELINE.POST_TIMELINE_INIT_TIMEOUT_MS,
            STARTUP_CINEMATIC_TIMELINE.TOTAL_DURATION_MS +
              STARTUP_CINEMATIC_TIMELINE.POST_TIMELINE_INIT_TIMEOUT_MS -
              elapsed
          );

    timeoutTimerRef.current = window.setTimeout(() => {
      if (initStateRef.current.status === 'initializing' && !revealTriggeredRef.current) {
        setTimedOut(true);
      }
    }, baseWait);

    return () => {
      if (timeoutTimerRef.current !== null) {
        window.clearTimeout(timeoutTimerRef.current);
        timeoutTimerRef.current = null;
      }
    };
  }, [active, initState.status, skipped, retrying]);

  // Main 100-Second Single-Instance Slow-Motion Cinematic Canvas Engine
  // Depends ONLY on [active] so state/prop updates NEVER restart the 100s timeline!
  useEffect(() => {
    if (!active) {
      clearScheduledTimers();
      return;
    }

    const sessionId = ++sessionIdRef.current;
    const useReducedMotion = sessionReducedMotionRef.current;

    skippedRef.current = false;
    revealTriggeredRef.current = false;
    completedRef.current = false;
    introHiddenNotifiedRef.current = false;
    startTimeRef.current = performance.now();

    setSkipped(false);
    setTimedOut(false);
    setRetrying(false);
    setLogoRevealProgress(useReducedMotion ? 1 : 0);
    setLightSweepActive(false);
    setOverlayEntered(false);

    const enterRaf = window.requestAnimationFrame(() => {
      if (sessionIdRef.current !== sessionId) return;
      setOverlayEntered(true);
    });

    // Accessible short loading transition when reduced motion is enabled
    if (useReducedMotion) {
      setStage('final_loading');
      const hideIntroTimer = window.setTimeout(() => {
        if (sessionIdRef.current === sessionId && !introHiddenNotifiedRef.current) {
          introHiddenNotifiedRef.current = true;
          onIntroHiddenRef.current?.();
        }
      }, 280);
      return () => {
        window.cancelAnimationFrame(enterRaf);
        window.clearTimeout(hideIntroTimer);
        clearScheduledTimers();
      };
    }

    setStage('intro_exit');

    let rafId = 0;
    let disposed = false;

    const canvas = canvasRef.current;
    if (!canvas) {
      return () => {
        window.cancelAnimationFrame(enterRaf);
        clearScheduledTimers();
      };
    }
    const ctx = canvas.getContext('2d', { alpha: true });
    if (!ctx) {
      return () => {
        window.cancelAnimationFrame(enterRaf);
        clearScheduledTimers();
      };
    }

    // Cap DPR to 1.75 for smooth 60fps on integrated GPUs and lower-end café PCs
    const dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    let width = window.innerWidth;
    let height = window.innerHeight;

    const getLogoBox = () => {
      const logoSize = width >= 640 ? 104 : 84;
      return {
        cx: width / 2,
        cy: height / 2 - 48,
        size: logoSize,
      };
    };

    const resize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = Math.floor(width * dpr);
      canvas.height = Math.floor(height * dpr);
      canvas.style.width = `${width}px`;
      canvas.style.height = `${height}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };
    resize();
    window.addEventListener('resize', resize);

    // Performance-conscious adaptive particle count
    const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency || 4 : 4;
    const logoParticleCount =
      width >= 1200 && cores > 4 ? 320 : width >= 768 ? 230 : 160;
    const ambientCount = width >= 1024 && cores > 4 ? 48 : width >= 768 ? 36 : 26;
    const palette = getParticlePalette();

    const origin = originRectRef.current;
    const originX = origin ? origin.left + origin.width / 2 : width / 2;
    const originY = origin ? origin.top + origin.height / 2 : height * 0.72;
    const originW = origin ? origin.width : 156;
    const originH = origin ? origin.height : 44;

    const buildParticles = (logoPoints: LogoSamplePoint[]): Particle[] => {
      const { cx, cy, size } = getLogoBox();
      const spreadScale = Math.min(width, height) * 0.48;
      const list: Particle[] = [];

      for (let i = 0; i < logoPoints.length; i++) {
        const pt = logoPoints[i];
        const depth = 0.55 + Math.random() * 0.8;
        const sx = originX + (Math.random() - 0.5) * (originW * 1.45);
        const sy = originY + (Math.random() - 0.5) * (originH * 2.1);

        // Slow, wide layered cosmic field (organic distribution, zero spiky bursts)
        const angle = Math.random() * Math.PI * 2;
        const dist = (0.18 + Math.pow(Math.random(), 0.62) * 1.05) * spreadScale;
        const expandX = clampRange(
          width / 2 + Math.cos(angle) * dist * (width > height ? 1.38 : 0.98),
          28,
          width - 28
        );
        const expandY = clampRange(
          height / 2 + Math.sin(angle) * dist * (height > width ? 1.15 : 0.86),
          28,
          height - 28
        );

        const targetX = cx + pt.nx * size * 1.02;
        const targetY = cy + pt.ny * size * 1.02;

        const color =
          pt.colorHex && Math.random() < 0.34
            ? pt.colorHex
            : palette[Math.floor(Math.random() * palette.length)];

        list.push({
          x: sx,
          y: sy,
          prevX: sx,
          prevY: sy,
          startX: sx,
          startY: sy,
          expandX,
          expandY,
          targetX,
          targetY,
          size: (0.95 + Math.random() * 1.65) * (0.7 + depth * 0.35),
          depth,
          color,
          alpha: (0.45 + pt.brightness * 0.45) * (0.72 + depth * 0.25),
          spawnDelayMs: Math.random() * 6_500, // gradual staggered emergence during 10s–30s
          isAmbient: false,
          orbitAngle: Math.random() * Math.PI * 2,
          orbitRadius: size * (0.85 + Math.random() * 1.3),
          orbitSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.000045 + Math.random() * 0.000075),
          twinkleOffset: Math.random() * Math.PI * 2,
          driftPhase: Math.random() * Math.PI * 2,
          driftAmp: (14 + Math.random() * 28) * depth,
          swirlSign: Math.random() < 0.5 ? 1 : -1,
        });
      }

      // Deep layered ambient field alive throughout all 6 phases (very low GPU cost)
      for (let i = 0; i < ambientCount; i++) {
        const depth = 0.45 + Math.random() * 0.9;
        const angle = Math.random() * Math.PI * 2;
        const radius = (0.24 + Math.random() * 0.78) * Math.min(width, height) * 0.54;
        const ax = cx + Math.cos(angle) * radius * (width > height ? 1.3 : 0.96);
        const ay = cy + Math.sin(angle) * radius;

        list.push({
          x: ax,
          y: ay,
          prevX: ax,
          prevY: ay,
          startX: ax,
          startY: ay,
          expandX: ax,
          expandY: ay,
          targetX: ax,
          targetY: ay,
          size: (0.85 + Math.random() * 1.5) * depth,
          depth,
          color: palette[Math.floor(Math.random() * palette.length)],
          alpha: (0.14 + Math.random() * 0.24) * (0.65 + depth * 0.35),
          spawnDelayMs: Math.random() * 4_500,
          isAmbient: true,
          orbitAngle: angle,
          orbitRadius: radius,
          orbitSpeed: (Math.random() < 0.5 ? -1 : 1) * (0.000028 + Math.random() * 0.000045),
          twinkleOffset: Math.random() * Math.PI * 2,
          driftPhase: Math.random() * Math.PI * 2,
          driftAmp: 10 + Math.random() * 18,
          swirlSign: 1,
        });
      }

      return list;
    };

    const particles: Particle[] = buildParticles(generateFallbackLogoPoints(logoParticleCount));
    let currentStage: SequenceStage = 'intro_exit';
    let lastLogoProgressBucket = 0;
    let lightSweepTriggered = false;
    let wasHidden = false;

    // Sample the real official PrintDesk logo silhouette asynchronously
    void sampleOfficialLogoPoints(logoParticleCount).then((sampled) => {
      if (disposed || sessionIdRef.current !== sessionId) return;
      const { cx, cy, size } = getLogoBox();
      let idx = 0;
      for (const p of particles) {
        if (!p.isAmbient && idx < sampled.length) {
          const pt = sampled[idx++];
          p.targetX = cx + pt.nx * size * 1.02;
          p.targetY = cy + pt.ny * size * 1.02;
        }
      }
    });

    // Gracefully handle tab switching / browser throttling without streak artifacts
    const handleVisibilityChange = () => {
      if (document.hidden) {
        wasHidden = true;
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    const {
      PHASE_1_INTRO_EXIT_END_MS,
      PHASE_2_EXPANSION_END_MS,
      PHASE_3_CONVERGENCE_END_MS,
      PHASE_4_LOGO_CROSSFADE_START_MS,
      PHASE_4_LOGO_FORMATION_END_MS,
      PHASE_5_LOGO_HOLD_END_MS,
    } = STARTUP_CINEMATIC_TIMELINE;

    const renderFrame = (now: number) => {
      if (disposed || sessionIdRef.current !== sessionId) return;

      const rawElapsed = Math.max(0, now - startTimeRef.current);
      // When user clicks Skip, jump visual state cleanly to Phase 6 (final_loading)
      const elapsed = skippedRef.current ? PHASE_5_LOGO_HOLD_END_MS + 100 : rawElapsed;

      // Once Phase 1 dark background has fully covered the viewport (~9.2s), unmount intro page cleanly
      if (elapsed >= 9_200 && !introHiddenNotifiedRef.current) {
        introHiddenNotifiedRef.current = true;
        onIntroHiddenRef.current?.();
      }

      if (!revealTriggeredRef.current && !skippedRef.current) {
        const nextStage = getCinematicPhaseAtElapsed(elapsed);
        if (nextStage !== currentStage) {
          currentStage = nextStage;
          setStage(nextStage);
        }

        // Smooth gradual logo reveal from 61s to 75s (updates React state only on ~4% increments)
        if (elapsed >= PHASE_4_LOGO_CROSSFADE_START_MS) {
          const rawCross = clamp01(
            (elapsed - PHASE_4_LOGO_CROSSFADE_START_MS) /
              (PHASE_4_LOGO_FORMATION_END_MS - PHASE_4_LOGO_CROSSFADE_START_MS)
          );
          const easedCross = easeInOutSine(rawCross);
          const bucket = Math.round(easedCross * 25) / 25;
          if (bucket !== lastLogoProgressBucket) {
            lastLogoProgressBucket = bucket;
            setLogoRevealProgress(bucket);
          }

          if (elapsed >= 66_000 && !lightSweepTriggered) {
            lightSweepTriggered = true;
            setLightSweepActive(true);
          }
        }
      }

      ctx.clearRect(0, 0, width, height);

      const { cx, cy } = getLogoBox();

      // Subtle slow-motion camera drift & breathing aura (low GPU cost)
      const cameraDriftX = Math.sin(elapsed * 0.00009) * 18;
      const cameraDriftY = Math.cos(elapsed * 0.00007) * 12;

      // Phase 1 (0–10s): Gentle ambient awakening glow from "Let's Go" origin
      if (elapsed < PHASE_1_INTRO_EXIT_END_MS + 3_000) {
        const awakenT = clamp01(elapsed / (PHASE_1_INTRO_EXIT_END_MS + 2_000));
        const ringRadius = 36 + easeOutCubic(awakenT) * Math.min(width, height) * 0.44;
        const ringAlpha = Math.sin(awakenT * Math.PI) * 0.14;
        if (ringAlpha > 0.004) {
          const pulseGrad = ctx.createRadialGradient(
            originX,
            originY,
            Math.max(8, ringRadius * 0.3),
            originX,
            originY,
            ringRadius
          );
          pulseGrad.addColorStop(0, 'rgba(99, 102, 241, 0)');
          pulseGrad.addColorStop(0.68, `rgba(99, 102, 241, ${ringAlpha.toFixed(3)})`);
          pulseGrad.addColorStop(1, 'rgba(59, 130, 246, 0)');
          ctx.fillStyle = pulseGrad;
          ctx.beginPath();
          ctx.arc(originX, originY, ringRadius, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Central ambient depth halo — slowly builds through Phases 3–6 with gentle slow light movement
      if (elapsed > PHASE_2_EXPANSION_END_MS * 0.8) {
        const auraBuild = easeInOutSine(
          clamp01((elapsed - PHASE_2_EXPANSION_END_MS * 0.8) / 22_000)
        );
        const auraOffsetX = Math.sin(elapsed * 0.00018) * 14;
        const auraOffsetY = Math.cos(elapsed * 0.00015) * 10;
        const auraRadius = 185 + Math.sin(elapsed * 0.00035) * 18;
        const auraGrad = ctx.createRadialGradient(
          cx + auraOffsetX,
          cy + auraOffsetY,
          10,
          cx + auraOffsetX,
          cy + auraOffsetY,
          auraRadius
        );
        auraGrad.addColorStop(0, `rgba(99, 102, 241, ${(0.18 * auraBuild).toFixed(3)})`);
        auraGrad.addColorStop(0.48, `rgba(59, 130, 246, ${(0.085 * auraBuild).toFixed(3)})`);
        auraGrad.addColorStop(1, 'rgba(5, 8, 18, 0)');
        ctx.fillStyle = auraGrad;
        ctx.beginPath();
        ctx.arc(cx + auraOffsetX, cy + auraOffsetY, auraRadius, 0, Math.PI * 2);
        ctx.fill();
      }

      ctx.save();
      ctx.globalCompositeOperation = 'lighter';

      for (let i = 0; i < particles.length; i++) {
        const p = particles[i];
        const prevX = wasHidden ? p.x : p.prevX;
        const prevY = wasHidden ? p.y : p.prevY;

        let drawAlpha = 0;
        let drawSize = p.size;
        let drawTrail = false;

        if (p.isAmbient) {
          // Ambient drifting field: softly emerges in Phase 1, stays calm and weightless across all 6 phases
          const emergeT = easeInOutSine(clamp01((elapsed - p.spawnDelayMs * 0.5) / 7_000));
          const angle = p.orbitAngle + elapsed * p.orbitSpeed;
          const slowFloatX = Math.sin(elapsed * 0.00018 + p.driftPhase) * (p.driftAmp * 0.65);
          const slowFloatY = Math.cos(elapsed * 0.00015 + p.driftPhase) * (p.driftAmp * 0.5);
          p.x =
            cx +
            Math.cos(angle) * p.orbitRadius * (width > height ? 1.3 : 0.96) +
            slowFloatX +
            cameraDriftX * p.depth * 0.45;
          p.y = cy + Math.sin(angle) * p.orbitRadius + slowFloatY + cameraDriftY * p.depth * 0.45;

          const twinkle = 0.66 + 0.34 * Math.sin(elapsed * 0.00055 + p.twinkleOffset);
          // Slightly quieter during Phase 5–6 logo hold so the logo stays ultra-crisp
          const holdAttenuation =
            elapsed >= PHASE_4_LOGO_FORMATION_END_MS ? 0.72 : 1.0;
          drawAlpha = p.alpha * emergeT * twinkle * holdAttenuation;
        } else if (elapsed < PHASE_1_INTRO_EXIT_END_MS) {
          // Phase 1 (0–10s): Only a quiet vanguard of particles gently awakens around the button origin
          const vanguardGate = i % 4 === 0 ? 1 : 0;
          if (!vanguardGate) {
            p.x = p.startX;
            p.y = p.startY;
            p.prevX = p.x;
            p.prevY = p.y;
            continue;
          }
          const t = easeOutCubic(clamp01((elapsed - p.spawnDelayMs * 0.35) / 7_500));
          const angle = p.orbitAngle + elapsed * 0.00018 * p.swirlSign;
          const gatherR = (16 + p.driftAmp * 1.45) * t;
          p.x = originX + Math.cos(angle) * gatherR * 1.3;
          p.y = originY + Math.sin(angle) * gatherR * 0.78 - t * 22;
          drawAlpha = p.alpha * t * 0.48;
          drawSize = p.size * (0.65 + 0.35 * t);
        } else if (elapsed < PHASE_2_EXPANSION_END_MS) {
          // Phase 2 (10–30s): Slow-motion layered expansion across the full viewport with soft trails
          const phaseDur = PHASE_2_EXPANSION_END_MS - PHASE_1_INTRO_EXIT_END_MS;
          const localElapsed = elapsed - PHASE_1_INTRO_EXIT_END_MS - p.spawnDelayMs;
          if (localElapsed <= 0) {
            p.x = p.startX;
            p.y = p.startY;
            p.prevX = p.x;
            p.prevY = p.y;
            continue;
          }
          const rawT = clamp01(localElapsed / Math.max(4_000, phaseDur - p.spawnDelayMs));
          const t = easeOutQuart(rawT);

          // Continuous starting anchor matching Phase 1 end for vanguard particles
          const isVanguard = i % 4 === 0;
          let fromX = p.startX;
          let fromY = p.startY;
          if (isVanguard) {
            const endT1 = easeOutCubic(
              clamp01((PHASE_1_INTRO_EXIT_END_MS - p.spawnDelayMs * 0.35) / 7_500)
            );
            const endAngle1 = p.orbitAngle + PHASE_1_INTRO_EXIT_END_MS * 0.00018 * p.swirlSign;
            const gatherR = (16 + p.driftAmp * 1.45) * endT1;
            fromX = originX + Math.cos(endAngle1) * gatherR * 1.3;
            fromY = originY + Math.sin(endAngle1) * gatherR * 0.78 - endT1 * 22;
          }

          const slowWaveX = Math.sin(elapsed * 0.00028 + p.driftPhase) * p.driftAmp * t;
          const slowWaveY = Math.cos(elapsed * 0.00024 + p.driftPhase) * (p.driftAmp * 0.72) * t;

          p.x = fromX + (p.expandX - fromX) * t + slowWaveX + cameraDriftX * p.depth * 0.55;
          p.y = fromY + (p.expandY - fromY) * t + slowWaveY + cameraDriftY * p.depth * 0.55;

          const fadeIn = easeInOutSine(clamp01(rawT * 2.2));
          const twinkle = 0.76 + 0.24 * Math.sin(elapsed * 0.0007 + p.twinkleOffset);
          drawAlpha = p.alpha * fadeIn * twinkle * 0.88;
          drawSize = p.size * (0.85 + 0.25 * Math.sin(rawT * Math.PI));
          drawTrail = rawT > 0.04 && rawT < 0.96;
        } else if (elapsed < PHASE_3_CONVERGENCE_END_MS) {
          // Phase 3 (30–55s): Fluid gravity-like slow convergence toward PrintDesk logo silhouette
          const phaseDur = PHASE_3_CONVERGENCE_END_MS - PHASE_2_EXPANSION_END_MS;
          const rawT = clamp01((elapsed - PHASE_2_EXPANSION_END_MS) / phaseDur);
          const t = easeInOutCubic(rawT);

          // Seamlessly decay Phase 2 drift & parallax to 0 as particle approaches its logo coordinate
          const decay = 1 - easeInOutSine(rawT);
          const slowWaveX = Math.sin(elapsed * 0.00028 + p.driftPhase) * p.driftAmp * decay;
          const slowWaveY = Math.cos(elapsed * 0.00024 + p.driftPhase) * (p.driftAmp * 0.72) * decay;

          const curExpandX = p.expandX + slowWaveX + cameraDriftX * p.depth * 0.55 * decay;
          const curExpandY = p.expandY + slowWaveY + cameraDriftY * p.depth * 0.55 * decay;

          const dx = p.targetX - curExpandX;
          const dy = p.targetY - curExpandY;

          // Gentle gravity-well orbital arc (smooth curve, never rapid spin)
          const gravityArc = Math.sin(rawT * Math.PI) * 74 * p.swirlSign;
          const perpX = -dy * 0.00145 * gravityArc;
          const perpY = dx * 0.00145 * gravityArc;

          p.x = curExpandX + dx * t + perpX;
          p.y = curExpandY + dy * t + perpY;

          drawAlpha = p.alpha * (0.76 + 0.24 * t);
          drawSize = p.size * (1.02 - 0.2 * t);
          drawTrail = rawT > 0.03 && rawT < 0.9;
        } else if (elapsed < PHASE_4_LOGO_FORMATION_END_MS) {
          // Phase 4 (55–75s): Silhouette refines & shimmers gently, then dissolves smoothly into real logo
          if (elapsed < PHASE_4_LOGO_CROSSFADE_START_MS) {
            const refineT = clamp01(
              (elapsed - PHASE_3_CONVERGENCE_END_MS) /
                (PHASE_4_LOGO_CROSSFADE_START_MS - PHASE_3_CONVERGENCE_END_MS)
            );
            const microSettle = (1 - easeOutCubic(refineT)) * 2.2;
            p.x = p.targetX + Math.sin(elapsed * 0.0016 + p.twinkleOffset) * microSettle;
            p.y = p.targetY + Math.cos(elapsed * 0.0015 + p.twinkleOffset) * microSettle;
            const pulse = 0.85 + 0.15 * Math.sin(elapsed * 0.0014 + p.twinkleOffset);
            drawAlpha = p.alpha * pulse;
            drawSize = p.size * (0.84 + 0.08 * Math.sin(refineT * Math.PI));
          } else {
            const dissolveT = easeInOutSine(
              clamp01(
                (elapsed - PHASE_4_LOGO_CROSSFADE_START_MS) /
                  (PHASE_4_LOGO_FORMATION_END_MS - PHASE_4_LOGO_CROSSFADE_START_MS)
              )
            );
            p.x = p.targetX;
            p.y = p.targetY;
            drawAlpha = p.alpha * (1 - dissolveT);
            drawSize = p.size * (0.84 - 0.34 * dissolveT);
          }
        } else {
          // Phases 5 & 6 (75–100s): Logo particles fully merged into official asset — skip to save CPU/GPU
          continue;
        }

        // Update previous position for next frame's soft trail
        p.prevX = p.x;
        p.prevY = p.y;

        if (drawAlpha <= 0.008) continue;

        // Soft glowing trail during slow expansion & convergence (lightweight line segment, zero shadowBlur)
        if (drawTrail && !wasHidden) {
          const vx = p.x - prevX;
          const vy = p.y - prevY;
          const distSq = vx * vx + vy * vy;
          if (distSq > 0.06 && distSq < 900) {
            const trailScale = 5.5;
            ctx.strokeStyle = p.color;
            ctx.lineWidth = Math.max(0.75, drawSize * 0.85);
            ctx.lineCap = 'round';
            ctx.globalAlpha = drawAlpha * 0.24;
            ctx.beginPath();
            ctx.moveTo(p.x, p.y);
            ctx.lineTo(p.x - vx * trailScale, p.y - vy * trailScale);
            ctx.stroke();
          }
        }

        ctx.globalAlpha = drawAlpha;
        ctx.fillStyle = p.color;
        ctx.beginPath();
        ctx.arc(p.x, p.y, drawSize, 0, Math.PI * 2);
        ctx.fill();

        // Low-intensity ambient halo on foreground luminous particles (fast concentric circle)
        if (drawSize > 1.55 && drawAlpha > 0.26) {
          ctx.globalAlpha = drawAlpha * 0.16;
          ctx.beginPath();
          ctx.arc(p.x, p.y, drawSize * 2.7, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      wasHidden = false;
      ctx.restore();
      rafId = window.requestAnimationFrame(renderFrame);
    };

    rafId = window.requestAnimationFrame(renderFrame);

    return () => {
      disposed = true;
      window.cancelAnimationFrame(enterRaf);
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      clearScheduledTimers();
    };
  }, [active, clearScheduledTimers]);

  if (!active) return null;

  const isRevealing = stage === 'revealing';
  const showLogoShell = logoRevealProgress > 0 || stage === 'logo_hold' || stage === 'final_loading' || isRevealing;
  const showLoadingChrome =
    stage === 'logo_hold' ||
    stage === 'final_loading' ||
    isRevealing ||
    (stage === 'logo_formation' && logoRevealProgress >= 0.65);
  const hasInitError = (initState.status === 'error' || timedOut) && (showLoadingChrome || skipped);
  const canSkip =
    !reducedMotion &&
    !skipped &&
    !isRevealing &&
    stage !== 'final_loading';

  // Calm, truthful status copy with zero fake percentages
  const statusCopy = (() => {
    if (initState.status === 'initializing') {
      return initState.message || 'Initializing PrintDesk';
    }
    if (stage === 'logo_formation') {
      return 'Initializing PrintDesk';
    }
    if (stage === 'logo_hold') {
      return 'Setting up your counter station';
    }
    return 'Preparing your workspace';
  })();

  const handleRetry = () => {
    setTimedOut(false);
    setRetrying(true);
    initState.retry?.();
  };

  // Smooth long-duration reveal transition matching Phase 6 (3.5s) or Skip (1.1s) or Reduced Motion (350ms)
  const overlayTransitionClass = reducedMotion
    ? 'transition-opacity duration-300 ease-out'
    : isRevealing
      ? skipped
        ? 'transition-[opacity,transform] duration-[1100ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
        : 'transition-[opacity,transform] duration-[3500ms] ease-[cubic-bezier(0.22,1,0.36,1)]'
      : 'transition-[opacity,transform] duration-[4200ms] ease-[cubic-bezier(0.22,1,0.36,1)]';

  const computedLogoOpacity = reducedMotion || stage === 'logo_hold' || stage === 'final_loading' || isRevealing
    ? 1
    : logoRevealProgress;

  const computedLogoScale = reducedMotion
    ? 1
    : 0.93 + computedLogoOpacity * 0.07;

  return (
    <div
      role="status"
      aria-live="polite"
      aria-label="PrintDesk startup loading screen"
      className={`fixed inset-0 z-[70] overflow-hidden bg-[#050814] ${overlayTransitionClass} ${
        isRevealing
          ? 'opacity-0 scale-[1.035] pointer-events-none'
          : overlayEntered
            ? 'opacity-100 scale-100'
            : 'opacity-0 scale-[1.02]'
      }`}
    >
      {/* Subtle deep cinematic navy/black lighting depth */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,rgba(59,130,246,0.11)_0%,rgba(12,18,38,0.52)_46%,rgba(3,5,12,0.98)_100%)]"
      />

      {/* Single Integrated Full-Screen Slow-Motion Particle Canvas */}
      {!reducedMotion && (
        <canvas
          ref={canvasRef}
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 w-full h-full"
        />
      )}

      {/* Subtle Keyboard-Accessible Skip Control (never bypasses auth/backend init) */}
      {canSkip && (
        <div className="absolute bottom-5 right-5 sm:bottom-7 sm:right-7 z-20">
          <button
            type="button"
            onClick={handleSkipAnimation}
            aria-label="Skip startup animation"
            className="pd-btn-surface h-9 px-3.5 rounded-lg border border-white/12 bg-white/[0.04] hover:bg-white/[0.1] text-xs font-medium text-slate-300 hover:text-white inline-flex items-center gap-1.5 backdrop-blur-sm cursor-pointer whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-400/80"
          >
            <span>Skip Animation</span>
            <FastForward className="w-3.5 h-3.5" aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Dedicated Single Centered Loading Stage (Zero Layout Shifts Across Phases) */}
      <div className="relative z-10 h-full w-full flex flex-col items-center justify-center px-6">
        <div className="flex flex-col items-center text-center -mt-4">
          {/* Official PrintDesk Logo Container aligned cleanly with converged particle silhouette */}
          <div
            style={{
              opacity: showLogoShell ? computedLogoOpacity : 0,
              transform: `scale(${computedLogoScale.toFixed(4)})`,
            }}
            className="relative transition-[opacity,transform] duration-700 ease-out motion-reduce:transition-opacity"
          >
            {/* Low-intensity breathing halo glow behind logo */}
            <div
              aria-hidden="true"
              className="pd-logo-halo-slow pointer-events-none absolute -inset-8 rounded-full bg-gradient-to-tr from-blue-600/25 via-indigo-500/20 to-violet-500/25 blur-2xl"
            />
            <div className="relative rounded-2xl p-[1px] bg-gradient-to-b from-white/25 via-indigo-400/20 to-white/5 shadow-[0_24px_60px_-18px_rgba(59,130,246,0.45)] overflow-hidden">
              <PrintDeskLogo size="lg" className="w-[84px] h-[84px] sm:w-[104px] sm:h-[104px] border-0 shadow-2xl" />
              {/* Elegant diagonal light sweep during Phase 4 logo reveal & Phase 5 hold */}
              {!reducedMotion && lightSweepActive && (
                <div
                  aria-hidden="true"
                  className="pd-logo-light-sweep pointer-events-none absolute inset-0"
                />
              )}
            </div>
          </div>

          {/* Reserved Vertical Slot below Logo — Fixed height prevents any layout shift */}
          <div
            className={`mt-7 min-h-[112px] flex flex-col items-center justify-start gap-4 transition-[opacity,transform] duration-[1400ms] ease-[cubic-bezier(0.22,1,0.36,1)] motion-reduce:duration-200 ${
              showLoadingChrome
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-2 pointer-events-none'
            }`}
          >
            <div className="space-y-1.5">
              <div className="text-xl sm:text-2xl font-bold tracking-tight text-white">
                PrintDesk
              </div>
              {!hasInitError && (
                <p className="text-xs sm:text-[13px] font-medium text-slate-400 tracking-wide transition-opacity duration-700">
                  {statusCopy}
                </p>
              )}
            </div>

            {!hasInitError ? (
              /* Minimal Indeterminate Light-Sweep Hairline (No fake percentages) */
              <div
                aria-hidden="true"
                className="w-44 h-[2px] rounded-full bg-white/10 overflow-hidden relative"
              >
                <div className="pd-startup-sweep-slow absolute inset-y-0 left-0 w-1/2 rounded-full bg-gradient-to-r from-transparent via-blue-400/90 to-indigo-400/90" />
              </div>
            ) : (
              /* Clear Real Error / Timeout Recovery State with Retry */
              <div className="mt-1 w-full max-w-sm rounded-xl bg-[#0C1222]/92 border border-red-500/30 p-4 text-left space-y-3 shadow-xl">
                <div className="flex items-start gap-2.5">
                  <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" aria-hidden="true" />
                  <div className="space-y-1">
                    <div className="text-xs font-semibold text-white">
                      {initState.status === 'error'
                        ? 'Unable to connect to PrintDesk Cloud'
                        : 'Initialization is taking longer than expected'}
                    </div>
                    <p className="text-[12px] text-slate-400 leading-relaxed">
                      {initState.error ||
                        'The cloud print server did not respond in time. Retry the connection or continue into the workspace in offline mode.'}
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {initState.retry && (
                    <button
                      type="button"
                      disabled={retrying}
                      onClick={handleRetry}
                      className="pd-btn-primary pd-btn-icon h-9 px-3.5 rounded-lg text-xs font-semibold inline-flex items-center gap-1.5 whitespace-nowrap"
                    >
                      <RefreshCw className={`w-3.5 h-3.5 ${retrying ? 'animate-spin' : ''}`} aria-hidden="true" />
                      <span>{retrying ? 'Retrying...' : 'Retry Connection'}</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => triggerDashboardReveal(true)}
                    className="pd-btn-surface h-9 px-3.5 rounded-lg border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-xs font-medium text-slate-200 inline-flex items-center gap-1.5 whitespace-nowrap"
                  >
                    <span>Continue to Workspace</span>
                    <ArrowRight className="w-3.5 h-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
