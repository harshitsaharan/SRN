import React, { useEffect, useRef, useState } from 'react';

interface MarqueeTextProps {
  text: string;
  className?: string;
}

/** One line that fits stays still; a longer one scrolls sideways in a loop so the full title can be read. */
export const MarqueeText: React.FC<MarqueeTextProps> = ({ text, className = '' }) => {
  const boxRef = useRef<HTMLDivElement>(null);
  const textRef = useRef<HTMLSpanElement>(null);
  const [overflow, setOverflow] = useState(0);

  useEffect(() => {
    const measure = () => {
      const box = boxRef.current;
      const inner = textRef.current;
      if (!box || !inner) return;
      const extra = inner.scrollWidth - box.clientWidth;
      setOverflow(extra > 2 ? inner.scrollWidth : 0);
    };
    measure();
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(measure) : null;
    if (ro && boxRef.current) ro.observe(boxRef.current);
    return () => ro?.disconnect();
  }, [text]);

  const gap = 48;
  const duration = overflow ? Math.max(7, (overflow + gap) / 38) : 0;

  return (
    <div
      ref={boxRef}
      className={`relative overflow-hidden whitespace-nowrap ${overflow ? 'srn-marquee-mask' : ''} ${className}`}
      title={text}
    >
      {overflow ? (
        <div
          className="srn-marquee-track inline-flex"
          style={
            {
              '--mq-dist': `-${overflow + gap}px`,
              '--mq-dur': `${duration}s`,
              gap: `${gap}px`,
            } as React.CSSProperties
          }
        >
          <span>{text}</span>
          <span aria-hidden="true">{text}</span>
        </div>
      ) : (
        <span ref={textRef} className="inline-block">{text}</span>
      )}
      {/* Hidden measurer so the width is known even while the looping copy is shown */}
      {overflow ? (
        <span ref={textRef} className="absolute inline-block opacity-0 pointer-events-none whitespace-nowrap" aria-hidden="true">
          {text}
        </span>
      ) : null}
    </div>
  );
};
