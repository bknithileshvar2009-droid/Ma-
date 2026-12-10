import { useEffect, useRef } from 'react';
import { usePersonalization } from '../lib/personalization';

const ACCENT_ORB: Record<string, [string, string]> = {
  sapphire: ['#0088ff', '#8b2cf5'],
  violet: ['#8b5cf6', '#06b6d4'],
  silver: ['#64748b', '#3b82f6'],
  emerald: ['#10b981', '#2563eb'],
};

export function AmbientBackdrop() {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const cursorRef = useRef<HTMLDivElement | null>(null);
  const { theme, accentColor, wallpaper, animationIntensity, customCursor } = usePersonalization();

  // Animated particle field
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const prefersReduced =
      animationIntensity === 'reduced' ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let animId = 0;
    const particles: {
      x: number;
      y: number;
      r: number;
      vx: number;
      vy: number;
      alpha: number;
      hue: string;
    }[] = [];

    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };
    resize();
    window.addEventListener('resize', resize);

    const baseCount = wallpaper === 'minimal' ? 12 : animationIntensity === 'subtle' ? 24 : 48;
    const count = Math.min(baseCount, Math.max(10, Math.floor(window.innerWidth / 34)));
    const speed = animationIntensity === 'subtle' ? 0.09 : 0.18;

    for (let i = 0; i < count; i += 1) {
      particles.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        r: Math.random() * 1.5 + 0.5,
        vx: (Math.random() - 0.5) * speed,
        vy: (Math.random() - 0.5) * speed,
        alpha: theme === 'light' ? Math.random() * 0.28 + 0.08 : Math.random() * 0.45 + 0.15,
        hue:
          i % 3 === 0
            ? '139, 92, 246'
            : i % 2 === 0
              ? '37, 99, 235'
              : theme === 'light'
                ? '100, 116, 139'
                : '226, 232, 240',
      });
    }

    const draw = () => {
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      for (const p of particles) {
        if (!prefersReduced) {
          p.x += p.vx;
          p.y += p.vy;
          if (p.x < 0) p.x = canvas.width;
          if (p.x > canvas.width) p.x = 0;
          if (p.y < 0) p.y = canvas.height;
          if (p.y > canvas.height) p.y = 0;
        }
        ctx.beginPath();
        ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
        ctx.fillStyle = `rgba(${p.hue}, ${p.alpha})`;
        ctx.fill();
      }
      if (!prefersReduced) {
        animId = window.requestAnimationFrame(draw);
      }
    };

    draw();

    return () => {
      window.removeEventListener('resize', resize);
      if (animId) window.cancelAnimationFrame(animId);
    };
  }, [theme, wallpaper, animationIntensity]);

  // Custom desktop magnetic MA² cursor aura
  useEffect(() => {
    const el = cursorRef.current;
    if (!el) return;
    const finePointer = window.matchMedia('(pointer: fine)').matches;
    if (!customCursor || !finePointer || animationIntensity === 'reduced') {
      el.style.opacity = '0';
      return;
    }

    const handleMove = (e: MouseEvent) => {
      el.style.opacity = '1';
      el.style.transform = `translate3d(${e.clientX - 18}px, ${e.clientY - 18}px, 0)`;
    };
    const handleLeave = () => {
      el.style.opacity = '0';
    };

    window.addEventListener('mousemove', handleMove, { passive: true });
    document.addEventListener('mouseleave', handleLeave);
    return () => {
      window.removeEventListener('mousemove', handleMove);
      document.removeEventListener('mouseleave', handleLeave);
    };
  }, [customCursor, animationIntensity]);

  const [orb1, orb2] = ACCENT_ORB[accentColor] || ACCENT_ORB.sapphire;

  return (
    <>
      <div className="fixed inset-0 pointer-events-none overflow-hidden z-0" aria-hidden="true">
        {wallpaper !== 'minimal' && (
          <>
            <div
              className={`absolute -top-40 -left-32 w-[540px] h-[540px] rounded-full blur-[120px] ${
                theme === 'light' ? 'opacity-15' : wallpaper === 'aurora' ? 'opacity-35' : 'opacity-25'
              }`}
              style={{ background: `radial-gradient(circle, ${orb1} 0%, transparent 70%)` }}
            />
            <div
              className={`absolute -bottom-48 -right-32 w-[560px] h-[560px] rounded-full blur-[130px] ${
                theme === 'light' ? 'opacity-15' : wallpaper === 'aurora' ? 'opacity-30' : 'opacity-20'
              }`}
              style={{ background: `radial-gradient(circle, ${orb2} 0%, transparent 70%)` }}
            />
          </>
        )}

        {(wallpaper === 'grid' || wallpaper === 'nebula') && (
          <div
            className={`absolute inset-0 ${theme === 'light' ? 'opacity-[0.06]' : 'opacity-[0.04]'}`}
            style={{
              backgroundImage:
                theme === 'light'
                  ? 'linear-gradient(to right, rgba(15,23,42,0.35) 1px, transparent 1px), linear-gradient(to bottom, rgba(15,23,42,0.35) 1px, transparent 1px)'
                  : 'linear-gradient(to right, rgba(226,232,240,0.4) 1px, transparent 1px), linear-gradient(to bottom, rgba(226,232,240,0.4) 1px, transparent 1px)',
              backgroundSize: wallpaper === 'grid' ? '40px 40px' : '64px 64px',
            }}
          />
        )}

        <canvas ref={canvasRef} className="w-full h-full block" />
      </div>

      {/* Desktop-only MA² ambient cursor halo */}
      <div
        ref={cursorRef}
        aria-hidden="true"
        className="fixed top-0 left-0 w-9 h-9 rounded-full pointer-events-none z-[60] opacity-0 transition-opacity duration-200 hidden lg:block"
        style={{
          border: '1px solid rgba(59, 130, 246, 0.5)',
          boxShadow: '0 0 20px rgba(59, 130, 246, 0.35)',
          background: 'radial-gradient(circle, rgba(59,130,246,0.16) 0%, transparent 70%)',
        }}
      />
    </>
  );
}
