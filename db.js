const fs = require('fs');
const path = require('path');
const { DatabaseSync } = require('node:sqlite');

const dbPath = path.join(__dirname, 'reading.db');
const schemaPath = path.join(__dirname, 'sql', 'schema.sql');
const seedPath = path.join(__dirname, 'sql', 'seed.sql');

const db = new DatabaseSync(dbPath);
const DEFAULT_BOOK_GOAL = 300;

// Инициализация схемы и тестовых данных при первом запуске
function initDatabase() {
    const schemaSql = fs.readFileSync(schemaPath, 'utf8');
    db.exec(schemaSql);

    const row = db.prepare('SELECT COUNT(*) AS count FROM reading_logs').get();
    if (Number(row.count) === 0) {
        const seedSql = fs.readFileSync(seedPath, 'utf8');
        db.exec(seedSql);
    }
}

initDatabase();

function formatLog(row) {
    if (!row) return null;
    return {
        id: Number(row.id),
        book_title: row.book_title,
        pages_read: Number(row.pages_read),
        date: row.date,
        notes: row.notes || '',
        total_pages: row.total_pages ? Number(row.total_pages) : null
    };
}

function getPeriodWhereClause(period) {
    if (period === 'week') {
        return "WHERE r.date >= date('now', 'localtime', '-6 days')";
    }
    if (period === 'month') {
        return "WHERE r.date >= date('now', 'localtime', '-29 days')";
    }
    return '';
}

// READ: записи за период (week / month / all) + сводная статистика
function getLogsByPeriod(period = 'month', searchQuery = '') {
    const normalizedPeriod = ['week', 'month', 'all'].includes(period) ? period : 'month';
    const whereClause = getPeriodWhereClause(normalizedPeriod);

    const logsStmt = db.prepare(`
        SELECT r.id, r.book_title, r.pages_read, r.date, r.notes, b.total_pages
        FROM reading_logs r
        LEFT JOIN books b ON b.book_title = r.book_title
        ${whereClause}
        ORDER BY r.date DESC, r.id DESC
    `);

    let logs = logsStmt.all().map(formatLog);

    // Сводная статистика за период через SQL-агрегацию
    const statsStmt = db.prepare(`
        SELECT
            COALESCE(SUM(r.pages_read), 0) AS total_pages,
            COUNT(r.id) AS sessions_count,
            COUNT(DISTINCT r.date) AS active_days
        FROM reading_logs r
        ${whereClause}
    `);
    const statsRow = statsStmt.get();
    const totalPages = Number(statsRow.total_pages);
    const sessionsCount = Number(statsRow.sessions_count);
    const activeDays = Number(statsRow.active_days);

    // Кириллица-безопасный поиск по названию книги
    const trimmedSearch = searchQuery.trim().toLowerCase();
    if (trimmedSearch !== '') {
        logs = logs.filter((item) => item.book_title.toLowerCase().includes(trimmedSearch));
    }

    return {
        period: normalizedPeriod,
        summary: {
            total_pages: totalPages,
            sessions_count: sessionsCount,
            active_days: activeDays,
            avg_pages: sessionsCount > 0 ? Math.round(totalPages / sessionsCount) : 0
        },
        logs
    };
}

// READ: одна запись по ID
function getLogById(id) {
    const stmt = db.prepare(`
        SELECT r.id, r.book_title, r.pages_read, r.date, r.notes, b.total_pages
        FROM reading_logs r
        LEFT JOIN books b ON b.book_title = r.book_title
        WHERE r.id = ?
    `);
    return formatLog(stmt.get(id));
}

// Сохранить или обновить объём книги в таблице books
function upsertBookGoal(bookTitle, totalPages) {
    const stmt = db.prepare(`
        INSERT INTO books (book_title, total_pages)
        VALUES (?, ?)
        ON CONFLICT(book_title) DO UPDATE SET total_pages = excluded.total_pages
    `);
    stmt.run(bookTitle, totalPages);
    return { book_title: bookTitle, total_pages: totalPages };
}

// CREATE: добавить запись чтения
function createLog({ book_title, pages_read, date, notes, total_pages }) {
    if (total_pages !== null && total_pages !== undefined) {
        upsertBookGoal(book_title, total_pages);
    }

    const stmt = db.prepare(`
        INSERT INTO reading_logs (book_title, pages_read, date, notes)
        VALUES (?, ?, ?, ?)
    `);
    const result = stmt.run(book_title, pages_read, date, notes);
    return getLogById(Number(result.lastInsertRowid));
}

// UPDATE: обновить запись чтения
function updateLog(id, { book_title, pages_read, date, notes, total_pages }) {
    const stmt = db.prepare(`
        UPDATE reading_logs
        SET book_title = ?, pages_read = ?, date = ?, notes = ?
        WHERE id = ?
    `);
    const result = stmt.run(book_title, pages_read, date, notes, id);
    if (result.changes === 0) {
        return null;
    }

    if (total_pages !== null && total_pages !== undefined) {
        upsertBookGoal(book_title, total_pages);
    }

    return getLogById(id);
}

// DELETE: удалить запись чтения
function deleteLog(id) {
    const stmt = db.prepare('DELETE FROM reading_logs WHERE id = ?');
    const result = stmt.run(id);
    return result.changes > 0;
}

// Агрегация прогресса по книгам (для прогресс-баров)
function getBooksProgress() {
    const stmt = db.prepare(`
        SELECT
            r.book_title,
            SUM(r.pages_read) AS pages_read_total,
            COUNT(r.id) AS sessions_count,
            MAX(r.date) AS last_date,
            b.total_pages
        FROM reading_logs r
        LEFT JOIN books b ON b.book_title = r.book_title
        GROUP BY r.book_title
        ORDER BY last_date DESC, pages_read_total DESC
    `);

    return stmt.all().map((row) => {
        const pagesReadTotal = Number(row.pages_read_total);
        const hasCustomGoal = row.total_pages !== null && row.total_pages !== undefined;
        const targetPages = hasCustomGoal ? Number(row.total_pages) : DEFAULT_BOOK_GOAL;
        const rawPercent = Math.round((pagesReadTotal / targetPages) * 100);

        return {
            book_title: row.book_title,
            pages_read_total: pagesReadTotal,
            total_pages: targetPages,
            has_custom_goal: hasCustomGoal,
            sessions_count: Number(row.sessions_count),
            last_date: row.last_date,
            progress_percent: Math.min(rawPercent, 100),
            is_completed: pagesReadTotal >= targetPages
        };
    });
}

// Данные для календаря чтения по выбранному месяцу (YYYY-MM)
function getCalendarMonth(monthStr) {
    const stmt = db.prepare(`
        SELECT r.id, r.book_title, r.pages_read, r.date, r.notes, b.total_pages
        FROM reading_logs r
        LEFT JOIN books b ON b.book_title = r.book_title
        WHERE strftime('%Y-%m', r.date) = ?
        ORDER BY r.date ASC, r.id DESC
    `);

    const logs = stmt.all(monthStr).map(formatLog);
    const days = {};
    let monthTotalPages = 0;

    for (const log of logs) {
        if (!days[log.date]) {
            days[log.date] = { total_pages: 0, logs: [] };
        }
        days[log.date].total_pages += log.pages_read;
        days[log.date].logs.push(log);
        monthTotalPages += log.pages_read;
    }

    return {
        month: monthStr,
        month_total_pages: monthTotalPages,
        active_days: Object.keys(days).length,
        days
    };
}

module.exports = {
    getLogsByPeriod,
    getLogById,
    createLog,
    updateLog,
    deleteLog,
    upsertBookGoal,
    getBooksProgress,
    getCalendarMonth
};