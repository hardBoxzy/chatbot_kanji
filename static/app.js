/**
 * 漢字なぞなぞAIボット - フロントエンド処理
 */

// ==================== グローバル状態 ====================
const state = {
    currentSession: null,
    messages: [],
    isLoading: false
};

// APIベースURL
const API_BASE_URL = '/api';

// ==================== クライアント識別 ====================

// UUID v4を生成（crypto.randomUUIDはHTTPS/localhost以外のセキュアでないコンテキストでは使えないためフォールバックを用意）
function generateUUID() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') {
        return window.crypto.randomUUID();
    }
    return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
        const r = Math.random() * 16 | 0;
        const v = c === 'x' ? r : (r & 0x3 | 0x8);
        return v.toString(16);
    });
}

// ブラウザごとのclient_idを取得（なければ生成して保存）
function getClientId() {
    let clientId = localStorage.getItem('client_id');
    if (!clientId) {
        clientId = generateUUID();
        localStorage.setItem('client_id', clientId);
    }
    return clientId;
}

// 全APIリクエストにX-Client-Idヘッダーを付与するfetchラッパー
function apiFetch(url, options = {}) {
    const headers = {
        ...(options.headers || {}),
        'X-Client-Id': getClientId()
    };
    return fetch(url, { ...options, headers });
}

// ==================== DOM要素 ====================
const elements = {
    sessionList: document.querySelector('#sessionList'),
    chatMessages: document.querySelector('#chatMessages'),
    chatInput: document.querySelector('#chatInput'),
    sendBtn: document.querySelector('#sendBtn'),
    newSessionBtn: document.querySelector('#newSessionBtn'),
    sessionName: document.querySelector('#sessionName'),
    nickName: document.querySelector('#nickName'),
    nature: document.querySelector('#nature'),
    difficulty: document.querySelector('#difficulty'),
    themeBtn: document.querySelector('#themeBtn'),
    themeDropdown: document.querySelector('#themeDropdown'),
    menuBtn: document.querySelector('#menuBtn'),
    sidebar: document.querySelector('.sidebar'),
    sidebarBackdrop: document.querySelector('#sidebarBackdrop')
};

// ==================== 初期化 ====================
document.addEventListener('DOMContentLoaded', async () => {
    await init();
});

async function init() {
    // イベントリスナーを登録
    bindEventListeners();

    // セッションリストを読み込む
    await loadSessionList();

    // 現在のセッションがなければ新規作成
    if (!state.currentSession) {
        await createNewSession();
    }
}

function bindEventListeners() {
    // メッセージ送信
    elements.sendBtn.addEventListener('click', sendMessage);
    elements.chatInput.addEventListener('keypress', (e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            sendMessage();
        }
    });

    // 新規セッション作成（サーバー側で自動保存されるため、保存APIの呼び出しは不要）
    elements.newSessionBtn.addEventListener('click', async () => {
        await createNewSession();
    });

    // テーマ切り替え
    bindThemeSwitcher();

    // モバイル用メニューの開閉
    bindMobileMenu();
}

// ==================== モバイル用メニュー ====================

function openMobileMenu() {
    elements.sidebar.classList.add('open');
    elements.sidebarBackdrop.classList.add('show');
}

function closeMobileMenu() {
    elements.sidebar.classList.remove('open');
    elements.sidebarBackdrop.classList.remove('show');
}

function bindMobileMenu() {
    elements.menuBtn.addEventListener('click', openMobileMenu);
    elements.sidebarBackdrop.addEventListener('click', closeMobileMenu);
}

// ==================== テーマ切り替え機能 ====================

function bindThemeSwitcher() {
    // テーマボタンをクリックしてドロップダウンを表示/非表示
    elements.themeBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        elements.themeDropdown.classList.toggle('show');
    });

    // 他の場所をクリックしたらドロップダウンを閉じる
    document.addEventListener('click', () => {
        elements.themeDropdown.classList.remove('show');
    });

    // ドロップダウン内部のクリックでは閉じない
    elements.themeDropdown.addEventListener('click', (e) => {
        e.stopPropagation();
    });

    // テーマ選択時の処理
    const themeOptions = elements.themeDropdown.querySelectorAll('.theme-option');
    themeOptions.forEach(option => {
        option.addEventListener('click', () => {
            const theme = option.dataset.theme;
            applyTheme(theme);
            elements.themeDropdown.classList.remove('show');
        });
    });

    // 保存されたテーマを読み込む
    loadSavedTheme();
}

function applyTheme(theme) {
    // すべてのテーマクラスを削除
    document.body.classList.remove('theme-dark');

    // 新しいテーマを適用
    if (theme === 'dark') {
        document.body.classList.add('theme-dark');
    }
    // lightテーマはデフォルトのスタイルを使うのでクラス追加は不要

    // テーマをローカルストレージに保存
    localStorage.setItem('brain-teaser-theme', theme);

    // 選択状態を更新（requestAnimationFrameでDOM更新完了を保証）
    requestAnimationFrame(() => {
        updateThemeSelection(theme);
    });
}

function updateThemeSelection(theme) {
    // すべての選択状態を解除
    const themeOptions = elements.themeDropdown.querySelectorAll('.theme-option');
    themeOptions.forEach(option => {
        option.classList.remove('active');
    });

    // 現在のテーマに選択状態を付与
    const activeOption = elements.themeDropdown.querySelector(`[data-theme="${theme}"]`);
    if (activeOption) {
        activeOption.classList.add('active');
    }
}

function loadSavedTheme() {
    const savedTheme = localStorage.getItem('brain-teaser-theme') || 'light';
    // 直接テーマを適用して選択状態を更新
    applyTheme(savedTheme);
}

// ==================== セッション管理 ====================

async function loadSessionList() {
    try {
        const response = await apiFetch(`${API_BASE_URL}/sessions`);
        const result = await response.json();

        if (result.code === 200) {
            const sessions = result.data;
            renderSessionList(sessions);

            // セッションがあれば最新のものを読み込む
            if (sessions.length > 0 && !state.currentSession) {
                await loadSession(sessions[0]);
            }
        } else {
            showError(result.message || 'セッションリストの読み込みに失敗しました');
        }
    } catch (error) {
        console.error('セッションリストの読み込みに失敗しました:', error);
        showError('セッションリストの読み込みに失敗しました');
    }
}

function renderSessionList(sessions) {
    elements.sessionList.innerHTML = '';

    sessions.forEach(sessionId => {
        const sessionItem = document.createElement('div');
        sessionItem.className = 'session-item';

        const isActive = sessionId === state.currentSession;

        sessionItem.innerHTML = `
            <button class="session-btn ${isActive ? 'btn-active' : 'btn-secondary'}"
                    data-session="${sessionId}">
                ${sessionId}
            </button>
            <button class="btn btn-icon" data-delete="${sessionId}" title="セッションを削除">❌️</button>
        `;

        // セッション読み込みイベント
        const loadBtn = sessionItem.querySelector(`[data-session="${sessionId}"]`);
        loadBtn.addEventListener('click', () => loadSession(sessionId));

        // セッション削除イベント
        const deleteBtn = sessionItem.querySelector(`[data-delete="${sessionId}"]`);
        deleteBtn.addEventListener('click', (e) => {
            e.stopPropagation();
            deleteSession(sessionId);
        });

        elements.sessionList.appendChild(sessionItem);
    });
}

async function loadSession(sessionId) {
    try {
        state.currentSession = sessionId;
        const response = await apiFetch(`${API_BASE_URL}/sessions/${sessionId}`);
        if (!response.ok) {
            throw new Error('セッションが存在しません');
        }

        const result = await response.json();

        if (result.code === 200) {
            const sessionData = result.data;

            // 状態を更新
            state.messages = sessionData.messages || [];
            elements.sessionName.textContent = `ゲーム名: ${sessionId}`;

            // メッセージを描画
            renderMessages();

            // アクティブ状態を更新するためセッションリストを再読み込み
            await loadSessionList();

            // モバイルではセッション選択後にメニューを閉じる
            closeMobileMenu();
        } else {
            showError(result.message || 'セッションの読み込みに失敗しました');
        }
    } catch (error) {
        console.error('セッションの読み込みに失敗しました:', error);
        showError('セッションの読み込みに失敗しました');
    }
}

async function createNewSession() {
    // 現在のセッションが空かどうかを確認（メッセージが一件もない場合）
    if (state.currentSession && state.messages.length === 0) {
        // 現在のセッションが空なので新規作成しない
        alert('まだゲームが始まっていません。新しいゲームを作成する必要はありません');
        return;
    }

    try {
        const response = await apiFetch(`${API_BASE_URL}/sessions`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' }
        });

        const result = await response.json();

        // 状態を更新
        if (result.code === 200 && result.data){
            state.currentSession = result.data;
            state.messages = [];

            // UIを更新
            elements.sessionName.textContent = `ゲーム名: ${state.currentSession}`;
            renderMessages();

            // セッションリストを再読み込み
            await loadSessionList();

            // AIから最初の挨拶・出題をリクエスト
            await requestInitialGreeting();
        } else {
            showError(result.message || 'セッションの作成に失敗しました');
        }
    } catch (error) {
        console.error('セッションの作成に失敗しました:', error);
        showError('セッションの作成に失敗しました');
    }
}

// ==================== 最初の挨拶 ====================

async function requestInitialGreeting() {
    state.isLoading = true;
    // 空状態の表示をクリアしてから読み込み状態を出す
    elements.chatMessages.innerHTML = '';
    showLoading();

    try {
        // ユーザー発言なしでAPIを呼び出し、AIに最初の挨拶・出題をしてもらう
        const response = await apiFetch(`${API_BASE_URL}/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                session_id: state.currentSession,
                message: ''
            })
        });

        if (!response.ok) {
            throw new Error('AIの応答に失敗しました');
        }

        const result = await response.json();

        hideLoading();

        if (result.code === 200) {
            // AIの最初のメッセージのみをUIに追加（ユーザー発言は表示しない）
            appendMessageToUI('assistant', result.data);
            state.messages.push({ role: 'assistant', content: result.data });
        } else {
            throw new Error(result.message || 'AIの応答に失敗しました');
        }
    } catch (error) {
        console.error('AIの最初のメッセージの取得に失敗しました:', error);
        hideLoading();
        showError('AIの最初のメッセージの取得に失敗しました');
    } finally {
        state.isLoading = false;
    }
}

async function deleteSession(sessionId) {
    if (!confirm(`ゲーム履歴「${sessionId}」を削除してもよろしいですか？`)) {
        return;
    }

    try {
        const response = await apiFetch(`${API_BASE_URL}/sessions/${sessionId}`, {
            method: 'DELETE'
        });

        const result = await response.json();

        if (result.code !== 200) {
            throw new Error(result.message || '削除に失敗しました');
        }

        // 削除したのが現在のセッションならば状態をリセット
        if (sessionId === state.currentSession) {
            state.currentSession = null;
            state.messages = [];
            elements.sessionName.textContent = 'ゲーム名: ';
            renderMessages();
        }

        // セッションリストを再読み込み
        await loadSessionList();

        // セッションがなくなったら新規作成
        const sessionsResponse = await apiFetch(`${API_BASE_URL}/sessions`);
        const sessionsResult = await sessionsResponse.json();
        const sessions = sessionsResult.data || [];
        if (sessions.length === 0) {
            await createNewSession();
        }

    } catch (error) {
        console.error('セッションの削除に失敗しました:', error);
        showError('セッションの削除に失敗しました');
    }
}

// ==================== メッセージ管理 ====================

function renderMessages() {
    elements.chatMessages.innerHTML = '';

    if (state.messages.length === 0) {
        elements.chatMessages.innerHTML = `
            <div class="empty-state">
                <div class="empty-state-icon">🪄</div>
                <div class="empty-state-text">漢字なぞなぞチャレンジを始めよう～</div>
            </div>
        `;
        return;
    }

    state.messages.forEach(msg => {
        appendMessageToUI(msg.role, msg.content);
    });

    scrollToBottom();
}

function appendMessageToUI(role, content) {
    const messageDiv = document.createElement('div');
    messageDiv.className = `message ${role}`;

    const avatar = role === 'user' ? '🤓' : '🤖';

    messageDiv.innerHTML = `
        <div class="message-avatar">${avatar}</div>
        <div class="message-content">${escapeHtml(content)}</div>
    `;

    // 空状態の場合は先にクリア
    const emptyState = elements.chatMessages.querySelector('.empty-state');
    if (emptyState) {
        elements.chatMessages.innerHTML = '';
    }

    elements.chatMessages.appendChild(messageDiv);
    scrollToBottom();
}

function showLoading() {
    const loadingDiv = document.createElement('div');
    loadingDiv.className = 'message assistant loading-message';
    loadingDiv.id = 'loadingIndicator';
    loadingDiv.innerHTML = `
        <div class="message-avatar">🪄</div>
        <div class="message-content">
            <div class="loading">
                <div class="loading-dot"></div>
                <div class="loading-dot"></div>
                <div class="loading-dot"></div>
            </div>
        </div>
    `;
    elements.chatMessages.appendChild(loadingDiv);
    scrollToBottom();
}

function hideLoading() {
    const loadingIndicator = document.querySelector('#loadingIndicator');
    if (loadingIndicator) {
        loadingIndicator.remove();
    }
}

function scrollToBottom() {
    elements.chatMessages.scrollTop = elements.chatMessages.scrollHeight;
}

// ==================== チャット機能 ====================

async function sendMessage() {
    const message = elements.chatInput.value.trim();

    if (!message || state.isLoading) {
        return;
    }

    // 入力欄をクリア
    elements.chatInput.value = '';

    // ユーザーのメッセージをUIに追加
    appendMessageToUI('user', message);

    // 状態に保存
    state.messages.push({ role: 'user', content: message });

    // 読み込み状態を表示
    state.isLoading = true;
    showLoading();

    try {
        // APIを呼び出す（サーバー側がsession_idに応じて会話履歴を自動で読み込みます）
        const response = await apiFetch(`${API_BASE_URL}/chat`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({
                session_id: state.currentSession,
                message: message
            })
        });

        if (!response.ok) {
            throw new Error('AIの応答に失敗しました');
        }

        const result = await response.json();

        // 読み込み状態を隠す
        hideLoading();

        if (result.code === 200) {
            // AIの返信をUIに追加
            appendMessageToUI('assistant', result.data);

            // ローカル状態を更新
            state.messages.push({ role: 'assistant', content: result.data });
        } else {
            throw new Error(result.message || 'AIの応答に失敗しました');
        }

    } catch (error) {
        console.error('メッセージの送信に失敗しました:', error);
        hideLoading();
        showError('メッセージの送信に失敗しました。もう一度お試しください');

        // 失敗したユーザーメッセージを削除
        state.messages.pop();
        renderMessages();
    } finally {
        state.isLoading = false;
    }
}

// ==================== ユーティリティ関数 ====================

function escapeHtml(text) {
    const div = document.createElement('div');
    div.textContent = text;
    return div.innerHTML;
}

function showError(message) {
    alert(message);
}
