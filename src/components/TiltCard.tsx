import React, { useRef, useState } from 'react';

interface TiltCardProps extends React.HTMLAttributes<HTMLDivElement> {
  enabled?: boolean;
  maxTilt?: number;
  children: React.ReactNode;
}

export const TiltCard: React.FC<TiltCardProps> = ({
  enabled = true,
  maxTilt = 8,
  className = '',
  style,
  children,
  ...rest
}) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const [tiltStyle, setTiltStyle] = useState<React.CSSProperties>({});

  const handleMove = (e: React.MouseEvent<HTMLDivElement>) => {
    if (!enabled || !ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = (e.clientX - rect.left) / rect.width;
    const py = (e.clientY - rect.top) / rect.height;
    const rotY = (px - 0.5) * maxTilt * 2;
    const rotX = (0.5 - py) * maxTilt * 2;
    setTiltStyle({
      transform: `perspective(900px) rotateX(${rotX.toFixed(2)}deg) rotateY(${rotY.toFixed(2)}deg) translateY(-3px)`,
      ['--gx' as any]: `${Math.round(px * 100)}%`,
      ['--gy' as any]: `${Math.round(py * 100)}%`,
    });
  };

  const handleLeave = () => {
    if (!enabled) return;
    setTiltStyle({
      transform: 'perspective(900px) rotateX(0deg) rotateY(0deg) translateY(0px)',
    });
  };

  return (
    <div
      ref={ref}
      className={`tilt-card ${enabled ? 'tilt-enabled' : ''} ${className}`}
      style={{ ...style, ...tiltStyle }}
      onMouseMove={handleMove}
      onMouseLeave={handleLeave}
      {...rest}
    >
      {children}
      {enabled && <div className="tilt-glare" aria-hidden="true" />}
    </div>
  );
};
