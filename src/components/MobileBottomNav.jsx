import React, { useState } from 'react';
import { 
  playClickSound, 
  playToggleSound, 
  playReportSound, 
  playEmergencySound, 
  playCloseSound, 
  playModalOpenSound,
  playTabSound,
  playGpsSound
} from '../services/soundEffects';
import {
  UiIcon,
  CivicCctv,
  CivicReportCamera,
  CivicFeedback,
  CivicWeather,
  CivicEmergencyPhone,
  CivicStandards,
  CivicShield,
  CivicStationPin,
  CivicCompass
} from './CivicIcons';

export default function MobileBottomNav({
  onLocateMe,
  onOpenAiForecast,
  onOpenCitizenReport,
  onOpenPublicUpdates,
  onOpenCctv,
  onOpenAnnouncement,
  hasAnnouncement = false,
  onOpenFeedback,
  onOpenEmergency,
  onOpenStandards,
  onOpenAbout,
  onOpenShare,
  onOpenOfflineEmergency,
  onInstallPwa,
  canInstallPwa = false,
  onOpenAdmin,
  onToggleTheme,
  hasGps = false,
  theme = 'light',
  onToggleSearch,
  isSearchOpen = false,
}) {
  const isDark = theme === 'dark';
  const [isMenuOpen, setIsMenuOpen] = useState(false);

  const handleMenuAction = (actionFn, soundFn) => {
    if (typeof soundFn === 'function') soundFn();
    setIsMenuOpen(false);
    if (typeof actionFn === 'function') actionFn();
  };

  return (
    <>
      {/* ===== BOTTOM SHEET QUICK MENU (เมื่อกดปุ่ม "เมนู") ===== */}
      {isMenuOpen && (
        <div 
          className="md:hidden fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs"
          onClick={() => {
            playCloseSound();
            setIsMenuOpen(false);
          }}
        >
          <div 
            className={`absolute bottom-0 left-0 right-0 max-h-[76vh] flex flex-col overflow-hidden rounded-t-3xl border-t shadow-2xl transition-all ${
              isDark 
                ? 'bg-slate-900 border-slate-800 text-slate-100' 
                : 'bg-white border-slate-200 text-slate-900'
            }`}
            onClick={(e) => e.stopPropagation()}
          >
            {/* Locked Sheet Header */}
            <div className={`px-4 py-3 border-b flex items-center justify-between shrink-0 ${
              isDark ? 'border-slate-800 bg-slate-900/80' : 'border-slate-200/80 bg-slate-50/70'
            }`}>
              <div className="flex items-center gap-2">
                <span className="w-8 h-1 bg-slate-300 dark:bg-slate-700 rounded-full inline-block"></span>
                <span className="text-[11.5px] font-medium text-slate-700 dark:text-slate-200 tracking-wide">
                  เมนูช่วยเหลือและข้อมูลอ้างอิง
                </span>
              </div>
              <button
                type="button"
                onClick={() => {
                  playCloseSound();
                  setIsMenuOpen(false);
                }}
                className="w-7 h-7 rounded-full flex items-center justify-center text-slate-400 hover:text-slate-600 dark:hover:text-slate-200 bg-slate-100 dark:bg-slate-800 cursor-pointer"
                aria-label="ปิดเมนู"
              >
                <UiIcon name="cross-small" className="w-3.5 h-3.5" />
              </button>
            </div>

            {/* Scrollable Quick Actions List */}
            <div className="flex-1 min-h-0 overflow-y-auto overscroll-contain p-3.5 custom-scrollbar-thin">
              <div className="grid grid-cols-2 gap-1.5">
              
              {/* 0. GPS Locate Button */}
              <button
                type="button"
                onClick={() => handleMenuAction(onLocateMe, playGpsSound)}
                className={`col-span-2 p-2.5 rounded-2xl flex items-center justify-between transition-colors text-left cursor-pointer border ${
                  hasGps
                    ? (isDark ? 'bg-cyan-950/40 border-cyan-800/60 text-cyan-200' : 'bg-cyan-50 border-cyan-200 text-cyan-900')
                    : (isDark ? 'bg-blue-950/40 border-blue-800/60 text-blue-200' : 'bg-blue-50 border-blue-200 text-blue-900')
                }`}
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                    <CivicCompass className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <span className="text-[11.5px] font-bold block leading-tight">ระบุพิกัดตำแหน่งของฉัน (GPS)</span>
                    <span className="text-[9.5px] opacity-80 block">{hasGps ? 'เปิดใช้งานอยู่ • แตะเพื่อค้นหาพิกัดฉัน' : 'แตะเพื่อค้นหาตำแหน่งปัจจุบันบนแผนที่'}</span>
                  </div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-blue-600 text-white text-[10px] font-bold shrink-0">
                  {hasGps ? 'พิกัดฉัน' : 'เปิด GPS'}
                </span>
              </button>

              {/* 1. Emergency Hotline 1784 */}
              <button
                type="button"
                onClick={() => handleMenuAction(onOpenEmergency, playEmergencySound)}
                className="col-span-2 p-2.5 rounded-2xl bg-rose-600 hover:bg-rose-700 text-white flex items-center justify-between transition-colors text-left cursor-pointer border border-rose-700/60 shadow-xs"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-8 h-8 rounded-full bg-white/15 flex items-center justify-center shrink-0">
                    <CivicEmergencyPhone className="w-4 h-4 text-white" />
                  </div>
                  <div>
                    <span className="text-[11.5px] font-bold block text-white leading-tight">สายด่วนสาธารณภัย 1784</span>
                    <span className="text-[9.5px] text-rose-100 block">แจ้งเหตุฉุกเฉินและขอความช่วยเหลือ ปภ. (24 ชม.)</span>
                  </div>
                </div>
                <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-white text-[10px] font-mono font-bold shrink-0">
                  โทรฟรี
                </span>
              </button>

              {/* 2. ข้อเสนอแนะประชาชน */}
              <button
                type="button"
                onClick={() => handleMenuAction(onOpenFeedback, playModalOpenSound)}
                className="p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-2.5 transition-colors text-left cursor-pointer"
              >
                <div className="w-7 h-7 rounded-full bg-teal-600 text-white flex items-center justify-center shrink-0">
                  <CivicFeedback className="w-3 h-3" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold block text-slate-900 dark:text-white truncate">ข้อเสนอแนะ</span>
                  <span className="text-[9.5px] text-slate-500 dark:text-slate-400 block truncate">ร่วมพัฒนาบริการ</span>
                </div>
              </button>

              {/* 3. อัปเดตสถานการณ์น้ำประจำวัน */}
              <button
                type="button"
                onClick={() => handleMenuAction(onOpenPublicUpdates, playModalOpenSound)}
                className="p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-2.5 transition-colors text-left cursor-pointer"
              >
                <div className="w-7 h-7 rounded-full bg-blue-600 text-white flex items-center justify-center shrink-0">
                  <UiIcon name="pulse" className="w-3 h-3" />
                </div>
                <div className="min-w-0">
                  <span className="text-[11px] font-semibold block text-slate-900 dark:text-white truncate">อัปเดตสถานการณ์น้ำ</span>
                  <span className="text-[9.5px] text-slate-500 dark:text-slate-400 block truncate">สรุปข้อมูลสด & บันทึกการเปลี่ยนแปลง</span>
                </div>
              </button>

              {/* About / sources */}
              <button
                type="button"
                onClick={() => handleMenuAction(onOpenAbout, playModalOpenSound)}
                className="col-span-2 p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-between transition-colors text-left cursor-pointer"
              >
                <span className="text-[11px] font-semibold text-slate-900 dark:text-white">ข้อมูลและแหล่งที่มา</span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400 shrink-0">ข้อจำกัดการใช้งาน</span>
              </button>

              {/* 4. เกณฑ์ระดับน้ำ & ยานพาหนะ */}
              <button
                type="button"
                onClick={() => handleMenuAction(onOpenStandards, playModalOpenSound)}
                className="col-span-2 p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-between transition-colors text-left cursor-pointer"
              >
                <div className="flex items-center gap-2.5">
                  <div className="w-7 h-7 rounded-full bg-blue-700 text-white flex items-center justify-center shrink-0">
                    <CivicStandards className="w-3 h-3" />
                  </div>
                  <div>
                    <span className="text-[11px] font-semibold block text-slate-900 dark:text-white truncate">เกณฑ์มาตรฐานระดับน้ำ & ยานพาหนะ</span>
                    <span className="text-[9.5px] text-slate-500 dark:text-slate-400 block truncate">คู่มือความปลอดภัยการขับขี่สัญจร</span>
                  </div>
                </div>
                <span className="text-[10px] text-blue-600 dark:text-cyan-400 font-bold shrink-0">
                  ดูเกณฑ์ &rarr;
                </span>
              </button>

              {/* 5. แชร์สรุปสถานการณ์ (LINE / โซเชียล) */}
              {onOpenShare && (
                <button
                  type="button"
                  onClick={() => handleMenuAction(onOpenShare, playModalOpenSound)}
                  className="p-2.5 rounded-2xl bg-emerald-50/80 hover:bg-emerald-100 dark:bg-emerald-950/40 dark:hover:bg-emerald-900/40 border border-emerald-200 dark:border-emerald-800 text-emerald-800 dark:text-emerald-200 flex items-center gap-2.5 transition-colors text-left cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-full bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <UiIcon name="share" className="w-3 h-3" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold block truncate">แชร์สรุปน้ำ</span>
                    <span className="text-[9.5px] opacity-80 block truncate">ส่งต่อทาง LINE</span>
                  </div>
                </button>
              )}

              {/* 6. สมุดสายด่วนฉุกเฉิน 6 อำเภอ (ออฟไลน์) */}
              {onOpenOfflineEmergency && (
                <button
                  type="button"
                  onClick={() => handleMenuAction(onOpenOfflineEmergency, playEmergencySound)}
                  className="p-2.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-800/80 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 flex items-center gap-2.5 transition-colors text-left cursor-pointer"
                >
                  <div className="w-7 h-7 rounded-full bg-sky-600 text-white flex items-center justify-center shrink-0">
                    <UiIcon name="phone-call" className="w-3 h-3" />
                  </div>
                  <div className="min-w-0">
                    <span className="text-[11px] font-semibold block text-slate-900 dark:text-white truncate">สายด่วน 6 อำเภอ</span>
                    <span className="text-[9.5px] text-slate-500 dark:text-slate-400 block truncate">โทรฉุกเฉิน 24 ชม.</span>
                  </div>
                </button>
              )}

              {/* 7. ติดตั้งแอปบนหน้าจอมือถือ (PWA) */}
              {onInstallPwa && (
                <button
                  type="button"
                  onClick={() => handleMenuAction(onInstallPwa, playClickSound)}
                  className="col-span-2 p-2.5 rounded-2xl bg-gradient-to-r from-blue-600 to-indigo-600 text-white flex items-center justify-between transition-all cursor-pointer border border-blue-500 shadow-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <div className="w-7 h-7 rounded-full bg-white/20 flex items-center justify-center shrink-0">
                      <UiIcon name="smartphone" className="w-3.5 h-3.5 text-white" />
                    </div>
                    <div>
                      <span className="text-[11px] font-bold block leading-tight">ติดตั้งแอป PrakanGuard บนมือถือ</span>
                      <span className="text-[9.5px] text-blue-100 block">เพิ่มลงหน้าจอโฮม เข้าใช้งานได้สะดวกรวดเร็ว</span>
                    </div>
                  </div>
                  <span className="px-2.5 py-0.5 rounded-full bg-white/20 text-white text-[10px] font-bold shrink-0">
                    ติดตั้ง
                  </span>
                </button>
              )}

              </div>
            </div>

            {/* Locked Bottom Footer */}
            <div className={`px-4 py-2.5 pb-[calc(0.65rem+env(safe-area-inset-bottom,0px))] border-t flex items-center justify-between gap-2 shrink-0 ${
              isDark ? 'border-slate-800 bg-slate-900/90' : 'border-slate-200/80 bg-slate-50/90'
            }`}>
              <a
                href="tel:1784"
                onClick={() => playEmergencySound()}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 text-xs font-medium"
              >
                <UiIcon name="phone-call" size={12} />
                <span>สายด่วน ปภ. 1784</span>
              </a>
              <button
                type="button"
                onClick={() => {
                  playCloseSound();
                  setIsMenuOpen(false);
                }}
                className={`px-4 py-1.5 rounded-full text-xs font-medium cursor-pointer ${
                  isDark ? 'bg-slate-800 text-slate-200 hover:bg-slate-700' : 'bg-slate-200/80 text-slate-800 hover:bg-slate-300'
                }`}
              >
                ปิด
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ===== MAIN 5-BUTTON BAR (COMPACT MOBILE PROPORTIONS) ===== */}
      <nav
        aria-label="เมนูหลักสำหรับมือถือ"
        className={`md:hidden fixed bottom-0 left-0 right-0 z-40 border-t transition-all duration-200 select-none pb-[calc(env(safe-area-inset-bottom,0px)+1px)] ${
          isDark
            ? 'bg-slate-950 border-slate-800 text-slate-200 shadow-md'
            : 'bg-white border-slate-200 text-slate-900 shadow-sm'
        }`}
      >
        <div className="flex items-stretch justify-around px-1.5 max-w-md mx-auto" style={{ height: '46px' }}>

          {/* 1. จุดเฝ้าระวัง (สลับเปิดแผงรายชื่อจุดเสี่ยง / ค้นหา) */}
          <button
            type="button"
            onClick={() => {
              playTabSound();
              if (onToggleSearch) onToggleSearch();
            }}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-full transition-all active:scale-95 cursor-pointer py-0.5 ${
              isSearchOpen
                ? (isDark ? 'text-blue-400 font-bold' : 'text-blue-700 font-bold')
                : (isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950')
            }`}
            title="จุดเฝ้าระวังน้ำท่วม"
          >
            <CivicStationPin className={`w-3.5 h-3.5 ${isSearchOpen ? 'text-blue-600 dark:text-blue-400' : 'text-slate-600 dark:text-slate-400'}`} />
            <span className="text-[9.5px] font-medium leading-none">จุดเฝ้าระวัง</span>
          </button>

          {/* 2. พยากรณ์ฝน 24 ชม. */}
          <button
            type="button"
            onClick={() => {
              playModalOpenSound();
              if (onOpenAiForecast) onOpenAiForecast();
            }}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-full transition-all active:scale-95 cursor-pointer py-0.5 ${
              isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
            title="พยากรณ์ฝน 24 ชั่วโมง"
          >
            <CivicWeather className="w-3.5 h-3.5 text-sky-600 dark:text-sky-400" />
            <span className="text-[9.5px] font-medium leading-none">พยากรณ์ฝน</span>
          </button>

          {/* 3. CENTER HERO — แจ้งท่วม (Prominent Civic Action Button) */}
          <div className="flex-1 flex items-center justify-center" style={{ marginTop: '-10px' }}>
            <button
              type="button"
              onClick={() => {
                playReportSound();
                if (onOpenCitizenReport) onOpenCitizenReport();
              }}
              className="flex flex-col items-center justify-center w-[46px] h-[46px] rounded-2xl bg-blue-600 hover:bg-blue-700 text-white shadow-lg shadow-blue-600/35 border-2 border-white dark:border-slate-900 active:scale-90 transition-transform cursor-pointer relative"
              title="แตะเพื่อแจ้งจุดน้ำท่วม"
            >
              <CivicReportCamera className="w-4 h-4 text-white" />
              <span className="text-[8.5px] font-black mt-0.5 leading-none tracking-tight">แจ้งท่วม</span>
            </button>
          </div>

          {/* 4. กล้อง CCTV 24 ชม. */}
          <button
            type="button"
            onClick={() => {
              playModalOpenSound();
              if (onOpenCctv) onOpenCctv();
            }}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-full transition-all active:scale-95 cursor-pointer py-0.5 ${
              isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950'
            }`}
            title="กล้อง CCTV 24 ชม."
          >
            <CivicCctv className="w-3.5 h-3.5 text-blue-600 dark:text-blue-400" />
            <span className="text-[9.5px] font-medium leading-none">กล้อง CCTV</span>
          </button>

          {/* 5. เมนู */}
          <button
            type="button"
            onClick={() => {
              playTabSound();
              setIsMenuOpen(true);
            }}
            className={`flex-1 flex flex-col items-center justify-center gap-0.5 rounded-full transition-all active:scale-95 cursor-pointer py-0.5 ${
              isMenuOpen
                ? (isDark ? 'text-blue-400 font-bold' : 'text-blue-700 font-bold')
                : (isDark ? 'text-slate-300 hover:text-white' : 'text-slate-700 hover:text-slate-950')
            }`}
            title="เมนูบริการและข้อมูลอ้างอิง"
          >
            <UiIcon name="apps" className="w-3.5 h-3.5 text-slate-600 dark:text-slate-400" />
            <span className="text-[9.5px] font-medium leading-none">เมนู</span>
          </button>

        </div>
      </nav>
    </>
  );
}
