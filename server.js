const express = require('express');
const path = require('path');
const db = require('./db');

const app = express();
const PORT = 3002;

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));

// Обработка синтаксически некорректного JSON -> 400
app.use((err, req, res, next) => {
    if (err instanceof SyntaxError && err.status === 400 && 'body' in err) {
        return res.status(400).json({ error: 'Некорректный JSON в теле запроса' });
    }
    next(err);
});

function parseId(rawId) {
    if (!/^\d+$/.test(String(rawId))) return null;
    const id = Number(rawId);
    return Number.isSafeInteger(id) && id > 0 ? id : null;
}

function isValidDateString(value) {
    if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) {
        return false;
    }
    const [year, month, day] = value.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day));
    return (
        date.getUTCFullYear() === year &&
        date.getUTCMonth() === month - 1 &&
        date.getUTCDate() === day
    );
}

function parsePositiveInteger(raw) {
    if (typeof raw === 'string') {
        const trimmed = raw.trim();
        if (trimmed === '' || !/^-?\d+$/.test(trimmed)) return NaN;
        return Number(trimmed);
    }
    return raw;
}

function validateLogPayload(payload) {
    if (!payload || typeof payload !== 'object' || Array.isArray(payload)) {
        return { error: 'Тело запроса должно быть JSON-объектом' };
    }

    if (typeof payload.book_title !== 'string' || payload.book_title.trim() === '') {
        return { error: 'Поле book_title обязательно и не может быть пустым' };
    }
    const book_title = payload.book_title.trim();

    // Валидация страниц (> 0)
    const pages_read = parsePositiveInteger(payload.pages_read);
    if (typeof pages_read !== 'number' || !Number.isInteger(pages_read) || pages_read <= 0) {
        return { error: 'Количество прочитанных страниц (pages_read) должно быть целым числом больше 0' };
    }

    if (!isValidDateString(payload.date)) {
        return { error: 'Поле date должно быть корректной датой в формате ГГГГ-ММ-ДД' };
    }

    const rawNotes = payload.notes === undefined || payload.notes === null ? '' : payload.notes;
    if (typeof rawNotes !== 'string') {
        return { error: 'Поле notes должно быть строкой' };
    }
    const notes = rawNotes.trim();

    // Необязательное поле: объём книги (total_pages > 0)
    let total_pages = null;
    if (payload.total_pages !== undefined && payload.total_pages !== null && String(payload.total_pages).trim() !== '') {
        const parsedTotal = parsePositiveInteger(payload.total_pages);
        if (typeof parsedTotal !== 'number' || !Number.isInteger(parsedTotal) || parsedTotal <= 0) {
            return { error: 'Объём книги (total_pages) должен быть целым числом больше 0' };
        }
        total_pages = parsedTotal;
    }

    return {
        data: {
            book_title,
            pages_read,
            date: payload.date,
            notes,
            total_pages
        }
    };
}

// --- REST API: ЗАПИСИ ЧТЕНИЯ (/api/logs) ---

app.get('/api/logs', (req, res) => {
    try {
        const period = typeof req.query.period === 'string' ? req.query.period : 'month';
        const search = typeof req.query.book === 'string' ? req.query.book : '';
        const data = db.getLogsByPeriod(period, search);
        res.json(data);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при получении записей чтения' });
    }
});

app.get('/api/logs/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
        return res.status(400).json({ error: 'Некорректный ID записи' });
    }

    try {
        const log = db.getLogById(id);
        if (!log) {
            return res.status(404).json({ error: 'Запись не найдена' });
        }
        res.json(log);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при получении записи' });
    }
});

app.post('/api/logs', (req, res) => {
    const { data, error } = validateLogPayload(req.body);
    if (error) {
        return res.status(400).json({ error });
    }

    try {
        const created = db.createLog(data);
        res.status(201).json(created);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при сохранении записи' });
    }
});

app.put('/api/logs/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
        return res.status(400).json({ error: 'Некорректный ID записи' });
    }

    const { data, error } = validateLogPayload(req.body);
    if (error) {
        return res.status(400).json({ error });
    }

    try {
        const updated = db.updateLog(id, data);
        if (!updated) {
            return res.status(404).json({ error: 'Запись не найдена' });
        }
        res.json(updated);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при обновлении записи' });
    }
});

app.delete('/api/logs/:id', (req, res) => {
    const id = parseId(req.params.id);
    if (!id) {
        return res.status(400).json({ error: 'Некорректный ID записи' });
    }

    try {
        const deleted = db.deleteLog(id);
        if (!deleted) {
            return res.status(404).json({ error: 'Запись не найдена' });
        }
        res.json({ deleted: true, id });
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при удалении записи' });
    }
});

// --- REST API: ПРОГРЕСС ПО КНИГАМ (/api/books) ---

app.get('/api/books', (req, res) => {
    try {
        res.json(db.getBooksProgress());
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при получении прогресса по книгам' });
    }
});

app.put('/api/books', (req, res) => {
    const body = req.body;
    if (!body || typeof body.book_title !== 'string' || body.book_title.trim() === '') {
        return res.status(400).json({ error: 'Необходимо указать название книги (book_title)' });
    }
    const totalPages = parsePositiveInteger(body.total_pages);
    if (typeof totalPages !== 'number' || !Number.isInteger(totalPages) || totalPages <= 0) {
        return res.status(400).json({ error: 'Объём книги (total_pages) должен быть целым числом больше 0' });
    }

    try {
        const saved = db.upsertBookGoal(body.book_title.trim(), totalPages);
        res.json(saved);
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при обновлении объёма книги' });
    }
});

// --- REST API: КАЛЕНДАРЬ ЧТЕНИЯ (/api/calendar) ---

app.get('/api/calendar', (req, res) => {
    const now = new Date();
    const defaultMonth = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
    const month = typeof req.query.month === 'string' && /^\d{4}-\d{2}$/.test(req.query.month)
        ? req.query.month
        : defaultMonth;

    try {
        res.json(db.getCalendarMonth(month));
    } catch (err) {
        console.error(err);
        res.status(500).json({ error: 'Ошибка при загрузке календаря чтения' });
    }
});

app.listen(PORT, () => {
    console.log(`Сервер ЛР №8 (Трекер чтения книг) запущен: http://localhost:${PORT}`);
});