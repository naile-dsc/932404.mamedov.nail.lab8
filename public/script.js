document.addEventListener('DOMContentLoaded', () => {
    // Элементы шапки и статистики
    const themeToggle = document.getElementById('theme-toggle');
    const openCreateBtn = document.getElementById('open-create-btn');
    const testInvalidPagesBtn = document.getElementById('test-invalid-pages-btn');
    const periodButtons = document.querySelectorAll('.period-btn');

    const statPages = document.getElementById('stat-pages');
    const statSessions = document.getElementById('stat-sessions');
    const statDays = document.getElementById('stat-days');
    const statAvg = document.getElementById('stat-avg');

    // Табы
    const tabButtons = document.querySelectorAll('.tab-btn');
    const tabPanels = {
        logs: document.getElementById('panel-logs'),
        calendar: document.getElementById('panel-calendar'),
        books: document.getElementById('panel-books')
    };

    // Журнал
    const searchBookInput = document.getElementById('search-book-input');
    const logsList = document.getElementById('logs-list');
    const logsCount = document.getElementById('logs-count');

    // Календарь
    const calPrevBtn = document.getElementById('cal-prev-btn');
    const calNextBtn = document.getElementById('cal-next-btn');
    const calMonthLabel = document.getElementById('cal-month-label');
    const calMonthStats = document.getElementById('cal-month-stats');
    const calendarGrid = document.getElementById('calendar-grid');
    const calendarDayDetails = document.getElementById('calendar-day-details');

    // Книги
    const booksList = document.getElementById('books-list');
    const booksCount = document.getElementById('books-count');
    const booksDatalist = document.getElementById('books-datalist');

    // Модальное окно
    const modal = document.getElementById('log-modal');
    const modalTitle = document.getElementById('modal-title');
    const closeModalBtn = document.getElementById('close-modal-btn');
    const cancelModalBtn = document.getElementById('cancel-modal-btn');
    const logForm = document.getElementById('log-form');
    const fieldBook = document.getElementById('field-book');
    const fieldPages = document.getElementById('field-pages');
    const fieldDate = document.getElementById('field-date');
    const fieldTotalPages = document.getElementById('field-total-pages');
    const fieldNotes = document.getElementById('field-notes');
    const modalError = document.getElementById('modal-error');
    const toast = document.getElementById('toast');

    // Состояние приложения
    let currentPeriod = 'month';
    let editingLogId = null;
    let calendarDate = new Date();
    let selectedCalendarDay = null;
    let cachedBooks = [];
    let toastTimer = null;

    function getLocalTodayIso() {
        const d = new Date();
        return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    }

    function formatDisplayDate(iso) {
        const [y, m, d] = iso.split('-');
        return `${d}.${m}.${y}`;
    }

    function showToast(message, isError = false) {
        toast.textContent = message;
        toast.className = `toast ${isError ? 'is-error' : ''}`;
        clearTimeout(toastTimer);
        toastTimer = setTimeout(() => {
            toast.classList.add('hidden');
        }, 3200);
    }

    // Тема оформления
    if (localStorage.getItem('lab8-theme') === 'dark') {
        document.body.classList.add('dark-theme');
        themeToggle.textContent = 'Светлая тема';
    }

    themeToggle.addEventListener('click', () => {
        const isDark = document.body.classList.toggle('dark-theme');
        themeToggle.textContent = isDark ? 'Светлая тема' : 'Тёмная тема';
        localStorage.setItem('lab8-theme', isDark ? 'dark' : 'light');
    });

    // Переключение табов
    tabButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            const target = btn.dataset.tab;
            tabButtons.forEach((b) => {
                const active = b === btn;
                b.classList.toggle('is-active', active);
                b.setAttribute('aria-selected', String(active));
            });
            Object.entries(tabPanels).forEach(([key, panel]) => {
                panel.classList.toggle('hidden', key !== target);
            });
        });
    });

    // Переключение периода (неделя / месяц / всё время)
    periodButtons.forEach((btn) => {
        btn.addEventListener('click', () => {
            currentPeriod = btn.dataset.period;
            periodButtons.forEach((b) => b.classList.toggle('is-active', b === btn));
            loadLogs();
        });
    });

    // Поиск по книгам в журнале
    searchBookInput.addEventListener('input', () => {
        loadLogs();
    });

    // --- МОДАЛЬНОЕ ОКНО ---

    function openModal({ log = null, presetDate = null } = {}) {
        modalError.classList.add('hidden');
        modalError.textContent = '';

        if (log) {
            editingLogId = log.id;
            modalTitle.textContent = `Редактирование записи #${log.id}`;
            fieldBook.value = log.book_title;
            fieldPages.value = String(log.pages_read);
            fieldDate.value = log.date;
            fieldTotalPages.value = log.total_pages ? String(log.total_pages) : '';
            fieldNotes.value = log.notes || '';
        } else {
            editingLogId = null;
            modalTitle.textContent = 'Новая запись чтения';
            logForm.reset();
            fieldDate.value = presetDate || getLocalTodayIso();
        }

        modal.classList.remove('hidden');
        fieldBook.focus();
    }

    function closeModal() {
        modal.classList.add('hidden');
        editingLogId = null;
    }

    openCreateBtn.addEventListener('click', () => openModal());
    closeModalBtn.addEventListener('click', closeModal);
    cancelModalBtn.addEventListener('click', closeModal);

    modal.addEventListener('click', (event) => {
        if (event.target === modal) closeModal();
    });

    document.addEventListener('keydown', (event) => {
        if (event.key === 'Escape' && !modal.classList.contains('hidden')) {
            closeModal();
        }
    });

    // Автоподстановка объёма книги, если книга уже есть в БД
    fieldBook.addEventListener('change', () => {
        if (fieldTotalPages.value.trim() !== '') return;
        const found = cachedBooks.find(
            (b) => b.book_title.toLowerCase() === fieldBook.value.trim().toLowerCase()
        );
        if (found && found.has_custom_goal) {
            fieldTotalPages.value = String(found.total_pages);
        }
    });

    // --- ЗАГРУЗКА И ОТРИСОВКА ЖУРНАЛА ---

    async function loadLogs() {
        const params = new URLSearchParams({ period: currentPeriod });
        const query = searchBookInput.value.trim();
        if (query) params.set('book', query);

        try {
            const response = await fetch(`/api/logs?${params.toString()}`);
            const data = await response.json();
            if (!response.ok) {
                showToast(data.error || 'Ошибка загрузки записей', true);
                return;
            }

            statPages.textContent = String(data.summary.total_pages);
            statSessions.textContent = String(data.summary.sessions_count);
            statDays.textContent = String(data.summary.active_days);
            statAvg.textContent = `${data.summary.avg_pages} стр.`;

            renderLogs(data.logs);
        } catch {
            showToast('Нет связи с сервером', true);
        }
    }

    function renderLogs(logs) {
        logsList.replaceChildren();
        logsCount.textContent = `${logs.length} шт.`;

        if (logs.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'За выбранный период записей не найдено.';
            logsList.appendChild(empty);
            return;
        }

        logs.forEach((log) => {
            const card = document.createElement('article');
            card.className = 'log-card';

            const top = document.createElement('div');
            top.className = 'log-top';

            const title = document.createElement('h3');
            title.className = 'log-book';
            title.textContent = log.book_title;

            const meta = document.createElement('div');
            meta.className = 'log-meta';

            const pagesBadge = document.createElement('span');
            pagesBadge.className = 'badge badge-accent';
            pagesBadge.textContent = `+${log.pages_read} стр.`;

            const dateBadge = document.createElement('span');
            dateBadge.className = 'badge';
            dateBadge.textContent = formatDisplayDate(log.date);

            meta.append(pagesBadge, dateBadge);
            top.append(title, meta);
            card.appendChild(top);

            if (log.notes) {
                const notes = document.createElement('p');
                notes.className = 'log-notes';
                notes.textContent = log.notes;
                card.appendChild(notes);
            }

            const footer = document.createElement('div');
            footer.className = 'log-footer';

            const idSpan = document.createElement('span');
            idSpan.className = 'muted small';
            idSpan.textContent = `Запись #${log.id}`;

            const actions = document.createElement('div');
            actions.className = 'log-actions';

            const editBtn = document.createElement('button');
            editBtn.type = 'button';
            editBtn.className = 'btn-mini';
            editBtn.textContent = 'Изменить';
            editBtn.addEventListener('click', () => openModal({ log }));

            const delBtn = document.createElement('button');
            delBtn.type = 'button';
            delBtn.className = 'btn-mini btn-mini-del';
            delBtn.textContent = 'Удалить';
            delBtn.addEventListener('click', () => deleteLog(log.id));

            actions.append(editBtn, delBtn);
            footer.append(idSpan, actions);
            card.appendChild(footer);

            logsList.appendChild(card);
        });
    }

    // --- CREATE / UPDATE / DELETE ---

    logForm.addEventListener('submit', async (event) => {
        event.preventDefault();
        modalError.classList.add('hidden');

        const payload = {
            book_title: fieldBook.value,
            pages_read: fieldPages.value,
            date: fieldDate.value,
            notes: fieldNotes.value,
            total_pages: fieldTotalPages.value
        };

        const isEdit = editingLogId !== null;
        const url = isEdit ? `/api/logs/${editingLogId}` : '/api/logs';
        const method = isEdit ? 'PUT' : 'POST';

        try {
            const response = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(payload)
            });
            const data = await response.json();

            if (!response.ok) {
                modalError.textContent = `Ошибка ${response.status}: ${data.error}`;
                modalError.classList.remove('hidden');
                return;
            }

            closeModal();
            showToast(isEdit ? `Запись #${data.id} обновлена (200)` : `Запись #${data.id} добавлена (201)`);
            await refreshAllViews();
        } catch {
            modalError.textContent = 'Ошибка сети при обращении к серверу';
            modalError.classList.remove('hidden');
        }
    });

    async function deleteLog(id) {
        try {
            const response = await fetch(`/api/logs/${id}`, { method: 'DELETE' });
            const data = await response.json();
            if (!response.ok) {
                showToast(`Ошибка ${response.status}: ${data.error}`, true);
                return;
            }
            showToast(`Запись #${id} удалена (200)`);
            await refreshAllViews();
        } catch {
            showToast('Ошибка сети при удалении', true);
        }
    }

    // Быстрый тест серверной валидации pages_read <= 0 -> 400
    testInvalidPagesBtn.addEventListener('click', async () => {
        try {
            const response = await fetch('/api/logs', {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    book_title: 'Тест валидации',
                    pages_read: 0,
                    date: getLocalTodayIso(),
                    notes: 'Проверка правила pages > 0'
                })
            });
            const data = await response.json();
            showToast(`Ответ ${response.status}: ${data.error}`, !response.ok);
        } catch {
            showToast('Нет связи с сервером', true);
        }
    });

    // --- КАЛЕНДАРЬ ЧТЕНИЯ ---

    calPrevBtn.addEventListener('click', () => {
        calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() - 1, 1);
        selectedCalendarDay = null;
        loadCalendar();
    });

    calNextBtn.addEventListener('click', () => {
        calendarDate = new Date(calendarDate.getFullYear(), calendarDate.getMonth() + 1, 1);
        selectedCalendarDay = null;
        loadCalendar();
    });

    async function loadCalendar() {
        const year = calendarDate.getFullYear();
        const monthIndex = calendarDate.getMonth();
        const monthStr = `${year}-${String(monthIndex + 1).padStart(2, '0')}`;

        calMonthLabel.textContent = calendarDate.toLocaleDateString('ru-RU', {
            month: 'long',
            year: 'numeric'
        });

        try {
            const response = await fetch(`/api/calendar?month=${monthStr}`);
            const data = await response.json();
            if (!response.ok) return;

            calMonthStats.textContent = `${data.month_total_pages} стр. · ${data.active_days} дн.`;
            renderCalendarGrid(year, monthIndex, data.days);
        } catch {
            showToast('Не удалось загрузить календарь', true);
        }
    }

    function renderCalendarGrid(year, monthIndex, daysMap) {
        calendarGrid.replaceChildren();
        const firstDay = new Date(year, monthIndex, 1);
        const startOffset = (firstDay.getDay() + 6) % 7; // Пн = 0 ... Вс = 6
        const totalDays = new Date(year, monthIndex + 1, 0).getDate();
        const todayIso = getLocalTodayIso();

        for (let i = 0; i < startOffset; i += 1) {
            const empty = document.createElement('div');
            empty.className = 'cal-cell is-empty';
            calendarGrid.appendChild(empty);
        }

        for (let day = 1; day <= totalDays; day += 1) {
            const iso = `${year}-${String(monthIndex + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
            const dayInfo = daysMap[iso];
            const pages = dayInfo ? dayInfo.total_pages : 0;

            const cell = document.createElement('button');
            cell.type = 'button';
            cell.className = 'cal-cell';

            if (pages > 0 && pages < 30) cell.classList.add('heat-1');
            else if (pages >= 30 && pages < 60) cell.classList.add('heat-2');
            else if (pages >= 60) cell.classList.add('heat-3');

            if (iso === todayIso) cell.classList.add('is-today');
            if (iso === selectedCalendarDay) cell.classList.add('is-selected');

            const numEl = document.createElement('span');
            numEl.className = 'cal-day-num';
            numEl.textContent = String(day);

            const pagesEl = document.createElement('span');
            pagesEl.className = 'cal-day-pages';
            pagesEl.textContent = pages > 0 ? `${pages} стр.` : '';

            cell.append(numEl, pagesEl);
            cell.addEventListener('click', () => {
                selectedCalendarDay = iso;
                renderCalendarGrid(year, monthIndex, daysMap);
                renderCalendarDayDetails(iso, dayInfo);
            });

            calendarGrid.appendChild(cell);
        }

        if (selectedCalendarDay && selectedCalendarDay.startsWith(`${year}-${String(monthIndex + 1).padStart(2, '0')}`)) {
            renderCalendarDayDetails(selectedCalendarDay, daysMap[selectedCalendarDay]);
        } else {
            calendarDayDetails.replaceChildren();
            const hint = document.createElement('p');
            hint.className = 'muted';
            hint.textContent = 'Нажмите на любой день в календаре, чтобы посмотреть сессии чтения или добавить запись на эту дату.';
            calendarDayDetails.appendChild(hint);
        }
    }

    function renderCalendarDayDetails(iso, dayInfo) {
        calendarDayDetails.replaceChildren();

        const head = document.createElement('div');
        head.className = 'day-details-head';

        const title = document.createElement('strong');
        title.textContent = dayInfo
            ? `${formatDisplayDate(iso)} — прочитано ${dayInfo.total_pages} стр.`
            : `${formatDisplayDate(iso)} — записей нет`;

        const addBtn = document.createElement('button');
        addBtn.type = 'button';
        addBtn.className = 'btn-outline';
        addBtn.textContent = '+ Запись на эту дату';
        addBtn.addEventListener('click', () => openModal({ presetDate: iso }));

        head.append(title, addBtn);
        calendarDayDetails.appendChild(head);

        if (!dayInfo) return;

        dayInfo.logs.forEach((log) => {
            const item = document.createElement('div');
            item.className = 'log-card';

            const line = document.createElement('div');
            line.className = 'log-top';

            const name = document.createElement('strong');
            name.textContent = log.book_title;

            const badge = document.createElement('span');
            badge.className = 'badge badge-accent';
            badge.textContent = `+${log.pages_read} стр.`;

            line.append(name, badge);
            item.appendChild(line);

            if (log.notes) {
                const notes = document.createElement('p');
                notes.className = 'muted small';
                notes.textContent = log.notes;
                item.appendChild(notes);
            }

            calendarDayDetails.appendChild(item);
        });
    }

    // --- ПРОГРЕСС ПО КНИГАМ ---

    async function loadBooks() {
        try {
            const response = await fetch('/api/books');
            const books = await response.json();
            if (!response.ok) return;

            cachedBooks = books;
            renderBooksDatalist(books);
            renderBooksProgress(books);
        } catch {
            showToast('Не удалось загрузить прогресс по книгам', true);
        }
    }

    function renderBooksDatalist(books) {
        booksDatalist.replaceChildren();
        books.forEach((book) => {
            const opt = document.createElement('option');
            opt.value = book.book_title;
            booksDatalist.appendChild(opt);
        });
    }

    function renderBooksProgress(books) {
        booksList.replaceChildren();
        booksCount.textContent = `${books.length} книг`;

        if (books.length === 0) {
            const empty = document.createElement('div');
            empty.className = 'empty-state';
            empty.textContent = 'Добавьте первую запись чтения, чтобы увидеть прогресс по книгам.';
            booksList.appendChild(empty);
            return;
        }

        books.forEach((book) => {
            const card = document.createElement('article');
            card.className = 'book-card';

            const top = document.createElement('div');
            top.className = 'book-top';

            const name = document.createElement('h3');
            name.className = 'book-name';
            name.textContent = book.book_title;

            const percentBadge = document.createElement('span');
            percentBadge.className = `badge ${book.is_completed ? 'badge-ok' : 'badge-accent'}`;
            percentBadge.textContent = book.is_completed ? 'Прочитана (100%)' : `${book.progress_percent}%`;

            top.append(name, percentBadge);

            const track = document.createElement('div');
            track.className = 'progress-track';
            track.setAttribute('role', 'progressbar');
            track.setAttribute('aria-label', `Прогресс по книге ${book.book_title}`);
            track.setAttribute('aria-valuemin', '0');
            track.setAttribute('aria-valuemax', '100');
            track.setAttribute('aria-valuenow', String(book.progress_percent));

            const fill = document.createElement('div');
            fill.className = `progress-fill ${book.is_completed ? 'is-done' : ''}`;
            fill.style.width = `${book.progress_percent}%`;
            track.appendChild(fill);

            const meta = document.createElement('div');
            meta.className = 'book-meta';

            const pagesText = document.createElement('span');
            pagesText.textContent = `${book.pages_read_total} / ${book.total_pages} стр.`;

            const sessionsText = document.createElement('span');
            sessionsText.textContent = `Сессий: ${book.sessions_count} · Последняя: ${formatDisplayDate(book.last_date)}`;

            meta.append(pagesText, sessionsText);

            // Форма изменения объёма книги
            const goalForm = document.createElement('form');
            goalForm.className = 'goal-form';
            goalForm.noValidate = true;

            const goalLabel = document.createElement('span');
            goalLabel.className = 'muted small';
            goalLabel.textContent = 'Всего стр.:';

            const goalInput = document.createElement('input');
            goalInput.type = 'text';
            goalInput.inputMode = 'numeric';
            goalInput.value = String(book.total_pages);
            goalInput.setAttribute('aria-label', `Объём книги ${book.book_title}`);

            const goalBtn = document.createElement('button');
            goalBtn.type = 'submit';
            goalBtn.className = 'btn-mini';
            goalBtn.textContent = 'Обновить';

            goalForm.addEventListener('submit', async (event) => {
                event.preventDefault();
                const response = await fetch('/api/books', {
                    method: 'PUT',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        book_title: book.book_title,
                        total_pages: goalInput.value
                    })
                });
                const data = await response.json();
                if (!response.ok) {
                    showToast(`Ошибка ${response.status}: ${data.error}`, true);
                    return;
                }
                showToast(`Объём книги «${book.book_title}» обновлён (${data.total_pages} стр.)`);
                await loadBooks();
            });

            goalForm.append(goalLabel, goalInput, goalBtn);
            card.append(top, track, meta, goalForm);
            booksList.appendChild(card);
        });
    }

    async function refreshAllViews() {
        await Promise.all([loadLogs(), loadCalendar(), loadBooks()]);
    }

    refreshAllViews();
});