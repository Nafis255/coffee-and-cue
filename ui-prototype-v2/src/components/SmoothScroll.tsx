import { useEffect, useRef } from 'react';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import { type LenisRef, ReactLenis, useLenis } from 'lenis/react';
import 'lenis/dist/lenis.css';

gsap.registerPlugin(ScrollTrigger);

const LENIS_OPTIONS = {
  autoRaf: false,
  lerp: 0.09,
  anchors: true,
  allowNestedScroll: true,
};

function ScrollTriggerSync({ resetKey }: { resetKey?: string }) {
  const lenis = useLenis(ScrollTrigger.update);
  const prevKeyRef = useRef(resetKey);

  useEffect(() => {
    if (prevKeyRef.current === resetKey) return;
    prevKeyRef.current = resetKey;
    if (lenis) {
      lenis.scrollTo(0, { immediate: true });
    } else {
      window.scrollTo({ top: 0 });
    }
    ScrollTrigger.refresh();
  }, [lenis, resetKey]);

  return null;
}

export function SmoothScroll({ resetKey }: { resetKey?: string }) {
  const lenisRef = useRef<LenisRef>(null);

  useEffect(() => {
    function update(time: number) {
      lenisRef.current?.lenis?.raf(time * 1000);
    }

    gsap.ticker.add(update);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(update);
    };
  }, []);

  return (
    <ReactLenis root options={LENIS_OPTIONS} ref={lenisRef}>
      <ScrollTriggerSync resetKey={resetKey} />
    </ReactLenis>
  );
}
