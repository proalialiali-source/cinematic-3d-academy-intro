import { useCallback, useEffect, useRef, useState } from "react";
import { Engine, type Hud } from "./three/Engine";

const ACTS = [
  { n: "01", tag: "بناء القصة", title: "كل ثانية بتصنع فرق", sub: "حوّل لقطاتك العادية لحكاية سينمائية تخطف العين." },
  { n: "02", tag: "القص والإيقاع", title: "تحكّم كامل في الإيقاع", sub: "قصّة واحدة في اللحظة الصح… والمشهد كله يتنفّس." },
  { n: "03", tag: "التلوين والصوت", title: "من لقطة خام... لتحفة فنية", sub: "ألوان سينمائية وصوت محسوس في كل فريم." },
  { n: "04", tag: "الانطلاق", title: "حكايتك تبدأ من هنا", sub: "" },
];

const CALLOUTS = [
  { id: "V2", text: "المؤثرات والـ Keyframes", color: "#22d3ee" },
  { id: "V1", text: "التقطيع والتلوين", color: "#fbbf24" },
  { id: "A1", text: "هندسة الصوت والـ SFX", color: "#a78bfa" },
];

function Logo({ className = "" }: { className?: string }) {
  return (
    <svg viewBox="0 0 40 40" className={className} aria-hidden>
      <rect x="1.5" y="1.5" width="37" height="37" rx="11" fill="#1c120c" stroke="#d9a14a" strokeOpacity=".6" />
      <path d="M8 15h10M8 21h17M8 27h13" stroke="#f3dfbd" strokeOpacity=".55" strokeWidth="3" strokeLinecap="round" />
      <path d="M23 8v25" stroke="#fbbf24" strokeWidth="2" />
      <path d="M19 6h8v4l-4 4-4-4z" fill="#fbbf24" />
    </svg>
  );
}

export default function App() {
  const hostRef = useRef<HTMLDivElement>(null);
  const engineRef = useRef<Engine | null>(null);
  const calloutLayer = useRef<HTMLDivElement>(null);
  const scissors = useRef<HTMLDivElement>(null);
  const rawTag = useRef<HTMLDivElement>(null);
  const goldTag = useRef<HTMLDivElement>(null);
  const timecode = useRef<HTMLSpanElement>(null);
  const labels = useRef<(HTMLDivElement | null)[]>([]);
  const paths = useRef<(SVGPathElement | null)[]>([]);
  const dots = useRef<(SVGCircleElement | null)[]>([]);
  const bars = useRef<(HTMLSpanElement | null)[]>([]);

  const [act, setAct] = useState(0);
  const [playing, setPlaying] = useState(true);
  const [leaving, setLeaving] = useState(false);
  const [done, setDone] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let cancelled = false;
    // wait for Cairo so canvas + layout measurements are sharp from frame one
    const fonts = Promise.race([
      Promise.all([document.fonts.load("800 40px 'Cairo Variable'", "استوديو"), document.fonts.load("600 16px 'Cairo Variable'", "Keyframes")]),
      new Promise((r) => setTimeout(r, 1200)),
    ]);
    fonts.finally(() => {
      if (cancelled || !hostRef.current) return;
      const hud: Hud = {
        calloutLayer: calloutLayer.current!,
        scissors: scissors.current!,
        rawTag: rawTag.current!,
        goldTag: goldTag.current!,
        timecode: timecode.current!,
        bars: bars.current as HTMLElement[],
        callouts: CALLOUTS.map((_, i) => ({ label: labels.current[i]!, path: paths.current[i]!, dot: dots.current[i]! })),
      };
      try {
        engineRef.current = new Engine(hostRef.current, hud, { onAct: setAct, onDone: () => setDone(true) });
        setReady(true);
      } catch (err) {
        console.error(err);
        setDone(true); // no WebGL: go straight to the platform
      }
    });
    return () => {
      cancelled = true;
      engineRef.current?.dispose();
      engineRef.current = null;
    };
  }, []);

  const enter = useCallback((length?: number) => {
    setLeaving(true);
    engineRef.current?.enter(length);
  }, []);

  const seek = useCallback((i: number) => {
    engineRef.current?.seek(i);
    setPlaying(true);
  }, []);

  const toggle = () => {
    const p = engineRef.current?.toggle();
    if (p !== undefined) setPlaying(p);
  };

  const replay = () => {
    setDone(false);
    setLeaving(false);
    setPlaying(true);
    setAct(0);
    engineRef.current?.replay();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (done || leaving) return;
      if (["1", "2", "3", "4"].includes(e.key)) seek(Number(e.key) - 1);
      else if (e.key === "Escape") enter(0.7);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [done, leaving, enter, seek]);

  const current = ACTS[act];

  return (
    <main dir="rtl" className="fixed inset-0 select-none overflow-hidden bg-[#0B0807] text-[#FFF6E8]">
      <div ref={hostRef} className="absolute inset-0" />

      {/* loading veil */}
      <div className={`pointer-events-none absolute inset-0 flex items-center justify-center bg-[#0B0807] transition-opacity duration-700 ${ready ? "opacity-0" : "opacity-100"}`}>
        <Logo className="h-14 w-14 animate-pulse" />
      </div>

      <div className={`transition-opacity duration-500 ${leaving || done ? "pointer-events-none opacity-0" : "opacity-100"}`}>
        {/* scrims keep type clear of bright geometry */}
        <div className="pointer-events-none absolute inset-x-0 top-0 h-32 bg-gradient-to-b from-[#0B0807]/85 to-transparent" />
        <div className="scrim-bottom pointer-events-none absolute inset-x-0 bottom-0 h-[52%] sm:h-[48%]" />

        <header className="absolute inset-x-0 top-0 flex items-center justify-between gap-3 px-4 pt-[max(1rem,env(safe-area-inset-top))] sm:px-8 sm:pt-6">
          <div className="flex items-center gap-3">
            <Logo className="h-9 w-9 sm:h-10 sm:w-10" />
            <div className="leading-tight">
              <p className="text-sm font-extrabold sm:text-base">استوديو المونتاج</p>
              <p className="hidden text-xs font-medium text-[#F3DFBD]/55 sm:block">أكاديمية صناعة الفيديو</p>
            </div>
          </div>
          <button
            onClick={() => enter(0.7)}
            className="rounded-full border border-[#FCD34D]/25 bg-[#0B0807]/55 px-4 py-2 text-xs font-bold text-[#F8E7C6] backdrop-blur-md transition hover:border-[#FCD34D]/70 hover:bg-[#2a1a0e]/80 sm:text-sm"
          >
            تخطي التتر <span aria-hidden>⏭</span>
          </button>
        </header>

        {/* headline + CTA */}
        <section className="pointer-events-none absolute inset-x-0 bottom-[5.4rem] px-5 text-center sm:bottom-[6.2rem] sm:px-8 lg:px-12 lg:text-right" aria-live="polite">
          <div key={act} className={act === 3 ? "lg:text-center" : ""}>
            <p className="rise mb-2 flex items-center justify-center gap-2 text-xs font-bold text-[#FCD34D] sm:text-sm lg:justify-start" style={act === 3 ? { justifyContent: "center" } : undefined}>
              <span dir="ltr" className="font-mono">{current.n} //</span>
              <span>{current.tag}</span>
            </p>
            <h1 className="rise headline text-balance text-[clamp(1.75rem,min(7.4vw,8vh),4.1rem)] font-black leading-[1.35]" style={{ animationDelay: "90ms" }}>
              {current.title}
            </h1>
            {current.sub && (
              <p className="rise mx-auto mt-1 max-w-xl sm:mt-2 text-sm font-medium leading-7 text-[#F6E7CC]/85 sm:text-lg lg:mx-0" style={{ animationDelay: "190ms" }}>
                {current.sub}
              </p>
            )}
            {act === 3 && (
              <div className="rise mt-2 sm:mt-3" style={{ animationDelay: "650ms" }}>
                <button onClick={() => enter()} className="cta pointer-events-auto rounded-full px-9 py-3 text-base font-extrabold text-[#2A1602] sm:px-12 sm:py-3.5 sm:text-xl">
                  ابدأ رحلتك الآن ←
                </button>
              </div>
            )}
          </div>
        </section>

        {/* scene switcher */}
        <nav className="absolute inset-x-0 bottom-0 flex items-end gap-3 px-4 pb-[max(0.9rem,env(safe-area-inset-bottom))] sm:px-8 sm:pb-5 lg:px-12" aria-label="مشاهد التتر">
          <button
            onClick={toggle}
            aria-label={playing ? "إيقاف مؤقت" : "تشغيل"}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#FCD34D]/25 bg-[#0B0807]/60 text-[#FCD34D] transition hover:border-[#FCD34D]/70"
          >
            <svg viewBox="0 0 16 16" className="h-4 w-4" fill="currentColor">
              {playing ? <path d="M4 3h3v10H4zM9 3h3v10H9z" /> : <path d="M4 2.5 13 8l-9 5.5z" />}
            </svg>
          </button>
          <div dir="ltr" className="grid flex-1 grid-cols-4 gap-1.5 sm:gap-3">
            {ACTS.map((a, i) => (
              <button key={a.n} onClick={() => seek(i)} className="group text-left" aria-current={act === i} aria-label={`${a.n} ${a.tag}`}>
                <span className={`mb-1.5 flex items-baseline justify-between gap-2 text-xs transition ${act === i ? "text-[#FCD34D]" : "text-[#F3DFBD]/45 group-hover:text-[#F3DFBD]"}`}>
                  <span className="font-mono font-bold">{a.n}</span>
                  <span dir="rtl" className="hidden truncate font-bold md:block">{a.tag}</span>
                </span>
                <span className="block h-[3px] overflow-hidden rounded-full bg-[#F3DFBD]/15">
                  <span
                    ref={(el) => {
                      bars.current[i] = el;
                    }}
                    className="block h-full origin-left scale-x-0 bg-gradient-to-r from-[#B45309] via-[#F59E0B] to-[#FDE68A]"
                  />
                </span>
              </button>
            ))}
          </div>
          <span ref={timecode} dir="ltr" className="hidden shrink-0 font-mono text-xs tabular-nums text-[#F3DFBD]/55 sm:block">
            00:00:00:00
          </span>
        </nav>

        {/* 3D-anchored overlays */}
        <div className="pointer-events-none absolute inset-0" dir="ltr">
          <div ref={calloutLayer} className="invisible absolute inset-0">
            <svg className="absolute inset-0 h-full w-full overflow-visible">
              {CALLOUTS.map((c, i) => (
                <g key={c.id}>
                  <path
                    ref={(el) => {
                      paths.current[i] = el;
                    }}
                    fill="none"
                    stroke={c.color}
                    strokeWidth="1"
                    pathLength={1}
                    strokeDasharray="1"
                  />
                  <circle
                    ref={(el) => {
                      dots.current[i] = el;
                    }}
                    r="3.5"
                    fill="#0B0807"
                    stroke={c.color}
                    strokeWidth="1.5"
                  />
                </g>
              ))}
            </svg>
            {CALLOUTS.map((c, i) => (
              <div
                key={c.id}
                ref={(el) => {
                  labels.current[i] = el;
                }}
                dir="rtl"
                className="absolute left-0 top-0 flex items-center gap-2 whitespace-nowrap border bg-[#0B0807]/85 px-3 py-1 text-xs font-bold sm:text-sm"
                style={{ borderColor: `${c.color}88` }}
              >
                <span dir="ltr" className="font-mono" style={{ color: c.color }}>{c.id} //</span>
                <span>{c.text}</span>
              </div>
            ))}
          </div>

          <div ref={scissors} className="invisible absolute left-0 top-0 flex h-11 w-11 items-center justify-center rounded-full border border-[#FCD34D] bg-[#0B0807]/80 text-2xl text-[#FCD34D] shadow-[0_0_24px_#f59e0b99]">
            ✂
          </div>
          <div ref={rawTag} className="invisible absolute left-0 top-0 whitespace-nowrap rounded border border-slate-300/40 bg-slate-900/80 px-2.5 py-1 font-mono text-[11px] font-bold text-slate-200 sm:text-xs">
            RAW / LOG
          </div>
          <div ref={goldTag} className="invisible absolute left-0 top-0 whitespace-nowrap rounded border border-amber-300/60 bg-[#2a1704]/85 px-2.5 py-1 font-mono text-[11px] font-bold text-amber-200 sm:text-xs">
            GOLDEN LUT
          </div>
        </div>
      </div>

      {done && (
        <div className="end-screen absolute inset-0 flex flex-col items-center justify-center gap-6 px-6 text-center">
          <Logo className="rise h-16 w-16" />
          <h2 className="rise headline text-3xl font-black leading-normal sm:text-5xl" style={{ animationDelay: "120ms" }}>
            تم الدخول للمنصة
          </h2>
          <button
            onClick={replay}
            autoFocus
            className="rise rounded-full border border-[#FCD34D]/40 px-7 py-2.5 text-base font-bold text-[#FCD34D] transition hover:bg-[#FCD34D] hover:text-[#2A1602]"
            style={{ animationDelay: "260ms" }}
          >
            إعادة التتر ↻
          </button>
        </div>
      )}
    </main>
  );
}
