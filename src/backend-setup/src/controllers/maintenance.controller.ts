import { Response } from 'express';
import { query, run } from '../database/connection';
import { AuthRequest } from '../middleware/auth.middleware';

// Get active school year and semester (public — needed by students)
export const getActivePeriod = async (req: AuthRequest, res: Response) => {
  try {
    const schoolYear = await query(
      'SELECT * FROM school_years WHERE is_active = 1 LIMIT 1'
    );
    const semester = await query(
      `SELECT s.* FROM semesters s 
       JOIN school_years sy ON s.school_year_id = sy.id 
       WHERE sy.is_active = 1 AND s.is_active = 1 LIMIT 1`
    );

    const sy = schoolYear[0] || null;
    const sem = semester[0] || null;

    // Convert semester_number to enrollment format ('1st', '2nd', '3rd')
    let semesterLabel = '';
    if (sem) {
      if (sem.semester_number === 1) semesterLabel = '1st';
      else if (sem.semester_number === 2) semesterLabel = '2nd';
      else if (sem.semester_number === 3) semesterLabel = '3rd';
    }

    res.json({
      success: true,
      data: {
        school_year: sy?.school_year || '',
        semester: semesterLabel,
        semester_name: sem?.semester_name || '',
        enrollment_start: sy?.enrollment_start || '',
        enrollment_end: sy?.enrollment_end || '',
      }
    });
  } catch (error) {
    console.error('Get active period error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Activate a specific semester for a school year (updates DB)
export const activateSemester = async (req: AuthRequest, res: Response) => {
  try {
    const { school_year_id, semester_number } = req.body;
    if (!school_year_id || !semester_number) {
      return res.status(400).json({ success: false, message: 'school_year_id and semester_number are required' });
    }

    // Also activate the parent school year (deactivate all others first)
    await run('UPDATE school_years SET is_active = 0 WHERE id != ?', [school_year_id]);
    await run('UPDATE school_years SET is_active = 1, updated_at = datetime(\'now\') WHERE id = ?', [school_year_id]);

    // Deactivate ALL semesters for this school year
    await run(
      'UPDATE semesters SET is_active = 0, updated_at = datetime(\'now\') WHERE school_year_id = ?',
      [school_year_id]
    );

    // Ensure the semester row exists (upsert) — in case it was never seeded
    const semesterNames: Record<number, string> = { 1: '1st Semester', 2: '2nd Semester', 3: '3rd Semester' };
    await run(
      `INSERT OR IGNORE INTO semesters (school_year_id, semester_number, semester_name, is_active) VALUES (?, ?, ?, 0)`,
      [school_year_id, semester_number, semesterNames[semester_number] || `Semester ${semester_number}`]
    );

    // Activate the chosen semester
    await run(
      'UPDATE semesters SET is_active = 1, updated_at = datetime(\'now\') WHERE school_year_id = ? AND semester_number = ?',
      [school_year_id, semester_number]
    );

    res.json({ success: true, message: 'Semester activated successfully' });
  } catch (error) {
    console.error('Activate semester error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Sections Management
export const getAllSections = async (req: AuthRequest, res: Response) => {
  try {
    const { course, year_level, school_year, semester, status } = req.query;

    let sql = `
      SELECT s.*, f.first_name || ' ' || f.last_name as adviser_name,
        (SELECT COUNT(DISTINCT e.student_id) FROM enrollments e 
         JOIN enrollment_subjects es ON e.id = es.enrollment_id
         WHERE e.status IN ('For Subject Selection', 'For Payment', 'For Registrar Assessment', 'Enrolled')
         AND EXISTS (SELECT 1 FROM students st WHERE st.id = e.student_id AND st.section = s.id)) as current_enrollment
      FROM sections s
      LEFT JOIN faculty f ON s.adviser_id = f.id
      WHERE 1=1
    `;
    const params: any[] = [];

    if (course) {
      sql += ' AND s.course = ?';
      params.push(course);
    }
    if (year_level) {
      sql += ' AND s.year_level = ?';
      params.push(year_level);
    }
    if (school_year) {
      sql += ' AND s.school_year = ?';
      params.push(school_year);
    }
    if (semester) {
      sql += ' AND s.semester = ?';
      params.push(semester);
    }
    if (status) {
      sql += ' AND s.status = ?';
      params.push(status);
    }

    sql += ' ORDER BY s.section_code';

    const sections = await query(sql, params);

    res.json({
      success: true,
      data: sections
    });
  } catch (error) {
    console.error('Get all sections error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

export const createSection = async (req: AuthRequest, res: Response) => {
  try {
    const {
      section_code,
      section_name,
      course,
      year_level,
      school_year,
      semester,
      capacity,
      adviser_id
    } = req.body;

    const result = await run(
      `INSERT INTO sections 
        (section_code, section_name, course, year_level, school_year, semester, capacity, adviser_id)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [section_code, section_name, course, year_level, school_year, semester, capacity || 50, adviser_id || null]
    );

    res.status(201).json({
      success: true,
      message: 'Section created successfully',
      data: { id: result.lastInsertRowid }
    });
  } catch (error: any) {
    console.error('Create section error:', error);
    res.status(500).json({
      success: false,
      message: error.message?.includes('UNIQUE') ? 'Section code already exists' : 'Server error'
    });
  }
};

export const updateSection = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const {
      section_code,
      section_name,
      course,
      year_level,
      school_year,
      semester,
      capacity,
      adviser_id,
      status
    } = req.body;

    await run(
      `UPDATE sections SET 
        section_code = ?, section_name = ?, course = ?, year_level = ?,
        school_year = ?, semester = ?, capacity = ?, adviser_id = ?, status = ?,
        updated_at = datetime('now')
      WHERE id = ?`,
      [section_code, section_name, course, year_level, school_year, semester, capacity, adviser_id, status, id]
    );

    res.json({
      success: true,
      message: 'Section updated successfully'
    });
  } catch (error) {
    console.error('Update section error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

export const deleteSection = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    await run('DELETE FROM sections WHERE id = ?', [id]);

    res.json({
      success: true,
      message: 'Section deleted successfully'
    });
  } catch (error) {
    console.error('Delete section error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// School Years Management
export const getAllSchoolYears = async (req: AuthRequest, res: Response) => {
  try {
    const schoolYears = await query(
      'SELECT * FROM school_years ORDER BY school_year DESC'
    );

    // Attach active semester info for each school year
    for (const sy of schoolYears as any[]) {
      const activeSem = await query(
        'SELECT * FROM semesters WHERE school_year_id = ? AND is_active = 1 LIMIT 1',
        [sy.id]
      );
      const sem = (activeSem as any[])[0] || null;
      if (sem) {
        const labels: Record<number, string> = { 1: '1st', 2: '2nd', 3: '3rd' };
        sy.active_semester = labels[sem.semester_number] || null;
      } else {
        sy.active_semester = null;
      }
    }

    res.json({
      success: true,
      data: schoolYears
    });
  } catch (error) {
    console.error('Get all school years error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

export const createSchoolYear = async (req: AuthRequest, res: Response) => {
  try {
    const {
      school_year,
      start_date,
      end_date,
      enrollment_start,
      enrollment_end,
      is_active
    } = req.body;

    // If setting as active, deactivate others
    if (is_active) {
      await run('UPDATE school_years SET is_active = 0');
    }

    const result = await run(
      `INSERT INTO school_years 
        (school_year, start_date, end_date, enrollment_start, enrollment_end, is_active)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [school_year, start_date, end_date, enrollment_start, enrollment_end, is_active ? 1 : 0]
    );

    const newSchoolYearId = result.lastInsertRowid;

    // Auto-create 3 semester rows for the new school year
    await run(
      `INSERT OR IGNORE INTO semesters (school_year_id, semester_number, semester_name, is_active) VALUES (?, 1, '1st Semester', 0)`,
      [newSchoolYearId]
    );
    await run(
      `INSERT OR IGNORE INTO semesters (school_year_id, semester_number, semester_name, is_active) VALUES (?, 2, '2nd Semester', 0)`,
      [newSchoolYearId]
    );
    await run(
      `INSERT OR IGNORE INTO semesters (school_year_id, semester_number, semester_name, is_active) VALUES (?, 3, '3rd Semester', 0)`,
      [newSchoolYearId]
    );

    // If this school year is active, also activate its 1st semester by default
    if (is_active) {
      await run(
        'UPDATE semesters SET is_active = 1 WHERE school_year_id = ? AND semester_number = 1',
        [newSchoolYearId]
      );
    }

    res.status(201).json({
      success: true,
      message: 'School year created successfully',
      data: { id: newSchoolYearId }
    });
  } catch (error: any) {
    console.error('Create school year error:', error);
    res.status(500).json({
      success: false,
      message: error.message?.includes('UNIQUE') ? 'School year already exists' : 'Server error'
    });
  }
};

export const updateSchoolYear = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const {
      school_year,
      start_date,
      end_date,
      enrollment_start,
      enrollment_end,
      is_active
    } = req.body;

    // If setting as active, deactivate others
    if (is_active) {
      await run('UPDATE school_years SET is_active = 0 WHERE id != ?', [id]);
    }

    await run(
      `UPDATE school_years SET 
        school_year = ?, start_date = ?, end_date = ?,
        enrollment_start = ?, enrollment_end = ?, is_active = ?,
        updated_at = datetime('now')
      WHERE id = ?`,
      [school_year, start_date, end_date, enrollment_start, enrollment_end, is_active ? 1 : 0, id]
    );

    // Ensure semester rows exist for this school year
    await run(`INSERT OR IGNORE INTO semesters (school_year_id, semester_number, semester_name, is_active) VALUES (?, 1, '1st Semester', 0)`, [id]);
    await run(`INSERT OR IGNORE INTO semesters (school_year_id, semester_number, semester_name, is_active) VALUES (?, 2, '2nd Semester', 0)`, [id]);
    await run(`INSERT OR IGNORE INTO semesters (school_year_id, semester_number, semester_name, is_active) VALUES (?, 3, '3rd Semester', 0)`, [id]);

    // If this school year is being activated and no semester is active, activate the 1st by default
    if (is_active) {
      const activeSems = await query('SELECT id FROM semesters WHERE school_year_id = ? AND is_active = 1', [id]);
      if ((activeSems as any[]).length === 0) {
        await run('UPDATE semesters SET is_active = 1 WHERE school_year_id = ? AND semester_number = 1', [id]);
      }
    }

    res.json({
      success: true,
      message: 'School year updated successfully'
    });
  } catch (error) {
    console.error('Update school year error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

export const deleteSchoolYear = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    await run('DELETE FROM school_years WHERE id = ?', [id]);

    res.json({
      success: true,
      message: 'School year deleted successfully'
    });
  } catch (error) {
    console.error('Delete school year error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Subjects Management (SHS and College)
export const getAllSubjectsByType = async (req: AuthRequest, res: Response) => {
  try {
    const { subject_type, course, year_level, semester } = req.query;

    let sql = 'SELECT * FROM subjects WHERE 1=1';
    const params: any[] = [];

    if (subject_type) {
      sql += ' AND subject_type = ?';
      params.push(subject_type);
    }
    if (course) {
      sql += ' AND course = ?';
      params.push(course);
    }
    if (year_level) {
      sql += ' AND year_level = ?';
      params.push(year_level);
    }
    if (semester) {
      sql += ' AND semester = ?';
      params.push(semester);
    }

    sql += ' ORDER BY subject_code';

    const subjects = await query(sql, params);

    res.json({
      success: true,
      data: subjects
    });
  } catch (error) {
    console.error('Get subjects by type error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

export const createSubject = async (req: AuthRequest, res: Response) => {
  try {
    const {
      subject_code,
      subject_name,
      description,
      units,
      course,
      year_level,
      semester,
      subject_type
    } = req.body;

    const result = await run(
      `INSERT INTO subjects 
        (subject_code, subject_name, description, units, course, year_level, semester, subject_type)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [subject_code, subject_name, description || null, units, course || null, year_level || null, semester || null, subject_type || 'College']
    );

    res.status(201).json({
      success: true,
      message: 'Subject created successfully',
      data: { id: result.lastInsertRowid }
    });
  } catch (error: any) {
    console.error('Create subject error:', error);
    res.status(500).json({
      success: false,
      message: error.message?.includes('UNIQUE') ? 'Subject code already exists' : 'Server error'
    });
  }
};

export const updateSubject = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;
    const {
      subject_code,
      subject_name,
      description,
      units,
      course,
      year_level,
      semester,
      subject_type,
      is_active
    } = req.body;

    await run(
      `UPDATE subjects SET 
        subject_code = ?, subject_name = ?, description = ?, units = ?,
        course = ?, year_level = ?, semester = ?, subject_type = ?, is_active = ?,
        updated_at = datetime('now')
      WHERE id = ?`,
      [subject_code, subject_name, description, units, course, year_level, semester, subject_type, is_active ? 1 : 0, id]
    );

    res.json({
      success: true,
      message: 'Subject updated successfully'
    });
  } catch (error) {
    console.error('Update subject error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

export const deleteSubject = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params;

    await run('DELETE FROM subjects WHERE id = ?', [id]);

    res.json({
      success: true,
      message: 'Subject deleted successfully'
    });
  } catch (error) {
    console.error('Delete subject error:', error);
    res.status(500).json({
      success: false,
      message: 'Server error'
    });
  }
};

// Subject Schedules Management
export const getSubjectSchedules = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params; // subject id
    const schedules = await query(
      'SELECT * FROM subject_schedules WHERE subject_id = ? AND is_active = 1 ORDER BY id',
      [id]
    );

    res.json({ success: true, data: schedules });
  } catch (error) {
    console.error('Get subject schedules error:', error);
    // If the schedules table is missing (older DB), return empty list instead of 500
    const msg = String((error as any)?.message ?? error ?? '').toLowerCase();
    if (msg.includes('no such table') || msg.includes('no such column')) {
      return res.json({ success: true, data: [] });
    }
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const createSubjectSchedule = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params; // subject id
    let { day_time, day, start_time, end_time, room, instructor, capacity } = req.body;

    // Auto-generate day_time from structured fields if provided
    if (day && start_time && end_time) {
      day_time = `${day} ${start_time}-${end_time}`;
    }
    if (!day_time) {
      return res.status(400).json({ success: false, message: 'Schedule time is required' });
    }

    try {
      const result = await run(
        `INSERT INTO subject_schedules (subject_id, day_time, day, start_time, end_time, room, instructor, capacity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [id, day_time, day || null, start_time || null, end_time || null, room || null, instructor || null, capacity || 0]
      );

      return res.status(201).json({ success: true, message: 'Schedule created', data: { id: result.lastInsertRowid } });
    } catch (innerErr) {
      console.error('Insert schedule failed, attempting to create table if missing:', innerErr);
      const msg = String((innerErr as any)?.message ?? innerErr ?? '').toLowerCase();
      if (msg.includes('no such table') || msg.includes('no such column')) {
        // create the table and retry
        try {
          await run(`
            CREATE TABLE IF NOT EXISTS subject_schedules (
              id INTEGER PRIMARY KEY AUTOINCREMENT,
              subject_id INTEGER NOT NULL,
              day_time TEXT NOT NULL,
              room TEXT,
              instructor TEXT,
              capacity INTEGER DEFAULT 0,
              is_active INTEGER DEFAULT 1,
              created_at TEXT DEFAULT (datetime('now')),
              updated_at TEXT DEFAULT (datetime('now')),
              FOREIGN KEY (subject_id) REFERENCES subjects(id) ON DELETE CASCADE
            )
          `);
          // retry insert
          const retry = await run(
            `INSERT INTO subject_schedules (subject_id, day_time, day, start_time, end_time, room, instructor, capacity) VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            [id, day_time, day || null, start_time || null, end_time || null, room || null, instructor || null, capacity || 0]
          );
          return res.status(201).json({ success: true, message: 'Schedule created', data: { id: retry.lastInsertRowid } });
        } catch (retryErr) {
          console.error('Retry insert after creating table failed:', retryErr);
          return res.status(500).json({ success: false, message: 'Server error' });
        }
      }
      return res.status(500).json({ success: false, message: 'Server error' });
    }
  } catch (error) {
    console.error('Create schedule error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const updateSubjectSchedule = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params; // schedule id
    let { day_time, day, start_time, end_time, room, instructor, capacity, is_active } = req.body;

    // Auto-generate day_time from structured fields if provided
    if (day && start_time && end_time) {
      day_time = `${day} ${start_time}-${end_time}`;
    }

    await run(
      `UPDATE subject_schedules SET day_time = ?, day = ?, start_time = ?, end_time = ?, room = ?, instructor = ?, capacity = ?, is_active = ?, updated_at = datetime('now') WHERE id = ?`,
      [day_time, day || null, start_time || null, end_time || null, room || null, instructor || null, capacity || 0, is_active ? 1 : 0, id]
    );

    res.json({ success: true, message: 'Schedule updated' });
  } catch (error) {
    console.error('Update schedule error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

export const deleteSubjectSchedule = async (req: AuthRequest, res: Response) => {
  try {
    const { id } = req.params; // schedule id
    // Soft-delete: mark as inactive
    await run('UPDATE subject_schedules SET is_active = 0, updated_at = datetime(\'now\') WHERE id = ?', [id]);

    res.json({ success: true, message: 'Schedule removed' });
  } catch (error) {
    console.error('Delete schedule error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};

// Debug: list all subject schedules
export const getAllSchedules = async (req: AuthRequest, res: Response) => {
  try {
    const schedules = await query('SELECT * FROM subject_schedules ORDER BY subject_id, id');
    res.json({ success: true, data: schedules });
  } catch (error) {
    console.error('Get all schedules error:', error);
    res.status(500).json({ success: false, message: 'Server error' });
  }
};
