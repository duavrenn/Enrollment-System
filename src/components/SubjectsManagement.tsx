import { useEffect, useState, useMemo } from 'react';
import { Button } from './ui/button';
import { Card } from './ui/card';
import { Input } from './ui/input';
import { Label } from './ui/label';
import { Badge } from './ui/badge';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Loader2, Plus, AlertCircle, Edit, Trash2, Calendar, X, ChevronDown, ChevronRight, GraduationCap, BookOpen, Filter, Eye, EyeOff } from 'lucide-react';
import { maintenanceService } from '../services/maintenance.service';
import { facultyService } from '../services/faculty.service';
import WeeklyScheduleGrid, { ScheduleBlock, ScheduleFormData, normalizeDay, detectConflicts } from './WeeklyScheduleGrid';

const COURSE_COLORS: Record<string, { bg: string; text: string; border: string; icon: string; selectedBg: string; selectedText: string }> = {
  BSIT: { bg: 'bg-blue-50', text: 'text-blue-700', border: 'border-blue-200', icon: 'bg-blue-500', selectedBg: '#3b82f6', selectedText: '#ffffff' },
  BSCS: { bg: 'bg-emerald-50', text: 'text-emerald-700', border: 'border-emerald-200', icon: 'bg-emerald-500', selectedBg: '#10b981', selectedText: '#ffffff' },
  BSIS: { bg: 'bg-violet-50', text: 'text-violet-700', border: 'border-violet-200', icon: 'bg-violet-500', selectedBg: '#8b5cf6', selectedText: '#ffffff' },
  ACT: { bg: 'bg-amber-50', text: 'text-amber-700', border: 'border-amber-200', icon: 'bg-amber-500', selectedBg: '#f59e0b', selectedText: '#ffffff' },
  DEFAULT: { bg: 'bg-slate-50', text: 'text-slate-700', border: 'border-slate-200', icon: 'bg-slate-500', selectedBg: '#64748b', selectedText: '#ffffff' },
};
function getCourseColor(course: string) {
  return COURSE_COLORS[course?.toUpperCase()] || COURSE_COLORS.DEFAULT;
}

export default function SubjectsManagement() {
  const [loading, setLoading] = useState(true);
  const [subjects, setSubjects] = useState<any[]>([]);
  const [faculty, setFaculty] = useState<any[]>([]);
  const [subjectType] = useState<'College'>('College');
  const [error, setError] = useState('');
  const [addOpen, setAddOpen] = useState(false);
  const [form, setForm] = useState({ subject_code: '', subject_name: '', units: 3, course: '', year_level: 1, semester: '1st' });
  const [editOpen, setEditOpen] = useState(false);
  const [editingSubject, setEditingSubject] = useState<any>(null);
  const [editForm, setEditForm] = useState({ subject_code: '', subject_name: '', units: 3, course: '', year_level: 1, semester: '1st' });
  const [showCalendar, setShowCalendar] = useState(false);

  // All schedules for calendar view
  const [allSchedules, setAllSchedules] = useState<any[]>([]);

  // Schedule grid tab: "BSIT-1", "BSIT-2", "BSCS-1", etc.
  const [scheduleTab, setScheduleTab] = useState<string>('');

  // Course grouping & filtering
  const [courseFilter, setCourseFilter] = useState<string>('all');
  const [collapsedCourses, setCollapsedCourses] = useState<Set<string>>(new Set());

  const courseList = useMemo(() => {
    const courses = new Set<string>();
    subjects.forEach(s => { if (s.course) courses.add(s.course.toUpperCase()); });
    return Array.from(courses).sort();
  }, [subjects]);

  const groupedSubjects = useMemo(() => {
    const filtered = courseFilter === 'all'
      ? subjects
      : subjects.filter(s => (s.course || '').toUpperCase() === courseFilter);
    const groups: Record<string, any[]> = {};
    filtered.forEach(s => {
      const key = (s.course || 'Uncategorized').toUpperCase();
      if (!groups[key]) groups[key] = [];
      groups[key].push(s);
    });
    // Sort groups alphabetically
    return Object.entries(groups).sort(([a], [b]) => a.localeCompare(b));
  }, [subjects, courseFilter]);

  const toggleCourseCollapse = (course: string) => {
    setCollapsedCourses(prev => {
      const next = new Set(prev);
      if (next.has(course)) next.delete(course); else next.add(course);
      return next;
    });
  };

  const load = async () => {
    try {
      setLoading(true);
      setError('');
      const resp = await maintenanceService.getAllSubjectsByType({ subject_type: subjectType });
      if (resp.success) setSubjects(resp.data || []);
    } catch (err: any) {
      setError(err.message || 'Failed to load subjects');
    } finally { setLoading(false); }
  };

  const loadFaculty = async () => {
    try {
      const resp = await facultyService.getAllFaculty();
      if (resp.data) setFaculty(resp.data);
    } catch (err: any) { console.error('Failed to load faculty:', err); }
  };

  const loadAllSchedules = async () => {
    try {
      const allScheds: any[] = [];
      for (const s of subjects) {
        try {
          const resp = await maintenanceService.getSchedules(s.id);
          if (resp.success && resp.data) {
            resp.data.forEach((sch: any) => {
              allScheds.push({
                ...sch,
                subject_code: s.subject_code,
                subject_name: s.subject_name,
                course: (s.course || '').toUpperCase(),
                year_level: s.year_level || 1,
              });
            });
          }
        } catch {}
      }
      setAllSchedules(allScheds);
    } catch (err: any) { console.error('Failed to load all schedules:', err); }
  };

  useEffect(() => { load(); loadFaculty(); }, [subjectType]);
  useEffect(() => { if (subjects.length > 0) loadAllSchedules(); }, [subjects]);

  const handleCreate = async () => {
    try {
      setLoading(true);
      await maintenanceService.createSubject({ ...form, subject_type: subjectType });
      setForm({ subject_code: '', subject_name: '', units: 3, course: '', year_level: 1, semester: '1st' });
      setAddOpen(false);
      await load();
    } catch (err: any) {
      setError(err.message || 'Failed to create subject');
    } finally { setLoading(false); }
  };

  // ─── Grid callbacks (interactive schedule management) ───
  const handleGridCreateSchedule = async (data: ScheduleFormData) => {
    const subId = Number(data.subject_id);
    const targetSubject = subjects.find((s: any) => s.id === subId);
    if (!targetSubject) { setError('Please select a subject'); return; }
    if (data.start_time >= data.end_time) { setError('End time must be after start time'); return; }
    const newBlock: ScheduleBlock = {
      id: 'new', subjectCode: targetSubject.subject_code, subjectName: targetSubject.subject_name,
      instructor: data.instructor, day: data.day,
      startTime: data.start_time, endTime: data.end_time, room: data.room,
    };
    const conflicts = detectConflicts([...calendarBlocks, newBlock]);
    if (conflicts.length > 0) { setError(`Schedule conflict: overlapping times on ${conflicts[0][0].day}`); return; }
    try {
      setError('');
      await maintenanceService.createSchedule(targetSubject.id, {
        day: data.day, start_time: data.start_time, end_time: data.end_time,
        room: data.room, instructor: data.instructor, capacity: data.capacity,
      });
      await loadAllSchedules();
    } catch (err: any) { setError(err.message || 'Failed to create schedule'); }
  };

  const handleGridUpdateSchedule = async (id: number | string, data: ScheduleFormData) => {
    if (data.start_time >= data.end_time) { setError('End time must be after start time'); return; }
    try {
      setError('');
      await maintenanceService.updateSchedule(Number(id), {
        day: data.day, start_time: data.start_time, end_time: data.end_time,
        room: data.room, instructor: data.instructor, capacity: data.capacity, is_active: 1,
      });
      await loadAllSchedules();
    } catch (err: any) { setError(err.message || 'Failed to update schedule'); }
  };

  const handleGridDeleteSchedule = async (id: number | string) => {
    try {
      await maintenanceService.deleteSchedule(Number(id));
      await loadAllSchedules();
    } catch (err: any) { setError(err.message || 'Failed to delete schedule'); }
  };

  // Build list of course+year tabs from subjects
  const scheduleTabList = useMemo(() => {
    const tabSet = new Set<string>();
    subjects.forEach(s => {
      const c = (s.course || '').toUpperCase();
      const y = s.year_level || 1;
      if (c) tabSet.add(`${c}-${y}`);
    });
    return Array.from(tabSet).sort((a, b) => {
      const [ac, ay] = a.split('-');
      const [bc, by] = b.split('-');
      return ac.localeCompare(bc) || Number(ay) - Number(by);
    });
  }, [subjects]);

  // Auto-select first tab if none selected
  useEffect(() => {
    if (scheduleTabList.length > 0 && (!scheduleTab || !scheduleTabList.includes(scheduleTab))) {
      setScheduleTab(scheduleTabList[0]);
    }
  }, [scheduleTabList]);

  // Parse current tab
  const currentTabCourse = scheduleTab.split('-')[0] || '';
  const currentTabYear = Number(scheduleTab.split('-')[1]) || 1;

  // Filtered subjects for current tab (for the inline form subject picker)
  const tabSubjects = useMemo(() => {
    return subjects.filter(s =>
      (s.course || '').toUpperCase() === currentTabCourse && (s.year_level || 1) === currentTabYear
    );
  }, [subjects, currentTabCourse, currentTabYear]);

  // Filtered schedules for current tab
  const tabRawSchedules = useMemo(() => {
    return allSchedules.filter(s =>
      (s.course || '').toUpperCase() === currentTabCourse && (s.year_level || 1) === currentTabYear
    );
  }, [allSchedules, currentTabCourse, currentTabYear]);

  // Build schedule blocks for current tab
  const calendarBlocks: ScheduleBlock[] = useMemo(() => {
    return tabRawSchedules
      .filter(s => s.day && s.start_time && s.end_time)
      .map(s => ({
        id: s.id,
        subjectCode: s.subject_code || '',
        subjectName: s.subject_name || '',
        instructor: s.instructor || 'TBA',
        day: normalizeDay(s.day),
        startTime: s.start_time,
        endTime: s.end_time,
        room: s.room || '',
      }));
  }, [tabRawSchedules]);

  return (
    <div>
      <div className="flex items-center justify-between mb-4">
        <h2 className="text-xl font-semibold">Subjects Management</h2>
        <div className="flex items-center gap-2">
          <Button onClick={() => setShowCalendar(prev => !prev)} variant="outline">
            {showCalendar ? <EyeOff className="h-4 w-4 mr-2"/> : <Eye className="h-4 w-4 mr-2"/>}
            {showCalendar ? 'Hide Schedule' : 'View Schedule'}
          </Button>
          <Button onClick={() => setAddOpen(true)} variant="outline">
            <Plus className="h-4 w-4 mr-2"/>Add Subject
          </Button>
        </div>
      </div>

      {error && (
        <div className="mb-4 p-4 bg-red-50 border border-red-200 rounded-lg">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-red-700">
              <AlertCircle className="h-5 w-5" />
              <p>{error}</p>
            </div>
            <button onClick={() => setError('')} className="text-red-400 hover:text-red-600"><X className="h-4 w-4" /></button>
          </div>
        </div>
      )}

      {/* ══════ Weekly Class Schedules (Per Course + Year Level) ══════ */}
      {showCalendar && (
      <Card className="p-4 mb-6 border-0 shadow-lg overflow-visible">
        <div className="flex items-center justify-between mb-3">
          <h3 className="text-lg font-semibold flex items-center gap-2">
            <Calendar className="h-5 w-5 text-blue-600" />
            Weekly Class Schedule
          </h3>
          <span className="text-[11px] text-slate-400 italic">Click grid to add · Click block to edit</span>
        </div>

        {/* Course + Year tabs */}
        {scheduleTabList.length > 0 ? (
          <>
            <div className="flex items-center gap-1.5 mb-4 flex-wrap border-b border-slate-200 pb-3">
              {scheduleTabList.map(tab => {
                const [c, y] = tab.split('-');
                const color = getCourseColor(c);
                const isActive = scheduleTab === tab;
                const count = allSchedules.filter(s => (s.course || '').toUpperCase() === c && (s.year_level || 1) === Number(y)).length;
                return (
                  <button
                    key={tab}
                    onClick={() => setScheduleTab(tab)}
                    className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-all ${
                      isActive ? 'shadow-md scale-105' : 'opacity-70 hover:opacity-100'
                    }`}
                    style={{
                      backgroundColor: isActive ? color.selectedBg : '#f1f5f9',
                      color: isActive ? color.selectedText : '#475569',
                    }}
                  >
                    {c} — Year {y}
                    {count > 0 && <span className="ml-1 opacity-75">({count})</span>}
                  </button>
                );
              })}
            </div>

            {/* Active grid */}
            <div className="mb-2">
              <div className="flex items-center gap-2 mb-2">
                <GraduationCap className="h-4 w-4" style={{ color: getCourseColor(currentTabCourse).selectedBg }} />
                <span className="text-sm font-semibold" style={{ color: getCourseColor(currentTabCourse).selectedBg }}>
                  {currentTabCourse} — Year {currentTabYear}
                </span>
                <Badge variant="secondary" className="text-[10px]">
                  {calendarBlocks.length} schedule{calendarBlocks.length !== 1 ? 's' : ''} · {tabSubjects.length} subject{tabSubjects.length !== 1 ? 's' : ''}
                </Badge>
              </div>
              <WeeklyScheduleGrid
                blocks={calendarBlocks}
                readOnly={false}
                subjects={tabSubjects}
                faculty={faculty}
                rawSchedules={tabRawSchedules}
                onCreateSchedule={handleGridCreateSchedule}
                onUpdateSchedule={handleGridUpdateSchedule}
                onDeleteSchedule={handleGridDeleteSchedule}
              />
            </div>
          </>
        ) : (
          <div className="py-8 text-center text-slate-400">
            <p className="text-sm">Add subjects with a program and year level to see schedule grids.</p>
          </div>
        )}
      </Card>
      )}

      {/* ══════ Course Filter Tabs ══════ */}
      {courseList.length > 1 && (
        <div className="mb-4 flex items-center gap-2 flex-wrap">
          <Filter className="h-4 w-4 text-slate-400" />
          <button
            onClick={() => setCourseFilter('all')}
            className={`px-3 py-1.5 rounded-full text-xs font-medium transition-colors ${
              courseFilter === 'all'
                ? 'shadow-sm'
                : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
            }`}
            style={courseFilter === 'all' ? { backgroundColor: '#1e293b', color: '#ffffff' } : undefined}
          >
            All Programs ({subjects.length})
          </button>
          {courseList.map(c => {
            const color = getCourseColor(c);
            const count = subjects.filter(s => (s.course || '').toUpperCase() === c).length;
            const isSelected = courseFilter === c;
            return (
              <button
                key={c}
                onClick={() => setCourseFilter(isSelected ? 'all' : c)}
                className={`px-3 py-1.5 rounded-full text-xs font-semibold transition-colors ${
                  isSelected
                    ? 'shadow-sm'
                    : `${color.bg} ${color.text} hover:opacity-80`
                }`}
                style={isSelected ? { backgroundColor: color.selectedBg, color: color.selectedText } : undefined}
              >
                {c} ({count})
              </button>
            );
          })}
        </div>
      )}

      {/* ══════ Subject List (Grouped by Course) ══════ */}
      {loading ? (
        <div className="py-8 flex items-center justify-center"><Loader2 className="h-6 w-6 animate-spin" /></div>
      ) : groupedSubjects.length === 0 ? (
        <Card className="p-8 text-center">
          <BookOpen className="h-10 w-10 mx-auto text-slate-300 mb-3" />
          <p className="text-sm text-slate-500">No {subjectType} subjects found</p>
        </Card>
      ) : (
        <div className="space-y-4">
          {groupedSubjects.map(([courseName, courseSubjects]) => {
            const color = getCourseColor(courseName);
            const isCollapsed = collapsedCourses.has(courseName);
            // Group by year level within each course
            const byYear: Record<number, any[]> = {};
            courseSubjects.forEach((s: any) => {
              const yr = s.year_level || 0;
              if (!byYear[yr]) byYear[yr] = [];
              byYear[yr].push(s);
            });
            const yearEntries = Object.entries(byYear).sort(([a], [b]) => Number(a) - Number(b));

            return (
              <Card key={courseName} className={`overflow-hidden border ${color.border}`}>
                {/* Course Header */}
                <button
                  onClick={() => toggleCourseCollapse(courseName)}
                  className={`w-full flex items-center justify-between p-4 ${color.bg} hover:opacity-90 transition-opacity`}
                >
                  <div className="flex items-center gap-3">
                    <div className={`w-8 h-8 rounded-lg ${color.icon} flex items-center justify-center`}>
                      <GraduationCap className="h-4 w-4 text-white" />
                    </div>
                    <div className="text-left">
                      <h3 className={`font-semibold ${color.text}`}>{courseName}</h3>
                      <p className="text-xs text-slate-500">{courseSubjects.length} subject{courseSubjects.length !== 1 ? 's' : ''}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="secondary" className="text-xs">{courseSubjects.length}</Badge>
                    {isCollapsed
                      ? <ChevronRight className={`h-5 w-5 ${color.text}`} />
                      : <ChevronDown className={`h-5 w-5 ${color.text}`} />}
                  </div>
                </button>

                {/* Subjects list */}
                {!isCollapsed && (
                  <div className="p-3 space-y-3">
                    {yearEntries.map(([year, yearSubjects]) => (
                      <div key={year}>
                        {Number(year) > 0 && (
                          <div className="flex items-center gap-2 mb-2">
                            <div className="h-px flex-1 bg-slate-200" />
                            <span className="text-xs font-medium text-slate-400 uppercase">Year {year}</span>
                            <div className="h-px flex-1 bg-slate-200" />
                          </div>
                        )}
                        <div className="space-y-1.5">
                          {(yearSubjects as any[]).map((s: any) => (
                            <div key={s.id} className="flex items-center justify-between p-3 border rounded-lg hover:bg-slate-50 transition-colors group">
                              <div className="min-w-0 flex-1">
                                <div className="font-medium text-sm">
                                  <span className={`${color.text} font-semibold`}>{s.subject_code}</span>
                                  <span className="text-slate-400 mx-1.5">—</span>
                                  <span className="text-slate-800">{s.subject_name}</span>
                                </div>
                                <div className="text-xs text-slate-500 mt-0.5">
                                  {s.units} units {s.semester ? `• ${s.semester} Semester` : ''}
                                </div>
                              </div>
                              <div className="flex gap-1.5 opacity-70 group-hover:opacity-100 transition-opacity">
                                <Button size="sm" variant="outline" className="h-8" onClick={() => {
                                  setEditingSubject(s);
                                  setEditForm({
                                    subject_code: s.subject_code || '', subject_name: s.subject_name || '',
                                    units: s.units || 3, course: s.course || '', year_level: s.year_level || 1, semester: s.semester || '1st',
                                  });
                                  setEditOpen(true);
                                }}><Edit className="h-3.5 w-3.5"/></Button>
                                <Button size="sm" variant="destructive" className="h-8" onClick={async () => {
                                  if (!confirm('Delete this subject?')) return;
                                  try { setLoading(true); await maintenanceService.deleteSubject(s.id); await load(); }
                                  catch (err: any) { setError(err.message || 'Failed to delete subject'); }
                                  finally { setLoading(false); }
                                }}><Trash2 className="h-3.5 w-3.5"/></Button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </Card>
            );
          })}
        </div>
      )}

      {/* ══════ Add Subject Modal ══════ */}
      {addOpen && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/40 z-50">
          <div className="bg-white p-6 rounded-xl shadow-2xl w-[500px]">
            <h3 className="text-lg font-semibold mb-4">Add Subject ({subjectType})</h3>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Code</Label><Input value={form.subject_code} onChange={(e: any) => setForm({ ...form, subject_code: e.target.value })} /></div>
              <div><Label>Name</Label><Input value={form.subject_name} onChange={(e: any) => setForm({ ...form, subject_name: e.target.value })} /></div>
              <div><Label>Units</Label><Input type="number" value={String(form.units)} onChange={(e: any) => setForm({ ...form, units: Number(e.target.value) })} /></div>
              <div>
                <Label>Program / Course</Label>
                <Select value={form.course} onValueChange={(v) => setForm({ ...form, course: v })}>
                  <SelectTrigger><SelectValue placeholder="Select program" /></SelectTrigger>
                  <SelectContent>
                    {['BSIT', 'BSCS', 'BSIS', 'ACT', ...(courseList.filter(c => !['BSIT','BSCS','BSIS','ACT'].includes(c)))].map(c => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Year Level</Label>
                <Select value={String(form.year_level)} onValueChange={(v) => setForm({ ...form, year_level: Number(v) })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {[1,2,3,4].map(y => <SelectItem key={y} value={String(y)}>Year {y}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Semester</Label>
                <Select value={form.semester} onValueChange={(v) => setForm({ ...form, semester: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>
                    {['1st','2nd','3rd'].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-4">
              <Button variant="outline" onClick={() => setAddOpen(false)}>Cancel</Button>
              <Button onClick={handleCreate}>Create</Button>
            </div>
          </div>
        </div>
      )}

      {/* ══════ Edit Subject Modal ══════ */}
      {editOpen && editingSubject && (
        <div className="fixed inset-0 flex items-center justify-center bg-black/40 z-50">
          <div className="bg-white p-6 rounded-xl shadow-2xl w-[500px]">
            <h3 className="text-lg font-semibold mb-4">Edit Subject ({editingSubject.subject_code})</h3>
            <div className="grid grid-cols-2 gap-3">
              <div><Label>Code</Label><Input value={editForm.subject_code} onChange={(e: any) => setEditForm({ ...editForm, subject_code: e.target.value })} /></div>
              <div><Label>Name</Label><Input value={editForm.subject_name} onChange={(e: any) => setEditForm({ ...editForm, subject_name: e.target.value })} /></div>
              <div><Label>Units</Label><Input type="number" value={String(editForm.units)} onChange={(e: any) => setEditForm({ ...editForm, units: Number(e.target.value) })} /></div>
              <div>
                <Label>Program / Course</Label>
                <Select value={editForm.course} onValueChange={(v) => setEditForm({ ...editForm, course: v })}>
                  <SelectTrigger><SelectValue placeholder="Select program" /></SelectTrigger>
                  <SelectContent>
                    {['BSIT', 'BSCS', 'BSIS', 'ACT', ...(courseList.filter(c => !['BSIT','BSCS','BSIS','ACT'].includes(c)))].map(c => (
                      <SelectItem key={c} value={c}>{c}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              <div>
                <Label>Year Level</Label>
                <Select value={String(editForm.year_level)} onValueChange={(v) => setEditForm({ ...editForm, year_level: Number(v) })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{[1,2,3,4].map(y => <SelectItem key={y} value={String(y)}>Year {y}</SelectItem>)}</SelectContent>
                </Select>
              </div>
              <div>
                <Label>Semester</Label>
                <Select value={editForm.semester} onValueChange={(v) => setEditForm({ ...editForm, semester: v })}>
                  <SelectTrigger><SelectValue /></SelectTrigger>
                  <SelectContent>{['1st','2nd','3rd'].map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent>
                </Select>
              </div>
            </div>
            <div className="flex gap-2 justify-end mt-4">
              <Button variant="outline" onClick={() => { setEditOpen(false); setEditingSubject(null); }}>Cancel</Button>
              <Button onClick={async () => {
                try { setLoading(true); await maintenanceService.updateSubject(editingSubject.id, editForm); setEditOpen(false); setEditingSubject(null); await load(); }
                catch (err: any) { setError(err.message || 'Failed to update subject'); }
                finally { setLoading(false); }
              }}>Save</Button>
            </div>
          </div>
        </div>
      )}


    </div>
  );
}
