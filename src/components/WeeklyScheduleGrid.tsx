import { useMemo, useState, useRef, useCallback, useEffect } from 'react';
import { AlertCircle, X, Trash2, Save } from 'lucide-react';

// ─── Types ───
export interface ScheduleBlock {
  id: string | number;
  subjectCode: string;
  subjectName: string;
  instructor: string;
  day: string;
  startTime: string;
  endTime: string;
  room?: string;
  color?: string;
}

export interface ScheduleFormData {
  subject_id: string;
  day: string;
  start_time: string;
  end_time: string;
  room: string;
  instructor: string;
  capacity: number;
}

export interface SubjectOption {
  id: number;
  subject_code: string;
  subject_name: string;
  course?: string;
}

export interface FacultyOption {
  id: number;
  first_name: string;
  last_name: string;
}

export interface WeeklyScheduleGridProps {
  blocks: ScheduleBlock[];
  startHour?: number;
  endHour?: number;
  readOnly?: boolean;
  subjects?: SubjectOption[];
  faculty?: FacultyOption[];
  onCreateSchedule?: (data: ScheduleFormData) => Promise<void>;
  onUpdateSchedule?: (id: number | string, data: ScheduleFormData) => Promise<void>;
  onDeleteSchedule?: (id: number | string) => Promise<void>;
  rawSchedules?: any[];
}

// ─── Constants ───
const DAYS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday'] as const;
const DAY_SHORT: Record<string, string> = { Monday: 'Mon', Tuesday: 'Tue', Wednesday: 'Wed', Thursday: 'Thu', Friday: 'Fri' };

const BLOCK_COLORS = [
  { bg: '#dbeafe', border: '#60a5fa', text: '#1e3a5f', accent: '#60a5fa' },
  { bg: '#d1fae5', border: '#34d399', text: '#065f46', accent: '#34d399' },
  { bg: '#ede9fe', border: '#a78bfa', text: '#4c1d95', accent: '#a78bfa' },
  { bg: '#fef3c7', border: '#fbbf24', text: '#78350f', accent: '#fbbf24' },
  { bg: '#ffe4e6', border: '#fb7185', text: '#881337', accent: '#fb7185' },
  { bg: '#cffafe', border: '#22d3ee', text: '#155e75', accent: '#22d3ee' },
  { bg: '#fce7f3', border: '#f472b6', text: '#831843', accent: '#f472b6' },
  { bg: '#ccfbf1', border: '#2dd4bf', text: '#134e4a', accent: '#2dd4bf' },
  { bg: '#e0e7ff', border: '#818cf8', text: '#312e81', accent: '#818cf8' },
  { bg: '#ffedd5', border: '#fb923c', text: '#7c2d12', accent: '#fb923c' },
];

// ─── Helpers ───
function timeToMinutes(t: string): number {
  const [h, m] = t.split(':').map(Number);
  return (h || 0) * 60 + (m || 0);
}

function minutesToTime(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`;
}

function minutesToDisplay(mins: number): string {
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h === 0 ? 12 : h > 12 ? h - 12 : h;
  return `${h12}:${String(m).padStart(2, '0')}${String(m).padStart(2, '0') === '00' ? '' : ''} ${suffix}`;
}

export function detectConflicts(blocks: ScheduleBlock[]): Array<[ScheduleBlock, ScheduleBlock]> {
  const conflicts: Array<[ScheduleBlock, ScheduleBlock]> = [];
  for (let i = 0; i < blocks.length; i++) {
    for (let j = i + 1; j < blocks.length; j++) {
      const a = blocks[i], b = blocks[j];
      if (a.day !== b.day) continue;
      const aS = timeToMinutes(a.startTime), aE = timeToMinutes(a.endTime);
      const bS = timeToMinutes(b.startTime), bE = timeToMinutes(b.endTime);
      if (aS < bE && bS < aE) conflicts.push([a, b]);
    }
  }
  return conflicts;
}

export function normalizeDay(d: string): string {
  const map: Record<string, string> = {
    mon: 'Monday', tue: 'Tuesday', wed: 'Wednesday', thu: 'Thursday', fri: 'Friday',
    monday: 'Monday', tuesday: 'Tuesday', wednesday: 'Wednesday', thursday: 'Thursday', friday: 'Friday',
    m: 'Monday', t: 'Tuesday', w: 'Wednesday', th: 'Thursday', f: 'Friday',
  };
  return map[d.toLowerCase()] || d;
}

// ─── TIME OPTIONS ───
const TIME_OPTIONS: string[] = [];
for (let h = 7; h <= 20; h++) {
  TIME_OPTIONS.push(`${String(h).padStart(2, '0')}:00`);
  if (h < 20) TIME_OPTIONS.push(`${String(h).padStart(2, '0')}:30`);
}

// ─── Inline Form Popover ───
interface InlineFormProps {
  mode: 'create' | 'edit';
  day: string;
  startTime: string;
  endTime: string;
  subjectId: string;
  room: string;
  instructor: string;
  capacity: number;
  subjects: SubjectOption[];
  faculty: FacultyOption[];
  screenPos: { x: number; y: number };
  onSave: (data: ScheduleFormData) => void;
  onDelete?: () => void;
  onClose: () => void;
}

function InlineScheduleForm({
  mode, day, startTime, endTime, subjectId, room, instructor, capacity,
  subjects, faculty, screenPos, onSave, onDelete, onClose,
}: InlineFormProps) {
  const [form, setForm] = useState({
    subject_id: subjectId, day, start_time: startTime, end_time: endTime,
    room, instructor, capacity,
  });
  const [saving, setSaving] = useState(false);
  const formRef = useRef<HTMLDivElement>(null);
  const [finalPos, setFinalPos] = useState({ top: screenPos.y, left: screenPos.x });

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (formRef.current && !formRef.current.contains(e.target as Node)) onClose();
    };
    const timer = setTimeout(() => document.addEventListener('mousedown', handler), 50);
    return () => { clearTimeout(timer); document.removeEventListener('mousedown', handler); };
  }, [onClose]);

  // Adjust position so form doesn't go off-screen
  useEffect(() => {
    const FORM_W = 320;
    const FORM_H = 440;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    let x = screenPos.x;
    let y = screenPos.y;
    if (x + FORM_W > vw - 16) x = Math.max(16, vw - FORM_W - 16);
    if (y + FORM_H > vh - 16) y = Math.max(16, vh - FORM_H - 16);
    setFinalPos({ top: y, left: x });
  }, [screenPos]);

  const handleSubmit = async () => {
    if (!form.subject_id || form.start_time >= form.end_time) return;
    setSaving(true);
    try { await onSave(form); } finally { setSaving(false); }
  };

  return (
    <div
      ref={formRef}
      className="fixed z-[9999] bg-white rounded-xl shadow-2xl border border-slate-200"
      style={{ top: finalPos.top, left: finalPos.left, width: 320 }}
      onClick={(e) => e.stopPropagation()}
      onMouseDown={(e) => e.stopPropagation()}
    >
      <div className="px-4 py-2.5 bg-gradient-to-r from-blue-50 to-indigo-50 border-b border-slate-200 flex items-center justify-between">
        <span className="text-sm font-semibold text-slate-800">
          {mode === 'create' ? '+ New Schedule' : 'Edit Schedule'}
        </span>
        <button onClick={onClose} className="text-slate-400 hover:text-slate-600"><X className="h-4 w-4" /></button>
      </div>
      <div className="p-3 space-y-2.5">
        {/* Subject */}
        <div>
          <label className="text-[11px] font-semibold text-slate-500 uppercase tracking-wide">Subject</label>
          <select
            className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={form.subject_id}
            onChange={(e) => setForm({ ...form, subject_id: e.target.value })}
            disabled={mode === 'edit'}
          >
            <option value="">Select subject...</option>
            {subjects.map(s => (
              <option key={s.id} value={String(s.id)}>{s.subject_code} — {s.subject_name}</option>
            ))}
          </select>
        </div>
        {/* Day + Times */}
        <div className="grid grid-cols-3 gap-1.5">
          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase">Day</label>
            <select className="w-full mt-0.5 px-1.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.day} onChange={(e) => setForm({ ...form, day: e.target.value })}>
              {DAYS.map(d => <option key={d} value={d}>{DAY_SHORT[d]}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase">Start</label>
            <select className="w-full mt-0.5 px-1.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.start_time} onChange={(e) => setForm({ ...form, start_time: e.target.value })}>
              {TIME_OPTIONS.map(t => <option key={t} value={t}>{minutesToDisplay(timeToMinutes(t))}</option>)}
            </select>
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase">End</label>
            <select className="w-full mt-0.5 px-1.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.end_time} onChange={(e) => setForm({ ...form, end_time: e.target.value })}>
              {TIME_OPTIONS.filter(t => t > form.start_time).map(t => <option key={t} value={t}>{minutesToDisplay(timeToMinutes(t))}</option>)}
            </select>
          </div>
        </div>
        {/* Room + Instructor */}
        <div className="grid grid-cols-2 gap-1.5">
          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase">Room</label>
            <input className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.room} onChange={(e) => setForm({ ...form, room: e.target.value })} placeholder="Room 301" />
          </div>
          <div>
            <label className="text-[11px] font-semibold text-slate-500 uppercase">Instructor</label>
            <select className="w-full mt-0.5 px-1.5 py-1.5 text-xs border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
              value={form.instructor} onChange={(e) => setForm({ ...form, instructor: e.target.value })}>
              <option value="">Select...</option>
              {faculty.map(f => <option key={f.id} value={`${f.first_name} ${f.last_name}`}>{f.first_name} {f.last_name}</option>)}
            </select>
          </div>
        </div>
        {/* Capacity */}
        <div>
          <label className="text-[11px] font-semibold text-slate-500 uppercase">Capacity</label>
          <input type="number" className="w-full mt-0.5 px-2.5 py-1.5 text-sm border border-slate-200 rounded-lg bg-white focus:outline-none focus:ring-2 focus:ring-blue-500"
            value={form.capacity} onChange={(e) => setForm({ ...form, capacity: Number(e.target.value) })} />
        </div>
        {/* Actions */}
        <div className="flex items-center justify-between pt-1">
          {mode === 'edit' && onDelete ? (
            <button onClick={onDelete} className="flex items-center gap-1 px-2.5 py-1.5 text-xs font-medium text-red-600 hover:bg-red-50 rounded-lg transition-colors">
              <Trash2 className="h-3.5 w-3.5" /> Delete
            </button>
          ) : <div />}
          <div className="flex gap-2">
            <button onClick={onClose} style={{ backgroundColor: '#f1f5f9', color: '#475569' }} className="px-4 py-2 text-sm font-medium rounded-lg hover:opacity-80 transition-opacity">Cancel</button>
            <button
              onClick={handleSubmit}
              disabled={saving || !form.subject_id || form.start_time >= form.end_time}
              style={{ backgroundColor: saving || !form.subject_id || form.start_time >= form.end_time ? '#93c5fd' : '#2563eb', color: '#ffffff' }}
              className="flex items-center gap-1.5 px-5 py-2 text-sm font-semibold rounded-lg transition-opacity hover:opacity-90 disabled:cursor-not-allowed shadow-sm"
            >
              <Save className="h-4 w-4" />
              {saving ? 'Saving...' : mode === 'create' ? 'Create' : 'Save'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}

// ─── Main Component ───
export default function WeeklyScheduleGrid({
  blocks, startHour = 7, endHour = 20, readOnly = false,
  subjects = [], faculty = [],
  onCreateSchedule, onUpdateSchedule, onDeleteSchedule, rawSchedules = [],
}: WeeklyScheduleGridProps) {
  const ROW_HEIGHT = 48;
  const HEADER_HEIGHT = 48;
  const TIME_COL_WIDTH = 80;
  const totalSlots = (endHour - startHour) * 2;
  const gridHeight = totalSlots * ROW_HEIGHT;

  const gridBodyRef = useRef<HTMLDivElement>(null);

  // Inline form state
  const [inlineForm, setInlineForm] = useState<{
    mode: 'create' | 'edit';
    blockId?: string | number;
    day: string;
    startTime: string;
    endTime: string;
    subjectId: string;
    room: string;
    instructor: string;
    capacity: number;
    screenPos: { x: number; y: number };
  } | null>(null);

  // Drag state
  const [dragState, setDragState] = useState<{
    dayIdx: number; startSlot: number; currentSlot: number; active: boolean;
  } | null>(null);

  const timeLabels = useMemo(() => {
    const labels: { label: string; top: number }[] = [];
    for (let h = startHour; h <= endHour; h++) {
      labels.push({ label: minutesToDisplay(h * 60), top: (h - startHour) * 2 * ROW_HEIGHT });
    }
    return labels;
  }, [startHour, endHour]);

  const colorMap = useMemo(() => {
    const map: Record<string, typeof BLOCK_COLORS[0]> = {};
    [...new Set(blocks.map(b => b.subjectCode))].forEach((code, i) => {
      map[code] = BLOCK_COLORS[i % BLOCK_COLORS.length];
    });
    return map;
  }, [blocks]);

  const conflicts = useMemo(() => detectConflicts(blocks), [blocks]);
  const conflictIds = useMemo(() => {
    const set = new Set<string | number>();
    conflicts.forEach(([a, b]) => { set.add(a.id); set.add(b.id); });
    return set;
  }, [conflicts]);

  const getBlockStyle = (block: ScheduleBlock) => {
    const startMin = timeToMinutes(block.startTime);
    const endMin = timeToMinutes(block.endTime);
    const gridStartMin = startHour * 60;
    const topPx = ((startMin - gridStartMin) / 30) * ROW_HEIGHT;
    const heightPx = ((endMin - startMin) / 30) * ROW_HEIGHT;
    return { top: `${topPx}px`, height: `${Math.max(heightPx, ROW_HEIGHT / 2)}px` };
  };

  const isInteractive = !readOnly && (onCreateSchedule || onUpdateSchedule);

  // Click empty cell → create
  const handleCellClick = useCallback((dayIdx: number, e: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly || !onCreateSchedule) return;
    if ((e.target as HTMLElement).closest('[data-schedule-block]')) return;

    const rect = e.currentTarget.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    const slotIdx = Math.floor(relY / ROW_HEIGHT);
    const startMins = (startHour * 60) + (slotIdx * 30);
    const endMins = startMins + 90;

    setInlineForm({
      mode: 'create',
      day: DAYS[dayIdx],
      startTime: minutesToTime(startMins),
      endTime: minutesToTime(Math.min(endMins, endHour * 60)),
      subjectId: '', room: '', instructor: '', capacity: 40,
      screenPos: { x: e.clientX, y: e.clientY },
    });
  }, [readOnly, onCreateSchedule, startHour, endHour]);

  // Click block → edit
  const handleBlockClick = useCallback((block: ScheduleBlock, e: React.MouseEvent) => {
    if (readOnly || !onUpdateSchedule) return;
    e.stopPropagation();

    const raw = rawSchedules.find((s: any) => s.id === block.id);
    const subjectId = raw?.subject_id ? String(raw.subject_id) : '';

    setInlineForm({
      mode: 'edit', blockId: block.id,
      day: block.day, startTime: block.startTime, endTime: block.endTime,
      subjectId, room: block.room || '', instructor: block.instructor || '',
      capacity: raw?.capacity || 40,
      screenPos: { x: e.clientX, y: e.clientY },
    });
  }, [readOnly, onUpdateSchedule, rawSchedules]);

  const handleInlineSave = useCallback(async (data: ScheduleFormData) => {
    if (inlineForm?.mode === 'create' && onCreateSchedule) {
      await onCreateSchedule(data);
    } else if (inlineForm?.mode === 'edit' && inlineForm.blockId != null && onUpdateSchedule) {
      await onUpdateSchedule(inlineForm.blockId, data);
    }
    setInlineForm(null);
  }, [inlineForm, onCreateSchedule, onUpdateSchedule]);

  const handleInlineDelete = useCallback(async () => {
    if (inlineForm?.mode === 'edit' && inlineForm.blockId != null && onDeleteSchedule) {
      await onDeleteSchedule(inlineForm.blockId);
      setInlineForm(null);
    }
  }, [inlineForm, onDeleteSchedule]);

  // Drag to select time range
  const handleMouseDown = useCallback((dayIdx: number, e: React.MouseEvent<HTMLDivElement>) => {
    if (readOnly || !onCreateSchedule) return;
    if ((e.target as HTMLElement).closest('[data-schedule-block]')) return;
    if ((e.target as HTMLElement).closest('[data-inline-form]')) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    const slotIdx = Math.floor(relY / ROW_HEIGHT);
    setDragState({ dayIdx, startSlot: slotIdx, currentSlot: slotIdx, active: true });
  }, [readOnly, onCreateSchedule]);

  const handleMouseMove = useCallback((dayIdx: number, e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragState?.active || dragState.dayIdx !== dayIdx) return;
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = e.clientY - rect.top;
    const slotIdx = Math.max(0, Math.min(totalSlots - 1, Math.floor(relY / ROW_HEIGHT)));
    setDragState(prev => prev ? { ...prev, currentSlot: slotIdx } : null);
  }, [dragState, totalSlots]);

  const handleMouseUp = useCallback((dayIdx: number, e: React.MouseEvent<HTMLDivElement>) => {
    if (!dragState?.active || dragState.dayIdx !== dayIdx) { setDragState(null); return; }
    const topSlot = Math.min(dragState.startSlot, dragState.currentSlot);
    const bottomSlot = Math.max(dragState.startSlot, dragState.currentSlot);
    const slotSpan = bottomSlot - topSlot + 1;
    setDragState(null);
    if (slotSpan < 2) return; // less than 2 slots = click, handled by handleCellClick

    const startMins = (startHour * 60) + (topSlot * 30);
    const endMins = (startHour * 60) + ((bottomSlot + 1) * 30);

    setInlineForm({
      mode: 'create',
      day: DAYS[dayIdx],
      startTime: minutesToTime(startMins),
      endTime: minutesToTime(Math.min(endMins, endHour * 60)),
      subjectId: '', room: '', instructor: '', capacity: 40,
      screenPos: { x: e.clientX, y: e.clientY },
    });
  }, [dragState, startHour, endHour]);

  const handleMouseLeave = useCallback(() => {
    if (dragState?.active) setDragState(null);
  }, [dragState]);

  const getDragHighlight = (dayIdx: number) => {
    if (!dragState?.active || dragState.dayIdx !== dayIdx) return null;
    const topSlot = Math.min(dragState.startSlot, dragState.currentSlot);
    const bottomSlot = Math.max(dragState.startSlot, dragState.currentSlot);
    return { top: `${topSlot * ROW_HEIGHT}px`, height: `${(bottomSlot - topSlot + 1) * ROW_HEIGHT}px` };
  };

  return (
    <div className="space-y-4">
      {conflicts.length > 0 && (
        <div className="flex items-start gap-3 p-4 bg-red-50/80 border border-red-200 rounded-xl">
          <AlertCircle className="h-5 w-5 text-red-600 mt-0.5 shrink-0" />
          <div>
            <p className="text-sm font-semibold text-red-800">Schedule Conflicts Detected</p>
            {conflicts.map(([a, b], i) => (
              <p key={i} className="text-xs text-red-700 mt-1.5">
                <span className="font-medium">{a.subjectCode}</span> ({DAY_SHORT[a.day]} {minutesToDisplay(timeToMinutes(a.startTime))} – {minutesToDisplay(timeToMinutes(a.endTime))})
                {' '}conflicts with{' '}
                <span className="font-medium">{b.subjectCode}</span> ({DAY_SHORT[b.day]} {minutesToDisplay(timeToMinutes(b.startTime))} – {minutesToDisplay(timeToMinutes(b.endTime))})
              </p>
            ))}
          </div>
        </div>
      )}

      <div className="border border-slate-200 rounded-xl overflow-hidden bg-white shadow-md relative select-none" style={{ maxHeight: '700px', display: 'flex', flexDirection: 'column' }}>
        {/* Header row */}
        <div className="flex shrink-0">
          <div className="shrink-0" style={{ width: TIME_COL_WIDTH, height: HEADER_HEIGHT }}>
            <div className="h-full flex items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 border-b border-r border-slate-200">
              <span className="text-[10px] text-slate-500 font-semibold uppercase tracking-widest">Time</span>
            </div>
          </div>
          {DAYS.map((day) => (
            <div key={day} className="flex-1 min-w-0" style={{ height: HEADER_HEIGHT }}>
              <div className="h-full flex items-center justify-center bg-gradient-to-b from-slate-50 to-slate-100 border-b border-r border-slate-200 last:border-r-0">
                <span className="text-xs font-bold text-slate-800 uppercase tracking-wider">{DAY_SHORT[day]}</span>
                <span className="hidden sm:inline text-xs font-bold text-slate-700 uppercase tracking-wider ml-1">{day}</span>
              </div>
            </div>
          ))}
        </div>

        {/* Scrollable Grid Body */}
        <div style={{ overflowY: 'auto', flex: 1, paddingBottom: '20px' }}>        {/* Grid body */}
        <div ref={gridBodyRef} className="flex relative" style={{ height: gridHeight, overflow: 'visible' }}>
          {/* Time labels */}
          <div className="shrink-0 relative border-r border-slate-200 bg-slate-50/50" style={{ width: TIME_COL_WIDTH }}>
            {timeLabels.map(({ label, top }, i) => (
              <div key={i} className="absolute w-full" style={{ top: `${top}px`, height: `${ROW_HEIGHT * 2}px`, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
                <span className="text-[11px] text-slate-500 font-semibold font-mono leading-none">{label}</span>
              </div>
            ))}
          </div>

          {/* Day columns */}
          {DAYS.map((day, dayIdx) => {
            const dayBlocks = blocks.filter(b => b.day === day);
            const dragHL = getDragHighlight(dayIdx);

            return (
              <div
                key={day}
                data-day-col
                className={`flex-1 min-w-0 relative border-r border-slate-100 last:border-r-0 bg-white ${isInteractive ? 'cursor-crosshair hover:bg-blue-50/30 transition-colors duration-200' : ''}`}
                onClick={(e) => handleCellClick(dayIdx, e)}
                onMouseDown={(e) => handleMouseDown(dayIdx, e)}
                onMouseMove={(e) => handleMouseMove(dayIdx, e)}
                onMouseUp={(e) => handleMouseUp(dayIdx, e)}
                onMouseLeave={handleMouseLeave}
              >
                {/* Grid lines */}
                {Array.from({ length: totalSlots }, (_, i) => (
                  <div
                    key={i}
                    className={`absolute w-full ${i % 2 === 0 ? 'border-t border-slate-200' : 'border-t border-slate-100'}`}
                    style={{ top: `${i * ROW_HEIGHT}px`, height: `${ROW_HEIGHT}px` }}
                  />
                ))}

                {/* Drag highlight */}
                {dragHL && (
                  <div
                    className="absolute left-0 right-0 bg-blue-100/60 border-2 border-blue-400 border-dashed rounded-lg z-20 pointer-events-none"
                    style={dragHL}
                  >
                    <div className="flex items-center justify-center h-full">
                      <span className="text-xs font-medium text-blue-600 bg-white/80 px-2 py-0.5 rounded">
                        {minutesToDisplay((startHour * 60) + Math.min(dragState!.startSlot, dragState!.currentSlot) * 30)}
                        {' – '}
                        {minutesToDisplay((startHour * 60) + (Math.max(dragState!.startSlot, dragState!.currentSlot) + 1) * 30)}
                      </span>
                    </div>
                  </div>
                )}

                {/* Blocks */}
                {dayBlocks.map((block) => {
                  const style = getBlockStyle(block);
                  const colors = colorMap[block.subjectCode] || BLOCK_COLORS[0];
                  const isConflict = conflictIds.has(block.id);
                  const dur = timeToMinutes(block.endTime) - timeToMinutes(block.startTime);
                  const isSmall = dur <= 60;

                  return (
                    <div
                      key={block.id}
                      data-schedule-block="true"
                      className={`absolute rounded-lg overflow-hidden ${isConflict ? 'ring-2 ring-red-500 ring-offset-1' : ''} ${isInteractive ? 'cursor-pointer hover:brightness-95 hover:shadow-md transition-all duration-150' : ''} shadow-sm`}
                      style={{ ...style, left: '2px', right: '2px', backgroundColor: colors.bg, borderLeft: `3px solid ${colors.border}` }}
                      onClick={(e) => handleBlockClick(block, e)}
                      title={`${block.subjectCode} - ${block.subjectName}\n${block.instructor}\n${minutesToDisplay(timeToMinutes(block.startTime))} - ${minutesToDisplay(timeToMinutes(block.endTime))}${block.room ? `\n${block.room}` : ''}${isInteractive ? '\n\nClick to edit' : ''}`}
                    >
                      <div className={`px-2.5 ${isSmall ? 'py-1' : 'py-2'} h-full flex flex-col justify-center`}>
                        <p className="font-bold truncate leading-snug" style={{ fontSize: isSmall ? '10px' : '12px', color: colors.text }}>
                          {block.subjectCode}
                        </p>
                        {!isSmall && (
                          <p className="truncate leading-snug mt-0.5" style={{ fontSize: '10px', color: colors.text, opacity: 0.85 }}>
                            {block.subjectName}
                          </p>
                        )}
                        <p className="truncate leading-snug" style={{ fontSize: '9px', color: colors.text, opacity: 0.7, marginTop: isSmall ? '2px' : '4px' }}>
                          {block.instructor}{block.room ? ` · ${block.room}` : ''}
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>
            );
          })}

          {/* Inline form rendered below as fixed overlay */}
        </div>
        </div>

        {/* Empty state hint */}
        {isInteractive && blocks.length === 0 && !inlineForm && (
          <div className="absolute inset-0 flex items-center justify-center pointer-events-none" style={{ top: HEADER_HEIGHT }}>
            <div className="text-center text-slate-400 space-y-2">
              <p className="text-sm font-medium">Click on the grid to add a schedule</p>
              <p className="text-xs">or drag to select a time range</p>
            </div>
          </div>
        )}
      </div>

      {/* Inline schedule form (fixed position, floats above everything) */}
      {inlineForm && !readOnly && (
        <InlineScheduleForm
          mode={inlineForm.mode}
          day={inlineForm.day}
          startTime={inlineForm.startTime}
          endTime={inlineForm.endTime}
          subjectId={inlineForm.subjectId}
          room={inlineForm.room}
          instructor={inlineForm.instructor}
          capacity={inlineForm.capacity}
          subjects={subjects}
          faculty={faculty}
          screenPos={inlineForm.screenPos}
          onSave={handleInlineSave}
          onDelete={inlineForm.mode === 'edit' ? handleInlineDelete : undefined}
          onClose={() => setInlineForm(null)}
        />
      )}

      {/* Legend */}
      {blocks.length > 0 && (
        <div className="flex flex-wrap gap-4 pt-2">
          {[...new Set(blocks.map(b => b.subjectCode))].map(code => {
            const colors = colorMap[code];
            const block = blocks.find(b => b.subjectCode === code);
            return (
              <div key={code} className="flex items-center gap-2">
                <div className="w-3 h-3 rounded-sm shrink-0" style={{ backgroundColor: colors.accent }} />
                <span className="text-xs text-slate-700 font-medium">{code}{block ? ` — ${block.subjectName}` : ''}</span>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
