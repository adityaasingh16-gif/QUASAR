import { AnimatePresence, motion } from 'framer-motion';
import { useEffect, useState } from 'react';
import { VppcoeEmblem } from './BrandAssets';

export function LoadingScreen() {
  const [visible, setVisible] = useState(true);
  const [progress, setProgress] = useState(0);

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    if (reduced) {
      setVisible(false);
      return;
    }

    const start = performance.now();
    const duration = 850;
    let raf = 0;

    const step = (now: number) => {
      const pct = Math.min(100, Math.round(((now - start) / duration) * 100));
      setProgress(pct);
      if (pct < 100) {
        raf = requestAnimationFrame(step);
      } else {
        window.setTimeout(() => setVisible(false), 120);
      }
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, []);

  return (
    <AnimatePresence>
      {visible && (
        <motion.div
          initial={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.35 }}
          className="fixed inset-0 z-[100] flex flex-col items-center justify-center bg-[#070A10] px-6 bg-arch-grid"
        >
          <div className="w-full max-w-md text-center space-y-6">
            <div className="mx-auto w-14 h-14 flex items-center justify-center rounded-xl bg-[#0B101B] border border-white/12">
              <VppcoeEmblem className="w-9 h-9" />
            </div>

            {/* 7-Floor Wireframe Stack Animation */}
            <div className="mx-auto w-48 space-y-1.5" aria-hidden="true">
              {[6, 5, 4, 3, 2, 1, 0].map((lvl, idx) => {
                const threshold = (6 - lvl) * 14;
                const active = progress >= threshold;
                return (
                  <div
                    key={lvl}
                    className={`h-2 rounded-xs transition-all duration-200 border ${
                      active
                        ? 'bg-orange-500/25 border-orange-400/70 scale-x-100'
                        : 'bg-white/5 border-white/10 scale-x-90 opacity-40'
                    }`}
                    style={{ transitionDelay: `${idx * 25}ms` }}
                  />
                );
              })}
            </div>

            <div className="space-y-2">
              <div className="font-mono text-xs sm:text-sm tracking-[0.16em] text-white font-semibold">
                INITIALIZING VPPCOE&amp;VA DIGITAL CAMPUS...
              </div>
              <div className="font-mono text-xs text-slate-400 tabular-nums">
                Loading 7-Floor Architectural Twin · {progress}%
              </div>
            </div>

            <button
              type="button"
              onClick={() => setVisible(false)}
              className="text-xs text-slate-500 hover:text-slate-300 transition-colors"
            >
              Skip intro
            </button>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
