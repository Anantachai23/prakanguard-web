import React from 'react';

/**
 * PRAKANGUARD UNIFIED FLATICON UICON SYSTEM
 * ชุดไอคอนบูรณาการจาก Flaticon UIcons (Rounded Regular / Bold / Solid)
 * เพื่อให้หน้าเว็บหลัก แผนที่ โมดัล และแดชบอร์ด Admin ใช้มาตรฐานเส้นสายเดียวกัน 100%
 */

function resolveIconSizePx(className = '') {
  const m = String(className).match(/\b(?:w|h|text)-([0-9]+(?:\.[0-9]+)?)\b/);
  if (!m) return undefined;
  const val = parseFloat(m[1]);
  if (!Number.isFinite(val)) return undefined;
  return Math.round(val * 4);
}

export function UiIcon({
  name,
  icon,
  weight = 'rr',
  className = 'w-4 h-4',
  color,
  size,
  style = {},
  title
}) {
  const px = size || resolveIconSizePx(className);
  const raw = String(icon || name || '').trim();
  const iconClass = raw.startsWith('fi-')
    ? raw
    : `${weight === 'sr' ? 'fi-sr-' : weight === 'br' ? 'fi-br-' : 'fi-rr-'}${raw}`;
  return (
    <i
      className={`fi ${iconClass} pg-uicon ${className}`}
      style={{
        ...(px ? { fontSize: `${px}px`, lineHeight: 1 } : { lineHeight: 1 }),
        ...(color && color !== 'currentColor' ? { color } : {}),
        ...style
      }}
      aria-hidden="true"
      title={title}
    />
  );
}

export function CivicCrest({ className = 'w-6 h-6', color = 'currentColor' }) {
  return <UiIcon name="shield-check" weight="sr" className={className} color={color} />;
}

export function CivicCctv({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="video-camera-alt" weight="rr" className={className} color={color} />;
}

export function CivicRadar({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="radar" weight="rr" className={className} color={color} />;
}

export function CivicGauge({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="water-rise" weight="rr" className={className} color={color} />;
}

export function CivicReportCamera({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="camera" weight="sr" className={className} color={color} />;
}

export function CivicFeedback({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="comment-dots" weight="rr" className={className} color={color} />;
}

export function CivicDatabase({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="database" weight="rr" className={className} color={color} />;
}

export function CivicShield({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="shield-check" weight="rr" className={className} color={color} />;
}

export function CivicBroadcast({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="megaphone" weight="sr" className={className} color={color} />;
}

export function CivicCompass({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="compass-alt" weight="rr" className={className} color={color} />;
}

export function CivicWeather({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="cloud-sun" weight="rr" className={className} color={color} />;
}

export function CivicEmergencyPhone({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="phone-call" weight="sr" className={className} color={color} />;
}

export function CivicStandards({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="document" weight="rr" className={className} color={color} />;
}

export function CivicDrawerToggle({ className = 'w-5 h-5', color = 'currentColor', isOpen = true }) {
  return <UiIcon name={isOpen ? 'sidebar' : 'sidebar-flip'} weight="rr" className={className} color={color} />;
}

export function CivicStationPin({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="marker" weight="sr" className={className} color={color} />;
}

export function CivicVehicleSedan({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="car-side" weight="rr" className={className} color={color} />;
}

export function CivicVehicleMoto({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="motorcycle" weight="rr" className={className} color={color} />;
}

export function CivicVehicleSuv({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="car" weight="sr" className={className} color={color} />;
}

export function CivicVehicleTruck({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="truck-side" weight="rr" className={className} color={color} />;
}

export function CivicRouteCorridor({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="road" weight="rr" className={className} color={color} />;
}

export function CivicNavigationArrow({ className = 'w-5 h-5', color = 'currentColor' }) {
  return <UiIcon name="navigation" weight="sr" className={className} color={color} />;
}

export function CivicWaterTrend({ className = 'w-4 h-4', direction = 'down', color = 'currentColor' }) {
  const isFalling = direction === 'down' || direction === 'falling';
  return <UiIcon name={isFalling ? 'water-lower' : 'water-rise'} weight="rr" className={className} color={color} />;
}

export function CivicHailCrystal({ className = 'w-4 h-4', color = 'currentColor' }) {
  return <UiIcon name="snowflake" weight="rr" className={className} color={color} />;
}
