-- Основная таблица записей чтения (по варианту 16)
CREATE TABLE IF NOT EXISTS reading_logs (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    book_title TEXT NOT NULL,
    pages_read INTEGER NOT NULL CHECK (pages_read > 0),
    date TEXT NOT NULL,
    notes TEXT NOT NULL DEFAULT ''
);

-- Вспомогательная таблица объёма книг для расчёта прогресс-бара
CREATE TABLE IF NOT EXISTS books (
    book_title TEXT PRIMARY KEY,
    total_pages INTEGER NOT NULL CHECK (total_pages > 0)
);

-- Индексы для ускорения выборок за период и группировки по книгам
CREATE INDEX IF NOT EXISTS idx_reading_logs_date ON reading_logs(date);
CREATE INDEX IF NOT EXISTS idx_reading_logs_book ON reading_logs(book_title);