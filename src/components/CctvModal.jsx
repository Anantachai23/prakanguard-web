import React, { useState, useEffect, useMemo, useCallback } from 'react';
import { playClickSound, playCloseSound, playSelectSound } from '../services/soundEffects';
import { CCTV_CAMERAS } from '../data/cctvCameras';
import { UiIcon, CivicCctv, CivicStationPin, CivicWeather } from './CivicIcons';

const FEED_TIMEOUT_MS = 12000;
const FEED_REFRESH_MS = 30000;

const AGENCY_LABELS = {
  DOH: 'กรมทางหลวง (HDMS)',
  EXAT: 'การทางพิเศษฯ',
  RID: 'กรมชลประทาน'
};

const pad2 = (n) => String(n).padStart(2, '0');
const formatOsdTime = (d) =>
  `${pad2(d.getDate())}/${pad2(d.getMonth() + 1)}/${d.getFullYear()} ${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`;

function normalizeDistKey(d = '') {
  if (d.includes('เมือง')) return 'เมืองสมุทรปราการ';
  if (d.includes('บางพลี')) return 'บางพลี';
  if (d.includes('พระประแดง')) return 'พระประแดง';
  if (d.includes('บางเสาธง')) return 'บางเสาธง';
  if (d.includes('บางบ่อ')) return 'บางบ่อ';
  if (d.includes('พระสมุทรเจดีย์')) return 'พระสมุทรเจดีย์';
  return d;
}

function getNearbyRoadStatus(camera, points = [], citizenReports = []) {
  const candidates = [...(points || []), ...(citizenReports || [])].filter(
    (p) => p && typeof p.lat === 'number' && typeof p.lng === 'number' && p.isActive !== false && !p.isResolved && Number(p.depthCm || 0) > 0
  );
  let nearest = null;
  let minDist = Infinity;
  for (const p of candidates) {
    const d = Math.hypot(p.lat - camera.lat, p.lng - camera.lng);
    if (d < 0.025 && d < minDist) {
      minDist = d;
      nearest = p;
    }
  }
  return nearest;
}

/* --------------------------------------------------------------------------
 * CameraFeed – shows an image only when an agency-published directCameraUrl exists
 * (currently none). Otherwise shows a summary of Open-Meteo district weather and
 * flood reports already in the system. It is not a camera image.
 * ------------------------------------------------------------------------ */
function CameraFeed({ camera, clock, resetKey = 0, large = false, weather = null, nearbyFlood = null }) {
  const baseUrl = camera.directCameraUrl || null;
  const [status, setStatus] = useState(baseUrl ? 'loading' : 'telemetry');
  const [tick, setTick] = useState(0);

  useEffect(() => {
    setStatus(baseUrl ? 'loading' : 'telemetry');
    setTick(0);
  }, [camera.id, baseUrl, resetKey]);

  useEffect(() => {
    if (status !== 'loading') return undefined;
    const t = setTimeout(() => {
      setStatus((s) => (s === 'loading' ? 'telemetry' : s));
    }, FEED_TIMEOUT_MS);
    return () => clearTimeout(t);
  }, [status]);

  useEffect(() => {
    if (status !== 'live') return undefined;
    const i = setInterval(() => setTick((v) => v + 1), FEED_REFRESH_MS);
    return () => clearInterval(i);
  }, [status]);

  const src = baseUrl
    ? tick > 0
      ? `${baseUrl}${baseUrl.includes('?') ? '&' : '?'}_t=${tick}`
      : baseUrl
    : null;

  const osdText = large ? 'text-[10.5px]' : 'text-[9px]';
  const camCode = camera.id.replace(/^cctv-/, '').toUpperCase();
  const distKey = normalizeDistKey(camera.district);
  const distWeather = weather?.districtWeather?.[distKey] || null;
  const tempDisplay = distWeather?.temp ?? weather?.temp ?? '--';
  const rainProbDisplay = distWeather?.rainProbabilityToday ?? weather?.rainProbabilityToday ?? 0;
  const precipDisplay = Number(distWeather?.precipitationMm ?? weather?.current?.precipitation ?? 0);
  const isRaining = Boolean(distWeather?.isRainingNow || precipDisplay > 0.2);

  return (
    <div className="relative aspect-video w-full overflow-hidden bg-slate-950 select-none">
      {src && status !== 'telemetry' && (
        <img
          src={src}
          alt={camera.name}
          loading="lazy"
          onLoad={() => setStatus('live')}
          onError={() => setStatus('telemetry')}
          className={`absolute inset-0 w-full h-full object-cover transition-opacity duration-500 ${
            status === 'live' ? 'opacity-100' : 'opacity-0'
          }`}
        />
      )}

      {status === 'loading' && (
        <div className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-white/70">
          <div className="w-5 h-5 rounded-full border-2 border-white/15 border-t-sky-400 animate-spin" />
          {large && <span className="text-[11px] tracking-wide">กำลังโหลดภาพ...</span>}
        </div>
      )}

      {status === 'telemetry' && (
        <div className="absolute inset-0 flex flex-col justify-between p-3 sm:p-4 bg-[radial-gradient(circle_at_25%_20%,rgba(14,165,233,0.16),transparent_55%),linear-gradient(160deg,#0f172a_0%,#080f1e_100%)] text-slate-100">
          <div className="cctv-scanlines opacity-50" />
          <div className="flex items-center justify-between gap-2 relative z-10">
            <span className={`font-mono text-slate-400 tabular-nums ${osdText}`}>
              NODE {camCode}
            </span>
            <span className={`inline-flex items-center gap-1.5 font-mono font-semibold px-2 py-0.5 rounded-full bg-emerald-500/15 border border-emerald-500/30 text-emerald-300 ${osdText}`}>
              <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 animate-pulse" />
              <span>ข้อมูลประกอบ ไม่ใช่ภาพกล้อง</span>
            </span>
          </div>

          <div className="relative z-10 flex items-center justify-between gap-3 my-auto py-1">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 mb-1">
                <span className={`w-2 h-2 rounded-full shrink-0 ${nearbyFlood ? 'bg-amber-400' : 'bg-emerald-400'}`} />
                <span className={`font-bold truncate ${large ? 'text-sm sm:text-base' : 'text-[11.5px] sm:text-xs'} ${
                  nearbyFlood ? 'text-amber-300' : 'text-emerald-300'
                }`}>
                  {nearbyFlood
                    ? `มีรายงานน้ำขัง ~${nearbyFlood.depthCm} ซม. ในระบบ`
                    : 'ไม่มีรายงานน้ำท่วมในระบบบริเวณนี้'}
                </span>
              </div>
              <p className={`text-slate-400 truncate ${large ? 'text-xs' : 'text-[10px]'}`}>
                {isRaining ? `ฝน ${precipDisplay} มม. (Open-Meteo)` : 'ไม่มีฝนตามข้อมูล Open-Meteo'} · อ.{camera.district}
              </p>
            </div>

            <div className={`shrink-0 text-right font-mono tabular-nums px-2.5 py-1.5 rounded-xl bg-white/5 border border-white/10 ${large ? 'text-xs' : 'text-[10px]'}`}>
              <div className="font-bold text-white flex items-center justify-end gap-1">
                <CivicWeather className="w-3 h-3 text-sky-400" />
                <span>{tempDisplay}°C</span>
              </div>
              <div className="text-sky-300/90 mt-0.5">ฝน {rainProbDisplay}%</div>
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 relative z-10 text-slate-400">
            <span className={`font-mono tabular-nums ${osdText}`}>
              {formatOsdTime(clock)}
            </span>
            <span className={`truncate text-slate-400/90 ${osdText}`}>
              พิกัด {camera.lat.toFixed(4)}, {camera.lng.toFixed(4)}
            </span>
          </div>
        </div>
      )}

      {status === 'live' && (
        <>
          <div className={`absolute top-2 left-2.5 font-mono text-white/80 ${osdText} drop-shadow`}>
            CAM {camCode}
          </div>
          <div className={`absolute top-2 right-2.5 flex items-center gap-1 font-mono font-semibold px-2 py-0.5 rounded-full bg-black/50 text-white ${osdText}`}>
            <span className="w-1.5 h-1.5 rounded-full bg-rose-500 cctv-blink" />
            <span>LIVE</span>
          </div>
          <div className={`absolute bottom-2 left-2.5 font-mono text-white/75 tabular-nums ${osdText} drop-shadow`}>
            {formatOsdTime(clock)}
          </div>
        </>
      )}
    </div>
  );
}

export default function CctvModal({
  isOpen,
  onClose,
  initialCameraId = null,
  weather = null,
  points = [],
  citizenReports = [],
  onSelectCoordinates = null,
  theme = 'light'
}) {
  const isDark = theme === 'dark';
  const [selectedDistrict, setSelectedDistrict] = useState('ทั้งหมด');
  const [selectedAgency, setSelectedAgency] = useState('ทั้งหมด');
  const [searchQuery, setSearchQuery] = useState('');
  const [focusedCamera, setFocusedCamera] = useState(null);
  const [liveClock, setLiveClock] = useState(() => new Date());
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [resetKey, setResetKey] = useState(0);

  useEffect(() => {
    if (!isOpen) return undefined;
    const interval = setInterval(() => setLiveClock(new Date()), 1000);
    return () => clearInterval(interval);
  }, [isOpen]);

  useEffect(() => {
    if (initialCameraId && isOpen) {
      const cam = CCTV_CAMERAS.find((c) => c.id === initialCameraId);
      if (cam) {
        setFocusedCamera(cam);
        setSelectedDistrict('ทั้งหมด');
        setSelectedAgency('ทั้งหมด');
      }
    } else if (!isOpen) {
      setFocusedCamera(null);
    }
  }, [initialCameraId, isOpen]);

  const filteredCameras = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    return CCTV_CAMERAS.filter((c) => {
      if (selectedAgency !== 'ทั้งหมด' && c.agency !== selectedAgency) return false;
      if (selectedDistrict !== 'ทั้งหมด' && !c.district.includes(selectedDistrict)) return false;
      if (q) {
        const haystack = [c.name, c.road, c.district, c.description || '', c.agency || '', c.shortName || '']
          .join(' ')
          .toLowerCase();
        if (!haystack.includes(q)) return false;
      }
      return true;
    });
  }, [selectedAgency, selectedDistrict, searchQuery]);

  const agencyCounts = useMemo(() => ({
    ALL: CCTV_CAMERAS.length,
    DOH: CCTV_CAMERAS.filter((c) => c.agency === 'DOH').length,
    EXAT: CCTV_CAMERAS.filter((c) => c.agency === 'EXAT').length,
    RID: CCTV_CAMERAS.filter((c) => c.agency === 'RID').length
  }), []);

  const navList = filteredCameras.length > 0 ? filteredCameras : CCTV_CAMERAS;
  const currentIndex = focusedCamera ? navList.findIndex((c) => c.id === focusedCamera.id) : -1;

  const handlePrevCamera = useCallback(() => {
    if (!focusedCamera || navList.length === 0) return;
    playClickSound();
    const idx = navList.findIndex((c) => c.id === focusedCamera.id);
    setFocusedCamera(navList[idx <= 0 ? navList.length - 1 : idx - 1]);
  }, [focusedCamera, navList]);

  const handleNextCamera = useCallback(() => {
    if (!focusedCamera || navList.length === 0) return;
    playClickSound();
    const idx = navList.findIndex((c) => c.id === focusedCamera.id);
    setFocusedCamera(navList[idx === -1 || idx >= navList.length - 1 ? 0 : idx + 1]);
  }, [focusedCamera, navList]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleKeyDown = (e) => {
      if (focusedCamera) {
        if (e.key === 'Escape') {
          playCloseSound();
          setFocusedCamera(null);
        } else if (e.key === 'ArrowLeft') {
          handlePrevCamera();
        } else if (e.key === 'ArrowRight') {
          handleNextCamera();
        }
      } else if (e.key === 'Escape') {
        playCloseSound();
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, focusedCamera, handlePrevCamera, handleNextCamera, onClose]);

  const handleManualRefresh = () => {
    playClickSound();
    setIsRefreshing(true);
    setResetKey((k) => k + 1);
    setTimeout(() => {
      setIsRefreshing(false);
      setLiveClock(new Date());
    }, 500);
  };

  if (!isOpen) return null;

  const districts = ['ทั้งหมด', 'เมืองสมุทรปราการ', 'บางพลี', 'พระประแดง', 'บางเสาธง', 'บางบ่อ', 'พระสมุทรเจดีย์'];
  const ghostBtn = `w-8 h-8 rounded-full flex items-center justify-center transition-colors cursor-pointer ${
    isDark ? 'text-slate-400 hover:text-white hover:bg-slate-800' : 'text-slate-500 hover:text-slate-900 hover:bg-slate-100'
  }`;
  const mutedText = isDark ? 'text-slate-400' : 'text-slate-500';
  const agencyTone = (agency) => {
    if (agency === 'EXAT') return isDark ? 'text-amber-300 bg-amber-400/10' : 'text-amber-700 bg-amber-50';
    if (agency === 'RID') return isDark ? 'text-emerald-300 bg-emerald-400/10' : 'text-emerald-700 bg-emerald-50';
    return isDark ? 'text-sky-300 bg-sky-400/10' : 'text-blue-700 bg-blue-50';
  };

  const focusedFlood = focusedCamera ? getNearbyRoadStatus(focusedCamera, points, citizenReports) : null;

  return (
    <div
      className="fixed inset-0 z-[10000] flex items-center justify-center p-3.5 sm:p-6 py-8 overflow-y-auto overscroll-contain bg-slate-950/75 backdrop-blur-xs smooth-backdrop"
      onClick={() => {
        playCloseSound();
        onClose();
      }}
    >
      <div
        className={`smooth-pop w-full max-w-[calc(100vw-24px)] xs:max-w-[460px] sm:max-w-3xl lg:max-w-5xl my-auto m-auto max-h-[82vh] sm:max-h-[86vh] shrink-0 flex flex-col rounded-3xl border shadow-2xl overflow-hidden ${
          isDark ? 'bg-slate-900 border-slate-800 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
        }`}
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-label="จุดกล้อง CCTV จากหน่วยงานเจ้าของ"
      >
        <div className="h-1 w-full bg-blue-600 shrink-0" />

        {/* HEADER */}
        <div className={`px-4 py-3 sm:px-5 border-b flex items-center justify-between gap-2 shrink-0 ${
          isDark ? 'border-slate-800 bg-slate-900/70' : 'border-slate-200/80 bg-slate-50/70'
        }`}>
          <div className="flex items-center gap-2.5 min-w-0">
            {focusedCamera ? (
              <button
                type="button"
                onClick={() => {
                  playClickSound();
                  setFocusedCamera(null);
                }}
                className={`${ghostBtn} -ml-1 shrink-0`}
                title="กลับไปหน้ารายการ"
              >
                <UiIcon name="angle-left" className="w-4 h-4" />
              </button>
            ) : (
              <div className={`w-8 h-8 rounded-full flex items-center justify-center shrink-0 ${
                isDark ? 'bg-blue-950/70 text-sky-400' : 'bg-blue-50 text-blue-600'
              }`}>
                <CivicCctv className="w-4 h-4" />
              </div>
            )}
            <div className="min-w-0">
              <h2 className="text-[13.5px] sm:text-[15px] font-bold tracking-tight truncate leading-tight">
                {focusedCamera ? focusedCamera.shortName || focusedCamera.name : 'จุดกล้อง CCTV (ลิงก์หน่วยงานเจ้าของ)'}
              </h2>
              <p className={`text-[10.5px] sm:text-xs truncate mt-0.5 ${mutedText}`}>
                {focusedCamera
                  ? `${AGENCY_LABELS[focusedCamera.agency] || focusedCamera.agency} · อ.${focusedCamera.district}`
                  : `${CCTV_CAMERAS.length} จุดสายหลัก จ.สมุทรปราการ · ลิงก์ไปยังเว็บหน่วยงานเจ้าของกล้อง`}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <span className={`hidden md:inline font-mono text-[11px] tabular-nums mr-2 ${mutedText}`}>
              {liveClock.toLocaleTimeString('th-TH', { hour: '2-digit', minute: '2-digit', second: '2-digit' })}
            </span>
            <button type="button" onClick={handleManualRefresh} className={ghostBtn} title="รีเฟรชข้อมูลล่าสุด">
              <UiIcon name="rotate-right" className={`w-4 h-4 ${isRefreshing ? 'animate-spin' : ''}`} />
            </button>
            <button
              type="button"
              onClick={() => {
                playCloseSound();
                onClose();
              }}
              className={ghostBtn}
              aria-label="ปิดหน้าต่าง"
            >
              <UiIcon name="cross-small" className="w-4 h-4" />
            </button>
          </div>
        </div>

        {focusedCamera ? (
          <>
            <div className="flex-1 min-h-0 overflow-y-auto">
              <div className="p-3.5 sm:p-5 lg:grid lg:grid-cols-[1.5fr_1fr] lg:gap-5 space-y-3 lg:space-y-0">
                <div className="rounded-2xl overflow-hidden ring-1 ring-black/10 dark:ring-white/10">
                  <CameraFeed
                    camera={focusedCamera}
                    clock={liveClock}
                    resetKey={resetKey}
                    large
                    weather={weather}
                    nearbyFlood={focusedFlood}
                  />
                </div>

                <div className="space-y-3 sm:space-y-4">
                  <div>
                    <div className="flex items-center gap-1.5 mb-1.5">
                      <span className={`px-2 py-0.5 rounded-full text-[10px] font-semibold ${agencyTone(focusedCamera.agency)}`}>
                        {focusedCamera.agency}
                      </span>
                      <span className={`text-[10.5px] ${mutedText}`}>
                        {focusedCamera.type === 'waterway' ? 'สถานีชลประทาน' : 'จุดตรวจการจราจร'}
                      </span>
                    </div>
                    <h3 className="text-sm sm:text-base font-bold leading-snug">{focusedCamera.name}</h3>
                    {focusedCamera.description && (
                      <p className={`text-xs sm:text-[13px] mt-1 leading-relaxed ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
                        {focusedCamera.description}
                      </p>
                    )}
                  </div>

                  <dl className={`rounded-2xl border divide-y text-xs ${
                    isDark ? 'border-slate-800 divide-slate-800' : 'border-slate-200 divide-slate-100'
                  }`}>
                    {[
                      ['ถนน / ตำแหน่ง', focusedCamera.road],
                      ['ทิศทางมุมมอง', focusedCamera.direction],
                      ['พิกัด GPS', `${focusedCamera.lat.toFixed(4)}, ${focusedCamera.lng.toFixed(4)}`, true],
                      ['ระบบหน่วยงาน', focusedCamera.sourcePlatform]
                    ].filter(([, v]) => Boolean(v)).map(([label, value, mono]) => (
                      <div key={label} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                        <dt className={`shrink-0 ${mutedText}`}>{label}</dt>
                        <dd className={`text-right font-medium min-w-0 break-words ${mono ? 'font-mono tabular-nums' : ''}`}>{value}</dd>
                      </div>
                    ))}
                  </dl>

                  <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-2">
                    <a
                      href={`https://www.google.com/maps/@${focusedCamera.lat},${focusedCamera.lng},16z/data=!5m1!1e1`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="flex-1 h-9 px-4 rounded-full bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer shadow-xs"
                    >
                      <UiIcon name="traffic-light" className="w-3.5 h-3.5" />
                      <span>ดูสภาพจราจรบน Google Maps</span>
                      <UiIcon name="arrow-up-right-from-square" className="w-3 h-3" />
                    </a>
                    <a
                      href={focusedCamera.streamUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`h-9 px-3.5 rounded-full border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isDark ? 'border-slate-700 text-slate-200 hover:bg-slate-800' : 'border-slate-200 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      <span>เว็บไซต์ {focusedCamera.agency} (ดูภาพกล้อง)</span>
                      <UiIcon name="arrow-up-right-from-square" className="w-3 h-3" />
                    </a>
                  </div>

                  {onSelectCoordinates && (
                    <button
                      type="button"
                      onClick={() => {
                        playSelectSound();
                        onSelectCoordinates(focusedCamera.lat, focusedCamera.lng, focusedCamera.shortName || focusedCamera.name);
                        onClose();
                      }}
                      className={`w-full h-9 px-4 rounded-full border text-xs font-semibold flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
                        isDark ? 'border-slate-700 bg-slate-800/70 text-sky-300 hover:bg-slate-800' : 'border-slate-200 bg-slate-50 text-blue-700 hover:bg-slate-100'
                      }`}
                    >
                      <CivicStationPin className="w-3.5 h-3.5" />
                      <span>ไปยังตำแหน่งนี้บนแผนที่ PrakanGuard</span>
                    </button>
                  )}
                </div>
              </div>
            </div>

            <div className={`px-4 py-2.5 sm:px-5 sm:py-3 border-t flex items-center justify-between gap-2 shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200/80'
            }`}>
              <button
                type="button"
                onClick={handlePrevCamera}
                className={`h-8 px-3 rounded-full text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                  isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <UiIcon name="angle-left" className="w-3.5 h-3.5" />
                <span>ก่อนหน้า</span>
              </button>
              <span className={`font-mono text-[11px] tabular-nums ${mutedText}`}>
                {currentIndex + 1} / {navList.length}
              </span>
              <button
                type="button"
                onClick={handleNextCamera}
                className={`h-8 px-3 rounded-full text-xs font-medium flex items-center gap-1 transition-colors cursor-pointer ${
                  isDark ? 'text-slate-300 hover:bg-slate-800' : 'text-slate-700 hover:bg-slate-100'
                }`}
              >
                <span>ถัดไป</span>
                <UiIcon name="angle-right" className="w-3.5 h-3.5" />
              </button>
            </div>
          </>
        ) : (
          <>
            <div className={`px-3.5 py-2.5 sm:px-5 sm:py-3 border-b space-y-2 shrink-0 ${
              isDark ? 'border-slate-800' : 'border-slate-200/80'
            }`}>
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <UiIcon name="search" className="w-3.5 h-3.5 absolute left-3.5 top-1/2 -translate-y-1/2 text-slate-400" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="ค้นหาแยก ถนน หรือสถานีตรวจวัด..."
                    className={`w-full h-9 pl-9 pr-8 text-xs rounded-full border transition-colors focus:outline-none focus:ring-2 ${
                      isDark
                        ? 'bg-slate-950/60 border-slate-800 text-white placeholder-slate-500 focus:border-sky-500 focus:ring-sky-500/20'
                        : 'bg-slate-50 border-slate-200 text-slate-900 placeholder-slate-400 focus:bg-white focus:border-blue-500 focus:ring-blue-500/15'
                    }`}
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 cursor-pointer"
                      aria-label="ล้างคำค้นหา"
                    >
                      <UiIcon name="cross-small" className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
                <select
                  value={selectedDistrict}
                  onChange={(e) => {
                    playSelectSound();
                    setSelectedDistrict(e.target.value);
                  }}
                  className={`h-9 pl-3 pr-7 text-xs rounded-full border cursor-pointer focus:outline-none max-w-[42%] sm:max-w-none ${
                    isDark ? 'bg-slate-950/60 border-slate-800 text-slate-200' : 'bg-slate-50 border-slate-200 text-slate-700'
                  }`}
                  aria-label="เลือกอำเภอ"
                >
                  {districts.map((d) => (
                    <option key={d} value={d}>{d === 'ทั้งหมด' ? 'ทุกอำเภอ' : d}</option>
                  ))}
                </select>
              </div>

              <div className={`inline-flex p-1 rounded-full max-w-full overflow-x-auto no-scrollbar ${isDark ? 'bg-slate-800/70' : 'bg-slate-100'}`}>
                {[
                  { id: 'ทั้งหมด', label: 'ทั้งหมด', count: agencyCounts.ALL },
                  { id: 'DOH', label: 'กรมทางหลวง', count: agencyCounts.DOH },
                  { id: 'EXAT', label: 'การทางพิเศษ', count: agencyCounts.EXAT },
                  { id: 'RID', label: 'ชลประทาน', count: agencyCounts.RID }
                ].map((tab) => {
                  const active = selectedAgency === tab.id;
                  return (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => {
                        playClickSound();
                        setSelectedAgency(tab.id);
                      }}
                      className={`h-7 px-3 rounded-full text-[11px] font-medium whitespace-nowrap flex items-center gap-1.5 transition-all cursor-pointer ${
                        active
                          ? isDark ? 'bg-slate-950 text-white shadow-xs font-bold' : 'bg-white text-slate-900 shadow-xs font-bold'
                          : isDark ? 'text-slate-400 hover:text-slate-200' : 'text-slate-500 hover:text-slate-800'
                      }`}
                    >
                      <span>{tab.label}</span>
                      <span className={`tabular-nums text-[10px] ${active ? (isDark ? 'text-slate-400' : 'text-slate-500') : 'opacity-60'}`}>
                        {tab.count}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex-1 min-h-0 overflow-y-auto p-3.5 sm:p-5">
              {filteredCameras.length === 0 ? (
                <div className="text-center py-14">
                  <p className={`text-sm font-medium ${isDark ? 'text-slate-300' : 'text-slate-700'}`}>ไม่พบจุดกล้องที่ตรงกับการค้นหา</p>
                  <button
                    type="button"
                    onClick={() => {
                      setSelectedAgency('ทั้งหมด');
                      setSelectedDistrict('ทั้งหมด');
                      setSearchQuery('');
                    }}
                    className="mt-2 text-xs font-medium text-blue-600 dark:text-sky-400 hover:underline cursor-pointer"
                  >
                    ล้างตัวกรอง
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3 sm:gap-4">
                  {filteredCameras.map((cam) => {
                    const nearbyFlood = getNearbyRoadStatus(cam, points, citizenReports);
                    return (
                      <button
                        key={cam.id}
                        type="button"
                        onClick={() => {
                          playClickSound();
                          setFocusedCamera(cam);
                        }}
                        className={`group text-left rounded-2xl overflow-hidden border transition-all duration-200 hover:-translate-y-0.5 cursor-pointer ${
                          isDark
                            ? 'bg-slate-950/50 border-slate-800 hover:border-slate-700 hover:shadow-lg hover:shadow-black/30'
                            : 'bg-white border-slate-200 hover:border-slate-300 hover:shadow-lg hover:shadow-slate-200/70'
                        }`}
                      >
                        <CameraFeed
                          camera={cam}
                          clock={liveClock}
                          resetKey={resetKey}
                          weather={weather}
                          nearbyFlood={nearbyFlood}
                        />
                        <div className="px-3.5 py-3">
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-[12.5px] sm:text-[13px] font-bold truncate">{cam.shortName || cam.name}</h3>
                            <span className={`shrink-0 px-2 py-0.5 rounded-full text-[9.5px] font-semibold ${agencyTone(cam.agency)}`}>
                              {cam.agency}
                            </span>
                          </div>
                          <p className={`text-[11px] truncate mt-0.5 ${mutedText}`}>
                            {cam.road} · อ.{cam.district}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            <div className={`px-3.5 py-2.5 sm:px-5 border-t shrink-0 text-[10.5px] sm:text-[11px] flex items-center justify-between gap-2 ${
              isDark ? 'border-slate-800 text-slate-400' : 'border-slate-200/80 text-slate-500'
            }`}>
              <span>แสดง {filteredCameras.length} จาก {CCTV_CAMERAS.length} จุดกล้อง</span>
              <span className="truncate">สภาพอากาศ: Open-Meteo · ภาพกล้อง: เว็บไซต์หน่วยงานเจ้าของ · พิกัดโดยประมาณ</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
