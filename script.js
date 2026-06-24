// ═══════════════════════════════════════════════════════
//  DATA LAYER (localStorage)
// ═══════════════════════════════════════════════════════

const DB = {
    get(key, fallback) {
        try {
            const raw = localStorage.getItem('exam_' + key);
            return raw ? JSON.parse(raw) : fallback;
        } catch { return fallback; }
    },
    set(key, value) {
        localStorage.setItem('exam_' + key, JSON.stringify(value));
    },
    getUsers() { return this.get('users', []); },
    setUsers(u) { this.set('users', u); },
    getExams() { return this.get('exams', []); },
    setExams(e) { this.set('exams', e); },
    getResults() { return this.get('results', []); },
    setResults(r) { this.set('results', r); },
    getCurrentUser() { return this.get('currentUser', null); },
    setCurrentUser(u) { this.set('currentUser', u); },
    getAutoSave(key) { return this.get('autosave_' + key, null); },
    setAutoSave(key, data) { this.set('autosave_' + key, data); },
    clearAutoSave(key) { localStorage.removeItem('exam_autosave_' + key); },
    getQuestionBank() { return this.get('questionBank', []); },
    setQuestionBank(q) { this.set('questionBank', q); },
};

// ─── Helpers ───
function uid() { return Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 6); }

function toast(msg, type = 'info') {
    const el = document.getElementById('toast');
    el.textContent = msg;
    el.className = 'toast ' + type + ' show';
    clearTimeout(el._hide);
    el._hide = setTimeout(() => el.classList.remove('show'), 3000);
}

function formatTime(sec) {
    const m = String(Math.floor(sec / 60)).padStart(2, '0');
    const s = String(sec % 60).padStart(2, '0');
    return m + ':' + s;
}

function escHtml(str) {
    if (!str) return '';
    return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;').replace(/'/g, '&#039;');
}

function getExamStatus(exam) {
    const now = new Date();
    const start = exam.startDate ? new Date(exam.startDate) : null;
    const end = exam.endDate ? new Date(exam.endDate) : null;
    if (start && now < start) return { label: '📅 Upcoming', class: 'upcoming' };
    if (end && now > end) return { label: '⏰ Expired', class: 'expired' };
    if (start && end && now >= start && now <= end) return { label: '✅ Active', class: 'active' };
    return { label: '✅ Active', class: 'active' };
}

function getDifficultyLabel(diff) {
    const labels = { easy: '🟢 Easy', medium: '🟡 Medium', hard: '🔴 Hard' };
    return labels[diff] || '🟡 Medium';
}

// ─── Init default admin & sample exam ───
(function initDB() {
    const users = DB.getUsers();
    if (!users.find(u => u.email === 'admin@example.com')) {
        users.push({ id: uid(), name: 'Admin', email: 'admin@example.com', password: 'admin123', role: 'admin' });
        DB.setUsers(users);
    }
    if (!users.find(u => u.email === 'student@example.com')) {
        users.push({ id: uid(), name: 'Demo Student', email: 'student@example.com', password: 'student123', role: 'student' });
        DB.setUsers(users);
    }
    const exams = DB.getExams();
    if (exams.length === 0) {
        const now = new Date();
        const start = new Date(now.getTime() - 24*60*60*1000);
        const end = new Date(now.getTime() + 7*24*60*60*1000);
        exams.push({
            id: uid(),
            title: 'Sample Exam',
            description: 'A demo exam for students',
            duration: 10,
            allowedAttempts: 2,
            passingScore: 50,
            allowedStudents: ['student@example.com'],
            startDate: start.toISOString(),
            endDate: end.toISOString(),
            questions: [
                { id: uid(), text: 'What is 2+2?', options: ['3', '4', '5', '6'], correctAnswer: 'B', difficulty: 'easy', tags: ['math'] },
                { id: uid(), text: 'What is the capital of France?', options: ['London', 'Paris', 'Berlin', 'Madrid'], correctAnswer: 'B', difficulty: 'medium', tags: ['geography'] }
            ],
            createdBy: users[0].id,
            createdAt: new Date().toISOString()
        });
        DB.setExams(exams);
    }
    
    // Init question bank
    const bank = DB.getQuestionBank();
    if (bank.length === 0) {
        DB.setQuestionBank([
            { id: uid(), text: 'What is 2+2?', options: ['3', '4', '5', '6'], correctAnswer: 'B', difficulty: 'easy', tags: ['math'], createdAt: new Date().toISOString() },
            { id: uid(), text: 'What is the capital of France?', options: ['London', 'Paris', 'Berlin', 'Madrid'], correctAnswer: 'B', difficulty: 'medium', tags: ['geography'], createdAt: new Date().toISOString() },
            { id: uid(), text: 'What is the chemical symbol for water?', options: ['H2O', 'CO2', 'NaCl', 'O2'], correctAnswer: 'A', difficulty: 'easy', tags: ['chemistry'], createdAt: new Date().toISOString() }
        ]);
    }
})();

// ═══════════════════════════════════════════════════════
//  ROUTER / STATE
// ═══════════════════════════════════════════════════════

let currentUser = DB.getCurrentUser();
let currentExamId = null;
let activeExam = null;
let examTimerInterval = null;
let examTimeLeft = 0;
let resultBackTarget = 'student';
let autoSaveInterval = null;

function navigate(page) {
    const pages = ['page-login', 'page-register', 'page-admin', 'page-student', 'page-exam', 'page-review', 'page-result'];
    pages.forEach(id => {
        document.getElementById(id).classList.toggle('hidden', id !== page);
    });
    renderHeader();
}

function renderHeader() {
    const el = document.getElementById('userInfo');
    if (!currentUser) { el.innerHTML = ''; return; }
    el.innerHTML = `
        <span class="role-badge">${currentUser.role}</span>
        <span class="user-name">${currentUser.name}</span>
        <button class="btn-logout" id="btnLogout">Logout</button>
    `;
    document.getElementById('btnLogout')?.addEventListener('click', logout);
}

function logout() {
    if (examTimerInterval) { clearInterval(examTimerInterval); examTimerInterval = null; }
    if (autoSaveInterval) { clearInterval(autoSaveInterval); autoSaveInterval = null; }
    DB.setCurrentUser(null);
    currentUser = null;
    activeExam = null;
    navigate('page-login');
    toast('Logged out', 'info');
}

function requireAuth(role) {
    if (!currentUser) { navigate('page-login'); return false; }
    if (role && currentUser.role !== role) {
        toast('Access denied', 'error');
        navigate(currentUser.role === 'admin' ? 'page-admin' : 'page-student');
        return false;
    }
    return true;
}

// ═══════════════════════════════════════════════════════
//  CSV Export
// ═══════════════════════════════════════════════════════

function downloadResultsCSV(results, filename = 'results.csv') {
    if (!results || results.length === 0) { toast('No results to export.', 'error'); return; }
    const headers = ['Student', 'Exam', 'Score', 'Total', 'Percentage', 'Pass/Fail', 'Attempt', 'Submitted At'];
    const rows = results.map(r => {
        const pct = r.total > 0 ? Math.round((r.score / r.total) * 100) : 0;
        const pass = pct >= 50 ? 'Pass' : 'Fail';
        return [
            `"${(r.studentName || 'Unknown').replace(/"/g, '""')}"`,
            `"${(r.examTitle || 'Unknown Exam').replace(/"/g, '""')}"`,
            r.score, r.total, pct, pass,
            r.attempt || 1,
            `"${new Date(r.submittedAt).toLocaleString()}"`
        ];
    });
    const csvContent = [headers.join(','), ...rows.map(row => row.join(','))].join('\n');
    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('CSV downloaded!', 'success');
}

// ═══════════════════════════════════════════════════════
//  LOGIN / REGISTER
// ═══════════════════════════════════════════════════════

document.getElementById('loginForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const email = document.getElementById('loginEmail').value.trim();
    const password = document.getElementById('loginPassword').value.trim();
    const users = DB.getUsers();
    const user = users.find(u => u.email === email && u.password === password);
    if (!user) { toast('Invalid email or password', 'error'); return; }
    DB.setCurrentUser(user);
    currentUser = user;
    toast('Welcome, ' + user.name + '!', 'success');
    navigate(user.role === 'admin' ? 'page-admin' : 'page-student');
    if (user.role === 'admin') renderAdminExams();
    else renderStudentExams();
});

document.getElementById('registerForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const name = document.getElementById('regName').value.trim();
    const email = document.getElementById('regEmail').value.trim();
    const password = document.getElementById('regPassword').value.trim();
    if (!name || !email || !password) { toast('Please fill all fields', 'error'); return; }
    const users = DB.getUsers();
    if (users.find(u => u.email === email)) { toast('Email already registered', 'error'); return; }
    users.push({ id: uid(), name, email, password, role: 'student' });
    DB.setUsers(users);
    toast('Registration successful! Please login.', 'success');
    document.getElementById('loginEmail').value = email;
    document.getElementById('loginPassword').value = '';
    showLogin();
});

document.getElementById('gotoRegister').addEventListener('click', showRegister);
document.getElementById('gotoLogin').addEventListener('click', showLogin);

function showLogin() { navigate('page-login'); document.getElementById('loginEmail').value = ''; document.getElementById('loginPassword').value = ''; }
function showRegister() { navigate('page-register'); document.getElementById('regName').value = ''; document.getElementById('regEmail').value = ''; document.getElementById('regPassword').value = ''; }

// ═══════════════════════════════════════════════════════
//  ADMIN: EXAMS & QUESTIONS + ACCESS MANAGEMENT
// ═══════════════════════════════════════════════════════

document.getElementById('btnCreateExamToggle').addEventListener('click', () => {
    const el = document.getElementById('createExamForm');
    el.classList.toggle('hidden');
    if (!el.classList.contains('hidden')) {
        document.getElementById('examTitle').focus();
        const now = new Date();
        const start = new Date(now.getTime() + 30*60*1000);
        const end = new Date(now.getTime() + 7*24*60*60*1000);
        document.getElementById('examStartDate').value = start.toISOString().slice(0, 16);
        document.getElementById('examEndDate').value = end.toISOString().slice(0, 16);
    }
});
document.getElementById('btnCancelExam').addEventListener('click', () => {
    document.getElementById('createExamForm').classList.add('hidden');
});

document.getElementById('examForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!requireAuth('admin')) return;
    
    const title = document.getElementById('examTitle').value.trim();
    const desc = document.getElementById('examDesc').value.trim();
    const duration = parseInt(document.getElementById('examDuration').value);
    const allowedAttempts = parseInt(document.getElementById('examAttempts').value);
    const passingScore = parseInt(document.getElementById('examPassingScore').value);
    const startDate = document.getElementById('examStartDate').value;
    const endDate = document.getElementById('examEndDate').value;
    
    if (!title) { toast('Please enter a title', 'error'); return; }
    if (!duration || duration < 1) { toast('Please enter a valid duration (minimum 1 minute)', 'error'); return; }
    if (duration > 480) { toast('Duration cannot exceed 480 minutes (8 hours)', 'error'); return; }
    if (!allowedAttempts || allowedAttempts < 1) { toast('Please enter valid attempts (minimum 1)', 'error'); return; }
    if (!passingScore || passingScore < 1 || passingScore > 100) { toast('Please enter a valid passing score (1-100)', 'error'); return; }
    if (startDate && endDate && new Date(startDate) >= new Date(endDate)) {
        toast('End date must be after start date', 'error');
        return;
    }
    
    const exams = DB.getExams();
    exams.push({
        id: uid(), 
        title, 
        description: desc, 
        duration: duration,
        allowedAttempts: allowedAttempts,
        passingScore: passingScore,
        allowedStudents: [], 
        questions: [],
        startDate: startDate || null,
        endDate: endDate || null,
        createdBy: currentUser.id, 
        createdAt: new Date().toISOString()
    });
    DB.setExams(exams);
    document.getElementById('examForm').reset();
    document.getElementById('examDuration').value = 30;
    document.getElementById('examAttempts').value = 1;
    document.getElementById('examPassingScore').value = 50;
    document.getElementById('createExamForm').classList.add('hidden');
    toast(`Exam created with ${duration} minute duration!`, 'success');
    renderAdminExams();
    openAddQuestions(exams[exams.length - 1].id);
});

function renderAdminExams() {
    if (!requireAuth('admin')) return;
    const container = document.getElementById('examList');
    const exams = DB.getExams();
    if (!exams.length) {
        container.innerHTML = `<div class="empty-state"><div class="icon">📭</div><p>No exams created yet. Click "New Exam" to get started.</p></div>`;
        return;
    }
    let html = '<div class="card-grid">';
    exams.forEach(ex => {
        const qCount = ex.questions?.length || 0;
        const allowedCount = ex.allowedStudents?.length || 0;
        const status = getExamStatus(ex);
        const duration = ex.duration || 30;
        const attempts = ex.allowedAttempts || 1;
        const passing = ex.passingScore || 50;
        html += `
            <div class="card">
                <div class="card-title">${escHtml(ex.title)}</div>
                <div class="card-sub">${escHtml(ex.description || 'No description')}</div>
                <div class="card-meta">
                    <span>📝 ${qCount} question${qCount !== 1 ? 's' : ''}</span>
                    <span>⏱ ${duration} min</span>
                    <span>🔄 ${attempts} attempt${attempts !== 1 ? 's' : ''}</span>
                    <span>🎯 ${passing}% to pass</span>
                    <span class="status-tag ${status.class}">${status.label}</span>
                </div>
                <div style="font-size:13px;color:#2b6cb0;font-weight:600;margin-bottom:8px;">
                    ⏱ Duration: ${duration} minutes | 🎯 Pass: ${passing}% | 🔄 ${attempts} attempts
                </div>
                ${ex.startDate ? `<div style="font-size:12px;color:#718096;margin-bottom:8px;">📅 ${new Date(ex.startDate).toLocaleString()} - ${new Date(ex.endDate).toLocaleString()}</div>` : ''}
                <div class="card-actions">
                    <button class="btn btn-primary btn-sm" data-addq="${ex.id}">➕ Add Q</button>
                    <button class="btn btn-outline btn-sm" data-viewq="${ex.id}">👁 View Q</button>
                    <button class="btn btn-outline btn-sm" data-cloneexam="${ex.id}">📋 Clone</button>
                    <button class="btn btn-danger btn-sm" data-delexam="${ex.id}">🗑 Delete</button>
                </div>
            </div>
        `;
    });
    html += '</div>';
    container.innerHTML = html;

    container.querySelectorAll('[data-addq]').forEach(btn => btn.addEventListener('click', () => openAddQuestions(btn.dataset.addq)));
    container.querySelectorAll('[data-viewq]').forEach(btn => btn.addEventListener('click', () => viewQuestions(btn.dataset.viewq)));
    container.querySelectorAll('[data-cloneexam]').forEach(btn => btn.addEventListener('click', () => cloneExam(btn.dataset.cloneexam)));
    container.querySelectorAll('[data-delexam]').forEach(btn => btn.addEventListener('click', () => deleteExam(btn.dataset.delexam)));
}

// ─── Exam Cloning ───

function cloneExam(examId) {
    if (!requireAuth('admin')) return;
    const exams = DB.getExams();
    const original = exams.find(e => e.id === examId);
    if (!original) { toast('Exam not found', 'error'); return; }
    
    const clone = {
        ...original,
        id: uid(),
        title: original.title + ' (Clone)',
        allowedStudents: [],
        questions: original.questions.map(q => ({ ...q, id: uid() })),
        createdAt: new Date().toISOString()
    };
    delete clone._resultIds;
    exams.push(clone);
    DB.setExams(exams);
    toast('Exam cloned successfully!', 'success');
    renderAdminExams();
}

// ─── Question Bank Functions ───

function updateBankSelect() {
    const bank = DB.getQuestionBank();
    const select = document.getElementById('bankQuestionSelect');
    const stats = document.getElementById('bankStats');
    stats.textContent = `📊 ${bank.length} questions in bank`;
    
    select.innerHTML = '<option value="">-- Select a question from bank --</option>';
    bank.forEach((q, idx) => {
        const label = `${idx + 1}. ${q.text.substring(0, 50)}... (${getDifficultyLabel(q.difficulty)})`;
        select.innerHTML += `<option value="${q.id}">${escHtml(label)}</option>`;
    });
}

document.getElementById('btnAddFromBank').addEventListener('click', function() {
    const examId = document.getElementById('qExamId').value;
    if (!examId) { toast('No exam selected.', 'error'); return; }
    const select = document.getElementById('bankQuestionSelect');
    const qId = select.value;
    if (!qId) { toast('Please select a question from the bank.', 'error'); return; }
    
    const bank = DB.getQuestionBank();
    const question = bank.find(q => q.id === qId);
    if (!question) { toast('Question not found in bank.', 'error'); return; }
    
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    if (!exam) { toast('Exam not found', 'error'); return; }
    if (!exam.questions) exam.questions = [];
    
    // Add a copy of the question to the exam
    exam.questions.push({ ...question, id: uid() });
    DB.setExams(exams);
    updateQuestionCount(examId);
    toast('Question added to exam from bank!', 'success');
});

document.getElementById('btnViewBank').addEventListener('click', function() {
    const bank = DB.getQuestionBank();
    if (!bank.length) {
        toast('Question bank is empty.', 'info');
        return;
    }
    let msg = '📚 Question Bank\n\n';
    bank.forEach((q, i) => {
        msg += `${i+1}. ${q.text}\n`;
        msg += `   Difficulty: ${getDifficultyLabel(q.difficulty)}\n`;
        msg += `   Tags: ${q.tags ? q.tags.join(', ') : 'None'}\n`;
        q.options.forEach((opt, j) => {
            const label = String.fromCharCode(65 + j);
            msg += `   ${label}. ${opt}${q.correctAnswer === label ? ' ✅' : ''}\n`;
        });
        msg += '\n';
    });
    alert(msg);
});

document.getElementById('btnAddToBank').addEventListener('click', function() {
    if (!requireAuth('admin')) return;
    const text = document.getElementById('qText').value.trim();
    const optA = document.getElementById('qOptA').value.trim();
    const optB = document.getElementById('qOptB').value.trim();
    const optC = document.getElementById('qOptC').value.trim();
    const optD = document.getElementById('qOptD').value.trim();
    const correct = document.getElementById('qCorrect').value;
    const difficulty = document.getElementById('qDifficulty').value;
    const tags = document.getElementById('qTags').value.split(',').map(t => t.trim()).filter(t => t);
    
    if (!text || !optA || !optB || !optC || !optD) { toast('Please fill all fields first', 'error'); return; }
    
    const bank = DB.getQuestionBank();
    bank.push({
        id: uid(),
        text,
        options: [optA, optB, optC, optD],
        correctAnswer: correct,
        difficulty,
        tags,
        createdAt: new Date().toISOString()
    });
    DB.setQuestionBank(bank);
    updateBankSelect();
    toast('Question saved to bank!', 'success');
});

function openAddQuestions(examId) {
    if (!requireAuth('admin')) return;
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    if (!exam) { toast('Exam not found', 'error'); return; }
    currentExamId = examId;
    document.getElementById('addQExamTitle').textContent = exam.title;
    document.getElementById('qExamId').value = examId;
    document.getElementById('addQuestionsPanel').classList.remove('hidden');
    document.getElementById('questionForm').reset();
    document.getElementById('qCorrect').value = 'A';
    document.getElementById('qDifficulty').value = 'medium';
    document.getElementById('csvFileInput').value = '';
    document.getElementById('csvFileName').textContent = 'No file chosen';
    document.getElementById('bulkStudentCSV').value = '';
    document.getElementById('bulkStudentFileName').textContent = 'No file chosen';
    updateQuestionCount(examId);
    renderAccessList(examId);
    updateBankSelect();
    document.getElementById('addQuestionsPanel').scrollIntoView({ behavior: 'smooth' });
}

// ─── Access Management ───

function renderAccessList(examId) {
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    if (!exam) return;
    const container = document.getElementById('accessListContainer');
    const allowed = exam.allowedStudents || [];
    if (allowed.length === 0) {
        container.innerHTML = `<p style="color:#718096;font-size:14px;">No students have access yet. Add emails above.</p>`;
        return;
    }
    let html = '<div class="access-list">';
    allowed.forEach(email => {
        html += `<span class="access-tag">${escHtml(email)}<span class="remove-access" data-email="${escHtml(email)}" data-examid="${examId}">✕</span></span>`;
    });
    html += '</div>';
    container.innerHTML = html;
    container.querySelectorAll('.remove-access').forEach(el => {
        el.addEventListener('click', function() {
            removeAccess(this.dataset.examid, this.dataset.email);
        });
    });
}

function addAccess(examId, email) {
    email = email.trim();
    if (!email) { toast('Please enter a valid email.', 'error'); return; }
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    if (!exam) { toast('Exam not found', 'error'); return; }
    if (!exam.allowedStudents) exam.allowedStudents = [];
    if (exam.allowedStudents.includes(email)) { toast('Student already has access.', 'info'); return; }
    exam.allowedStudents.push(email);
    DB.setExams(exams);
    renderAccessList(examId);
    toast(`Access granted to ${email}`, 'success');
}

function removeAccess(examId, email) {
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    if (!exam) { toast('Exam not found', 'error'); return; }
    if (!exam.allowedStudents) return;
    exam.allowedStudents = exam.allowedStudents.filter(e => e !== email);
    DB.setExams(exams);
    renderAccessList(examId);
    toast(`Access removed for ${email}`, 'info');
}

document.getElementById('btnAddAccess').addEventListener('click', function() {
    const examId = document.getElementById('qExamId').value;
    if (!examId) { toast('No exam selected.', 'error'); return; }
    const emailInput = document.getElementById('accessEmailInput');
    addAccess(examId, emailInput.value);
    emailInput.value = '';
});
document.getElementById('accessEmailInput').addEventListener('keydown', (e) => { if (e.key === 'Enter') document.getElementById('btnAddAccess').click(); });

// ─── Bulk Student Import ───

document.getElementById('bulkStudentCSV').addEventListener('change', function() {
    document.getElementById('bulkStudentFileName').textContent = this.files[0] ? this.files[0].name : 'No file chosen';
});

document.getElementById('btnBulkAddStudents').addEventListener('click', function() {
    const examId = document.getElementById('qExamId').value;
    if (!examId) { toast('No exam selected.', 'error'); return; }
    const fileInput = document.getElementById('bulkStudentCSV');
    if (!fileInput.files || !fileInput.files[0]) { toast('Please choose a CSV file.', 'error'); return; }
    
    const reader = new FileReader();
    reader.onload = function(e) {
        const content = e.target.result;
        const lines = content.split(/\r?\n/).filter(line => line.trim());
        let emails = [];
        lines.forEach(line => {
            const parts = line.split(',').map(p => p.trim());
            parts.forEach(p => {
                if (p && p.includes('@')) emails.push(p);
            });
        });
        lines.forEach(line => {
            if (line.trim() && line.includes('@') && !emails.includes(line.trim())) {
                emails.push(line.trim());
            }
        });
        emails = [...new Set(emails)];
        
        if (emails.length === 0) { toast('No valid emails found in CSV.', 'error'); return; }
        
        const exams = DB.getExams();
        const exam = exams.find(e => e.id === examId);
        if (!exam) { toast('Exam not found', 'error'); return; }
        if (!exam.allowedStudents) exam.allowedStudents = [];
        let added = 0;
        emails.forEach(email => {
            if (!exam.allowedStudents.includes(email)) {
                exam.allowedStudents.push(email);
                added++;
            }
        });
        DB.setExams(exams);
        renderAccessList(examId);
        toast(`Added ${added} student(s) from CSV!`, 'success');
        fileInput.value = '';
        document.getElementById('bulkStudentFileName').textContent = 'No file chosen';
    };
    reader.onerror = () => toast('Failed to read file.', 'error');
    reader.readAsText(fileInput.files[0]);
});

// ─── Questions ───

document.getElementById('btnDoneQuestions').addEventListener('click', () => {
    document.getElementById('addQuestionsPanel').classList.add('hidden');
    renderAdminExams();
    toast('Changes saved!', 'success');
});

document.getElementById('questionForm').addEventListener('submit', (e) => {
    e.preventDefault();
    if (!requireAuth('admin')) return;
    const examId = document.getElementById('qExamId').value;
    const text = document.getElementById('qText').value.trim();
    const optA = document.getElementById('qOptA').value.trim();
    const optB = document.getElementById('qOptB').value.trim();
    const optC = document.getElementById('qOptC').value.trim();
    const optD = document.getElementById('qOptD').value.trim();
    const correct = document.getElementById('qCorrect').value;
    const difficulty = document.getElementById('qDifficulty').value;
    const tags = document.getElementById('qTags').value.split(',').map(t => t.trim()).filter(t => t);
    
    if (!text || !optA || !optB || !optC || !optD) { toast('Please fill all fields', 'error'); return; }
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    if (!exam) { toast('Exam not found', 'error'); return; }
    if (!exam.questions) exam.questions = [];
    exam.questions.push({ id: uid(), text, options: [optA, optB, optC, optD], correctAnswer: correct, difficulty, tags });
    DB.setExams(exams);
    document.getElementById('questionForm').reset();
    document.getElementById('qCorrect').value = 'A';
    document.getElementById('qDifficulty').value = 'medium';
    document.getElementById('qTags').value = '';
    document.getElementById('qText').focus();
    updateQuestionCount(examId);
    toast('Question added!', 'success');
});

function updateQuestionCount(examId) {
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    document.getElementById('questionCount').textContent = exam ? `📝 ${exam.questions?.length || 0} question(s) added.` : '';
}

function viewQuestions(examId) {
    if (!requireAuth('admin')) return;
    const exams = DB.getExams();
    const exam = exams.find(e => e.id === examId);
    if (!exam) { toast('Exam not found', 'error'); return; }
    const qs = exam.questions || [];
    if (!qs.length) { toast('No questions in this exam yet.', 'info'); return; }
    let msg = '📋 ' + exam.title + '\n\n';
    qs.forEach((q, i) => {
        msg += `${i+1}. ${q.text}`;
        if (q.difficulty) msg += ` [${getDifficultyLabel(q.difficulty)}]`;
        if (q.tags && q.tags.length) msg += ` (${q.tags.join(', ')})`;
        msg += '\n';
        q.options.forEach((opt, j) => {
            const label = String.fromCharCode(65 + j);
            msg += `   ${label}. ${opt}${q.correctAnswer === label ? '  ✅' : ''}\n`;
        });
        msg += '\n';
    });
    alert(msg);
}

function deleteExam(examId) {
    if (!requireAuth('admin')) return;
    if (!confirm('Delete this exam and all its questions?')) return;
    let exams = DB.getExams();
    exams = exams.filter(e => e.id !== examId);
    DB.setExams(exams);
    let results = DB.getResults();
    results = results.filter(r => r.examId !== examId);
    DB.setResults(results);
    renderAdminExams();
    toast('Exam deleted', 'info');
}

// ─── CSV Question Upload ───

document.getElementById('csvFileInput').addEventListener('change', function() {
    document.getElementById('csvFileName').textContent = this.files[0] ? this.files[0].name : 'No file chosen';
});

document.getElementById('btnUploadCSV').addEventListener('click', function() {
    if (!requireAuth('admin')) return;
    const examId = document.getElementById('qExamId').value;
    if (!examId) { toast('No exam selected.', 'error'); return; }
    const fileInput = document.getElementById('csvFileInput');
    if (!fileInput.files || !fileInput.files[0]) { toast('Please choose a CSV file first.', 'error'); return; }
    const reader = new FileReader();
    reader.onload = function(e) {
        const questions = parseCSVQuestions(e.target.result);
        if (questions.length === 0) { toast('No valid questions found in CSV.', 'error'); return; }
        const exams = DB.getExams();
        const exam = exams.find(ex => ex.id === examId);
        if (!exam) { toast('Exam not found', 'error'); return; }
        if (!exam.questions) exam.questions = [];
        let added = 0;
        questions.forEach(q => {
            if (q.text && q.options && q.options.length === 4 && q.correctAnswer) {
                exam.questions.push({ id: uid(), text: q.text, options: q.options, correctAnswer: q.correctAnswer, difficulty: 'medium', tags: [] });
                added++;
            }
        });
        DB.setExams(exams);
        updateQuestionCount(examId);
        toast(`Successfully added ${added} question(s) from CSV!`, 'success');
        fileInput.value = '';
        document.getElementById('csvFileName').textContent = 'No file chosen';
    };
    reader.onerror = () => toast('Failed to read file.', 'error');
    reader.readAsText(fileInput.files[0]);
});

function parseCSVQuestions(csv) {
    const lines = csv.split(/\r?\n/).filter(line => line.trim() !== '');
    if (lines.length === 0) return [];
    const firstLine = lines[0].toLowerCase();
    const isHeader = firstLine.includes('question') && firstLine.includes('option') && firstLine.includes('correct');
    const startIndex = isHeader ? 1 : 0;
    const result = [];
    for (let i = startIndex; i < lines.length; i++) {
        const row = parseCSVLine(lines[i]);
        if (row.length < 6) continue;
        const text = row[0].trim();
        const optA = row[1].trim(), optB = row[2].trim(), optC = row[3].trim(), optD = row[4].trim();
        const correct = row[5].trim().toUpperCase();
        if (!text || !optA || !optB || !optC || !optD || !['A','B','C','D'].includes(correct)) continue;
        result.push({ text, options: [optA, optB, optC, optD], correctAnswer: correct });
    }
    return result;
}

function parseCSVLine(line) {
    const result = [];
    let current = '', insideQuotes = false;
    for (let i = 0; i < line.length; i++) {
        const char = line[i];
        if (char === '"') insideQuotes = !insideQuotes;
        else if (char === ',' && !insideQuotes) { result.push(current.trim()); current = ''; }
        else current += char;
    }
    result.push(current.trim());
    return result;
}

document.getElementById('btnDownloadSampleCSV').addEventListener('click', function() {
    const sample = `Question,Option A,Option B,Option C,Option D,Correct Answer\nWhat is 2+2?,3,4,5,6,B\nWhat is the capital of France?,London,Paris,Berlin,Madrid,B\nWhich planet is known as the Red Planet?,Venus,Mars,Jupiter,Saturn,B\nWhat is the square root of 16?,2,4,6,8,B`;
    const blob = new Blob([sample], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = 'sample_questions.csv';
    document.body.appendChild(a); a.click(); document.body.removeChild(a);
    URL.revokeObjectURL(url);
    toast('Sample CSV downloaded!', 'success');
});

// ═══════════════════════════════════════════════════════
//  ADMIN: ANALYTICS
// ═══════════════════════════════════════════════════════

document.getElementById('btnAdminAnalytics').addEventListener('click', () => {
    const panel = document.getElementById('adminAnalyticsPanel');
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) renderAnalytics();
});

document.getElementById('btnCloseAnalytics').addEventListener('click', () => {
    document.getElementById('adminAnalyticsPanel').classList.add('hidden');
});

function renderAnalytics() {
    const container = document.getElementById('analyticsContainer');
    const exams = DB.getExams();
    const results = DB.getResults();
    
    if (!exams.length) {
        container.innerHTML = `<div class="empty-state"><div class="icon">📈</div><p>No exams created yet. Create an exam to see analytics.</p></div>`;
        return;
    }
    
    let html = '<div class="analytics-grid">';
    
    // Overall stats
    const totalExams = exams.length;
    const totalResults = results.length;
    const totalStudents = new Set(results.map(r => r.studentId)).size;
    
    html += `
        <div class="analytics-card">
            <div class="stat-number">${totalExams}</div>
            <div class="stat-label">📚 Total Exams</div>
        </div>
        <div class="analytics-card">
            <div class="stat-number">${totalResults}</div>
            <div class="stat-label">📊 Total Submissions</div>
        </div>
        <div class="analytics-card">
            <div class="stat-number">${totalStudents}</div>
            <div class="stat-label">👥 Unique Students</div>
        </div>
        <div class="analytics-card">
            <div class="stat-number">${totalResults > 0 ? Math.round((totalResults / (totalExams || 1)) * 10) / 10 : 0}</div>
            <div class="stat-label">📈 Avg Submissions per Exam</div>
        </div>
    `;
    
    // Per exam stats
    exams.forEach(ex => {
        const examResults = results.filter(r => r.examId === ex.id);
        const avgScore = examResults.length > 0 ? 
            Math.round(examResults.reduce((sum, r) => sum + (r.score / r.total * 100), 0) / examResults.length) : 0;
        const passRate = examResults.length > 0 ? 
            Math.round(examResults.filter(r => (r.score / r.total * 100) >= (ex.passingScore || 50)).length / examResults.length * 100) : 0;
        
        html += `
            <div class="analytics-card">
                <h4 style="margin-bottom:8px;">${escHtml(ex.title)}</h4>
                <div class="stat-number" style="font-size:24px;">${examResults.length}</div>
                <div class="stat-label">Submissions</div>
                <div style="margin-top:8px;">
                    <div>Avg Score: <strong>${avgScore}%</strong></div>
                    <div>Pass Rate: <strong>${passRate}%</strong></div>
                    <div style="margin-top:4px;">
                        <div class="stat-bar">
                            <div class="fill" style="width:${avgScore}%;background:#2b6cb0;"></div>
                        </div>
                        <div style="font-size:12px;color:#718096;">Average Score</div>
                    </div>
                    <div style="margin-top:4px;">
                        <div class="stat-bar">
                            <div class="fill" style="width:${passRate}%;background:#38a169;"></div>
                        </div>
                        <div style="font-size:12px;color:#718096;">Pass Rate</div>
                    </div>
                </div>
            </div>
        `;
    });
    
    // Question performance (if results exist)
    if (results.length > 0) {
        const questionStats = {};
        results.forEach(result => {
            result.answers.forEach(a => {
                if (!questionStats[a.questionId]) {
                    questionStats[a.questionId] = { correct: 0, wrong: 0, total: 0 };
                }
                questionStats[a.questionId].total++;
                if (a.isCorrect) questionStats[a.questionId].correct++;
                else questionStats[a.questionId].wrong++;
            });
        });
        
        html += `<div class="analytics-card" style="grid-column:1/-1;">
            <h4 style="margin-bottom:8px;">📊 Question Performance</h4>
            <div style="max-height:300px;overflow-y:auto;">`;
        
        // Get unique question texts from exams
        const allQuestions = {};
        exams.forEach(ex => {
            (ex.questions || []).forEach(q => {
                allQuestions[q.id] = q.text;
            });
        });
        
        const sortedQuestions = Object.keys(questionStats).sort((a, b) => {
            const pctA = questionStats[a].correct / questionStats[a].total;
            const pctB = questionStats[b].correct / questionStats[b].total;
            return pctA - pctB;
        });
        
        sortedQuestions.slice(0, 10).forEach(qId => {
            const stats = questionStats[qId];
            const pct = Math.round((stats.correct / stats.total) * 100);
            const color = pct >= 70 ? '#38a169' : (pct >= 50 ? '#f6ad55' : '#e53e3e');
            const qText = allQuestions[qId] || 'Unknown Question';
            html += `
                <div class="question-analytics">
                    <div class="q-text">${escHtml(qText.substring(0, 80))}${qText.length > 80 ? '...' : ''}</div>
                    <div class="q-stats">
                        <span>✅ ${stats.correct} correct</span>
                        <span>❌ ${stats.wrong} wrong</span>
                        <span style="color:${color};font-weight:600;">${pct}% accuracy</span>
                    </div>
                    <div class="stat-bar">
                        <div class="fill" style="width:${pct}%;background:${color};"></div>
                    </div>
                </div>
            `;
        });
        
        html += `</div></div>`;
    }
    
    html += '</div>';
    container.innerHTML = html;
}

// ═══════════════════════════════════════════════════════
//  ADMIN: VIEW RESULTS
// ═══════════════════════════════════════════════════════

document.getElementById('btnAdminViewResults').addEventListener('click', () => {
    const panel = document.getElementById('adminResultsPanel');
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) renderAdminResults();
});
document.getElementById('btnCloseAdminResults').addEventListener('click', () => {
    document.getElementById('adminResultsPanel').classList.add('hidden');
});
document.getElementById('btnDownloadAdminResultsCSV').addEventListener('click', () => {
    const results = DB.getResults();
    if (!results.length) { toast('No results to export.', 'error'); return; }
    downloadResultsCSV(results, 'all_results.csv');
});

function renderAdminResults() {
    const container = document.getElementById('adminResultsList');
    const results = DB.getResults();
    if (!results.length) {
        container.innerHTML = `<div class="empty-state"><div class="icon">📭</div><p>No student results available yet.</p></div>`;
        return;
    }
    let html = `<div class="table-wrap"><table><thead><tr><th>Student</th><th>Exam</th><th>Score</th><th>Attempt</th><th>Submitted</th><th>Action</th></tr></thead><tbody>`;
    results.forEach(r => {
        const pct = r.total > 0 ? Math.round((r.score / r.total) * 100) : 0;
        const pass = pct >= 50;
        html += `<tr><td><strong>${escHtml(r.studentName || 'Unknown')}</strong></td><td>${escHtml(r.examTitle || 'Unknown Exam')}</td>
            <td style="font-weight:600;color:${pass ? '#38a169' : '#e53e3e'};">${r.score}/${r.total} (${pct}%)</td>
            <td>${r.attempt || 1}</td>
            <td style="color:#718096;">${new Date(r.submittedAt).toLocaleString()}</td>
            <td><button class="btn btn-primary btn-sm" data-adminviewresult="${r.id}">View Details</button></td></tr>`;
    });
    html += `</tbody></table></div>`;
    container.innerHTML = html;
    container.querySelectorAll('[data-adminviewresult]').forEach(btn => {
        btn.addEventListener('click', () => {
            const result = DB.getResults().find(r => r.id === btn.dataset.adminviewresult);
            if (result) { resultBackTarget = 'admin'; navigate('page-result'); showResult(result, 'admin'); }
            else toast('Result not found', 'error');
        });
    });
}

// ═══════════════════════════════════════════════════════
//  STUDENT: EXAMS & RESULTS
// ═══════════════════════════════════════════════════════

function renderStudentExams() {
    if (!requireAuth('student')) return;
    const container = document.getElementById('studentExamList');
    const exams = DB.getExams();
    const results = DB.getResults();
    const takenExamIds = new Set(results.filter(r => r.studentId === currentUser.id).map(r => r.examId));
    const now = new Date();
    
    const accessibleExams = exams.filter(ex => {
        if (!ex.allowedStudents || !ex.allowedStudents.includes(currentUser.email)) return false;
        if (ex.startDate && new Date(ex.startDate) > now) return false;
        if (ex.endDate && new Date(ex.endDate) < now) return false;
        return true;
    });
    
    if (!accessibleExams.length) {
        container.innerHTML = `<div class="empty-state"><div class="icon">🔒</div><p>You don't have access to any active exams. Contact your admin.</p></div>`;
        return;
    }
    let html = '<div class="card-grid">';
    accessibleExams.forEach(ex => {
        const qCount = ex.questions?.length || 0;
        const taken = takenExamIds.has(ex.id);
        const attempts = DB.getResults().filter(r => r.studentId === currentUser.id && r.examId === ex.id);
        const remainingAttempts = (ex.allowedAttempts || 1) - attempts.length;
        
        html += `<div class="card" style="${taken && remainingAttempts <= 0 ? 'opacity:0.7;' : ''}">
            <div class="card-title">${escHtml(ex.title)}</div>
            <div class="card-sub">${escHtml(ex.description || 'No description')}</div>
            <div class="card-meta">
                <span>📝 ${qCount} question${qCount !== 1 ? 's' : ''}</span>
                <span>⏱ ${ex.duration} min</span>
                <span>🔄 ${remainingAttempts} attempt${remainingAttempts !== 1 ? 's' : ''} left</span>
                ${taken ? '<span style="color:#38a169;">✅ Attempted</span>' : ''}
            </div>
            <div style="font-size:13px;color:#2b6cb0;font-weight:600;margin-bottom:8px;">
                ⏱ ${ex.duration} min | 🎯 ${ex.passingScore || 50}% to pass | 🔄 ${remainingAttempts} attempt${remainingAttempts !== 1 ? 's' : ''} left
            </div>
            <div class="card-actions">
                ${(taken && remainingAttempts <= 0) ? 
                    `<button class="btn btn-outline btn-sm" data-viewresult="${ex.id}">📊 View Result</button>
                     <span style="color:#e53e3e;font-size:12px;font-weight:600;">No attempts remaining</span>`
                    : (qCount > 0 ? `<button class="btn btn-success btn-sm" data-takeexam="${ex.id}">▶ Start</button>`
                    : `<span style="color:#a0aec0;font-size:13px;">No questions</span>`)}
            </div>
        </div>`;
    });
    html += '</div>';
    container.innerHTML = html;
    container.querySelectorAll('[data-takeexam]').forEach(btn => {
        btn.addEventListener('click', () => {
            const examId = btn.dataset.takeexam;
            const exam = DB.getExams().find(e => e.id === examId);
            if (!exam) { toast('Exam no longer available.', 'error'); renderStudentExams(); return; }
            if (!exam.allowedStudents || !exam.allowedStudents.includes(currentUser.email)) {
                toast('You no longer have access.', 'error'); renderStudentExams(); return;
            }
            startExam(examId);
        });
    });
    container.querySelectorAll('[data-viewresult]').forEach(btn => {
        btn.addEventListener('click', () => viewStudentResult(btn.dataset.viewresult));
    });
}

function viewStudentResult(examId) {
    if (!requireAuth('student')) return;
    const results = DB.getResults().filter(r => r.studentId === currentUser.id && r.examId === examId);
    if (!results.length) { toast('No results found', 'error'); return; }
    // Show the most recent attempt
    const result = results.sort((a, b) => new Date(b.submittedAt) - new Date(a.submittedAt))[0];
    resultBackTarget = 'student';
    navigate('page-result');
    showResult(result, 'student');
}

document.getElementById('btnViewResults').addEventListener('click', () => {
    const panel = document.getElementById('studentResultsPanel');
    panel.classList.toggle('hidden');
    if (!panel.classList.contains('hidden')) renderStudentResultsList();
});
document.getElementById('btnCloseResults').addEventListener('click', () => {
    document.getElementById('studentResultsPanel').classList.add('hidden');
});
document.getElementById('btnDownloadStudentResultsCSV').addEventListener('click', () => {
    const results = DB.getResults().filter(r => r.studentId === currentUser.id);
    if (!results.length) { toast('No results to export.', 'error'); return; }
    downloadResultsCSV(results, 'my_results.csv');
});

function renderStudentResultsList() {
    const container = document.getElementById('studentResultsList');
    const myResults = DB.getResults().filter(r => r.studentId === currentUser.id);
    const exams = DB.getExams();
    if (!myResults.length) {
        container.innerHTML = `<div class="empty-state"><div class="icon">📊</div><p>You haven't taken any exams yet.</p></div>`;
        return;
    }
    let html = '<div class="card-grid">';
    myResults.forEach(r => {
        const exam = exams.find(e => e.id === r.examId);
        const pct = r.total > 0 ? Math.round((r.score / r.total) * 100) : 0;
        const pass = pct >= 50;
        html += `<div class="card">
            <div class="card-title">${exam ? escHtml(exam.title) : 'Unknown Exam'}</div>
            <div class="card-meta">
                <span>Score: <strong>${r.score}/${r.total}</strong> (${pct}%)</span>
                <span>Attempt #${r.attempt || 1}</span>
                <span style="color:${pass ? '#38a169' : '#e53e3e'};font-weight:600;">${pass ? '✅ Pass' : '❌ Fail'}</span>
            </div>
            <div class="card-actions">
                <button class="btn btn-outline btn-sm" data-viewresult2="${r.examId}">📊 Details</button>
            </div>
        </div>`;
    });
    html += '</div>';
    container.innerHTML = html;
    container.querySelectorAll('[data-viewresult2]').forEach(btn => {
        btn.addEventListener('click', () => viewStudentResult(btn.dataset.viewresult2));
    });
}

// ═══════════════════════════════════════════════════════
//  TAKE EXAM
// ═══════════════════════════════════════════════════════

function startExam(examId) {
    if (!requireAuth('student')) return;
    const exam = DB.getExams().find(e => e.id === examId);
    if (!exam) { toast('Exam no longer available.', 'error'); navigate('page-student'); renderStudentExams(); return; }
    if (!exam.allowedStudents || !exam.allowedStudents.includes(currentUser.email)) {
        toast('You no longer have access.', 'error'); navigate('page-student'); renderStudentExams(); return;
    }
    
    // Check attempts
    const existingAttempts = DB.getResults().filter(r => r.studentId === currentUser.id && r.examId === examId);
    if (existingAttempts.length >= (exam.allowedAttempts || 1)) {
        toast('You have reached the maximum attempts for this exam.', 'error');
        return;
    }
    
    const qs = exam.questions || [];
    if (!qs.length) { toast('This exam has no questions', 'error'); return; }
    
    const saved = DB.getAutoSave(examId);
    let selectedAnswers = {};
    if (saved && saved.studentId === currentUser.id) {
        if (confirm('You have a saved attempt. Would you like to resume it?')) {
            selectedAnswers = saved.answers || {};
        }
    }
    
    const durationInMinutes = exam.duration || 30;
    const attemptNumber = existingAttempts.length + 1;
    
    activeExam = {
        examId: exam.id, 
        title: exam.title, 
        description: exam.description,
        duration: durationInMinutes,
        attempt: attemptNumber,
        passingScore: exam.passingScore || 50,
        questions: qs.map(q => ({ ...q, selected: selectedAnswers[q.id] || null })),
        startTime: Date.now()
    };
    examTimeLeft = durationInMinutes * 60;
    navigate('page-exam');
    renderExam();
    startTimer();
    startAutoSave();
    toast(`Attempt ${attemptNumber} of ${exam.allowedAttempts || 1} - You have ${durationInMinutes} minutes.`, 'info');
}

function renderExam() {
    if (!activeExam) return;
    document.getElementById('examTakeTitle').textContent = `${activeExam.title} (Attempt ${activeExam.attempt})`;
    document.getElementById('examTakeDesc').textContent = `${activeExam.description || ''} (Duration: ${activeExam.duration} min | Pass: ${activeExam.passingScore}%)`;
    
    const container = document.getElementById('examQuestionsContainer');
    let html = '';
    activeExam.questions.forEach((q, idx) => {
        const letters = ['A', 'B', 'C', 'D'];
        const isAnswered = q.selected !== null;
        html += `<div class="question-block ${isAnswered ? 'answered' : ''}" data-qidx="${idx}" id="qblock-${idx}">
            <div class="q-num">
                <span>Question ${idx + 1} of ${activeExam.questions.length}</span>
                ${q.difficulty ? `<span class="difficulty-tag ${q.difficulty}">${getDifficultyLabel(q.difficulty)}</span>` : ''}
            </div>
            <div class="q-text">${escHtml(q.text)}</div>
            <div class="options">`;
        q.options.forEach((opt, oi) => {
            const letter = letters[oi];
            const checked = q.selected === letter ? 'checked' : '';
            html += `<label class="${checked ? 'selected' : ''}">
                <input type="radio" name="q_${idx}" value="${letter}" ${checked} />
                <span>${letter}. ${escHtml(opt)}</span>
            </label>`;
        });
        html += `</div></div>`;
    });
    container.innerHTML = html;
    container.querySelectorAll('input[type="radio"]').forEach(radio => {
        radio.addEventListener('change', function() {
            const qIdx = parseInt(this.name.split('_')[1]);
            if (activeExam && activeExam.questions[qIdx]) {
                activeExam.questions[qIdx].selected = this.value;
                const block = this.closest('.question-block');
                block.classList.add('answered');
            }
            const block = this.closest('.question-block');
            block.querySelectorAll('.options label').forEach(lbl => lbl.classList.remove('selected'));
            this.closest('label').classList.add('selected');
            updateProgress();
            updatePalette();
        });
    });
    updateProgress();
    updatePalette();
    const firstUnanswered = activeExam.questions.findIndex(q => q.selected === null);
    if (firstUnanswered >= 0) {
        document.getElementById(`qblock-${firstUnanswered}`)?.scrollIntoView({ behavior: 'smooth', block: 'center' });
    }
}

function updateProgress() {
    if (!activeExam) return;
    const total = activeExam.questions.length;
    const answered = activeExam.questions.filter(q => q.selected !== null).length;
    const pct = total > 0 ? Math.round((answered / total) * 100) : 0;
    document.getElementById('examProgressText').textContent = `Question ${answered + 1} of ${total}`;
    document.getElementById('examProgressPct').textContent = `${pct}%`;
    document.getElementById('examProgressBar').style.width = `${pct}%`;
}

function updatePalette() {
    if (!activeExam) return;
    const palette = document.getElementById('questionPalette');
    let html = '';
    activeExam.questions.forEach((q, idx) => {
        const answered = q.selected !== null;
        html += `<button class="palette-btn ${answered ? 'answered' : ''}" data-qidx="${idx}" onclick="scrollToQuestion(${idx})">${idx + 1}</button>`;
    });
    palette.innerHTML = html;
}

function scrollToQuestion(idx) {
    const el = document.getElementById(`qblock-${idx}`);
    if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function startAutoSave() {
    if (autoSaveInterval) clearInterval(autoSaveInterval);
    autoSaveInterval = setInterval(() => {
        if (activeExam) {
            const answers = {};
            activeExam.questions.forEach(q => {
                if (q.selected) answers[q.id] = q.selected;
            });
            DB.setAutoSave(activeExam.examId, {
                studentId: currentUser.id,
                examId: activeExam.examId,
                answers: answers,
                timestamp: Date.now()
            });
        }
    }, 10000);
}

function startTimer() {
    if (examTimerInterval) clearInterval(examTimerInterval);
    updateTimerDisplay();
    examTimerInterval = setInterval(() => {
        examTimeLeft--;
        updateTimerDisplay();
        if (examTimeLeft <= 0) {
            clearInterval(examTimerInterval);
            examTimerInterval = null;
            if (autoSaveInterval) { clearInterval(autoSaveInterval); autoSaveInterval = null; }
            toast('⏰ Time is up! Auto-submitting...', 'error');
            submitExam(true);
        }
    }, 1000);
}

function updateTimerDisplay() {
    const el = document.getElementById('examTimer');
    el.textContent = formatTime(examTimeLeft);
    el.classList.toggle('warning', examTimeLeft < 60);
}

document.getElementById('btnExitExam').addEventListener('click', () => {
    if (examTimerInterval && !confirm('Exit? Your progress will be saved.')) return;
    if (examTimerInterval) { clearInterval(examTimerInterval); examTimerInterval = null; }
    if (autoSaveInterval) { clearInterval(autoSaveInterval); autoSaveInterval = null; }
    if (activeExam) {
        const answers = {};
        activeExam.questions.forEach(q => {
            if (q.selected) answers[q.id] = q.selected;
        });
        DB.setAutoSave(activeExam.examId, {
            studentId: currentUser.id,
            examId: activeExam.examId,
            answers: answers,
            timestamp: Date.now()
        });
        toast('Progress saved!', 'info');
    }
    activeExam = null;
    navigate('page-student');
    renderStudentExams();
});

document.getElementById('btnSubmitExam').addEventListener('click', (e) => {
    e.preventDefault();
    if (!activeExam) return;
    showReviewPage();
});

function showReviewPage() {
    if (!activeExam) return;
    navigate('page-review');
    const container = document.getElementById('reviewContainer');
    let html = `<p style="margin-bottom:16px;color:#4a5568;">Review your answers before final submission. Unanswered questions are highlighted.</p>`;
    activeExam.questions.forEach((q, idx) => {
        const isAnswered = q.selected !== null;
        const isCorrect = isAnswered ? q.selected === q.correctAnswer : false;
        const statusClass = isAnswered ? (isCorrect ? 'answered-correct' : 'answered-wrong') : '';
        const statusText = isAnswered ? (isCorrect ? '✅ Correct' : '❌ Wrong') : '⚠️ Unanswered';
        html += `<div class="review-item ${statusClass}">
            <div class="review-q"><strong>Q${idx + 1}:</strong> ${escHtml(q.text)}</div>
            <div class="review-answer">
                Your answer: <strong>${q.selected || '—'}</strong>
                ${isAnswered ? `&nbsp;·&nbsp; Correct: <strong>${q.correctAnswer}</strong>` : ''}
                &nbsp;·&nbsp; <span style="font-weight:600;color:${isAnswered ? (isCorrect ? '#38a169' : '#e53e3e') : '#e53e3e'};">${statusText}</span>
            </div>
        </div>`;
    });
    container.innerHTML = html;
}

document.getElementById('btnReviewBack').addEventListener('click', () => {
    navigate('page-exam');
});

document.getElementById('btnConfirmSubmit').addEventListener('click', () => {
    if (!confirm('Are you sure you want to submit your exam?')) return;
    submitExam(false);
});

function submitExam(auto) {
    if (!activeExam) return;
    if (examTimerInterval) { clearInterval(examTimerInterval); examTimerInterval = null; }
    if (autoSaveInterval) { clearInterval(autoSaveInterval); autoSaveInterval = null; }
    
    const unanswered = activeExam.questions.filter(q => q.selected === null);
    if (!auto && unanswered.length > 0 && !confirm(`You have ${unanswered.length} unanswered question(s). Submit anyway?`)) {
        startTimer();
        startAutoSave();
        navigate('page-exam');
        return;
    }
    
    DB.clearAutoSave(activeExam.examId);
    
    let score = 0;
    const total = activeExam.questions.length;
    const answers = activeExam.questions.map(q => ({
        questionId: q.id, text: q.text,
        selected: q.selected || '—',
        correct: q.correctAnswer,
        isCorrect: q.selected === q.correctAnswer
    }));
    answers.forEach(a => { if (a.isCorrect) score++; });
    
    const pct = total > 0 ? Math.round((score / total) * 100) : 0;
    const passed = pct >= (activeExam.passingScore || 50);
    
    const result = {
        id: uid(), 
        studentId: currentUser.id, 
        studentName: currentUser.name,
        examId: activeExam.examId, 
        examTitle: activeExam.title,
        score, 
        total, 
        answers,
        attempt: activeExam.attempt || 1,
        passed: passed,
        submittedAt: new Date().toISOString(), 
        duration: activeExam.duration
    };
    const results = DB.getResults();
    results.push(result);
    DB.setResults(results);
    const examObj = DB.getExams().find(e => e.id === activeExam.examId);
    if (examObj) { if (!examObj._resultIds) examObj._resultIds = []; examObj._resultIds.push(result.id); DB.setExams(DB.getExams()); }
    activeExam = null;
    resultBackTarget = 'student';
    navigate('page-result');
    showResult(result, 'student');
    toast(`Exam submitted! ${passed ? '✅ Passed!' : '❌ Failed'}`, passed ? 'success' : 'error');
}

// ═══════════════════════════════════════════════════════
//  SHOW RESULT
// ═══════════════════════════════════════════════════════

function showResult(result, backTo = 'student') {
    const container = document.getElementById('resultContent');
    const pct = result.total > 0 ? Math.round((result.score / result.total) * 100) : 0;
    const pass = result.passed !== undefined ? result.passed : (pct >= 50);
    const exam = DB.getExams().find(e => e.id === result.examId);
    const passingScore = exam?.passingScore || 50;
    
    let html = `<div class="result-summary">
        <div class="score">${result.score}/${result.total}</div>
        <div class="score-label">${pct}% • ${result.examTitle || 'Exam'}</div>
        <div class="status ${pass ? 'pass' : 'fail'}">${pass ? '✅ Passed' : '❌ Failed'}</div>
        <div class="attempt-info">
            Attempt #${result.attempt || 1} • Passing Score: ${passingScore}%
        </div>
        <div style="margin-top:8px;font-size:14px;color:#718096;">
            Student: ${escHtml(result.studentName)} &nbsp;·&nbsp; Submitted: ${new Date(result.submittedAt).toLocaleString()}
        </div>
    </div><h3>📝 Review Answers</h3><div class="result-review">`;
    result.answers.forEach((a, i) => {
        const isCorrect = a.isCorrect;
        const label = a.selected !== '—' ? a.selected : '—';
        const correctLabel = a.correct;
        html += `<div class="review-item ${isCorrect ? 'correct' : 'wrong'}">
            <div class="r-q">${i+1}. ${escHtml(a.text)}</div>
            <div class="r-answer">
                Your answer: <span class="${isCorrect ? 'correct-text' : 'wrong-text'}">${label}</span>
                ${!isCorrect ? `&nbsp;·&nbsp; Correct: <span class="correct-text">${correctLabel}</span>` : ''}
            </div>
        </div>`;
    });
    html += '</div>';
    container.innerHTML = html;
    document.getElementById('btnResultBack').onclick = () => {
        if (backTo === 'admin') {
            navigate('page-admin'); renderAdminExams();
            document.getElementById('adminResultsPanel').classList.remove('hidden'); renderAdminResults();
        } else {
            navigate('page-student'); renderStudentExams();
            document.getElementById('studentResultsPanel').classList.remove('hidden'); renderStudentResultsList();
        }
    };
}

// ═══════════════════════════════════════════════════════
//  INIT
// ═══════════════════════════════════════════════════════

(function init() {
    if (currentUser) {
        navigate(currentUser.role === 'admin' ? 'page-admin' : 'page-student');
        if (currentUser.role === 'admin') renderAdminExams();
        else renderStudentExams();
    } else {
        navigate('page-login');
    }
})();

console.log('📝 Exam System v2.0 ready!');
console.log('Admin: admin@example.com / admin123');
console.log('Student: student@example.com / student123');
console.log('New Features: Difficulty Levels, Attempt Limits, Exam Cloning, Question Bank, Analytics');