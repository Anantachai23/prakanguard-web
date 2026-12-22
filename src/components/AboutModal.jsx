import React from 'react';
import { UiIcon } from './CivicIcons';

export default function AboutModal({ isOpen, onClose, theme = 'light' }) {
  if (!isOpen) return null;
  const isDark = theme === 'dark';
  const link = 'underline underline-offset-2';
  return (
    <div
      className="fixed inset-0 z-[2000] flex items-center justify-center p-4 bg-slate-950/70 overflow-y-auto"
      onClick={(e) => { if (e.target === e.currentTarget) onClose?.(); }}
      role="dialog"
      aria-modal="true"
      aria-label="ข้อมูลและแหล่งที่มา"
    >
      <div className={`w-full max-w-md my-auto border rounded-xl shadow-2xl overflow-hidden ${
        isDark ? 'bg-slate-900 border-slate-700 text-slate-100' : 'bg-white border-slate-200 text-slate-900'
      }`}>
        <div className={`flex items-center justify-between px-5 py-3.5 border-b ${isDark ? 'border-slate-800' : 'border-slate-200'}`}>
          <h2 className="text-sm font-bold">ข้อมูลและแหล่งที่มา</h2>
          <button type="button" onClick={onClose} className="w-8 h-8 rounded-md flex items-center justify-center cursor-pointer hover:bg-slate-500/10" aria-label="ปิด">
            <UiIcon name="cross-small" className="w-4 h-4" />
          </button>
        </div>
        <div className={`px-5 py-4 text-xs leading-relaxed space-y-3 ${isDark ? 'text-slate-300' : 'text-slate-600'}`}>
          <section>
            <h3 className={`font-semibold mb-1 ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>ข้อจำกัดการใช้งาน</h3>
            <p>
              เว็บไซต์นี้จัดทำโดยอาสาสมัครเพื่อประชาชนจังหวัดสมุทรปราการ ไม่ใช่หน่วยงานของรัฐ
              ใช้ประเมินและติดตามสถานการณ์เบื้องต้นเท่านั้น ไม่ใช่ประกาศเตือนภัยอย่างเป็นทางการ
              โปรดติดตามประกาศจากกรมอุตุนิยมวิทยาและสำนักงานป้องกันและบรรเทาสาธารณภัย (สายด่วน 1784)
            </p>
          </section>
          <section>
            <h3 className={`font-semibold mb-1 ${isDark ? 'text-slate-100' : 'text-slate-800'}`}>แหล่งข้อมูล</h3>
            <ul className="list-disc pl-4 space-y-1">
              <li>สภาพอากาศและพยากรณ์ฝน: <a className={link} href="https://open-meteo.com/" target="_blank" rel="noopener noreferrer">Open-Meteo</a> (CC BY 4.0)</li>
              <li>แผนที่: ผู้ร่วมจัดทำ <a className={link} href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a> และ <a className={link} href="https://www.hotosm.org/" target="_blank" rel="noopener noreferrer">Humanitarian OpenStreetMap Team</a></li>
              <li>รายงานน้ำท่วม: จากประชาชนและผู้ดูแลเว็บไซต์ ผ่านการตรวจสอบก่อนแสดงผล</li>
              <li>กล้อง CCTV: ลิงก์ไปยังเว็บไซต์ของกรมทางหลวง, กทพ. และ ThaiWater เท่านั้น เว็บไซต์นี้ไม่ดึงหรือเก็บภาพจากกล้อง</li>
              <li>ไอคอน: UIcons by Flaticon</li>
            </ul>
          </section>
          <p>ช่วงที่ไม่มีเหตุน้ำท่วม ระบบจะแสดงว่าไม่มีรายงาน และอัปเดตสภาพอากาศอัตโนมัติ</p>
        </div>
      </div>
    </div>
  );
}
